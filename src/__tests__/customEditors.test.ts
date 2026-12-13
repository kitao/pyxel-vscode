import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type * as vscode from "vscode";
import type { PyxelWebviewManager } from "../pyxelWebview";

const vscodeState = vi.hoisted(() => ({
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
}));

vi.mock("vscode", () => ({
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  commands: { executeCommand: vi.fn() },
  window: {
    showErrorMessage: vscodeState.showErrorMessage,
    showInformationMessage: vscodeState.showInformationMessage,
    showWarningMessage: vscodeState.showWarningMessage,
  },
  workspace: { asRelativePath: (fsPath: string) => fsPath },
}));

vi.mock("../fileOutput", async (importOriginal) => {
  const original = await importOriginal<typeof import("../fileOutput")>();
  return { ...original, writeResource: vi.fn(original.writeResource) };
});

import { PyxelFileProvider } from "../customEditors";
import { writeResource } from "../fileOutput";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pyxel-editor-test-"));
  vscodeState.showErrorMessage.mockReset();
  vscodeState.showInformationMessage.mockReset();
  vscodeState.showWarningMessage.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function createHarness(filePath: string, scheme = "file") {
  let readyHandler = () => {};
  let restartHandler: (dirty: boolean) => void = () => {};
  let disposeHandler = () => {};
  let savedHandler: (fileName: string, data: string) => void = () => {};
  const post = vi.fn();
  const resetErrorState = vi.fn();
  const webviews = {
    initialize: vi.fn((
      _panel: vscode.WebviewPanel,
      onReady: () => void,
      onSaved: (fileName: string, data: string) => void,
      resourceEditor?: { restart: (dirty: boolean) => void }
    ) => {
      readyHandler = onReady;
      savedHandler = onSaved;
      if (resourceEditor) restartHandler = resourceEditor.restart;
    }),
    post,
    resetErrorState,
  } as unknown as PyxelWebviewManager;
  const onResourceSaved = vi.fn();
  const provider = new PyxelFileProvider(webviews, onResourceSaved);
  const panel = {
    onDidDispose: (handler: () => void) => { disposeHandler = handler; },
    webview: {},
  } as unknown as vscode.WebviewPanel;

  provider.resolveCustomEditor(
    { uri: { scheme, fsPath: filePath } } as unknown as vscode.CustomDocument,
    panel,
    {} as vscode.CancellationToken
  );

  return {
    onResourceSaved,
    panel,
    post,
    provider,
    ready: () => readyHandler(),
    restart: (dirty = false) => restartHandler(dirty),
    dispose: () => disposeHandler(),
    resetErrorState,
    save: (fileName: string, data: string) => savedHandler(fileName, data),
  };
}

const base64 = (text: string) => Buffer.from(text).toString("base64");

