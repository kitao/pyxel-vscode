import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { saveCapture, writeResource } from "./fileOutput";
import { PyxelWebviewManager } from "./pyxelWebview";
import { toErrorMessage } from "./utils";

export class PyxelFileProvider implements vscode.CustomReadonlyEditorProvider {
  constructor(
    private readonly webviews: PyxelWebviewManager,
    private readonly onResourceSaved: (filePath: string) => void
  ) {}

  openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  resolveCustomEditor(
    document: vscode.CustomDocument,
    panel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): void {
    if (document.uri.scheme !== "file") {
      panel.webview.html = "<p>Open the working copy of this file in Explorer to use Pyxel.</p>";
      return;
    }
    const filePath = document.uri.fsPath;
    const fileName = path.basename(filePath);
    const isResource = path.extname(filePath).toLowerCase() === ".pyxres";
    const directory = path.dirname(filePath);
    let baseline: string | null | undefined;
    let conflict: { data: string } | undefined;
    // Keep the outcome until the next save, even if the error notification
    // has not reached the user by the time their restart request arrives.
    let lastSave: Promise<boolean> | undefined;
    let page = 0;
    const invalidatePage = () => {
      page++;
      conflict = undefined;
      lastSave = undefined;
      baseline = undefined;
    };
    panel.onDidDispose(invalidatePage);

    const saveResource = async (data: string): Promise<boolean> => {
      if (baseline === undefined) {
        vscode.window.showErrorMessage("The resource has not loaded. Reopen it before saving.");
        return false;
      }
      let pending: { data: string } | undefined;
      try {
        const current = readBase64(filePath);
        if (current !== baseline) {
          pending = { data };
          conflict = pending;
          const choice = await vscode.window.showWarningMessage(
            `${fileName} changed on disk. Overwrite it with the editor contents?`,
            { modal: true },
            "Overwrite"
          );
          if (conflict !== pending || choice !== "Overwrite") return false;
          data = pending.data;
          if (readBase64(filePath) !== current) {
            vscode.window.showErrorMessage("The resource changed again while confirming. Save again to review the latest conflict.");
            return false;
          }
        }
        if (!writeResource(filePath, data)) return false;
        baseline = data;
        this.onResourceSaved(filePath);
        return true;
      } catch (error: unknown) {
        vscode.window.showErrorMessage(
          `Failed to save ${fileName}: ${toErrorMessage(error)}`
        );
        return false;
      } finally {
        if (conflict === pending) conflict = undefined;
      }
    };

    const cancelRestart = () => this.webviews.post(panel.webview, { command: "restartCancelled" });
    const load = async (restart: boolean): Promise<void> => {
      const requestedPage = page;
      this.webviews.resetErrorState(panel.webview);
      try {
        if (isResource) {
          const fileData = readBase64(filePath);
          const palData = readBase64(filePath.replace(/\.pyxres$/i, ".pyxpal"));
          this.webviews.post(panel.webview, { command: "edit", fileName, fileData, palData });
          baseline = fileData;
          lastSave = undefined;
        } else {
          const fileData = fs.readFileSync(filePath).toString("base64");
          this.webviews.post(panel.webview, { command: "play", fileName, fileData });
        }
      } catch (error: unknown) {
        const message = `Failed to read ${fileName}: ${toErrorMessage(error)}`;
        if (restart) {
          cancelRestart();
          vscode.window.showErrorMessage(message);
        } else if (await vscode.window.showErrorMessage(message, "Retry") === "Retry" && page === requestedPage) {
          await load(false);
        }
      }
    };

    const restart = async (dirty: boolean): Promise<void> => {
      const requestedPage = page;
      const waitingForOverwrite = conflict !== undefined;
      const saved = !lastSave || await lastSave;
      if (page !== requestedPage) return;
      // Cancelling an overwrite also cancels a restart queued behind it.
      if (waitingForOverwrite && !saved) return cancelRestart();
      if (!saved || dirty) {
        const discard = "Discard and Reload";
        const choice = await vscode.window.showWarningMessage(
          `Discard unsaved changes to ${fileName}?`, { modal: true }, discard
        );
        if (page !== requestedPage) return;
        if (choice !== discard) return cancelRestart();
      }
      await load(true);
    };

    this.webviews.initialize(
      panel,
      () => {
        invalidatePage();
        void load(false);
      },
      (savedName, data) => {
        if (isResource && savedName === fileName) {
          if (conflict) {
            conflict.data = data;
            return;
          }
          lastSave = saveResource(data);
          return;
        }
        saveCapture(directory, savedName, data);
      },
      isResource ? { fileName, restart: (dirty) => { void restart(dirty); } } : undefined
    );
  }
}

function readBase64(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath).toString("base64");
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function createResource(): Promise<void> {
  const uri = await vscode.window.showSaveDialog({
    filters: { "Pyxel Resource": ["pyxres"] },
  });
  if (!uri) return;
  const resourceUri = path.extname(uri.path).toLowerCase() === ".pyxres"
    ? uri
    : uri.with({ path: `${uri.path}.pyxres` });
  await vscode.commands.executeCommand(
    "vscode.openWith",
    resourceUri,
    "pyxel.editor"
  );
}
