const { env, LanguageStatusSeverity } = require('vscode')
const { State } = require('vscode-languageclient/node')

exports.trackStatus = function (client, item, locale = env.language) {
  const labels = locale.startsWith('ja') ? require('./package.nls.ja.json') : require('./package.nls.json')
  item.name = 'Heme Blood'
  function update(state) {
    const starting = state === State.Starting
    const running = state === State.Running
    item.text = labels[starting ? 'status.starting' : running ? 'status.active' : 'status.stopped']
    item.detail = labels[starting || running ? 'status.local' : 'status.unavailable']
    item.busy = starting
    item.severity = starting || running ? LanguageStatusSeverity.Information : LanguageStatusSeverity.Warning
  }
  update(client.state)
  return client.onDidChangeState(({ newState }) => update(newState))
}
