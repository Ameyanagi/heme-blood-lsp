# Heme Blood

Run **Heme Blood: Open Example** (**Heme Blood: サンプルを開く**) from the
Command Palette. The extension opens two unsaved examples with the cursor
on `subtotal`. Press F12 to jump to the declaration in the other tab.
Rerun the command to return to the same examples with your edits intact.
Close one tab and rerun the command to restore that example.

Open a local `.blood` file or use **Change Language Mode** to choose
**Heme Blood** for an unsaved draft or any other local file. Plain text
stays quiet by default. If another extension opens your files in
**Blood**, choose **Heme Blood** to use these features. The two language
IDs stay separate.

Hover over a function call, use Find All References or Outline, or request
completion partway through a name. F12 also follows local variables,
parameters and simple patterns within their scope. Language Status shows
whether Heme Blood is starting, active or stopped. If it stops, select
**Heme Blood** in the **Output** panel. Keep related documents open for
cross-file navigation. Duplicate declarations can make a jump ambiguous.

When you focus a local Heme Blood file, F12 can reach restored background
tabs without switching to them first. Heme Blood considers up to eight
already-open `.blood` text tabs per editor group and workspace folder.
It waits up to 300 ms and skips hidden paths, symbolic links, linked
directories and files over 1 MiB. Select a skipped tab yourself to load
it. Heme Blood never searches the workspace for files.

If you use the same examples on disk, close the unsaved copies first.
Otherwise the duplicate declarations make navigation ambiguous.

This is a lexical tool. Diagnostics cover delimiters and unclosed literals.
Use the compiler to check types and the complete Blood grammar. Analysis
is local and limited to open Heme Blood documents. Restricted Mode uses
the same bundled native server. It never runs the Blood compiler or
workspace code. Virtual documents and workspaces are unsupported.

The grammar is from [Blood 0.0.26](https://github.com/anomalyco/blood/tree/v0.0.26/editors/textmate),
with a separate scope name. Its MIT license is included in syntaxes/LICENSE.
See the [project](https://github.com/Ameyanagi/heme-blood-lsp) for details.
