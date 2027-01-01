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
  metafile: true,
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

const extension = await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(vscodePkgDir, "src/extension.ts")],
  outfile: path.join(outDir, "extension.cjs"),
});

const worker = await esbuild.build({
  ...commonOptions,
  entryPoints: [path.join(coreDir, "src/database/worker/worker.ts")],
  outfile: path.join(outDir, "database-worker.cjs"),
});

// Fail the build if a shared import ever pulls desktop-only code into the VSIX.
for (const result of [extension, worker]) {
  for (const input of Object.keys(result.metafile.inputs)) {
    if (
      /(?:^|\/)(?:agent\/muse\/|api\/muse\.ts$|@muse-code\/sdk\/)/.test(input.replaceAll("\\", "/"))
    ) {
      throw new Error(`Desktop-only Muse module in the VS Code build: ${input}`);
    }
  }
}
console.log("VSCode extension bundle created successfully");
