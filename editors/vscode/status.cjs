const { LanguageStatusSeverity } = require('vscode')
const { State } = require('vscode-languageclient/node')

exports.trackStatus = function (client, item) {
  item.name = 'Heme Blood'
  item.detail = 'Local lexical analysis of open documents only.'
  function update(state) {
    const starting = state === State.Starting
    const running = state === State.Running
    item.text = starting ? 'Heme Blood starting' : running ? 'Heme Blood active' : 'Heme Blood stopped'
    item.busy = starting
    item.severity = starting || running ? LanguageStatusSeverity.Information : LanguageStatusSeverity.Warning
  }
  update(client.state)
  return client.onDidChangeState(({ newState }) => update(newState))
}
