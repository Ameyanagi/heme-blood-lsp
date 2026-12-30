const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const fixtures = process.env.HEME_BLOOD_FIXTURES
const open = name => vscode.workspace.openTextDocument(path.join(fixtures, name))
const loaded = name => vscode.workspace.textDocuments.find(doc => doc.fileName === path.resolve(fixtures, name))
const tabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs)
  .filter(tab => tab.input instanceof vscode.TabInputText).map(tab => tab.input.uri.fsPath)
const run = (command, ...args) => vscode.commands.executeCommand('vscode.execute' + command + 'Provider', ...args)
const problems = doc => vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'heme-blood')

async function waitFor(check, message) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(message)
}

function position(doc, needle, delta = 0) {
  const offset = doc.getText().indexOf(needle)
  assert.notEqual(offset, -1, needle)
  return doc.positionAt(offset + delta)
}

// The public VS Code API has no language-status enumerator. Feed the
// installed status binding its actual client event shape and inspect a sink.
function testStatus(extension) {
  const { State } = require(require.resolve('vscode-languageclient/node', { paths: [extension.extensionPath] }))
  const { trackStatus } = require(path.join(extension.extensionPath, 'status.cjs'))
  for (const [locale, starting, active, stopped, local, output] of [
    ['en-US', 'starting', 'active', 'stopped', /local lexical analysis of open documents only/i, /Heme Blood in Output/],
    ['ja-JP', 'を起動中', 'が動作中', 'が停止中', /開いている.*この端末/, /出力.*Heme Blood/]
  ]) {
    const events = new vscode.EventEmitter()
    const item = {}
    const binding = trackStatus({ state: State.Stopped, onDidChangeState: events.event }, item, locale)
    try {
      assert.equal(item.name, 'Heme Blood')
      assert.equal(item.text, 'Heme Blood ' + stopped)
      for (const [newState, text, busy, level, detail] of [
        [State.Starting, starting, true, 'Information', local],
        [State.Running, active, false, 'Information', local],
        [State.Stopped, stopped, false, 'Warning', output],
        [State.StartFailed, stopped, false, 'Warning', output],
      ]) {
        events.fire({ newState })
        assert.equal(item.text, 'Heme Blood ' + text)
        assert.equal(item.busy, busy)
        assert.equal(item.severity, vscode.LanguageStatusSeverity[level])
        assert.match(item.detail, detail)
      }
    } finally {
      binding.dispose()
      events.dispose()
    }
  }
}

