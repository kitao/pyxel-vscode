// The script that runs inside the Pyxel Webview. It is compiled on its own
// against the DOM and imports nothing, so the emitted file is a standalone
// module. webview.test.ts asserts that the protocol below still matches the
// host side in src/messages.ts.
export type HostMessage =
  | { command: "run"; sessionId: number; scriptName: string; files: Record<string, string> }
  | {
    command: "edit";
    fileName: string;
    fileData: string | null;
    palData: string | null;
  }
  | { command: "play"; fileName: string; fileData: string }
  | { command: "restartCancelled" }
  | { command: "key"; code: string; key: string; shift: boolean };

export type WebviewMessage =
  | { command: "ready" }
  | { command: "restartEditor"; dirty: boolean }
  | { command: "title"; title: string }
  | { command: "error"; message: string }
  | { command: "log"; message: string }
  | { command: "saved"; fileName: string; data: string; sessionId?: number };

// Provided by VS Code and by the Pyxel Web runtime bundled with the extension.
declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): void;
};
declare function launchPyxel(
  params: { command: string; script: string }
): Promise<void>;

interface PyodideFileSystem {
  readFile(path: string): Uint8Array;
}

interface PyxelContext {
  params: { script: string };
  pyodide?: { FS?: PyodideFileSystem; runPython(code: string): unknown };
}

declare global {
  interface Window {
    resetPyxel: () => Promise<void>;
    pyxelContext?: PyxelContext;
    _pendingFiles?: Record<string, string>;
    _pendingScriptName?: string;
    _pendingFileName?: string;
    _pendingFileData?: string | null;
    _pendingPalData?: string | null;
    _savePyxelFile?: (filename: string) => void;
  }
}

// File names reach Python as data (js.window globals) instead of being
// interpolated into the source, so any file name is injection-safe.
// resetPyxel clears the working directory before this script runs again.
export const RUN_SCRIPT = `
import base64
import js
import os
import pyxel.cli
import sys

files = js.window._pendingFiles.to_py()
for name, b64 in files.items():
    if '/' in name:
        os.makedirs(os.path.dirname(name), exist_ok=True)
    with open(name, 'wb') as f:
        f.write(base64.b64decode(b64))
# Pyodide survives reloads. The CLI prepends this directory on every run.
if os.getcwd() in sys.path:
    sys.path.remove(os.getcwd())
pyxel.cli.run_python_script(js.window._pendingScriptName)
`;

export const EDIT_SCRIPT = `
import base64
import js
import pyxel.cli

name = js.window._pendingFileName
file_data = js.window._pendingFileData
if isinstance(file_data, str):
    data = base64.b64decode(file_data)
    with open(name, 'wb') as f:
        f.write(data)
pal_data = js.window._pendingPalData
if pal_data:
    if name.lower().endswith('.pyxres'):
        pal_name = name[:-7] + '.pyxpal'
    else:
        pal_name = name + '.pyxpal'
    with open(pal_name, 'wb') as f:
        f.write(base64.b64decode(pal_data))

pyxel.cli.edit_pyxel_resource(name)
`;

export const PLAY_SCRIPT = `
import base64
import js
import pyxel.cli

name = js.window._pendingFileName
data = base64.b64decode(js.window._pendingFileData)
with open(name, 'wb') as f:
    f.write(data)
pyxel.cli.play_pyxel_app(name)
`;

export const RUNTIME_LOAD_ERROR =
  "The bundled Pyxel runtime could not load. Retry to reopen this panel.";

export const RUNTIME_START_TIMEOUT_MS = 60_000;

export const KEY_RELEASE_DELAY_MS = 80;

export function toErrorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message ? message : String(error);
}

