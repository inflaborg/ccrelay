import * as path from "node:path";
import * as os from "node:os";
import * as fs from "node:fs";
import { promises as files } from "node:fs";
import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { extract } from "tar-stream";
import release from "./release.json";

// SDK imports elsewhere are type-only. Both executables and JS come from pinned
// publisher artifacts, never from a URL, version or command supplied by the UI.
export const museRoot = () => path.join(os.homedir(), ".ccrelay", "experiments", "muse");
export const threadsDir = () => path.join(museRoot(), "threads");
const assets = () => path.join(museRoot(), "resources");
const installed = () => path.join(assets(), release.build);
const hostName = process.platform === "win32" ? "muse.exe" : "muse";
export const museBinary = () => path.join(installed(), hostName);
const sdkArchive = () => path.join(installed(), "sdk.tgz");
type Artifact = typeof release.sdk;
const binary: Artifact | undefined = (release.platforms as Record<string, Artifact>)[
  `${process.platform}-${process.arch}`
];
export function resourceStatus() {
  const size = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.size;
  return {
    version: release.version,
    bytes: (binary?.size ?? 0) + release.sdk.size,
    supported: !!binary && Number(process.versions.node.split(".")[0]) >= 20,
    resources: fs.existsSync(assets()),
    installed:
      !!binary && size(museBinary()) === binary.size && size(sdkArchive()) === release.sdk.size,
  };
}
export async function verify(file: string, artifact: Artifact, signal: AbortSignal) {
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(file), hash, { signal });
  if (hash.digest("hex") !== artifact.checksum) {
    throw new Error("Checksum mismatch. Remove the resources and retry.");
  }
}
async function download(
  file: string,
  artifact: Artifact,
  signal: AbortSignal,
  onBytes: (n: number) => void
) {
  const res = await fetch(artifact.url, { signal, redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }
  let total = 0;
  const reader = res.body.getReader();
  async function* chunks() {
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          return;
        }
        const value = chunk.value as Uint8Array;
        total += value.length;
        if (total > artifact.size) {
          throw new Error("Unexpected download size");
        }
        yield value;
        onBytes(value.length);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  await pipeline(chunks(), fs.createWriteStream(file, { flags: "wx", mode: 0o600 }), { signal });
  if (total !== artifact.size) {
    throw new Error("Download incomplete");
  }
}
export async function installResources(
  signal: AbortSignal,
  onBytes: (n: number) => void,
  verifying: () => void
) {
  if (!binary || !resourceStatus().supported) {
    throw new Error("Unsupported platform or Node version");
  }
  await files.mkdir(museRoot(), { recursive: true, mode: 0o700 });
  const space = await files.statfs(museRoot());
  if (space.bavail * space.bsize < resourceStatus().bytes + 64 * 1024 * 1024) {
    throw new Error("Not enough disk space");
  }
  await files.mkdir(assets(), { recursive: true, mode: 0o700 });
  const stage = path.join(assets(), "partial");
  await files.rm(stage, { force: true, recursive: true });
  await files.mkdir(stage, { mode: 0o700 });
  const host = path.join(stage, hostName),
    sdk = path.join(stage, "sdk.tgz");
  try {
    await download(sdk, release.sdk, signal, onBytes);
    await download(host, binary, signal, onBytes);
    verifying();
    await verify(sdk, release.sdk, signal);
    await verify(host, binary, signal);
    await files.chmod(host, 0o700);
    signal.throwIfAborted();
    await files.rm(installed(), { recursive: true, force: true });
    await files.rename(stage, installed());
  } finally {
    await files.rm(stage, { force: true, recursive: true });
    // A cancelled first download should not leave a phantom install.
    await files.rmdir(assets()).catch(() => {});
  }
}
export async function removeResources() {
  // Muse also materializes bundled skills and plugin caches under each XDG data home.
  // Never remove the actual session logs, indexes, transcripts or user installations.
  if (fs.existsSync(threadsDir())) {
    for (const entry of await files.readdir(threadsDir(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[0-9a-f-]{36}$/.test(entry.name)) {
        continue;
      }
      const data = path.join(threadsDir(), entry.name, "data", "muse");
      for (const sub of ["skills/bundled", "plugins/cache", "local-tracing"]) {
        const file = path.join(data, sub);
        if (!fs.existsSync(file)) {
          continue;
        }
        const root = await files.realpath(threadsDir());
        if ((await files.realpath(file)) !== path.join(root, path.relative(threadsDir(), file))) {
          continue;
        }
        await files.rm(file, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
  await files.rm(assets(), { recursive: true, force: true, maxRetries: 3 });
}

/** Only the client library is needed, not the plugin CLI, build tools or npm install scripts. */
export async function loadSdk(signal: AbortSignal) {
  if (!binary || !resourceStatus().installed) {
    throw new Error("Muse is not installed");
  }
  await verify(museBinary(), binary, signal);
  await verify(sdkArchive(), release.sdk, signal);
  const dest = path.join(assets(), "client");
  await files.rm(dest, { recursive: true, force: true });
  await files.mkdir(dest, { mode: 0o700 });
  await files.writeFile(path.join(dest, "package.json"), '{"type":"module"}');
  const tar = extract();
  tar.on("entry", (header, stream, next) => {
    if (
      header.type !== "file" ||
      !/^package\/dist\/src\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(header.name)
    ) {
      stream.on("end", next);
      stream.resume();
      return;
    }
    const out = path.join(dest, header.name.slice("package/dist/src/".length));
    fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
    void pipeline(stream, fs.createWriteStream(out, { flags: "wx", mode: 0o600 })).then(
      () => next(),
      err => tar.destroy(err as Error)
    );
  });
  await pipeline(fs.createReadStream(sdkArchive()), createGunzip(), tar, { signal });
  const url = pathToFileURL(path.join(dest, "index.js")).href;
  return (await import(url)) as typeof import("@muse-code/sdk");
}