async function testCommand(extension) {
  const command = 'heme-blood.openExample'
  await Promise.all([vscode.commands.executeCommand(command), vscode.commands.executeCommand(command)])
  await waitFor(() => extension.isActive, 'the command must activate Heme Blood from cold')
  const action = extension.packageJSON.contributes.commands.find(c => c.command === command)
  assert.equal(action?.category, 'Heme Blood')
  assert.ok(['Open Example', 'サンプルを開く'].includes(action.title.original ?? action.title))
  const samples = () => vscode.workspace.textDocuments.filter(d => d.isUntitled && d.languageId === 'heme-blood')
  const docs = samples()
  assert.equal(docs.length, 2)
  const copy = async name => {
    const original = await readFile(path.join(fixtures, name), 'utf8')
    const doc = docs.find(d => d.getText() === original)
    assert.ok(doc, 'expected an exact unsaved copy of ' + name)
    assert.equal(doc.uri.scheme, 'untitled')
    assert.ok(vscode.window.tabGroups.all.some(group => group.tabs.some(tab =>
      tab.input?.uri?.toString() === doc.uri.toString() && !tab.isPreview)))
    return doc
  }
  const receipt = await copy('receipt.blood')
  const order = await copy('order.blood')
  const editor = vscode.window.activeTextEditor
  assert.equal(editor.document.uri.toString(), order.uri.toString())
  const at = editor.selection.active
  assert.equal(order.getText(order.getWordRangeAtPosition(at)), 'subtotal')
  const locations = await run('Definition', order.uri, at)
  assert.equal(locations.length, 1)
  assert.equal((locations[0].targetUri || locations[0].uri).toString(), receipt.uri.toString())
  assert.equal(receipt.getText(locations[0].targetSelectionRange || locations[0].range), 'subtotal')
  assert.equal((await run('Reference', order.uri, at)).length, 3)
  assert.deepEqual((await run('DocumentSymbol', receipt.uri)).map(s => s.name), ['Line', 'subtotal', 'receipt'])
  await vscode.commands.executeCommand('editor.action.revealDefinition')
  await waitFor(() => vscode.window.activeTextEditor?.document.uri.toString() === receipt.uri.toString(),
    'Go to Definition should open the unsaved receipt')
  await waitFor(() => vscode.window.activeTextEditor.selection.active.line === position(receipt, 'pub fn subtotal').line,
    'Go to Definition should land on subtotal')
  await vscode.commands.executeCommand(command)
  assert.deepEqual(samples().map(d => d.uri.toString()), docs.map(d => d.uri.toString()))
  assert.equal(vscode.window.activeTextEditor.document.uri.toString(), order.uri.toString())
  const original = order.getText()
  assert.ok(await vscode.window.activeTextEditor.edit(edit =>
    edit.insert(order.positionAt(original.length), '// Keep my edits.\n')))
  await vscode.commands.executeCommand(command)
  assert.ok(order.getText().endsWith('// Keep my edits.\n'))
  assert.equal(vscode.window.activeTextEditor.document.uri.toString(), order.uri.toString())
  assert.equal(samples().length, 2, 'reuse the receipt and the edited order')
  const guests = position(order, '0..GUESTS', 4)
  const guestTargets = await run('Definition', order.uri, guests)
  assert.equal(guestTargets.length, 1)
  assert.ok((guestTargets[0].targetSelectionRange || guestTargets[0].range).start.isEqual(position(order, 'const GUESTS', 6)))
  assert.equal((await run('Reference', order.uri, guests)).length, 2)
  const receiptEditor = await vscode.window.showTextDocument(receipt)
  assert.ok(await receiptEditor.edit(edit => edit.insert(receipt.positionAt(0), '// My receipt\n')))
  await Promise.all([vscode.commands.executeCommand(command), vscode.commands.executeCommand(command)])
  assert.equal(samples().length, 2)
  assert.ok(receipt.getText().startsWith('// My receipt\n'))
  const [target] = await run('Definition', order.uri, at)
  assert.equal((target.targetUri || target.uri).toString(), receipt.uri.toString())
  assert.ok((target.targetSelectionRange || target.range).start.isEqual(position(receipt, 'fn subtotal', 3)))
  const orderEditor = vscode.window.activeTextEditor
  const call = new vscode.Range(position(order, 'subtotal(item)'), position(order, 'subtotal(item)', 14))
  assert.ok(await orderEditor.edit(edit => edit.replace(call, '0')))
  await vscode.commands.executeCommand(command)
  assert.equal(samples().length, 2)
  assert.ok(!order.getText().includes('subtotal(item)'))
  assert.equal(vscode.window.activeTextEditor.document.uri.toString(), order.uri.toString())
  await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor')
  await waitFor(() => order.isClosed, 'close just the edited order')
  await vscode.commands.executeCommand(command)
  assert.equal(samples().length, 2)
  const restored = vscode.window.activeTextEditor.document
  assert.equal(restored.getText(), original)
  const [fresh] = await run('Definition', restored.uri, position(restored, 'subtotal(item)', 3))
  assert.equal((fresh.targetUri || fresh.uri).toString(), receipt.uri.toString())
  assert.ok(receipt.getText().startsWith('// My receipt\n'))
  const labels = async locale => JSON.parse(await readFile(path.join(extension.extensionPath, 'package.nls' + locale + '.json'), 'utf8'))
  assert.equal((await labels(''))['command.openExample'], 'Open Example')
  assert.equal((await labels('.ja'))['command.openExample'], 'サンプルを開く')
  testStatus(extension)
}

async function testFailure(extension) {
  await vscode.commands.executeCommand('heme-blood.openExample')
  assert.ok(extension.isActive, 'startup failure must leave the command usable')
  const order = vscode.window.activeTextEditor.document
  assert.ok(order.isUntitled && order.getText().includes('subtotal(item)'))
  assert.deepEqual(await run('DocumentSymbol', order.uri) ?? [], [])
  assert.deepEqual(problems(order), [])
  testStatus(extension)
}

