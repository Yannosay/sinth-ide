Sinth IDE 0.3.0 opens `.sinth` files reliably and drops parts that were in the way.

**Fixed**

- Opening a second `.sinth` file works. Before, only the first one opened, and later ones did nothing until a restart.
- Double-clicking a `.sinth` file in the file manager opens it in Sinth IDE. If the app is already running, the file opens as a tab in that window. Dropping files on the window works too.
- The editor no longer freezes on style and script blocks written without a space before the brace, and the same file no longer opens twice under two spellings of its path.
- Renaming or deleting a file keeps its tab in step, and failed actions show a message instead of failing silently.

**Simpler**

- The Compilers panel is now one section in Settings, and there are two themes, dark and light, instead of four. Unused screens and dependencies are gone.
- A terminal starts when you open it, not with the app.

**Sinth 5.7**

- Completions for `sinth:data`, `Checkbox`, `RadioGroup` and the new SVG elements.

Requires Node.js 18 or newer for the Sinth compiler.
