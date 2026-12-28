#!/usr/bin/env node
/**
 * Decide whether the daily test workflow should run.
 *
 * Usage:
 *   node scripts/daily-test-check.mjs --repo <dir> --commit <sha> [--manual] [--status <status.json>] [--github-output <file>]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const opts = {
    repo: process.cwd(),
    commit: "",
    manual: false,
    status: "",
    githubOutput: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--repo") {
      opts.repo = argv[++i];
    } else if (arg === "--commit") {
      opts.commit = argv[++i];
    } else if (arg === "--manual") {
      opts.manual = true;
    } else if (arg === "--status") {
      opts.status = argv[++i];
    } else if (arg === "--github-output") {
      opts.githubOutput = argv[++i];
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return opts;
}

function git(repo, args) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function readStatus(statusPath) {
  if (!statusPath || !fs.existsSync(statusPath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(statusPath, "utf8"));
  } catch {
    return null;
  }
}

function commitExists(repo, commit) {
  try {
    git(repo, ["cat-file", "-e", `${commit}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

function hasCodeChanges(repo, previousCommit) {
  try {
    execFileSync(
      "git",
      [
        "-C",
        repo,
        "diff",
        "--quiet",
        previousCommit,
        "HEAD",
        "--",
        ".",
        ":(exclude,glob)**/*.md",
        ":(exclude,glob)docs/**",
      ],
      { stdio: "ignore" }
    );
    return false;
  } catch (error) {
    const err = error;
    if (err && typeof err === "object" && "status" in err && err.status === 1) {
      return true;
    }
    throw error;
  }
}

function decide(opts) {
  const commit = opts.commit || git(opts.repo, ["rev-parse", "HEAD"]);
  if (opts.manual) {
    return { should_run: true, reason: "manual", commit };
  }

  const status = readStatus(opts.status);
  if (!status || typeof status !== "object") {
    return { should_run: true, reason: "missing-status", commit };
  }
  if (status.result === "error") {
    return { should_run: true, reason: "previous-error", commit };
  }
  if (typeof status.commit !== "string" || !commitExists(opts.repo, status.commit)) {
    return { should_run: true, reason: "unknown-commit", commit };
  }
  if (hasCodeChanges(opts.repo, status.commit)) {
    return { should_run: true, reason: "code-changed", commit };
  }
  return { should_run: false, reason: "unchanged", commit };
}

function writeGithubOutput(file, result) {
  const lines = [
    `should_run=${result.should_run ? "true" : "false"}`,
    `reason=${result.reason}`,
    `commit=${result.commit}`,
  ];
  fs.appendFileSync(file, `${lines.join("\n")}\n`);
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.repo || !fs.existsSync(opts.repo)) {
  console.error("Repository path is required");
  process.exit(1);
}

const result = decide({
  ...opts,
  repo: path.resolve(opts.repo),
  status: opts.status ? path.resolve(opts.status) : "",
});

console.log(JSON.stringify(result));
if (opts.githubOutput) {
  writeGithubOutput(opts.githubOutput, result);
}