describe("Pyxel Editor (.pyxres)", () => {
  it.each(["art.pyxres", "game.pyxapp"])("leaves the working file alone for a Git revision of %s", (name) => {
    const filePath = path.join(tmpDir, name);
    fs.writeFileSync(filePath, "working copy");
    const harness = createHarness(filePath, "git");

    expect(harness.panel.webview.html).toContain("Open the working copy");
    harness.ready();
    harness.save(name, base64("changed"));
    harness.save("capture.png", base64("capture"));
    expect(harness.post).not.toHaveBeenCalled();
    expect(fs.readFileSync(filePath, "utf8")).toBe("working copy");
    expect(fs.readdirSync(tmpDir)).toEqual([name]);
  });

  it("sends the resource and the palette beside it", () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "resource");
    fs.writeFileSync(path.join(tmpDir, "game.pyxpal"), "palette");
    const harness = createHarness(filePath);

    harness.ready();

    expect(harness.resetErrorState).toHaveBeenCalledOnce();
    expect(harness.post).toHaveBeenCalledWith(harness.panel.webview, {
      command: "edit",
      fileName: "game.pyxres",
      fileData: base64("resource"),
      palData: base64("palette"),
    });
  });

  it("edits an uppercase resource extension with its palette", () => {
    const filePath = path.join(tmpDir, "game.PYXRES");
    fs.writeFileSync(filePath, "resource");
    fs.writeFileSync(path.join(tmpDir, "game.pyxpal"), "palette");
    const harness = createHarness(filePath);

    harness.ready();

    expect(harness.post).toHaveBeenCalledWith(harness.panel.webview, {
      command: "edit",
      fileName: "game.PYXRES",
      fileData: base64("resource"),
      palData: base64("palette"),
    });
  });

  it("sends a null palette when none exists, and null data for a new file", () => {
    const filePath = path.join(tmpDir, "new.pyxres");
    const harness = createHarness(filePath);

    harness.ready();

    expect(harness.post).toHaveBeenCalledWith(harness.panel.webview, {
      command: "edit",
      fileName: "new.pyxres",
      fileData: null,
      palData: null,
    });
  });

  it("writes a saved resource back and notifies the run panel", () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "old");
    const harness = createHarness(filePath);

    harness.ready();
    harness.save("game.pyxres", base64("new"));

    expect(fs.readFileSync(filePath, "utf8")).toBe("new");
    expect(harness.onResourceSaved).toHaveBeenCalledWith(filePath);
  });

  it("requires confirmation for external edits and preserves them when cancelled", async () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "original");
    const harness = createHarness(filePath);
    harness.ready();
    fs.writeFileSync(filePath, "external");
    harness.save("game.pyxres", base64("mine"));
    await Promise.resolve();
    expect(vscodeState.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining("changed on disk"), { modal: true }, "Overwrite"
    );
    expect(fs.readFileSync(filePath, "utf8")).toBe("external");
    expect(harness.onResourceSaved).not.toHaveBeenCalled();
    harness.ready();
    expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview,
      expect.objectContaining({ command: "edit", fileData: base64("external") }));
  });

  it("allows a confirmed overwrite and refreshes the baseline for later saves", async () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "original");
    const harness = createHarness(filePath);
    harness.ready();
    fs.writeFileSync(filePath, "external");
    vscodeState.showWarningMessage.mockResolvedValue("Overwrite");
    harness.save("game.pyxres", base64("mine"));
    await vi.waitFor(() => expect(fs.readFileSync(filePath, "utf8")).toBe("mine"));
    harness.save("game.pyxres", base64("later"));
    expect(fs.readFileSync(filePath, "utf8")).toBe("later");
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
  });

  it("saves the latest request under one overwrite confirmation", async () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "original");
    const harness = createHarness(filePath);
    harness.ready();
    fs.writeFileSync(filePath, "external");
    let confirm = (_choice: string) => {};
    vscodeState.showWarningMessage.mockImplementation(() => new Promise<string>((resolve) => { confirm = resolve; }));
    harness.save("game.pyxres", base64("first"));
    harness.save("game.pyxres", base64("second"));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
    confirm("Overwrite");
    await vi.waitFor(() => expect(fs.readFileSync(filePath, "utf8")).toBe("second"));
    expect(harness.onResourceSaved).toHaveBeenCalledOnce();
  });

  it("stops if the file changes again while overwrite confirmation is open", async () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "original");
    const harness = createHarness(filePath);
    harness.ready();
    fs.writeFileSync(filePath, "external");
    let confirm = (_choice: string) => {};
    vscodeState.showWarningMessage.mockImplementation(() => new Promise<string>((resolve) => { confirm = resolve; }));
    harness.save("game.pyxres", base64("mine"));
    fs.writeFileSync(filePath, "newer external");
    confirm("Overwrite");
    await vi.waitFor(() => expect(vscodeState.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining("changed again")
    ));
    expect(fs.readFileSync(filePath, "utf8")).toBe("newer external");
    expect(harness.onResourceSaved).not.toHaveBeenCalled();
  });

  it("requires confirmation if a new resource path was created externally", async () => {
    const filePath = path.join(tmpDir, "new.pyxres");
    const harness = createHarness(filePath);
    harness.ready();
    fs.writeFileSync(filePath, "external");
    harness.save("new.pyxres", base64("mine"));
    await Promise.resolve();
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
    expect(fs.readFileSync(filePath, "utf8")).toBe("external");
  });

  it("creates a new resource and keeps the last successful baseline after write failure", () => {
    const filePath = path.join(tmpDir, "new.pyxres");
    const harness = createHarness(filePath);
    harness.ready();
    harness.save("new.pyxres", base64("first"));
    expect(fs.readFileSync(filePath, "utf8")).toBe("first");
    vi.mocked(writeResource).mockReturnValueOnce(false);
    harness.save("new.pyxres", base64("failed"));
    harness.ready();
    expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview,
      expect.objectContaining({ command: "edit", fileData: base64("first") }));
    harness.save("new.pyxres", base64("retry"));
    expect(fs.readFileSync(filePath, "utf8")).toBe("retry");
    expect(vscodeState.showWarningMessage).not.toHaveBeenCalled();
    expect(harness.onResourceSaved).toHaveBeenCalledTimes(2);
  });

  it("refuses saving before a resource was successfully loaded", () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "original");
    const harness = createHarness(filePath);
    harness.save("game.pyxres", base64("replacement"));
    expect(fs.readFileSync(filePath, "utf8")).toBe("original");
    expect(vscodeState.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("has not loaded"));
  });

  it.each([
    { choice: "Overwrite", expected: "second" },
    { choice: undefined, expected: "external" },
  ])("waits for the overwrite decision before restarting ($expected)", async ({ choice, expected }) => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, "initial");
    const harness = createHarness(file);
    harness.ready();
    fs.writeFileSync(file, "external");
    let decide = (_choice: string | undefined) => {};
    vscodeState.showWarningMessage.mockImplementation(() => new Promise((resolve) => { decide = resolve; }));
    harness.save(name, base64("first"));
    harness.save(name, base64("second"));
    harness.restart();
    expect(harness.post).toHaveBeenCalledTimes(1);
    decide(choice);
    const response = choice
      ? { command: "edit", fileName: name, fileData: base64(expected), palData: null }
      : { command: "restartCancelled" };
    await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview, response));
    expect(fs.readFileSync(file, "utf8")).toBe(expected);
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
    if (!choice) {
      vscodeState.showWarningMessage.mockResolvedValueOnce("Discard and Reload");
      harness.restart();
      await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview,
        expect.objectContaining({ command: "edit", fileData: base64("external") })));
    }
  });

  it.each([false, true])("protects unsaved edits on reload (previous save: %s)", async (previousSave) => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    const harness = createHarness(file);
    harness.ready();
    if (previousSave) harness.save(name, base64("saved"));
    harness.restart(true);
    await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(
      harness.panel.webview, { command: "restartCancelled" }
    ));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
    expect(fs.existsSync(file)).toBe(previousSave);
    vscodeState.showWarningMessage.mockResolvedValueOnce("Discard and Reload");
    harness.restart(true);
    await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(
      harness.panel.webview,
      { command: "edit", fileName: name, fileData: previousSave ? base64("saved") : null, palData: null }
    ));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledTimes(2);
    harness.restart();
    expect(harness.post).toHaveBeenCalledTimes(4);
    expect(vscodeState.showWarningMessage).toHaveBeenCalledTimes(2);
  });

  it("protects changes made after a save that is still awaiting overwrite approval", async () => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    const harness = createHarness(file);
    harness.ready();
    fs.writeFileSync(file, "external");
    vscodeState.showWarningMessage.mockResolvedValueOnce("Overwrite");
    harness.save(name, base64("saved"));
    harness.restart(true);
    await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(
      harness.panel.webview, { command: "restartCancelled" }
    ));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledTimes(2);
    expect(fs.readFileSync(file, "utf8")).toBe("saved");
  });

  it("ignores a stale discard decision after the editor reopens", async () => {
    const harness = createHarness(path.join(tmpDir, "art.pyxres"));
    harness.ready();
    vscodeState.showWarningMessage.mockResolvedValueOnce("Discard and Reload");
    harness.restart(true);
    harness.ready();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.post).toHaveBeenCalledTimes(2);
  });

  it("abandons a pending restart and confirmation when the panel closes", async () => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, "initial");
    const harness = createHarness(file);
    harness.ready();
    fs.writeFileSync(file, "external");
    let decide = () => {};
    vscodeState.showWarningMessage.mockImplementation(() => new Promise((resolve) => { decide = () => resolve("Overwrite"); }));
    harness.save(name, base64("mine"));
    harness.restart();
    harness.dispose();
    decide();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.post).toHaveBeenCalledOnce();
    expect(fs.readFileSync(file, "utf8")).toBe("external");
  });

  it.each([undefined, "Discard and Reload"])("requires a decision before losing a failed save (%s)", async (choice) => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, "original");
    const harness = createHarness(file);
    harness.ready();
    vi.mocked(writeResource).mockReturnValueOnce(false);
    harness.save(name, base64("mine"));
    // Save and restart arrive in separate extension-host turns.
    await new Promise((resolve) => setTimeout(resolve, 0));
    vscodeState.showWarningMessage.mockResolvedValueOnce(choice);
    harness.restart();
    await vi.waitFor(() => expect(harness.post).toHaveBeenCalledTimes(2));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledWith(
      "Discard unsaved changes to art.pyxres?", { modal: true }, "Discard and Reload"
    );
    expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview,
      choice ? expect.objectContaining({ command: "edit", fileData: base64("original") }) : { command: "restartCancelled" });
    expect(fs.readFileSync(file, "utf8")).toBe("original");
    harness.save(name, base64("new save"));
    expect(fs.readFileSync(file, "utf8")).toBe("new save");
    harness.restart();
    await vi.waitFor(() => expect(harness.post).toHaveBeenCalledTimes(3));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
  });

  it("keeps the editor and its previous baseline when reloading the palette fails", async () => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, "initial");
    const harness = createHarness(file);
    harness.ready();
    fs.writeFileSync(file, "external");
    const palette = path.join(tmpDir, "art.pyxpal");
    fs.mkdirSync(palette);
    harness.restart();
    expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview, { command: "restartCancelled" });
    fs.rmdirSync(palette);
    harness.save(name, base64("mine"));
    expect(vscodeState.showWarningMessage).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(fs.readFileSync(file, "utf8")).toBe("external");
  });

  it("blocks saves after a failed first load and allows a retry from its notification", async () => {
    const name = "art.pyxres";
    const file = path.join(tmpDir, name);
    fs.mkdirSync(file);
    const harness = createHarness(file);
    let retry = () => {};
    vscodeState.showErrorMessage.mockImplementationOnce(() => new Promise((resolve) => { retry = () => resolve("Retry"); }));
    harness.ready();
    fs.rmdirSync(file);
    fs.writeFileSync(file, "original");
    harness.save(name, base64("wrong"));
    expect(fs.readFileSync(file, "utf8")).toBe("original");
    retry();
    await vi.waitFor(() => expect(harness.post).toHaveBeenLastCalledWith(harness.panel.webview,
      expect.objectContaining({ command: "edit", fileData: base64("original") })));
    harness.save(name, base64("mine"));
    expect(fs.readFileSync(file, "utf8")).toBe("mine");
  });

  it("saves any other file from the editor as a capture instead", () => {
    const filePath = path.join(tmpDir, "game.pyxres");
    fs.writeFileSync(filePath, "resource");
    const harness = createHarness(filePath);

    harness.save("screenshot.png", base64("image"));

    expect(fs.readFileSync(path.join(tmpDir, "screenshot.png"), "utf8"))
      .toBe("image");
    expect(fs.readFileSync(filePath, "utf8")).toBe("resource");
    expect(harness.onResourceSaved).not.toHaveBeenCalled();
  });
});

