# Contributing

Issues and pull requests are welcome.

## Local tests

Install dependencies from the repository root:

```bash
npm install
```

Run the unit suite and the integration suite separately:

```bash
npm run test:unit
npm run test:integration
```

`npm run test:unit` rebuilds `better-sqlite3` for the local Node.js ABI first. Format and lint with:

```bash
npm run format
npm run lint
```

Tests must not read or write the real `~/.ccrelay` directory. Integration tests that start a proxy set `HOME` to a temporary directory.

## Daily tests

GitHub Actions runs `.github/workflows/daily-test.yml` once a day against `main` only. Pull requests and pushes do not start this workflow.

The scheduled job compares `main` with the commit recorded in the last published report. It skips the test run when the only changes are Markdown files or files under `docs/`. A manual `workflow_dispatch` always runs, and only `main` is accepted.

The workflow checks format, lint, unit tests, and integration tests. A failure in one of those steps does not skip the others.

## Test report

Each completed run publishes these files to the `test-reports` branch:

- `README.md` — human-readable report
- `status.json` — machine-readable result used by the next daily check
- `badge.json` — Shields endpoint payload
- `history.json` — the latest 30 completed runs

The report page is:

https://github.com/inflaborg/ccrelay/tree/test-reports

The README badge reads `badge.json`. It does not use the GitHub Actions workflow badge, because a skipped day would otherwise hide the previous result.

| Badge | Meaning |
| --- | --- |
| `N passed (YYYY-MM-DD)` | Format, lint, unit, and integration all succeeded |
| `N failed (YYYY-MM-DD)` | At least one unit or integration test failed |
| `lint failed (YYYY-MM-DD)` | Format or lint failed, and both test suites passed |
| `not completed (YYYY-MM-DD)` | The run did not produce a complete set of result files |

Until the first report is published, the badge shows as invalid.

## VS Code Marketplace publishing

Prod **Build Prod** runs publish the release VSIX to the Visual Studio Marketplace after the GitHub Release is created. Desktop-only builds skip this step. A manual **Publish VS Marketplace** workflow can republish from an existing release tag; leave the tag empty to use the latest release.

Publishing uses GitHub Actions OIDC Trusted Publishing. Do not add a Marketplace personal access token secret.

The Marketplace publisher `inflab` must have a Trusted Publishing policy with:

| Field | Value |
| --- | --- |
| Repository owner | `inflaborg` |
| Repository | `ccrelay` |
| Workflow | `publish-marketplace.yml` |
| Environment | leave empty |

The policy matches that workflow file name. Do not point it at `build-prod.yml` or `_build.yml`. If Marketplace publishing fails after a release, rerun **Publish VS Marketplace** with the same tag. A version that is already on the Marketplace is skipped.

## Desktop and VS Code coexistence

These checks need a real desktop app and a real VS Code window. They are not part of the automated suites.

1. Start the desktop app first, then open VS Code with CCRelay. Only one process should listen on the configured port. The desktop app is the leader; the extension joins as a follower.
2. Open VS Code first, then start the desktop app. The extension is the leader; the desktop app is the follower and connects to the leader over WebSocket.
3. Stop whichever process is the leader. The remaining process should become leader and bind the HTTP port.
