#!/usr/bin/env node
/**
 * Build the daily test report files for the test-reports branch.
 *
 * Usage:
 *   node scripts/daily-test-report.mjs \
 *     --outcomes <outcomes.json> \
 *     --unit <unit.json> \
 *     --integration <integration.json> \
 *     --commit <sha> \
 *     --run-url <url> \
 *     --finished-at <iso> \
 *     --out-dir <dir> \
 *     [--history <history.json>] \
 *     [--repo-url <url>]
 */

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const opts = {
    outcomes: "",
    unit: "",
    integration: "",
    commit: "",
    runUrl: "",
    finishedAt: "",
    outDir: "",
    history: "",
    repoUrl: "https://github.com/inflaborg/ccrelay",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--outcomes") {
      opts.outcomes = argv[++i];
    } else if (arg === "--unit") {
      opts.unit = argv[++i];
    } else if (arg === "--integration") {
      opts.integration = argv[++i];
    } else if (arg === "--commit") {
      opts.commit = argv[++i];
    } else if (arg === "--run-url") {
      opts.runUrl = argv[++i];
    } else if (arg === "--finished-at") {
      opts.finishedAt = argv[++i];
    } else if (arg === "--out-dir") {
      opts.outDir = argv[++i];
    } else if (arg === "--history") {
      opts.history = argv[++i];
    } else if (arg === "--repo-url") {
      opts.repoUrl = argv[++i];
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return opts;
}