async function testModes(extension, plain) {
  const text = 'namespace scratch\nfn total() -> u64 { twice(3) }\n[)'
  const note = await vscode.workspace.openTextDocument({ language: 'plaintext', content: text })
  await vscode.window.showTextDocument(note, { preview: false })
  assert.equal(extension.isActive, false)
  const draft = await vscode.languages.setTextDocumentLanguage(note, 'heme-blood')
  await waitFor(() => extension.isActive, 'selecting Heme Blood on a new document should start the client')
  assert.ok(draft.isUntitled)
  assert.deepEqual((await run('DocumentSymbol', draft.uri)).map(s => s.name), ['total'])
  await waitFor(() => problems(draft)[0]?.code === 'mismatch', 'untitled diagnostics')
  const call = position(draft, 'twice(3)', 2)
  assert.deepEqual(await run('Definition', draft.uri, call) ?? [], [])
  assert.deepEqual(await run('DocumentSymbol', plain.uri) ?? [], [])
  assert.deepEqual(problems(plain), [])

  const opted = await vscode.languages.setTextDocumentLanguage(plain, 'heme-blood')
  assert.equal(opted.uri.scheme, 'file')
  assert.equal(path.extname(opted.fileName), '.txt')
  assert.deepEqual((await run('DocumentSymbol', opted.uri)).map(s => s.name), ['twice'])
  await waitFor(() => problems(opted)[0]?.code === 'mismatch', 'opted-in .txt diagnostics')
  const jump = await run('Definition', draft.uri, call)
  assert.equal(jump.length, 1)
  assert.equal((jump[0].targetUri || jump[0].uri).toString(), opted.uri.toString())
  assert.equal((await run('Reference', draft.uri, call)).length, 2)
  assert.ok((await run('CompletionItem', draft.uri, call)).items.some(i => i.label === 'twice' && i.detail?.includes('fn twice')))

  const other = await vscode.languages.setTextDocumentLanguage(opted, 'blood')
  await waitFor(() => problems(other).length === 0, 'switching Blood modes should remove Heme diagnostics')
  assert.deepEqual(await run('DocumentSymbol', other.uri) ?? [], [])
  assert.deepEqual(await run('Definition', draft.uri, call) ?? [], [])
  await vscode.languages.setTextDocumentLanguage(draft, 'plaintext')
  await waitFor(() => problems(draft).length === 0, 'leaving Heme Blood should clear unsaved diagnostics')

  const provider = vscode.workspace.registerTextDocumentContentProvider('heme-memory', { provideTextDocumentContent: () => text })
  try {
    const virtual = await vscode.workspace.openTextDocument(vscode.Uri.parse('heme-memory:/draft.blood'))
    assert.equal(virtual.languageId, 'heme-blood')
    assert.deepEqual(await run('DocumentSymbol', virtual.uri) ?? [], [])
    assert.deepEqual(problems(virtual), [])
  } finally {
    provider.dispose()
  }
}