// Keep Python's own source excerpt, caret and exception. Only shorten an
// error when we can identify a file from this run in the final traceback.
export function projectError(message: string, files: Record<string, string>): string | undefined {
  const header = "Traceback (most recent call last):\n";
  if (!message.startsWith(header)) return;
  const traceback = message.slice(message.lastIndexOf(header) + header.length);
  const lines = traceback.trimEnd().split("\n");
  let frame: string[] | undefined;
  let index = 0;
  for (; index < lines.length && lines[index].startsWith(" "); index++) {
    const line = lines[index].replace(/^  File "\/pyxel_working_directory\//, '  File "');
    const match = /^  File "(.+)", line [1-9]\d*(?:, in .+)?$/.exec(line);
    if (!match || !Object.prototype.hasOwnProperty.call(files, match[1])) continue;
    frame = [line.trimStart()];
    while (lines[index + 1]?.startsWith("    ")) frame.push(lines[++index]);
  }
  if (!frame || !lines[index]) return;
  return [...frame, ...lines.slice(index)].join("\n");
}

// String.fromCharCode takes the bytes as arguments, so they go in chunks.
export function encodeBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

// Compare two saves made by the same runtime. The original file may be an
// older format, use different compression, or not exist yet. This path lives
// only in Pyodide's temporary filesystem, outside the game's directory.
const SNAPSHOT_PATH = "/tmp/pyxel-editor-snapshot.pyxres";

function editorSnapshot(): string | undefined {
  const runtime = window.pyxelContext?.pyodide;
  if (!runtime?.FS) return;
  try {
    runtime.runPython(`import pyxel\npyxel.save("${SNAPSHOT_PATH}")`);
    return encodeBase64(runtime.FS.readFile(SNAPSHOT_PATH));
  } catch {
    // If comparison is unavailable, ask before discarding anything.
    return undefined;
  }
}

export interface KeyStep {
  type: "keydown" | "keyup";
  code: string;
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
}

// Pyxel reads Ctrl even on macOS, so a forwarded key always arrives as Ctrl
// with the modifier pressed around it and released afterwards.
export function keySteps(
  key: { code: string; key: string; shift: boolean }
): { press: KeyStep[]; release: KeyStep[] } {
  const press: KeyStep[] = [
    { type: "keydown", code: "ControlLeft", key: "Control", ctrlKey: true, shiftKey: false },
  ];
  if (key.shift) {
    press.push({ type: "keydown", code: "ShiftLeft", key: "Shift", ctrlKey: true, shiftKey: true });
  }
  press.push({ type: "keydown", code: key.code, key: key.key, ctrlKey: true, shiftKey: key.shift });

  const release: KeyStep[] = [
    { type: "keyup", code: key.code, key: key.key, ctrlKey: false, shiftKey: false },
  ];
  if (key.shift) {
    release.push({ type: "keyup", code: "ShiftLeft", key: "Shift", ctrlKey: false, shiftKey: false });
  }
  release.push({ type: "keyup", code: "ControlLeft", key: "Control", ctrlKey: false, shiftKey: false });

  return { press, release };
}

export interface RunnerHost {
  isRuntimeLoaded(): boolean;
  installSaveBridge(): void;
  launch(script: string): Promise<void>;
  reset(script: string): Promise<void>;
  reportFatal(message: string): void;
  reload(): void;
}

// Pyxel starts once; every later script resets the running instance. A script
// that arrives while either is in flight replaces the queued one, so rapid
// reloads never overlap and only the newest one runs.
export class PyxelRunner {
  private started = false;
  private busy = false;
  private needsReload = false;
  private queued: { script: string; prepare: () => void } | null = null;

  constructor(private readonly host: RunnerHost) {}

  async run(script: string, prepare: () => void = () => {}): Promise<void> {
    if (this.needsReload) {
      this.host.reload();
      return;
    }
    if (!this.host.isRuntimeLoaded()) {
      this.needsReload = true;
      this.host.reportFatal(RUNTIME_LOAD_ERROR);
      return;
    }
    if (this.busy) {
      this.queued = { script, prepare };
      return;
    }

    this.busy = true;
    const operation = this.started ? "reset" : "launch";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Publish the payload only when this request starts. A later message
      // must not change the globals while launch/reset is still using them.
      prepare();
      this.host.installSaveBridge();
      const failure = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(
          "The Pyxel runtime did not finish starting. Retry to reopen this panel."
        )), RUNTIME_START_TIMEOUT_MS);
      });
      await Promise.race([
        this.started ? this.host.reset(script) : this.host.launch(script),
        failure,
      ]);
      this.started = true;
    } catch (error: unknown) {
      // A rejected/timed-out launch may have allocated a partial runtime, or
      // may still complete later. Only a fresh page can safely retry it.
      this.needsReload = true;
      this.queued = null;
      this.host.reportFatal(`Failed to ${operation} Pyxel: ${toErrorMessage(error)}`);
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }

    // A failed launch leaves nothing to reset, so drop what was queued.
    const next = this.queued;
    this.queued = null;
    if (!this.needsReload && this.started && next !== null) await this.run(next.script, next.prepare);
  }
}

