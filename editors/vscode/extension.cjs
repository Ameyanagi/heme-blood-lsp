const { readFile } = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const { LanguageClient, TransportKind } = require('vscode-languageclient/node')
const { trackStatus } = require('./status.cjs')

const language = 'heme-blood'
const documentSelector = [{ language, scheme: 'file' }, { language, scheme: 'untitled' }]
let client

function exampleCommand() {
  const copies = new Map()
  async function copy(name) {
    const content = await readFile(path.join(__dirname, '.examples', name), 'utf8')
    const doc = copies.get(name)
    if (doc && !doc.isClosed && doc.isUntitled && doc.languageId === language && doc.getText() === content) {
      return doc
    }
    const sample = await vscode.workspace.openTextDocument({ language, content })
    copies.set(name, sample)
    return sample
  }
  async function showExample() {
    const receipt = await copy('receipt.blood')
    const order = await copy('order.blood')
    await vscode.window.showTextDocument(receipt, { preview: false })
    const call = order.positionAt(order.getText().indexOf('subtotal(item)') + 1)
    await vscode.window.showTextDocument(order, { preview: false, selection: new vscode.Range(call, call) })
  }
  // Overlapping invocations must not create ambiguous duplicate declarations.
  let pending
  return vscode.commands.registerCommand('heme-blood.openExample', () => {
    pending ??= showExample().finally(() => { pending = undefined })
    return pending
  })
}

exports.activate = async function (context) {
  const binary = process.platform === 'win32' ? 'heme-blood-lsp.exe' : 'heme-blood-lsp'
  client = new LanguageClient(
    language, 'Heme Blood',
    {
      command: path.join(__dirname, 'bin', binary),
      transport: TransportKind.stdio,
      options: { cwd: __dirname }
    },
    { documentSelector }
  )
  const status = vscode.languages.createLanguageStatusItem('heme-blood', documentSelector)
  context.subscriptions.push(status, trackStatus(client, status), exampleCommand())
  try {
    await client.start()
  } catch (error) {
    // Keep the stopped status visible even when the bundled server fails.
    console.error('Heme Blood could not start its bundled server', error)
  }
}

exports.deactivate = () => client?.needsStop() ? client.stop() : undefined