// Drive the installed adapter between the first lstat and its continuation.
// Two already-loaded editors share a third tab that has no document yet.
async function testPendingTab(extension, source, peer) {
  const { restoreTabs } = require(path.join(extension.extensionPath, 'tabs.cjs'))
  const focus = new vscode.EventEmitter()
  const changes = new vscode.EventEmitter()
  const cancel = new vscode.CancellationTokenSource()
  const group = {}
  const tab = uri => ({ group, input: new vscode.TabInputText(uri) })
  const target = tab(vscode.Uri.file(path.join(fixtures, 'project/receipt.blood')))
  group.tabs = [tab(source.uri), tab(peer.uri), target]
  group.activeTab = group.tabs[0]
  const window = {
    activeTextEditor: { document: source },
    tabGroups: { activeTabGroup: group, onDidChangeTabs: changes.event },
    onDidChangeActiveTextEditor: focus.event
  }
  const opened = []
  const workspace = {
    textDocuments: [source, peer],
    getWorkspaceFolder: uri => vscode.workspace.getWorkspaceFolder(uri),
    async openTextDocument(uri) { opened.push(uri.fsPath) }
  }
  const select = (document, activeTab) => {
    window.activeTextEditor = { document }
    group.activeTab = activeTab
    focus.fire(window.activeTextEditor)
  }
  const subscriptions = [focus, changes, cancel]
  try {
    const { prepare, middleware } = restoreTabs({ subscriptions }, 'heme-blood', { window, workspace })
    const closed = prepare()
    group.tabs.pop()
    await closed
    assert.deepEqual(opened, [], 'a closed tab must stay unloaded')

    group.tabs.push(target)
    changes.fire({ opened: [target] })
    const interrupted = prepare()
    select({ languageId: 'plaintext', uri: peer.uri }, group.tabs[1])
    await interrupted
    assert.deepEqual(opened, [], 'a different language cannot inherit pending work')

    const outside = tab(vscode.Uri.file(path.resolve(fixtures, '../outside.blood')))
    group.tabs.push(outside)
    select(source, group.tabs[0])
    const departed = prepare()
    select({ languageId: 'heme-blood', uri: outside.input.uri }, outside)
    await departed
    assert.deepEqual(opened, [], 'an editor outside the folder cannot inherit pending work')

    select(source, group.tabs[0])
    const pending = prepare()
    select(peer, group.tabs[1])
    const requests = Object.values(middleware).map(provide =>
      provide(peer, { isCancellationRequested: false }, () => opened.slice()))
    assert.equal(requests.length, 4)
    const cancelled = middleware.provideDefinition(peer, cancel.token, () => assert.fail('sent a cancelled request'))
    cancel.cancel()
    await pending
    for (const observed of await Promise.all(requests)) {
      assert.deepEqual(observed, [target.input.uri.fsPath], 'same-project requests must wait for the pending tab')
    }
    assert.equal(await cancelled, undefined)
    select(source, group.tabs[0])
    await prepare()
    assert.equal(opened.length, 1, 'the shared tab is loaded only once')
  } finally {
    for (const item of subscriptions) item.dispose()
  }

  // Regression tests for focus-to-request handshake, didOpen sync,
  // bounded waits, cancellation, and deferred activeTab updates.
  const harness = (openTextDocument, waitMs) => {
    const focus = new vscode.EventEmitter()
    const changes = new vscode.EventEmitter()
    const group = {}
    const tab = uri => ({ group, input: new vscode.TabInputText(uri) })
    const target = tab(vscode.Uri.file(path.join(fixtures, 'project/receipt.blood')))
    group.tabs = [tab(source.uri), tab(peer.uri), target]
    group.activeTab = group.tabs[1]
    const window = {
      activeTextEditor: { document: peer },
      tabGroups: { activeTabGroup: group, onDidChangeTabs: changes.event },
      onDidChangeActiveTextEditor: focus.event
    }
    const workspace = {
      textDocuments: [source, peer],
      getWorkspaceFolder: uri => vscode.workspace.getWorkspaceFolder(uri),
      openTextDocument
    }
    const subs = [focus, changes]
    const api = restoreTabs({ subscriptions: subs }, 'heme-blood', { window, workspace, waitMs })
    return {
      ...api,
      group,
      target,
      window,
      focus,
      changes,
      dispose() { for (const item of subs) item.dispose() }
    }
  }

  // 1. Focus starts a slow background load (> waitMs before any request)
  // and openTextDocument finishes before didOpen finishes sending.
  {
    let openStarted
    const onOpenStarted = new Promise(resolve => { openStarted = resolve })
    let resolveOpen
    let syncStarted
    const onSyncStarted = new Promise(resolve => { syncStarted = resolve })
    let resolveSync
    let synced = false
    const openedSlow = []
    let h
    h = harness(async uri => {
      openStarted()
      await new Promise(resolve => { resolveOpen = resolve })
      openedSlow.push(uri.fsPath)
      h.didOpen({ uri }, () => new Promise(resolve => {
        resolveSync = () => {
          synced = true
          resolve()
        }
        syncStarted()
      }))
    }, 120)
    try {
      h.window.activeTextEditor = { document: source }
      h.group.activeTab = h.group.tabs[0]
      h.focus.fire(h.window.activeTextEditor)
      await onOpenStarted
      // Exceed waitMs while idle before the first provider request arrives.
      await new Promise(resolve => setTimeout(resolve, 160))
      let sent = false
      const request = h.middleware.provideDefinition(source, { isCancellationRequested: false }, () => {
        sent = true
        return { opened: openedSlow.slice(), synced }
      })
      resolveOpen()
      await onSyncStarted
      await new Promise(resolve => setTimeout(resolve, 20))
      assert.equal(sent, false, 'first request must wait until didOpen finishes sending')
      resolveSync()
      assert.deepEqual(await request, { opened: [h.target.input.uri.fsPath], synced: true },
        'first request must observe both background openTextDocument and didOpen completion')
    } finally {
      h.dispose()
    }
  }

  // 2. Cancellation unblocks immediately without aborting sibling requests.
  {
    let openStarted
    const onOpenStarted = new Promise(resolve => { openStarted = resolve })
    let resolveOpen
    const openedCancel = []
    const cancelSource = new vscode.CancellationTokenSource()
    const h = harness(async uri => {
      openStarted()
      await new Promise(resolve => { resolveOpen = resolve })
      openedCancel.push(uri.fsPath)
    }, 500)
    try {
      h.window.activeTextEditor = { document: source }
      h.group.activeTab = h.group.tabs[0]
      h.focus.fire(h.window.activeTextEditor)
      await onOpenStarted
      const startedAt = Date.now()
      const cancelled = h.middleware.provideDefinition(source, cancelSource.token, () => assert.fail('cancelled request ran'))
      const sibling = h.middleware.provideDefinition(source, { isCancellationRequested: false }, () => openedCancel.slice())
      cancelSource.cancel()
      assert.equal(await cancelled, undefined)
      assert.ok(Date.now() - startedAt < 250, 'cancelled request must not wait for batch timeout')
      resolveOpen()
      assert.deepEqual(await sibling, [h.target.input.uri.fsPath], 'sibling request still sees the loaded tab')
    } finally {
      cancelSource.dispose()
      h.dispose()
    }
  }

  // 3. A hung tab load is strictly bounded and does not stall later requests.
  {
    let openStarted
    const onOpenStarted = new Promise(resolve => { openStarted = resolve })
    const h = harness(() => {
      openStarted()
      return new Promise(() => {})
    }, 150)
    try {
      h.window.activeTextEditor = { document: source }
      h.group.activeTab = h.group.tabs[0]
      h.focus.fire(h.window.activeTextEditor)
      await onOpenStarted
      const firstAt = Date.now()
      assert.equal(await h.middleware.provideDefinition(source, { isCancellationRequested: false }, () => 'ok'), 'ok')
      assert.ok(Date.now() - firstAt < 600, 'first request on hung load must stay bounded')
      const secondAt = Date.now()
      assert.equal(await h.middleware.provideDefinition(source, { isCancellationRequested: false }, () => 'ok2'), 'ok2')
      assert.ok(Date.now() - secondAt < 75, 'settled hung batch must not stall subsequent requests')
    } finally {
      h.dispose()
    }
  }

  // 4. activeTab updating after onDidChangeActiveTextEditor still triggers priming.
  {
    const openedLate = []
    const h = harness(async uri => { openedLate.push(uri.fsPath) }, 200)
    try {
      // activeTextEditor switches to source while activeTab is still peer.
      h.window.activeTextEditor = { document: source }
      h.focus.fire(h.window.activeTextEditor)
      await new Promise(resolve => setTimeout(resolve, 20))
      assert.deepEqual(openedLate, [], 'stale activeTab must not start loading yet')
      h.group.activeTab = h.group.tabs[0]
      h.changes.fire({ opened: [], changed: [h.group.tabs[0]], closed: [] })
      const observed = await h.middleware.provideDefinition(source, { isCancellationRequested: false }, () => openedLate.slice())
      assert.deepEqual(observed, [h.target.input.uri.fsPath], 'late activeTab change must prime the tab')
    } finally {
      h.dispose()
    }
  }
}

