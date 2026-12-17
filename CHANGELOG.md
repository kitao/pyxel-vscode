## 1.1.4

- Update the bundled Pyxel Web runtime and official examples to 3.0.8.

## 1.1.3

- Open and run Hello Pyxel directly from the notification after copying examples.
- Show the relevant Python error in the game and keep the complete traceback in Output.
- Protect unsaved resource edits when reloading, including during a save conflict.
- Prevent Git revisions from running or saving over the working file.
- Keep the Python import path from growing on every reload.

## 1.1.2

- Update the bundled Pyxel Web runtime and official examples to 3.0.6

## 1.1.1

- Update the bundled Pyxel Web runtime and official examples to 3.0.4

## 1.1.0

- Bundle Pyxel 3.0.3, Pyodide, and the official examples for offline use

## 1.0.4

- Update the pinned Pyxel Web runtime and official examples to Pyxel 3.0.1

## 1.0.3

- Load the pinned Pyxel 2.9.9 Web runtime from kitao.dev
- Update API Reference and Editor Manual links to kitao.dev

## 1.0.2

- Ask before overwriting resource changes made outside the editor
- Keep existing captures and save delayed captures beside their original game
- Confirm example folder replacement after downloading and omit the native-only flip animation
- Show runtime startup failures with a Retry button and include Python output in the Pyxel output channel
- Fix errors when closing panels and saving resource names containing a backslash on macOS or Linux

## 1.0.1

- Remove the MCP server, the bundled skill, and pyxel.mcp.enabled
- Remove the Get Started walkthrough
- Support VS Code 1.85 and newer again
- Stop publishing to the Marketplace and Open VSX from CI
- Run the correct game and project files when switching scripts quickly
- Reload only after all project files have been saved successfully
- Preserve existing resource files when saving fails
- Open resource files with uppercase extensions in the Pyxel Editor
- Show errors from each game or resource panel independently
- Send keyboard shortcuts only to the active Pyxel panel
- Keep the game panel open when opening code after running from the explorer
- Show a clear error when the selected script cannot be loaded

## 1.0.0

- Offer pyxel-mcp 1.3.0 to VS Code agent mode through uvx when uv is installed
- Bundle the pyxel Agent Skill 1.4.0 so agents know how to build games
- Add a Get Started walkthrough
- Add the pyxel.mcp.enabled setting
- Publish to the Marketplace and Open VSX from CI when publish tokens are set
- Require VS Code 1.109 or newer
- Add Dependabot, issue and pull request templates, and a security policy
- Add an integration smoke test that runs the extension in VS Code

## 0.9.0

- Make project file collection deterministic across file systems
- Report project entries that cannot be collected
- Reload only files that can affect the bundled Pyxel project
- Preserve existing examples when replacement fails or copying is cancelled
- Reject invalid, truncated, and empty example metadata responses
- Reject invalid HTTP responses and redirect locations
- Stop a run when unsaved project files cannot be saved
- Serialize Webview resets so rapid reloads cannot overlap
- Validate Webview save data before writing it to disk
- Add the `.pyxres` extension when needed and open new resources in Pyxel Editor
- Update the Pyxel Web runtime and bundled examples to Pyxel 2.9.9
- Separate HTTP, Webview, run-panel, editor, and file-output responsibilities

## 0.8.0

- Simplify the file-saved notification message
- Validate file names received from the webview before saving
- Confirm before replacing an existing pyxel_examples folder
- Download examples to a temp folder and swap in atomically
- Add timeout and cancel support to example downloads
- Debounce auto-reload so Save All reloads the game once
- Add pyxel.autoReload setting to toggle reload on save
- Save unsaved project files before running a script
- Reload the running game when a resource is saved in the editor
- Report files skipped by size or depth limits in the output channel
- Show a clear message when the Pyxel runtime fails to load
- Remove files deleted from the project from the runtime on reload
- Show the script name in the run panel title
- Forward Cmd+Shift+Z as redo to the Pyxel Editor
- Show the output panel once per run instead of on every error
- Type the webview message protocol with runtime validation
- Declare Restricted Mode and virtual workspace support levels
- Add marketplace metadata and sponsor link
- Add GitHub Actions CI and tag-driven release workflow
- Add ESLint and type checking for tests
- Exclude source maps and dev config from the packaged VSIX
- Expand README and add contributing guide
- Skip example tree entries containing unsafe path segments
- Run lint and tests before creating a GitHub release

## 0.7.0

- Pin the Pyxel Web runtime to Pyxel 2.9.6 instead of tracking the main branch
- Route Pyxel Editor saves through VS Code instead of browser downloads
- Save Pyxel captures next to the game and show the saved path
- Recover cleanly from Pyxel Web launch failures without leaving the panel stuck
- Split Webview HTML and Copy Examples logic into focused modules
- Harden Copy Examples redirect handling and GitHub tree parsing
- Compile fresh dist files before packaging the VSIX
- Clear run-panel state on disposal and tighten command/message typing

## 0.6.7

- Extract pure logic into utils.ts and add unit tests with vitest
- Add redirect limit to httpsGet
- Limit auto-reload to project directory files
- Add error handling to play mode file loading

## 0.6.6

- Use cryptographic nonce for webview security
- Escape filenames in embedded Python to prevent injection
- Add HTTP error handling for Copy Examples command
- Deduplicate iframe panel creation code

## 0.6.5

- Use latest Pyxel WASM runtime from main branch

## 0.6.4

- Update Pyxel WASM runtime to v2.8.6

## 0.6.3

- Update Pyxel WASM runtime to v2.8.5

## 0.6.2

- Update Pyxel WASM runtime to v2.8.4
- Update API Reference and Editor Manual URLs

## 0.6.1

- Update Pyxel WASM runtime to v2.8.3
- Add Editor Manual command to open Pyxel Editor docs

## 0.6.0

- Add API Reference command to open Pyxel API docs
- Show Pyxel app title in the panel tab
- Open New Resource in the active tab group
- Add Pyxel: Run to explorer context menu for .py files
- Fix run panel splitting again when re-running

## 0.5.1

- Pin Pyxel WASM runtime to v2.8.2

## 0.5.0

- Open .pyxres/.pyxapp files in-place instead of splitting the view

## 0.4.1

- Add error output to Pyxel output channel

## 0.4.0

- Forward Pyxel Editor clipboard, undo, and redo shortcuts

## 0.3.0

- Update README
- Remove custom toolbar icon in favor of standard run button
- Add auto-dismiss for click-to-play overlay
- Add Pyxel: Run to editor run button dropdown

## 0.2.3

- Fix .pyxpal file not loaded in resource editor

## 0.2.2

- Reuse Pyxel panel for faster reloads
- Fix double launch and resolution issues on mode switching

## 0.2.1

- Optimize example downloads to run in parallel
- Fix Copy Examples to create pyxel_examples subdirectory

## 0.2.0

- Update README
- Add Copy Examples command

## 0.1.0

- Initial release
