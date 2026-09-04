import ts from "typescript";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Transpile only the development main/preload runtime; never writes dist/release. */
export async function prepareDevRuntime() {
  const root = process.cwd();
  const target = resolve(".tools/dev-runtime");
  const compileDirectory = async (relative) => {
    const source = join(root, "src", relative);
    await mkdir(join(target, relative), { recursive: true });
    for (const entry of await readdir(source, { withFileTypes: true })) {
      const path = join(relative, entry.name);
      if (entry.isDirectory()) await compileDirectory(path);
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
        const result = ts.transpileModule(await readFile(join(source, entry.name), "utf8"), {
          fileName: path,
          compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, sourceMap: true }
        });
        await writeFile(join(target, path.replace(/\.ts$/, ".js")), result.outputText);
        if (result.sourceMapText) await writeFile(join(target, path.replace(/\.ts$/, ".js.map")), result.sourceMapText);
      }
    }
  };
  for (const directory of ["main", "preload", "shared"]) await compileDirectory(directory);
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  await writeFile(
    join(target, "package.json"),
    JSON.stringify({ name: manifest.name, version: manifest.version, type: "module", main: "bootstrap.mjs" })
  );
  await writeFile(
    join(target, "bootstrap.mjs"),
    `import { app } from "electron";\nimport { mkdir } from "node:fs/promises";\napp.setAppPath(${JSON.stringify(root)});\nif (process.env.TRIA_DEV_USER_DATA) { await mkdir(process.env.TRIA_DEV_USER_DATA, { recursive: true }); app.setPath("userData", process.env.TRIA_DEV_USER_DATA); }\nawait import("./main/main.js");\n`
  );
  return target;
}