async function testLaunch(extension, entry) {
  const source = path.join(fixtures, 'order.blood')
  const target = path.join(fixtures, 'receipt.blood')
  const editor = () => vscode.window.activeTextEditor
  await waitFor(() => editor()?.document.fileName === source && editor().selection.active.line === 9 &&
    tabs().includes(target) && extension.isActive, 'CLI should select the call with both files in tabs')
  const order = editor().document
  const call = position(order, 'subtotal(item)')
  assert.ok(editor().selection.active.isEqual(call))
  // No receipt open/show command, editor switching or provider retries.
  const jump = await run('Definition', order.uri, call)
  assert.equal(editor().document, order)
  assert.ok(editor().selection.active.isEqual(call))
  assert.equal(loaded('summary.blood'), undefined, 'unopened files should stay unloaded')
  if (entry === 'tabModes') {
    assert.deepEqual(jump, [], 'other language modes must not contribute definitions')
    assert.equal(loaded('receipt.blood')?.languageId, 'blood')
    assert.equal(loaded('providers.blood')?.languageId, 'plaintext')
    assert.ok(loaded('spare1.blood'), 'a missing file should not block other tabs')
    for (const name of ['scratch.txt', '.receipt.blood', '.private/receipt.blood', 'large.blood',
      '../outside.blood', 'missing.blood', 'spare8.blood']) {
      assert.ok(tabs().includes(path.resolve(fixtures, name)), name)
      assert.equal(loaded(name), undefined, name + ' should remain an unloaded tab')
    }
    await vscode.window.showTextDocument(loaded('spare1.blood'), { preview: false })
    await vscode.window.showTextDocument(order, { preview: false })
    assert.deepEqual(await run('Definition', order.uri, call), [])
    assert.equal(loaded('spare8.blood'), undefined, 'refocusing must not extend the budget')
    return
  }
  if (entry === 'guard') {
    const protectedPaths = ['nested/.private/receipt.blood', 'nested\\.private\\receipt.blood',
      'local-link.blood', 'external-link.blood', 'linked/receipt.blood']
    for (const name of protectedPaths) {
      assert.ok(tabs().includes(path.resolve(fixtures, name)), name + ' tab missing')
    }
    assert.deepEqual(protectedPaths.filter(loaded), [], 'hidden paths and links must stay unloaded')
  }
  assert.equal(jump.length, 1, 'first definition request should find the background tab')
  assert.equal((jump[0].targetUri || jump[0].uri).fsPath, target)
  const receipt = vscode.workspace.textDocuments.find(doc => doc.fileName === target)
  assert.ok(receipt)
  assert.equal(receipt.getText(jump[0].targetSelectionRange || jump[0].range), 'subtotal')
  if (entry === 'launch') {
    assert.deepEqual(tabs().sort(), [source, target].sort())
    await testPendingTab(extension, order, receipt)
  }
}

async function testProjects(extension) {
  const roots = vscode.workspace.workspaceFolders.map(folder => folder.uri.fsPath)
  assert.deepEqual(roots, [fixtures, path.resolve(fixtures, '../other')])
  const first = path.join(roots[0], 'order.blood')
  await waitFor(() => vscode.window.activeTextEditor?.document.fileName === first && extension.isActive,
    'start in project one')
  assert.equal(loaded('../other/order.blood'), undefined)
  assert.equal(loaded('../other/receipt.blood'), undefined)
  for (const root of [roots[0], roots[1], roots[0], roots[1]]) {
    const uri = vscode.Uri.file(path.join(root, 'order.blood'))
    const editor = await vscode.window.showTextDocument(uri, { preview: false })
    const jump = await run('Definition', uri, position(editor.document, 'subtotal(item)'))
    assert.equal(jump.length, 1, 'first request after switching to ' + root)
    assert.equal((jump[0].targetUri || jump[0].uri).fsPath, path.join(root, 'receipt.blood'))
    assert.equal(vscode.window.activeTextEditor.document, editor.document)
    assert.equal(loaded('summary.blood'), undefined)
  }
}

