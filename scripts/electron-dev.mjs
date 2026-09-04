import { spawn } from "node:child_process";
import electronPath from "electron";
import { createServer } from "vite";
import { prepareDevRuntime } from "./dev-runtime.mjs";

const runtime = await prepareDevRuntime();
const vite = await createServer({ server: { host: "127.0.0.1" } });

try {
  await vite.listen();
  const electron = spawn(electronPath, [runtime], {
    stdio: "inherit",
    shell: false,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: "http://127.0.0.1:5173"
    }
  });

  electron.on("exit", (code) => {
    void vite.close().then(() => process.exit(code ?? 0));
  });
} catch (error) {
  console.error(error);
  await vite.close();
  process.exit(1);
}
