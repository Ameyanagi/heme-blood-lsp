const { readFile } = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const { LanguageClient, RevealOutputChannelOn, TransportKind } = require('vscode-languageclient/node')
const { trackStatus } = require('./status.cjs')

const language = 'heme-blood'
const documentSelector = [{ language, scheme: 'file' }, { language, scheme: 'untitled' }]
let client

// VS Code can restore a tab without creating its TextDocument until focus.
// Prime a bounded number of already-open file tabs, never a directory.
async function primeTabs() {
  const { window, workspace } = vscode
  const source = window.activeTextEditor?.document
  const local = uri => uri.scheme === 'file' && !uri.authority && !uri.query && !uri.fragment
  if (source?.languageId !== language || !local(source.uri)) return
  const folder = uri => workspace.getWorkspaceFolder(uri)?.uri.toString()
  const root = folder(source.uri)
  if (!root) return
  const group = window.tabGroups.activeTabGroup
  const seen = new Set(workspace.textDocuments.map(doc => doc.uri.toString()))
  const pending = []
  let priming = true
  async function load(tab, uri) {
    const { type, size } = await workspace.fs.stat(uri)
    if (type !== vscode.FileType.File || size > 1024 * 1024 || !priming || source.isClosed) return
    if (!group.tabs.includes(tab) || tab.input?.uri?.toString() !== uri.toString()) return
    // Let VS Code choose the mode. The client only syncs Heme Blood.
    await workspace.openTextDocument(uri)
  }
  for (const tab of group.tabs) {
    if (!(tab.input instanceof vscode.TabInputText)) continue
    const { uri } = tab.input
    if (!local(uri) || !uri.path.endsWith('.blood')) continue
    if (seen.has(uri.toString()) || folder(uri) !== root) continue
    if (workspace.asRelativePath(uri, false).split(path.sep).some(part => part.startsWith('.'))) continue
    seen.add(uri.toString())
    pending.push(load(tab, uri))
    if (pending.length === 8) break
  }
  // Missing files and slow mounts must not prevent startup.
  if (!pending.length) return
  let timer
  const limit = new Promise(resolve => { timer = setTimeout(resolve, 300) })
  await Promise.race([Promise.allSettled(pending), limit])
  clearTimeout(timer)
  priming = false
}

function exampleCommand() {
  const copies = new Map()
  async function copy(name) {
    const doc = copies.get(name)
    // Opening an unedited duplicate would make each declaration in the
    // edited draft ambiguous. Reuse only the tabs created by this command.
    if (doc && !doc.isClosed && doc.isUntitled && doc.languageId === language) return doc
    const content = await readFile(path.join(__dirname, '.examples', name), 'utf8')
    const sample = await vscode.workspace.openTextDocument({ language, content })
    copies.set(name, sample)
    return sample
  }
  async function showExample() {
    const receipt = await copy('receipt.blood')
    const order = await copy('order.blood')
    await vscode.window.showTextDocument(receipt, { preview: false })
    const options = { preview: false }
    const offset = order.getText().indexOf('subtotal(item)')
    if (offset >= 0) {
      const call = order.positionAt(offset + 1)
      options.selection = new vscode.Range(call, call)
    }
    await vscode.window.showTextDocument(order, options)
  }
  // Overlapping invocations must not create ambiguous duplicate declarations.
  let pending
  return vscode.commands.registerCommand('heme-blood.openExample', () => {
    pending ??= showExample().finally(() => { pending = undefined })
    return pending
  })
}

// The client forces a separate notification for a failed spawn unless
// the error is explicitly routed to the extension's Output channel.
class BloodClient extends LanguageClient {
  error(message, data) {
    super.error(message, data, false)
  }
}

exports.activate = async function (context) {
  const binary = process.platform === 'win32' ? 'heme-blood-lsp.exe' : 'heme-blood-lsp'
  client = new BloodClient(
    language, 'Heme Blood',
    {
      command: path.join(__dirname, 'bin', binary),
      transport: TransportKind.stdio,
      options: { cwd: __dirname }
    },
    {
      documentSelector,
      revealOutputChannelOn: RevealOutputChannelOn.Never,
      initializationFailedHandler: () => false
    }
  )
  const status = vscode.languages.createLanguageStatusItem('heme-blood', documentSelector)
  context.subscriptions.push(status, trackStatus(client, status), exampleCommand())
  // The language client syncs existing documents when it registers.
  await primeTabs()
  try {
    await client.start()
  } catch {
    // State.StartFailed and the Output log keep the failure discoverable.
    // Keep the example command registered even without a running server.
  }
}

exports.deactivate = () => client?.needsStop() ? client.stop() : undefined