async function testResume(extension, entry) {
  const project = entry === 'resumeExample' ? 'project/' : ''
  const source = project + 'order.blood'
  const target = project + 'receipt.blood'
  await waitFor(() => vscode.window.activeTextEditor?.document.fileName === path.join(fixtures, 'scratch.txt') &&
    tabs().includes(path.join(fixtures, target)), 'start on plaintext with saved project tabs')
  assert.equal(extension.isActive, false)
  assert.equal(loaded(source), undefined)
  assert.equal(loaded(target), undefined)
  if (entry === 'resumeExample' || entry === 'resumeClosed') {
    await vscode.commands.executeCommand('heme-blood.openExample')
    if (entry === 'resumeClosed') {
      // The saved and bundled samples intentionally declare the same names.
      const examples = vscode.workspace.textDocuments.filter(doc => doc.isUntitled && doc.languageId === 'heme-blood')
      assert.equal(examples.length, 2)
      for (const sample of examples) {
        await vscode.window.showTextDocument(sample, { preview: false })
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor')
        await waitFor(() => sample.isClosed, 'close the duplicate unsaved sample')
      }
    }
  } else if (entry === 'resumeDraft') {
    const draft = await vscode.workspace.openTextDocument({ language: 'heme-blood', content: 'namespace blank' })
    await vscode.window.showTextDocument(draft, { preview: false })
  } else {
    await open(source)
  }
  await waitFor(() => extension.isActive, 'activation before showing the saved project')
  assert.equal(loaded(target), undefined, 'no loading while a draft or plain text has focus')
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(path.join(fixtures, source)), { preview: false })
  const jump = await run('Definition', editor.document.uri, position(editor.document, 'subtotal(item)'))
  assert.equal(jump.length, 1, 'first request after ' + entry)
  assert.equal((jump[0].targetUri || jump[0].uri).fsPath, path.join(fixtures, target))
  assert.equal(vscode.window.activeTextEditor.document, editor.document)
  assert.equal(loaded('summary.blood'), undefined, 'no unopened files')
  if (entry === 'resumeExample') {
    const unsaved = vscode.workspace.textDocuments.filter(doc => doc.isUntitled && doc.languageId === 'heme-blood')
    assert.equal(unsaved.length, 2, 'example tabs are still open')
  } else if (entry === 'resumeClosed') {
    await vscode.commands.executeCommand('heme-blood.openExample')
    assert.deepEqual(await run('Definition', editor.document.uri, position(editor.document, 'subtotal(item)')), [],
      'reopening the identical examples makes the saved definition ambiguous')
  }
}

