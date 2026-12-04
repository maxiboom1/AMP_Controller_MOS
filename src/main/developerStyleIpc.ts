import { ipcMain } from "electron";
import type { DeveloperStyles } from "./developerStyles.js";

export function installDeveloperStyleIpc(styles: DeveloperStyles): void {
  ipcMain.handle("developerStyles:get", () => styles.state());
  ipcMain.handle("developerStyles:save", (_event, values: unknown) => styles.save(values));
}