describe("Pyxel Player (.pyxapp)", () => {
  it("sends the app to the player", () => {
    const filePath = path.join(tmpDir, "game.pyxapp");
    fs.writeFileSync(filePath, "app");
    const harness = createHarness(filePath);

    harness.ready();

    expect(harness.post).toHaveBeenCalledWith(harness.panel.webview, {
      command: "play",
      fileName: "game.pyxapp",
      fileData: base64("app"),
    });
  });

  it("reports a read failure instead of posting to the Webview", () => {
    const harness = createHarness(path.join(tmpDir, "missing.pyxapp"));

    harness.ready();

    expect(harness.post).not.toHaveBeenCalled();
    expect(vscodeState.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining("Failed to read missing.pyxapp:"), "Retry"
    );
  });

  it("does not overwrite the app with a capture save request", () => {
    const filePath = path.join(tmpDir, "game.pyxapp");
    fs.writeFileSync(filePath, "app");
    const harness = createHarness(filePath);

    harness.save("game.pyxapp", base64("overwritten"));

    expect(fs.readFileSync(filePath, "utf8")).toBe("app");
    expect(harness.onResourceSaved).not.toHaveBeenCalled();
  });
});

describe("openCustomDocument", () => {
  it("returns a disposable document for the opened uri", () => {
    const harness = createHarness(path.join(tmpDir, "game.pyxres"));
    const uri = { fsPath: "/project/game.pyxres" } as vscode.Uri;

    const document = harness.provider.openCustomDocument(
      uri,
      {} as vscode.CustomDocumentOpenContext,
      {} as vscode.CancellationToken
    );

    expect(document.uri).toBe(uri);
    expect(() => document.dispose()).not.toThrow();
  });
});
