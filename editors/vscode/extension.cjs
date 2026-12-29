const path = require('node:path')
const { LanguageClient, TransportKind } = require('vscode-languageclient/node')

let client

exports.activate = async function () {
  const binary = process.platform === 'win32' ? 'heme-blood-lsp.exe' : 'heme-blood-lsp'
  client = new LanguageClient(
    'heme-blood', 'Heme Blood',
    {
      command: path.join(__dirname, 'bin', binary),
      transport: TransportKind.stdio,
      options: { cwd: __dirname }
    },
    { documentSelector: [{ language: 'heme-blood', scheme: 'file', pattern: '**/*.blood' }] }
  )
  await client.start()
}

exports.deactivate = () => client?.stop()
