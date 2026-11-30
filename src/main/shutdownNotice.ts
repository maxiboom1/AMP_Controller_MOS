import { BrowserWindow } from "electron";

const noticeHtml = (disconnect: boolean): string => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${disconnect ? "Disconnecting MOS" : "Closing AMP Controller"}</title>
<style>
  body { margin: 0; padding: 28px; background: #1a1a1a; color: #eeeeee;
    font: 15px/1.5 "Segoe UI", sans-serif; }
  p { margin: 0; }
</style>
<body><p role="status">Updating Octopus Objects before ${disconnect ? "MOS disconnect" : "shutdown"}. Please wait</p></body>
</html>`;

export async function withShutdownNotice(parent: BrowserWindow, shutdown: () => Promise<void>, disconnect = false): Promise<void> {
  const notice = new BrowserWindow({
    parent,
    modal: true,
    width: disconnect ? 520 : 460,
    height: 160,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    title: disconnect ? "Disconnecting MOS" : "Closing AMP Controller",
    backgroundColor: "#1a1a1a",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  try {
    try {
      await notice.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(noticeHtml(disconnect))}`);
      notice.show();
    } catch {
      // A notification failure must not prevent the final MOS updates or exit.
    }
    await shutdown();
  } finally {
    if (!notice.isDestroyed()) {
      notice.destroy();
    }
  }
}