export function start(): void {
  const api = acquireVsCodeApi();
  const post = (message: WebviewMessage) => api.postMessage(message);
  const reportError = (message: string) => post({ command: "error", message });
  let restartingEditor = false;
  const restartDialog = document.querySelector<HTMLDialogElement>("#pyxel-restarting");
  restartDialog?.addEventListener("cancel", (event) => event.preventDefault());
  restartDialog?.addEventListener("keydown", (event) => event.stopPropagation());
  const finishRestart = () => {
    restartingEditor = false;
    restartDialog?.close();
  };

  const reportFatal = (message: string) => {
    finishRestart();
    const element = document.getElementById("pyxel-error");
    if (element) {
      element.textContent = message;
      element.style.display = "block";
      const retry = document.createElement("button");
      retry.textContent = "Retry";
      retry.addEventListener("click", () => window.location.reload());
      element.appendChild(retry);
    }
    reportError(message);
  };

  // Everything Pyxel logs, Python tracebacks included, reaches the host.
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    originalConsoleError.apply(console, args);
    const message = args.join(" ");
    const summary = window._pendingFiles && projectError(message, window._pendingFiles);
    if (!summary) return reportError(message);
    // The bundled runtime writes its overlay just after calling console.error.
    // Keep the complete traceback in Output without opening a second panel.
    queueMicrotask(() => {
      const overlay = document.getElementById("pyxel-error-overlay");
      if (overlay?.textContent !== message) return reportError(message);
      overlay.textContent = summary;
      overlay.scrollTop = 0;
      post({ command: "log", message });
    });
  };
  const originalConsoleLog = console.log;
  console.log = (...args: unknown[]) => {
    originalConsoleLog.apply(console, args);
    post({ command: "log", message: args.join(" ") });
  };

  let saveSessionId: number | undefined;
  let savedResource: string | undefined;

  // Pyxel saves through window._savePyxelFile; a getter keeps the runtime
  // from replacing the bridge with its own browser download.
  const installSaveBridge = () => {
    const sessionId = saveSessionId;
    const saveBridge = (filename: string) => {
      // Pyodide paths are POSIX even when VS Code is running on Windows.
      const fileName = filename.split("/").pop() || filename;
      if (restartingEditor) return;
      const editing = window.pyxelContext?.params?.script === EDIT_SCRIPT;
      if (editing && (filename === SNAPSHOT_PATH || window._savePyxelFile !== saveBridge)) return;
      try {
        const files = window.pyxelContext?.pyodide?.FS;
        if (!files) {
          throw new Error("Pyxel filesystem is not ready.");
        }
        const data = encodeBase64(files.readFile(filename));
        post({
          command: "saved",
          fileName,
          data,
          ...(sessionId === undefined ? {} : { sessionId }),
        });
        if (editing && fileName === window._pendingFileName) savedResource = data;
      } catch (error: unknown) {
        reportError(`Failed to save ${filename}: ${toErrorMessage(error)}`);
      }
    };
    Object.defineProperty(window, "_savePyxelFile", {
      configurable: true,
      get: () => saveBridge,
      set: () => {},
    });
  };

  // Freeze the old editor before asking for a new disk snapshot. Its saves
  // must never be compared against the new snapshot.
  const resetRuntime = window.resetPyxel;
  if (resetRuntime) {
    window.resetPyxel = async () => {
      if (window.pyxelContext?.params?.script === EDIT_SCRIPT) {
        if (!restartingEditor) {
          restartingEditor = true;
          restartDialog?.showModal();
          // Let the Python key handler return before calling into Pyodide.
          await Promise.resolve();
          const dirty = savedResource === undefined || savedResource !== editorSnapshot();
          post({ command: "restartEditor", dirty });
        }
      } else {
        await resetRuntime();
      }
    };
  }

  const runner = new PyxelRunner({
    isRuntimeLoaded: () => typeof launchPyxel !== "undefined",
    installSaveBridge,
    launch: async (script) => {
      await launchPyxel({ command: "run", script });
      if (script === EDIT_SCRIPT) savedResource = editorSnapshot();
    },
    reset: async (script) => {
      const context = window.pyxelContext;
      if (context) context.params.script = script;
      const applyingRestart = restartingEditor && script === EDIT_SCRIPT;
      await resetRuntime();
      if (script === EDIT_SCRIPT) savedResource = editorSnapshot();
      if (applyingRestart) finishRestart();
    },
    reportFatal,
    reload: () => window.location.reload(),
  });

  // Skip the runtime's click-to-play overlay.
  new MutationObserver(() => {
    if (document.getElementById("pyxel-prompt")) document.body.click();
  }).observe(document.body, { childList: true, subtree: true });

  const dispatch = (step: KeyStep) => {
    document.dispatchEvent(new KeyboardEvent(step.type, {
      bubbles: true,
      code: step.code,
      key: step.key,
      ctrlKey: step.ctrlKey,
      shiftKey: step.shiftKey,
    }));
  };

  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    const message = event.data as HostMessage | null;
    if (!message || typeof message !== "object") return;
    switch (message.command) {
      case "restartCancelled":
        finishRestart();
        break;
      case "run":
        void runner.run(RUN_SCRIPT, () => {
          saveSessionId = message.sessionId;
          window._pendingFiles = message.files;
          window._pendingScriptName = message.scriptName;
        });
        break;
      case "edit":
        void runner.run(EDIT_SCRIPT, () => {
          saveSessionId = undefined;
          window._pendingFileName = message.fileName;
          window._pendingFileData = message.fileData;
          window._pendingPalData = message.palData;
        });
        break;
      case "play":
        void runner.run(PLAY_SCRIPT, () => {
          saveSessionId = undefined;
          window._pendingFileName = message.fileName;
          window._pendingFileData = message.fileData;
        });
        break;
      case "key": {
        if (restartingEditor) break;
        const { press, release } = keySteps(message);
        press.forEach(dispatch);
        setTimeout(() => release.forEach(dispatch), KEY_RELEASE_DELAY_MS);
        break;
      }
    }
  });

  // Pyxel sets the document title; mirror it onto the panel tab.
  new MutationObserver(() => {
    if (document.title) post({ command: "title", title: document.title });
  }).observe(document.querySelector("title") ?? document.head, {
    characterData: true,
    childList: true,
    subtree: true,
  });

  post({ command: "ready" });
}

// Only the Webview provides the VS Code API, so importing this file elsewhere
// (a test, for instance) has no side effects.
if (typeof acquireVsCodeApi === "function") start();
