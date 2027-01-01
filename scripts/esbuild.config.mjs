import * as esbuild from "esbuild";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const coreDir = path.join(rootDir, "packages/core");
const vscodePkgDir = path.join(rootDir, "packages/vscode");

const outDir = path.join(vscodePkgDir, "out/dist");
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

const commonOptions = {
  bundle: true,
  platform: "node",
  // The UMD entry hides its relative require calls from esbuild.
  alias: { "jsonc-parser": "jsonc-parser/lib/esm/main.js" },
  target: "node18",
  format: "cjs",
  external: [
    "vscode",
    "pg",
    "pg-*",
    "pgpass",
    "postgres-array",
    "postgres-bytea",
    "postgres-date",
    "postgres-interval",
  ],
  sourcemap: false,
  minify: false,
};

await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(vscodePkgDir, "src/extension.ts")],
  outfile: path.join(outDir, "extension.cjs"),
});

await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(coreDir, "src/database/worker/worker.ts")],
  outfile: path.join(outDir, "database-worker.cjs"),
});

console.log("VSCode extension bundle created successfully");
