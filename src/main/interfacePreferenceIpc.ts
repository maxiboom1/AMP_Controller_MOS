import { ipcMain } from "electron";
import type { InterfacePreferences } from "./interfacePreferences.js";

export function installInterfacePreferenceIpc(styles: InterfacePreferences): void {
  ipcMain.handle("interfacePreferences:get", () => styles.state());
  ipcMain.handle("interfacePreferences:save", (_event, values: unknown) => styles.save(values));
  ipcMain.handle("interfacePreferences:reset", () => styles.reset());
}
