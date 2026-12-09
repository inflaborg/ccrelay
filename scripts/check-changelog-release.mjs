#!/usr/bin/env node
/**
 * Refuse a production build while CHANGELOG.md still marks the current version
 * as a pre-release. Dev builds do not run this script.
 *
 * Usage:
 *   node scripts/check-changelog-release.mjs [--version X.Y.Z] [--changelog path]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  let version;
  let changelog;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--version") {
      version = argv[++i];
    } else if (arg === "--changelog") {
      changelog = argv[++i];
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return { version, changelog };
}

function readPackageVersion() {
  const pkgPath = path.join(ROOT, "packages/vscode/package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  return String(pkg.version).replace(/-.*$/, "");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findVersionHeading(changelogText, version) {
  const re = new RegExp(`^## \\[${escapeRegExp(version)}\\][^\\n]*`, "m");
  const match = changelogText.match(re);
  return match ? match[0] : null;
}

const { version: versionArg, changelog: changelogArg } = parseArgs(process.argv.slice(2));
const version = versionArg || readPackageVersion();
const changelogPath = changelogArg || path.join(ROOT, "CHANGELOG.md");

if (!fs.existsSync(changelogPath)) {
  console.error(
    `Prod build refused: CHANGELOG.md was not found at ${changelogPath}. A production build publishes these notes with the release.`
  );
  process.exit(1);
}

const heading = findVersionHeading(fs.readFileSync(changelogPath, "utf8"), version);
if (heading && /\(pre-release\)/i.test(heading)) {
  console.error(
    [
      `Prod build refused for version ${version}.`,
      "",
      "CHANGELOG.md still marks this version as a pre-release:",
      "",
      heading,
      "",
      `Remove the "(pre-release)" marker from the ${version} heading and fill in the release notes before building production.`,
      "A prod build publishes this changelog as the official release notes, so a leftover pre-release heading ships the wrong status.",
    ].join("\n")
  );
  process.exit(1);
}

console.log(`CHANGELOG.md release check passed for ${version}.`);
