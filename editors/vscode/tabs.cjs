const { lstat } = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')

const local = uri => uri.scheme === 'file' && !uri.authority && !uri.query && !uri.fragment
const matchesTab = (tab, uri) => tab?.input instanceof vscode.TabInputText &&
  tab.input.uri.toString() === uri.toString()

// VS Code's stat on the leaf cannot tell if a directory on the way is a
// link. Inspect each component within the workspace without following it.
async function smallRegularFile(root, relative, current) {
  let file = root
  for (const part of relative.split(path.sep)) {
    if (!current() || !(await lstat(file)).isDirectory()) return false
    file = path.join(file, part)
  }
  if (!current()) return false
  const info = await lstat(file)
  return info.isFile() && info.size <= 1024 * 1024
}

// Restored tabs may lack a TextDocument until focus. Each editor group has
// a separate, finite budget per workspace folder, shared across refocuses.
function restoreTabs(context, language, { window, workspace, waitMs = 2000 } = vscode) {
  const folder = uri => workspace.getWorkspaceFolder(uri)?.uri
  const groups = new WeakMap()
  const syncing = new Set()
  const timers = new Set()
  let active

  function schedule(fn, delay) {
    const id = setTimeout(() => {
      timers.delete(id)
      fn()
    }, delay)
    timers.add(id)
    return () => {
      if (timers.delete(id)) clearTimeout(id)
    }
  }

  function sourceFor(group) {
    const source = window.activeTextEditor?.document
    if (source?.languageId !== language || source.isClosed || !local(source.uri)) return
    if (window.tabGroups.activeTabGroup === group && matchesTab(group.activeTab, source.uri)) return source
  }

  function start() {
    const group = window.tabGroups.activeTabGroup
    const source = sourceFor(group)
    if (!source) return
    const root = folder(source.uri)
    if (!root || !local(root)) return
    const key = root.toString()
    const inFolder = uri => folder(uri)?.toString() === key
    if (active?.source === source && active.group === group && active.key === key) return active.project.batch

    const projects = groups.get(group) ?? new Map()
    groups.set(group, projects)
    const project = projects.get(key) ?? { tried: new Set(), batch: undefined }
    projects.set(key, project)
    const loaded = new Set(workspace.textDocuments.map(doc => doc.uri.toString()))
    const pending = []
    let priming = true
    async function load(tab, uri, relative) {
      // A second eligible editor in this group and folder may already
      // be waiting for the same load when the first lstat finishes.
      const current = () => {
        const focused = sourceFor(group)
        return priming && focused && inFolder(focused.uri) && inFolder(uri) &&
          group.tabs.includes(tab) && matchesTab(tab, uri)
      }
      const safe = await smallRegularFile(root.fsPath, relative, current)
      if (!current()) {
        // Focus changed before a read. Let the next visit try the tab.
        if (priming) project.tried.delete(uri.toString())
        return
      }
      if (!safe || workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString())) return
      // Never assign a mode or change focus. The client selector decides
      // whether the resulting document belongs to this language.
      await workspace.openTextDocument(uri)
    }
    for (const tab of group.tabs) {
      if (project.tried.size >= 8) break
      if (!(tab.input instanceof vscode.TabInputText)) continue
      const { uri } = tab.input
      if (!local(uri) || !uri.path.endsWith('.blood') || !inFolder(uri)) continue
      if (loaded.has(uri.toString()) || project.tried.has(uri.toString())) continue
      const relative = path.relative(root.fsPath, uri.fsPath)
      if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).some(part => part.startsWith('.'))) continue
      project.tried.add(uri.toString())
      pending.push(load(tab, uri, relative))
    }
    if (pending.length) {
      let prev = project.batch
      const done = Promise.allSettled(pending)
      let settled = false
      let cancelTimer
      let expire
      const limit = new Promise(resolve => { expire = resolve })
      const ready = Promise.race([done, limit])
      done.finally(() => {
        settled = true
        cancelTimer?.()
        expire()
      })
      if (prev) {
        const prior = prev
        prior.done.finally(() => { if (prev === prior) prev = undefined })
      }
      project.batch = {
        done,
        wait() {
          if (!settled && !cancelTimer) {
            cancelTimer = schedule(() => {
              priming = false
              settled = true
              expire()
            }, waitMs)
          }
          const own = settled ? Promise.resolve() : ready
          return prev ? Promise.allSettled([prev.wait(), own]) : own
        }
      }
    }
    active = { source, group, key, project }
    return project.batch
  }

  function prepare() {
    return start()?.wait()
  }

  function raceCancel(promise, token) {
    if (!promise || token?.isCancellationRequested) return
    if (typeof token?.onCancellationRequested !== 'function') return promise
    let listener
    return Promise.race([
      promise,
      new Promise(resolve => { listener = token.onCancellationRequested(resolve) })
    ]).finally(() => { listener?.dispose() })
  }

  function waitSync(token) {
    if (!syncing.size || token?.isCancellationRequested) return
    let cancelTimer
    let listener
    const racers = [
      Promise.allSettled([...syncing]),
      new Promise(resolve => { cancelTimer = schedule(resolve, waitMs) })
    ]
    if (typeof token?.onCancellationRequested === 'function') {
      racers.push(new Promise(resolve => { listener = token.onCancellationRequested(resolve) }))
    }
    return Promise.race(racers).finally(() => {
      cancelTimer()
      listener?.dispose()
    })
  }

  function didOpen(doc, next) {
    const promise = next(doc)
    const tracked = Promise.resolve(promise)
    syncing.add(tracked)
    const clear = () => { syncing.delete(tracked) }
    tracked.then(clear, clear)
    return promise
  }

  context.subscriptions.push({
    dispose() {
      for (const id of timers) clearTimeout(id)
      timers.clear()
    }
  })
  context.subscriptions.push(window.onDidChangeActiveTextEditor(() => {
    active = undefined
    start()
  }))
  // Tab restoration can also finish after focus settles. Invalidate only
  // this project's snapshot and defer any work to its next request.
  context.subscriptions.push(window.tabGroups.onDidChangeTabs(({ opened, changed }) => {
    if (active && opened?.some(tab => tab.group === active.group && tab.input instanceof vscode.TabInputText &&
      local(tab.input.uri) && tab.input.uri.path.endsWith('.blood') &&
      folder(tab.input.uri)?.toString() === active.key)) active = undefined
    else if (!active && changed?.some(tab => tab === window.tabGroups.activeTabGroup?.activeTab)) start()
  }))

  // Focus and a provider request can arrive in the same turn. Join the
  // current batch and any in-flight document open before sending it.
  async function afterTabs(document, ...args) {
    const next = args.pop()
    const token = args.at(-1)
    if (window.activeTextEditor?.document === document) await raceCancel(prepare(), token)
    if (token?.isCancellationRequested || document.isClosed) return undefined
    await waitSync(token)
    if (token?.isCancellationRequested || document.isClosed) return undefined
    return next(document, ...args)
  }
  return {
    prepare,
    didOpen,
    middleware: {
      provideDefinition: afterTabs,
      provideReferences: afterTabs,
      provideHover: afterTabs,
      provideCompletionItem: afterTabs
    }
  }
}

module.exports = { restoreTabs }
