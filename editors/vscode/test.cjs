const assert = require('node:assert/strict')
const path = require('node:path')
const vscode = require('vscode')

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

exports.run = async function () {
  assert.equal(vscode.workspace.workspaceFolders?.[0].uri.fsPath, process.env.HEME_BLOOD_FIXTURES)
  assert.equal(vscode.workspace.isTrusted, false, 'exercise the extension in Restricted Mode')
  const extension = vscode.extensions.getExtension('ameyanagi.heme-blood')
  assert.ok(extension)
  const other = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'fn sample()' })
  await vscode.window.showTextDocument(other)
  assert.equal(extension.isActive, false, 'a plain text file must not activate Heme Blood')

  const open = name => vscode.workspace.openTextDocument(path.join(process.env.HEME_BLOOD_FIXTURES, name))
  const receipt = await open('receipt.blood')
  assert.equal(receipt.languageId, 'heme-blood')
  await vscode.window.showTextDocument(receipt, { preview: false })
  await waitFor(() => extension.isActive, 'opening .blood should activate Heme Blood')
  assert.deepEqual(extension.packageJSON.activationEvents, ['onLanguage:heme-blood'])
  assert.equal(extension.packageJSON.capabilities?.untrustedWorkspaces?.supported, true)
  assert.equal(extension.packageJSON.capabilities?.virtualWorkspaces, false)
  const order = await open('order.blood')
  const editor = await vscode.window.showTextDocument(order, { preview: false })
  const run = (command, ...args) => vscode.commands.executeCommand('vscode.execute' + command + 'Provider', ...args)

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
  assert.equal(vscode.workspace.isTrusted, false)
  console.log('Heme Blood passed packaged VS Code tests in Restricted Mode')
}