async function testFiles(extension) {
  const receipt = await open('receipt.blood')
  assert.equal(receipt.languageId, 'heme-blood')
  await vscode.window.showTextDocument(receipt, { preview: false })
  await waitFor(() => extension.isActive, 'opening .blood should activate Heme Blood')
  const order = await open('order.blood')
  const editor = await vscode.window.showTextDocument(order, { preview: false })

  const call = position(order, 'subtotal(item)', 3)
  const hovers = await run('Hover', order.uri, call)
  assert.ok(hovers.some(h => h.contents.some(c => {
    const text = c.value.replaceAll('&nbsp;', ' ')
    return text.includes('pub fn subtotal') && text.includes('Compute the line total in yen.')
  })))
  const typeHover = await run('Hover', order.uri, position(order, '= Line', 3))
  assert.ok(typeHover.some(h => h.contents.some(c =>
    c.value.replaceAll('&nbsp;', ' ').includes('A single item on a café receipt.'))),
  'hover preserves documentation above multiline attributes')
  for (const [at, name] of [[call, 'subtotal'], [position(order, '= Line', 3), 'Line']]) {
    const locations = await run('Definition', order.uri, at)
    assert.equal(locations.length, 1)
    const [loc] = locations
    assert.equal((loc.targetUri || loc.uri).toString(), receipt.uri.toString())
    assert.equal(receipt.getText(loc.targetSelectionRange || loc.range), name)
  }
  const refs = await run('Reference', order.uri, call)
  assert.equal(refs.length, 3, 'declaration and two calls, excluding comments')
  const local = position(order, 'total +=', 2)
  const localTarget = await run('Definition', order.uri, local)
  assert.equal(localTarget.length, 1)
  const variable = localTarget[0].targetSelectionRange || localTarget[0].range
  assert.ok(variable.start.isEqual(position(order, 'let total', 4)))
  assert.equal(order.getText(variable), 'total')
  assert.equal((await run('Reference', order.uri, local)).length, 3)
  const locals = (await run('CompletionItem', order.uri, local)).items
  assert.ok(locals.some(item => item.label === 'total' && item.detail === 'let total: u64'))
  const binding = (await run('CompletionItem', order.uri, position(order, 'let total', 6))).items
  assert.ok(!binding.some(item => item.detail === 'let total: u64'), 'no server suggestions at a binding')
  const parameter = position(receipt, 'item.price', 2)
  const [definition] = await run('Definition', receipt.uri, parameter)
  assert.ok((definition.targetSelectionRange || definition.range).start.isEqual(position(receipt, 'item: Line')))
  assert.equal((await run('Reference', receipt.uri, parameter)).length, 3, 'ignore the other item in receipt()')
  const symbols = await run('DocumentSymbol', receipt.uri)
  assert.deepEqual(symbols.map(s => s.name), ['Line', 'subtotal', 'receipt'])
  assert.equal(receipt.getText(symbols[1].selectionRange), 'subtotal')
  assert.ok(receipt.getText(symbols[1].range).endsWith('}'))
  const options = await run('CompletionItem', order.uri, call)
  const suggestion = options.items.find(item => item.label === 'subtotal' && item.detail?.includes('fn subtotal'))
  assert.ok(suggestion, 'Heme should offer the open-file declaration')
  const replaced = suggestion.range?.replacing || suggestion.range
  assert.equal(order.getText(replaced), 'subtotal')

  const limit = position(order, '0..GUESTS', 6)
  const limits = await run('Definition', order.uri, limit)
  assert.equal(limits.length, 1)
  assert.equal(order.getText(limits[0].targetSelectionRange || limits[0].range), 'GUESTS')
  const orderSymbols = await run('DocumentSymbol', order.uri)
  const constant = orderSymbols.find(symbol => symbol.name === 'GUESTS')
  assert.equal(order.getText(constant.range), 'pub const GUESTS: u64 = 4')
  const rangeItems = await run('CompletionItem', order.uri, limit)
  const guests = rangeItems.items.find(item => item.label === 'GUESTS' && item.detail?.includes('const GUESTS'))
  assert.ok(guests, 'a range should offer visible constants')
  assert.equal(order.getText(guests.range?.replacing || guests.range), 'GUESTS')

  const diagnostics = () => vscode.languages.getDiagnostics(order.uri).filter(d => d.source === 'heme-blood')
  assert.equal(diagnostics().length, 0)
  const at = order.lineAt(position(order, '🍡').line).range.end
  try {
    assert.ok(await editor.edit(edit => edit.insert(at, ' [)')))
    await waitFor(() => diagnostics().length === 1, 'expected one delimiter mismatch')
    const [problem] = diagnostics()
    assert.equal(problem.code, 'mismatch')
    assert.equal(problem.severity, vscode.DiagnosticSeverity.Error)
    assert.equal(order.getText(problem.range), ')')
    assert.equal(problem.relatedInformation?.length, 1)
    const opener = problem.relatedInformation[0].location
    assert.equal(opener.uri.toString(), order.uri.toString())
    assert.equal(order.getText(opener.range), '[')
    assert.equal(problem.range.start.character, at.character + 2, 'UTF-16 position after emoji')
    assert.ok(await editor.edit(edit => edit.delete(new vscode.Range(at, problem.range.end))))
    await waitFor(() => diagnostics().length === 0, 'repair should clear the problem')

    // Exercise a new qualified declaration without modifying the fixture on disk.
    const extra = '\npub fn bloodls.example.extra() -> u64 { GUESTS }\n' +
      'pub fn call() -> u64 { bloodls . example . extra() }\n'
    assert.ok(await editor.edit(edit => edit.insert(order.positionAt(order.getText().length), extra)))
    const full = 'bloodls.example.extra'
    const outline = await run('DocumentSymbol', order.uri)
    const entry = outline.find(symbol => symbol.name === full)
    assert.ok(entry)
    assert.equal(order.getText(entry.selectionRange), 'extra')
    const path = 'bloodls . example . extra'
    const end = position(order, path, path.length)
    const jumps = await run('Definition', order.uri, end)
    assert.equal(jumps.length, 1)
    assert.ok((jumps[0].targetSelectionRange || jumps[0].range).isEqual(entry.selectionRange))
    const partial = await run('CompletionItem', order.uri, end.translate(0, -2))
    assert.ok(partial.items.some(item => item.label === 'extra' && item.detail?.includes(full)))
  } finally {
    await vscode.commands.executeCommand('workbench.action.files.revert')
  }

  const summary = await open('summary.blood')
  const preview = await vscode.window.showTextDocument(summary, { preview: false })
  const count = position(summary, '$GUESTS', 4)
  const target = await run('Definition', summary.uri, count)
  assert.equal(target.length, 1)
  assert.equal((target[0].targetUri || target[0].uri).toString(), order.uri.toString())
  assert.equal(order.getText(target[0].targetSelectionRange || target[0].range), 'GUESTS')
  const inside = await run('CompletionItem', summary.uri, count)
  const choice = inside.items.find(item => item.label === 'GUESTS' && item.detail?.includes('const GUESTS'))
  assert.ok(choice)
  assert.equal(summary.getText(choice.range?.replacing || choice.range), 'GUESTS')

  const hole = position(summary, '${subtotal(item)}')
  const nested = await run('Hover', summary.uri, hole.translate(0, 4))
  assert.ok(nested.some(h => h.contents.some(c =>
    c.value.replaceAll('&nbsp;', ' ').includes('pub fn subtotal'))))
  const nestedRefs = await run('Reference', order.uri, call)
  assert.equal(nestedRefs.length, 4)
  const uses = nestedRefs.filter(ref => ref.uri.toString() === summary.uri.toString())
  assert.equal(uses.length, 1)
  assert.equal(summary.getText(uses[0].range), 'subtotal')
  try {
    assert.ok(await preview.edit(edit => edit.insert(hole, '$')))
    const escaped = await run('Reference', order.uri, call)
    assert.equal(escaped.length, 3, 'doubled dollars turn the expression into literal text')
    assert.equal(vscode.languages.getDiagnostics(summary.uri).filter(d => d.source === 'heme-blood').length, 0)
  } finally {
    await vscode.commands.executeCommand('workbench.action.files.revert')
  }

  const providers = await open('providers.blood')
  await vscode.window.showTextDocument(providers, { preview: false })
  const entries = await run('DocumentSymbol', providers.uri)
  for (const [name, needle, delta, kind] of [
    ['Price.Fixed', 'Price.Fixed(150)', 8, vscode.SymbolKind.Class],
    ['DefaultPricing', '{ DefaultPricing }', 5, vscode.SymbolKind.Module],
    ['with_price', 'with_price { yen', 5, vscode.SymbolKind.Function],
  ]) {
    const symbol = entries.find(s => s.name === name)
    assert.equal(symbol?.kind, kind)
    const usage = position(providers, needle, delta)
    const locations = await run('Definition', providers.uri, usage)
    assert.equal(locations.length, 1, name)
    assert.ok((locations[0].targetSelectionRange || locations[0].range).isEqual(symbol.selectionRange))
    const refs = await run('Reference', providers.uri, usage)
    assert.equal(refs.length, 2, name)
  }
  const layers = await run('CompletionItem', providers.uri, position(providers, 'Price.Fixed(150)', 8))
  assert.ok(layers.items.some(item => item.label === 'Fixed' && item.detail?.includes('layer Price.Fixed')))
  assert.equal(vscode.languages.getDiagnostics(providers.uri).filter(d => d.source === 'heme-blood').length, 0)
}