function readJson(file) {
  if (!file || !fs.existsSync(file)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function suiteFromVitest(report) {
  if (!report || typeof report !== "object") {
    return null;
  }
  const failedNames = [];
  for (const file of report.testResults ?? []) {
    for (const assertion of file.assertionResults ?? []) {
      if (assertion.status === "failed") {
        failedNames.push(assertion.fullName || assertion.title || "unknown");
      }
    }
  }
  return {
    total: Number(report.numTotalTests ?? 0),
    passed: Number(report.numPassedTests ?? 0),
    failed: Number(report.numFailedTests ?? 0),
    skipped: Number(report.numPendingTests ?? 0) + Number(report.numTodoTests ?? 0),
    durationMs: Math.round(
      (report.testResults ?? []).reduce((sum, file) => {
        const start = Number(file.startTime ?? 0);
        const end = Number(file.endTime ?? 0);
        return sum + Math.max(0, end - start);
      }, 0)
    ),
    failedNames,
  };
}

function dateStamp(iso) {
  return String(iso).slice(0, 10);
}

function classify(outcomes, unit, integration) {
  if (!outcomes || !unit || !integration) {
    return "error";
  }
  const checks = [outcomes.format, outcomes.lint, outcomes.unit, outcomes.integration];
  if (checks.some(value => value !== "success" && value !== "failure")) {
    return "error";
  }
  if (checks.every(value => value === "success")) {
    return "passed";
  }
  return "failed";
}

function badgeFor(result, finishedAt, outcomes, unit, integration) {
  const day = dateStamp(finishedAt);
  if (result === "error") {
    return {
      schemaVersion: 1,
      label: "daily tests",
      message: `not completed (${day})`,
      color: "lightgrey",
    };
  }
  if (result === "passed") {
    const total = (unit?.passed ?? 0) + (integration?.passed ?? 0);
    return {
      schemaVersion: 1,
      label: "daily tests",
      message: `${total} passed (${day})`,
      color: "green",
    };
  }
  const testsFailed = (unit?.failed ?? 0) + (integration?.failed ?? 0);
  const lintOnly =
    testsFailed === 0 &&
    (outcomes?.format === "failure" || outcomes?.lint === "failure") &&
    outcomes?.unit === "success" &&
    outcomes?.integration === "success";
  return {
    schemaVersion: 1,
    label: "daily tests",
    message: lintOnly ? `lint failed (${day})` : `${testsFailed} failed (${day})`,
    color: "red",
  };
}

function readHistory(file) {
  const parsed = readJson(file);
  return Array.isArray(parsed) ? parsed : [];
}

function renderReadme(status, unit, integration, history, repoUrl) {
  const short = status.commit.slice(0, 7);
  const commitUrl = `${repoUrl}/commit/${status.commit}`;
  const lines = [
    "# Daily test report",
    "",
    `- Result: **${status.result}**`,
    `- Commit: [\`${short}\`](${commitUrl})`,
    `- Finished: ${status.finishedAt}`,
    `- Run: ${status.runUrl}`,
    "",
    "## Checks",
    "",
    `| Check | Result |`,
    `| --- | --- |`,
    `| format | ${status.checks.format ?? "missing"} |`,
    `| lint | ${status.checks.lint ?? "missing"} |`,
    `| unit | ${status.checks.unit ?? "missing"} |`,
    `| integration | ${status.checks.integration ?? "missing"} |`,
    "",
    "## Suites",
    "",
    `| Suite | Total | Passed | Failed | Skipped | Duration |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
  ];

  for (const [name, suite] of [
    ["unit", status.suites.unit],
    ["integration", status.suites.integration],
  ]) {
    if (!suite) {
      lines.push(`| ${name} | - | - | - | - | - |`);
      continue;
    }
    lines.push(
      `| ${name} | ${suite.total} | ${suite.passed} | ${suite.failed} | ${suite.skipped} | ${suite.durationMs} ms |`
    );
  }

  const failed = [...(unit?.failedNames ?? []), ...(integration?.failedNames ?? [])];
  lines.push("", "## Failed tests", "");
  if (failed.length === 0) {
    lines.push("None.");
  } else {
    for (const name of failed) {
      lines.push(`- ${name}`);
    }
  }

  lines.push("", "## Recent runs", "");
  lines.push("| Finished | Result | Commit |");
  lines.push("| --- | --- | --- |");
  for (const entry of history) {
    const entryShort = String(entry.commit ?? "").slice(0, 7);
    lines.push(`| ${entry.finishedAt} | ${entry.result} | \`${entryShort}\` |`);
  }
  lines.push("");
  return lines.join("\n");
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.outDir || !opts.commit || !opts.finishedAt) {
  console.error("Missing required arguments");
  process.exit(1);
}

const outcomes = readJson(opts.outcomes);
const unitReport = readJson(opts.unit);
const integrationReport = readJson(opts.integration);
const unit = suiteFromVitest(unitReport);
const integration = suiteFromVitest(integrationReport);
const result = classify(outcomes, unit, integration);

const status = {
  schemaVersion: 1,
  result,
  commit: opts.commit,
  finishedAt: opts.finishedAt,
  runUrl: opts.runUrl,
  checks: {
    format: outcomes?.format ?? "missing",
    lint: outcomes?.lint ?? "missing",
    unit: outcomes?.unit ?? "missing",
    integration: outcomes?.integration ?? "missing",
  },
  suites: {
    unit: unit
      ? {
          total: unit.total,
          passed: unit.passed,
          failed: unit.failed,
          skipped: unit.skipped,
          durationMs: unit.durationMs,
        }
      : { total: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
    integration: integration
      ? {
          total: integration.total,
          passed: integration.passed,
          failed: integration.failed,
          skipped: integration.skipped,
          durationMs: integration.durationMs,
        }
      : { total: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
  },
};

const history = [
  {
    result: status.result,
    commit: status.commit,
    finishedAt: status.finishedAt,
    runUrl: status.runUrl,
  },
  ...readHistory(opts.history),
].slice(0, 30);

fs.mkdirSync(opts.outDir, { recursive: true });
fs.writeFileSync(path.join(opts.outDir, "status.json"), `${JSON.stringify(status, null, 2)}\n`);
fs.writeFileSync(
  path.join(opts.outDir, "badge.json"),
  `${JSON.stringify(badgeFor(result, opts.finishedAt, outcomes, unit, integration), null, 2)}\n`
);
fs.writeFileSync(path.join(opts.outDir, "history.json"), `${JSON.stringify(history, null, 2)}\n`);
fs.writeFileSync(
  path.join(opts.outDir, "README.md"),
  renderReadme(status, unit, integration, history, opts.repoUrl)
);
