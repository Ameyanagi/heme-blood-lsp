# Heme Blood

Open a local .blood file in the **Heme Blood** language mode. Hover over a
function call, use Go to Definition, Find All References or Outline, or
request completion partway through a name. Keep related files open for
cross-file navigation. The extension includes a native stdio server and
does not invoke the Blood compiler.

This is a lexical tool. Diagnostics cover delimiters and unclosed literals.
Use the compiler to check types and the complete Blood grammar. If another
Blood extension is active, choose Heme Blood in the language picker.

The grammar is from [Blood 0.0.26](https://github.com/anomalyco/blood/tree/v0.0.26/editors/textmate),
with a separate scope name. Its MIT license is included in syntaxes/LICENSE.
See the [project](https://github.com/Ameyanagi/heme-blood-lsp) for details.
