import { app, BrowserWindow, dialog, Menu } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OpenGearClient } from "./opengear/client.js";
import { AmpClient } from "./amp/ampClient.js";
import { AppController } from "./appController.js";
import { AppLogger } from "./logger.js";
import { MosService } from "./mos/mosService.js";
import { focusExistingWindow } from "./singleInstance.js";
import { AppStorage } from "./storage.js";
import { withShutdownNotice } from "./shutdownNotice.js";
import { TallyListener } from "./tally/tallyListener.js";
import { InterfacePreferences } from "./interfacePreferences.js";
import { installInterfacePreferenceIpc } from "./interfacePreferenceIpc.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let controller: AppController | null = null;
let closeConfirmationOpen = false;
let confirmedClose = false;
let loggerInstance: AppLogger | null = null;
let interfacePreferences: InterfacePreferences | null = null;

const hasSingleInstanceLock = app.requestSingleInstanceLock();

async function createWindow(): Promise<void> {
  const logger = new AppLogger();
  loggerInstance = logger;
  await logger.init();

  const storage = new AppStorage();
  if (!interfacePreferences) {
    interfacePreferences = new InterfacePreferences(app.getPath("userData"));
    await interfacePreferences.initialize();
    installInterfacePreferenceIpc(interfacePreferences);
  }
  const amp = new AmpClient(logger);
  const tally = new TallyListener();
  const mos = new MosService(storage.getSettings(), logger, {
    load: () => storage.getMosMediaState(),
    save: (state) => storage.saveMosMediaState(state)
  });
  controller = new AppController(storage, amp, logger, tally, mos, new OpenGearClient(logger));
  controller.installIpc();
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    title: "Tria Controller",
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: "#1a1a1a",
    icon: join(app.getAppPath(), "public/assets/app-icon.ico"),
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("close", (event) => {
    if (confirmedClose) {
      return;
    }
    event.preventDefault();
    if (closeConfirmationOpen || !mainWindow) {
      return;
    }

    closeConfirmationOpen = true;
    void dialog
      .showMessageBox(mainWindow, {
        type: "warning",
        buttons: ["Yes", "No"],
        defaultId: 1,
        cancelId: 1,
        title: "Exit?",
        message: "Exit?"
      })
      .then(async (result) => {
        if (result.response === 0 && mainWindow) {
          await withShutdownNotice(mainWindow, async () => {
            await controller?.shutdown();
            await interfacePreferences?.flush();
            await logger.flush();
          });
          confirmedClose = true;
          mainWindow?.close();
        }
      })
      .finally(() => {
        closeConfirmationOpen = false;
      });
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedUrl) => {
    void logger.write("ERROR", "Renderer failed to load", {
      errorCode,
      errorDescription,
      validatedUrl
    });
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    void logger.write("ERROR", "Renderer process gone", details);
  });

  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      void logger.write("WARN", "Renderer console message", {
        level,
        message,
        line,
        sourceId
      });
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    await mainWindow.loadURL(devServerUrl);
  } else {
    await mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    focusExistingWindow(mainWindow);
  });

  app.whenReady().then(async () => {
    await createWindow();

    app.on("activate", async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow();
      }
    });
  });

  app.on("window-all-closed", async () => {
    await controller?.shutdown();
    await interfacePreferences?.flush();
    await loggerInstance?.flush();
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