exports.run = async function () {
  assert.equal(vscode.workspace.workspaceFolders?.[0].uri.fsPath, fixtures)
  assert.equal(vscode.workspace.isTrusted, false, 'exercise the extension in Restricted Mode')
  const extension = vscode.extensions.getExtension('ameyanagi.heme-blood')
  assert.ok(extension)
  assert.ok(extension.packageJSON.activationEvents.includes('onLanguage:heme-blood'))
  assert.deepEqual(extension.packageJSON.contributes.languages[0].extensions, ['.blood'])
  assert.equal(extension.packageJSON.capabilities?.untrustedWorkspaces?.supported, true)
  assert.equal(extension.packageJSON.capabilities?.virtualWorkspaces, false)
  const associations = () => vscode.workspace.getConfiguration('files').get('associations')
  const original = associations()
  const entry = process.env.HEME_BLOOD_ENTRY
  if (entry === 'launch' || entry === 'tabModes' || entry === 'guard') await testLaunch(extension, entry)
  else if (entry.startsWith('resume')) await testResume(extension, entry)
  else if (entry === 'projects') await testProjects(extension)
  else {
    const plain = await open('scratch.txt')
    await vscode.window.showTextDocument(plain, { preview: false })
    assert.equal(plain.languageId, 'plaintext')
    assert.equal(extension.isActive, false, 'a .txt file must not activate Heme Blood')
    if (entry === 'command') await testCommand(extension)
    else if (entry === 'modes') await testModes(extension, plain)
    else if (entry === 'files') await testFiles(extension)
    else if (entry === 'failure') await testFailure(extension)
    else assert.fail('unknown editor scenario ' + entry)
  }
  assert.deepEqual(associations(), original)
  assert.equal(vscode.workspace.isTrusted, false)
  console.log('Heme Blood passed ' + entry + ' in Restricted Mode')
}
