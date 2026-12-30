# Heme Blood

A small language server written in Blood for editing Blood source. It uses
[Heme](https://github.com/Ameyanagi/heme-lsp) for the Language Server Protocol
and keeps a lexical index of open files. The native server only requests
standard I/O. It never reads the project tree, runs workspace code, or
starts the compiler's own language server. The extension works in
[Restricted Mode](https://code.visualstudio.com/api/extension-guides/workspace-trust).
It always starts the bundled binary from the extension directory. Workspace
settings cannot select the executable or its working directory.

## Try it in VS Code

Use Blood 0.0.26, Clang 16 or newer, Git, Node.js 24 with npm, Bash and
desktop VS Code. These commands build a VSIX for the host platform. Linux
x86-64 is the tested target.

```sh
scripts/package.sh
code --install-extension "$PWD/dist/heme-blood.vsix"
code --new-window
```

Open the Command Palette with Ctrl+Shift+P and choose **Heme Blood: Open
Example** (**Heme Blood: サンプルを開く** in Japanese). Two unsaved tabs
contain copies of `receipt.blood` and `order.blood`. The cursor starts on
`subtotal` in the order. Press F12 to jump to its definition in the
receipt. No workspace or write access is required. Repeating the command
returns to the same tabs and keeps your edits. Close either unsaved
example and run the command again to get a fresh copy of that example.

### Use your own files

Open a local `.blood` file, or press Ctrl+K M and choose **Heme Blood** in
any local file or new unsaved document. Plain text stays quiet until you
choose the mode. The extension doesn't change your file association
settings. Language Status shows **Heme Blood starting**, **Heme Blood active** or a
**Heme Blood stopped** warning, localized for Japanese editors. If the
server stops, choose **Heme Blood** in the **Output** panel to see the
error. Analysis happens locally and covers only open documents in this
mode. Keep related files open for navigation.

VS Code can restore a tab before it loads the file. When you focus a local
Heme Blood file, the extension can ask VS Code to load other `.blood` text
tabs already open in the same editor group and workspace folder. This
also works after starting with an unsaved draft. Focus and language modes
stay unchanged. The extension never searches the folder.

Automatic loading considers up to eight tabs per editor group and workspace
folder, with up to a 2 s wait per batch when a request arrives. It skips paths
with a dot-prefixed component below the workspace root, files over 1 MiB and
symbolic links, including links in the directory path from the root. Select a
skipped tab yourself to include it.

If [Blood's syntax extension](https://github.com/anomalyco/blood/blob/v0.0.26/editors/textmate/package.json)
is installed, either mode may own the `.blood` association. Heme uses its
own language ID (`heme-blood`) and stays out of the `blood` mode so it
doesn't add a second provider there. Choose the other mode when you need
features registered specifically for `blood`. Virtual documents and
virtual workspaces are unsupported.

### Explore the saved examples

Close the two unsaved examples first or open a separate window. The saved
and unsaved copies declare the same names. With both copies open, Heme
Blood leaves ambiguous jumps unresolved.

```sh
code --new-window "$PWD/examples" --goto \
  "$PWD/examples/order.blood:10:18" "$PWD/examples/receipt.blood"
```

Keep **both files open** and check that the language picker says **Heme
Blood**.

1. The cursor starts on `subtotal` in `order.blood`. Press F12 to jump
   directly to its declaration in `receipt.blood`. Return with Alt+Left
   and hover over the call to see the signature and documentation.
2. Run **Find All References** on `subtotal`. The two calls and declaration
   should appear. The example in the comment stays out of the results.
3. Open **Outline** in `receipt.blood`. In `order.blood`, place the cursor
   after `sub` in `subtotal` or `GUE` in `0..GUESTS` and request completion
   with Ctrl+Space.
4. Append ` [)` to the line containing 🍡. The closing `)` gets an error.
   Undo the edit and the problem clears.
5. Open `examples/summary.blood` too. Use F12 on `GUESTS` after the receipt
   emoji or hover over `subtotal` inside the nested string. Add a second
   dollar sign in `${subtotal(item)}` and check that Find All References
   drops this call. Undo to restore it.
6. In `examples/providers.blood`, use F12 on `Fixed` in `Price.Fixed(150)`,
   `DefaultPricing` in the `provide` block, or the `with_price` call
   followed by a closure.
7. In `order.blood`, use F12 on `total +=` to jump to the local variable.
   In `receipt.blood`, find references to `item` in `item.price`. The results
   stay inside `subtotal` even though `receipt` has its own `item`.

To try the built extension without installing it, run this after packaging.

```sh
code --new-window --disable-extensions --extensionDevelopmentPath="$PWD/editors/vscode" \
  "$PWD/examples" --goto "$PWD/examples/order.blood:10:18" "$PWD/examples/receipt.blood"
```

## Build just the stdio server

```sh
scripts/fetch.sh
blood build --frozen --release bloodls.main -o heme-blood-lsp
```

Configure your editor to start the resulting executable with no arguments
for Blood files. It speaks LSP over stdin and stdout. Send `blood` or
`heme-blood` as the language ID when opening a document. The server
ignores other IDs even for a `.blood` path. The bundled VS Code client
continues to send only documents in **Heme Blood** mode. The lockfile pins
Heme and its JSON-RPC dependency. The fetch script verifies the lockfile
while creating Blood's local package receipt.

## Scope

| Feature | Behavior |
| --- | --- |
| Outline | Top-level functions, `T.f` methods, structs, enums, traits, type aliases, constants, services, layers and bundles |
| Hover | Local binding with a written annotation when available, or a declaration header and up to 12 attached `///` lines |
| Definition and references | Local bindings within a document and unique declarations across open files, respecting namespace sections and explicit paths |
| Completion | Matching local variables and visible declarations, plus explicit paths such as `Line.`. The edit replaces the whole identifier. |
| Diagnostics | Unmatched or mismatched `()`, `[]`, `{}` and unclosed literals, with negotiated UTF-8, UTF-16 or UTF-32 coordinates |

The scanner follows [Blood's language guide](https://github.com/anomalyco/blood/blob/v0.0.26/docs/guide/language.md)
and [literal forms](https://github.com/anomalyco/blood/blob/v0.0.26/compiler/syntax/parse/string/scan.blood).
It indexes `$name` and `${expression}` in ordinary, tagged and triple-quoted
strings, including nested interpolations. A doubled dollar sign (`$$`) is
literal. In `"$item.price"` only `item` is code. Use `"${item.price}"` for
an expression. Comments, character literals, raw strings, byte strings and
C strings stay out of navigation. Each interpolation has its own delimiter
stack. The scanner drops partial references in an unterminated string.
Heme applies incremental edits in order. The service rebuilds the affected
index from the committed snapshot and drops it on close or loss of
synchronization.

For a declaration such as `pub fn std.os.ExitCleanup.clear()`, Outline shows
`std.os.ExitCleanup.clear`, while F12 selects just `clear`. A call can use
the full path or `ExitCleanup.clear()` in the `std.os` namespace. Bare names
inside a qualified declaration can refer to siblings in that namespace.
Spaces and comments around dots are ignored. Completion also works after
spaces or tabs following a dot. Unnecessary identifier escapes such as
`r#foo` match `foo` without changing the spelling in Outline or the hover
signature. Escaped reserved words stay separate from language keywords.
The scanner treats leading lowercase path components as namespaces and
an uppercase component as the start of a receiver name. Lowercase
companion types and uppercase namespace components can therefore give
incorrect results.

Generic parameters on top-level functions, methods, structs, enums and
traits hide matching bare names within that declaration. An explicit
namespace path still finds the top-level declaration.
Blood 0.0.26 rejects generic type aliases, services and layers. While
editing those headers, a balanced `<T>` also suppresses accidental links
to an outer `T` until the declaration ends.

Private companion methods, constants, layers and bundles are visible
only in their declaring file. Qualified attributes and contextual words
such as `in` in a loop or `is` in a pattern test are excluded from value
references. The same words can still be used as ordinary names.

Each document has its own table of local bindings. It covers function
and layer parameters, ordinary `let` statements, tuples, record patterns,
variant payloads, simple closures, `for` and `loop` variables, match arms
and guards, and `if` or `while` tests using `is`. For example, the
right-hand `price` in `let price = price + 1` refers to the outer binding.
The new binding applies after the initializer and any `else` block. An
inner declaration hides a matching outer name until its scope ends.
In `if x is .Some(n) && (n == 2 || n == 3)`, both comparisons and the
true branch use the same `n`. A name introduced inside one alternative
of `||` stays within that alternative.
Suggestions stay quiet at recognized binding sites, including partially
typed patterns and the [retired `let mut` syntax](https://github.com/anomalyco/blood/blob/v0.0.26/compiler/syntax/parse/control.blood).

Binding recognition is conservative. Duplicate names in one pattern and
alternatives separated by `|` do not provide a unique target. Complex
conditions, unusual line continuations, unbalanced input and long
headers may give incomplete or incorrect results. Pattern and type
lookahead is limited to 256 tokens and initializer scans to 1,024 steps.
A matched group takes one step in an initializer.

The server recognizes [layer and bundle declarations](https://github.com/anomalyco/blood/blob/v0.0.26/compiler/syntax/parse/item.blood),
including the legacy `layer Name = { ... }` spelling for bundles. Layer
members and service operations do not have separate Outline entries.

Calls can use `(`, `<` or a [trailing closure](https://github.com/anomalyco/blood/blob/v0.0.26/compiler/syntax/parse/closure.blood)
such as `each { x => x + 1 }`. The closure's opening brace must be on the
same line as the name. The server looks for an explicit `=>`, recognizes
simple named type annotations, and checks up to 64 tokens in the header
and preceding context. Complicated signatures or ambiguous control flow
can be missed.

The server also recognizes simple function values such as `.Some(hover)`
and `let callback = hover` inside indexed function bodies. This is a
lexical approximation. More complex expressions can be missed. The
server doesn't infer receivers for
`some_variable.f()`, navigate to generic parameters,
expand macros, or distinguish two packages using the same namespace.
Shadowing can cause incorrect matches. Multiple visible
declarations with the same name are omitted from navigation and suggestions.
Use `blood check` separately for full syntax and type checking.

The service reports up to 64 diagnostics per snapshot. If the scanner
would exceed 262,144 tokens or 64 levels of expression interpolation,
the server discards that index and reports an informational diagnostic.
It offers up to 128 completions.
Outline and references reject results over 4,096 entries.

## Verify

```sh
scripts/fetch.sh
blood check --frozen
blood test --frozen --engine native
blood test --frozen --engine vm
blood test --frozen --engine vm --tag property --fuzz 256
blood lint --frozen
blood bench --frozen --samples=5 --warmup-ms=20 --min-ms=50
scripts/package.sh
scripts/test-vscode.sh
```

The native benchmarks time in-process requests after opening a document.
They alternate an edit and its undo in a chain of 128, 2,048 or 8,192
same-name bindings, and measure F12 on the final use in the largest case.

The Linux integration test needs `timeout` and either an X display
or `xvfb-run`. Set `VSCODE_BIN` to the Electron executable or its `bin/code`
launcher if `code` is outside PATH. To check packaging too, run
`scripts/test-package.sh` in place of `scripts/package.sh`. It builds with
a temporary draft in the extension directory and uses `unzip` to verify
the exact set of first-party files in the archive.

The editor test installs the VSIX with the CLI in fresh Restricted Mode
profiles. It checks the first definition request from the CLI, after
opening a draft or example, and when switching workspace folders. It
checks that hidden, linked or unrelated tabs stay unloaded. Other scenarios
cover navigation between edited unsaved tabs,
opting into and out of Heme Blood, English and Japanese status strings,
all providers and unchanged workspace files.
The final profile checks startup failure with the bundled server removed
from that isolated installation. The package script uses `npm ci` with the
checked-in client lockfile.

## Using Heme

The shared document removal callback lets this client discard stale
indexes on close and on failed edits. Outline and references use
`Document.positions()` to convert ordered byte spans without rescanning
long Unicode lines for every token. In-process tests use `Server.handle`
directly and require only the public Heme package.

The VS Code client includes the
[Blood 0.0.26 TextMate grammar](https://github.com/anomalyco/blood/tree/v0.0.26/editors/textmate)
under its [MIT license](editors/vscode/syntaxes/LICENSE). Its scope name is
`source.heme-blood` to isolate the language mode.

## License

You may use the original code under either the [MIT License](LICENSE-MIT) or the [Apache License, Version 2.0](LICENSE-APACHE), at your option. The SPDX expression is `MIT OR Apache-2.0`. Third-party components retain their own licenses. See [third-party notices](THIRD-PARTY-NOTICES.md).
