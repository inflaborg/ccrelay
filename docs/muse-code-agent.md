# Muse Code Agent: integration and operations

**Desktop only, experimental, off by default.** For setup and a first task, see the [user guide](../README.md#muse-code-agent). This document describes what CCRelay exposes, not every capability of the standalone Muse Code CLI.

## Who runs what

```text
Chat → Muse Code Agent (WebView)
   │  authenticated management API: POST actions, GET events (SSE)
   ▼
CCRelay leader → MuseManager → @muse-code/sdk → muse serve (stdio / MSP)
   ▲                                               │
   │                  private loopback bridge ◄────┘
   │                         │              │
   └── /openai/responses ◄───┘              └── /mcp → CCRelay tools
             │
             └── router → protocol conversion → configured provider
```

[ChatPanel](../web/src/features/muse/ChatPanel.tsx) keeps the original Chat mounted. Agent and Playground still use the dashboard's `ccrelay-chat-sessions-v1` local storage entry. They do not share their memory, history or active turn with Muse.

[MuseManager](../packages/core/src/agent/muse/manager.ts) belongs to the proxy leader, not the window. Dashboards on the same leader see the same selected Muse thread and pending approval. There is **one foreground task per leader**, not one per tab. Navigating away closes the UI stream, not the task. Reopening the tab gets a snapshot. To stop a task explicitly, use the stop button in the composer.

## Availability by host

| Dashboard | Proxy leader | Muse Code Agent |
| --- | --- | --- |
| Electron or Tauri | Desktop with Muse support | Available after opt-in |
| Desktop | VS Code extension or older leader without Muse | Hidden; start the desktop proxy first |
| VS Code webview | Any leader, including a desktop app | Not included; Agent and Playground remain available |

Only the desktop entry points register the Muse manager. `GET /ccrelay/api/config` reports `availableExperiments.museAgent` independently of the saved `experiments.museAgent` preference. Extension leaders omit the preference from the response, reject writes to it and return 404 for Muse routes. They never remove a desktop preference from the shared YAML file. The VSIX uses the `vscode` web build; build checks reject desktop Muse modules in the webview, extension and worker bundles.

## Enabling and installing

The desktop settings checkbox saves this optional section in `~/.ccrelay/config.yaml`:

```yaml
experiments:
  museAgent: true
```

Enabling the flag reveals a tab but does not install or start Muse. **Download and install** fetches both artifacts. The first message starts the runtime. A separate system installation of `muse` is neither required nor selected.

[release.json](../packages/core/src/agent/muse/release.json) pins the SDK archive, runtime builds, byte counts and SHA-256 checksums. The current pair is `@muse-code/sdk` 1.5.5 and Muse Code `1.5.5-R11585.1`. Download sizes below include the SDK and are rounded to the nearest MiB. These are artifact targets, not a list of tested desktop installers.

| Host architecture | macOS | Windows | Linux |
| --- | ---: | ---: | ---: |
| arm64 | 549 MiB | 374 MiB | 478 MiB |
| x64 | 576 MiB | 406 MiB | 537 MiB |

[The installer](../packages/core/src/agent/muse/resources.ts) checks the host Node.js version (20+), architecture and free space (download size plus 64 MiB). It stages downloads in `resources/partial/`, checks lengths and hashes, then renames the verified directory into place. Cancellation or failure cleans up the partial download. A retry starts over. Allow extra space for native session files and caches; the preflight margin is not a storage quota.

The SDK is a **development dependency for types**. Production loads the verified SDK client code from disk, not from the WebView bundle. Before launching a host, CCRelay verifies both files again and extracts only the JavaScript client modules, not the plugin CLI or installation scripts. When upgrading the pair, update the manifest and SDK type dependency together and retest the handshake, permissions, tool round trips and resume with the new host.

## Provider routing and context

- The picker uses configured routes, with a proxy model-list fallback for a single provider. With Smart Routing, use the visible `providerId:modelId` identifier. A thread stores the provider and selected model. If the original route no longer resolves, switch back or start a new thread. CCRelay does not automatically choose a replacement provider for that conversation.
- [The bridge](../packages/core/src/agent/muse/bridge.ts) checks the active `/openai/responses` route. The leader must be reachable over loopback. A listener bound exclusively to another address will not work. Muse sends Responses requests; CCRelay handles the actual upstream protocol. Support for streaming, tool schemas, reasoning parameters and long context varies by model and endpoint. Successful text generation alone does not establish tool compatibility.
- The [host](../packages/core/src/agent/muse/host.ts) creates a one-model catalog. `provider_id: meta` and `profile_id: muse` are Muse's internal identifiers. The model endpoint is a local bridge, not the provider's public URL. It uses a random per-host token, not the upstream API key or CCRelay management token. CCRelay passes the token through the child's `META_API_KEY` and the session MCP header, not the user's shell profile or a new `auth.json`.
- After model mapping, the provider ID and upstream model ID select the global model defaults. `contextWindow` becomes `context_limit`; when reasoning is off the bridge omits `reasoning` and `include`. [Codex overrides](codex-model-catalog.md) and Codex's compaction threshold do not apply. The UI displays `session/contextUsage` when reported, falling back to the configured window. A configured window does not increase an upstream limit. There is no manual Muse compaction button.
- **Model requests this turn** counts requests admitted by the bridge, including auxiliary calls. It is not the number of successful completions, tokens, billable calls or upstream retries. The bridge admits up to 32 model requests per turn. A turn may incur multiple charges.

## Tools and permissions

CCRelay starts the verified binary in its own scratch directory, not the repository open in the IDE. It trusts this dedicated directory for MCP startup, requires the `:read-only` profile on start and resume, and disables shell execution and workspace writes. Runtime settings, caches and session data are still written outside the scratch workspace. There is no project picker, arbitrary shell, write mode or user-configured MCP server picker in this tab.

The private MCP endpoint is separate from the management API. These are the **CCRelay-provided tools**, not an inventory of Muse's native tools:

| Tool | Scope | Requirements |
| --- | --- | --- |
| `get_stats` | Aggregate request and token statistics for the last 24 hours | Active metrics database; independent of body logging |
| `query_logs` | Up to 20 recent rows: timestamp, provider, model, status code, duration and token counts. No headers, URLs or bodies. | Available request log rows; turning logging off does not erase old rows |
| `web_search` | Query up to 2,000 characters; at most six results with up to 1,500 content characters each | A configured, ready CCRelay search backend. The query leaves the machine. |

For approval requests, the manager offers a one-time grant or rejection for these three tools. It rejects unrecognized requests, denies unanswered prompts after 120 seconds and resolves pending approvals on shutdown. Approved results can enter the model context. This is not a guarantee that every internal Muse action produces an approval prompt.

**Why the bridge rewrites names:** Muse can request `mcp__ccrelay.get_stats` while Responses represents the namespace and function name separately. The bridge learns names from the current request, restores separate fields on replay and qualifies returned calls in the stream. It does not split arbitrary names on `__` or change the general Codex conversion path. For a new tool, test both the call and the next turn carrying its result.

## Management API

These internal dashboard endpoints require the [management token](../README.md#api-keys) and the active leader. A provider API key cannot authorize them. The [request handler](../packages/core/src/api/muse.ts) and [shared types](../packages/core/src/shared/muse.ts) define the contract.

| Endpoint | Behavior |
| --- | --- |
| `GET /ccrelay/api/muse` | Installation, platform, download progress, host state and last operation error. No transcript. |
| `GET /ccrelay/api/muse/events` | Authenticated SSE snapshots of the session list, current thread, approvals and operation status. Requires the feature to be enabled. |
| `POST /ccrelay/api/muse` | JSON body with `action` and the fields below. Returns status; observe the stream for asynchronous completion. |

| Action | Additional fields | Effect |
| --- | --- | --- |
| `install` | None | Download, verify and install if absent |
| `send` | `provider`, `model`, `text`, optional `id` | Start a conversation or continue the specified CCRelay thread |
| `select` | Optional `id` | Open a thread, or clear the selection for a new conversation |
| `approve` | Approval `id`, boolean `allow` | Resolve a pending prompt once |
| `interrupt` | None | Interrupt the current task and close the host |
| `stop` | None | Cancel installation or stop the host; also available when disabled |
| `remove` | None | Stop and remove managed resources, keeping conversations; also available when disabled |
| `delete` | Thread `id` | Permanently remove that thread and its associated native data |

Each stream starts with a complete view. When `keepMessages` is present, retain that many leading messages **from the same thread** and replace the remaining messages with the frame's suffix. Reconnect for a new snapshot if the prefix is missing. Never resend the prompt on reconnect. The SDK's completed event can carry a failed or cancelled terminal state; only `params.terminal === "completed"` indicates a successful turn.

## Storage and cleanup

All paths below are relative to `~/.ccrelay/experiments/muse/` on the machine running the leader. `~` refers to that process's home directory.

| Path | Owner and purpose |
| --- | --- |
| `resources/<build>/muse` (`muse.exe` on Windows), `resources/<build>/sdk.tgz` | Verified runtime and SDK archive |
| `resources/client/` | Extracted SDK modules |
| `resources/home/` | Dedicated home with `runtime-config/muse/settings.json`, `workspace/`, cache and temporary files |
| `threads/<id>/summary.json` | CCRelay title, provider, model, update time and thread ID for the history menu |
| `threads/<id>/messages.json` | UI transcript, tool statuses, context, latest request count and native `sessionId` for resume |
| `threads/<id>/data/muse/` | Per-thread Muse data, including `session-index.db`, native session events under `sessions/`, bundled skills and plugin caches |

[History storage](../packages/core/src/agent/muse/history.ts) writes JSON snapshots atomically per file at submission, session opening and turn completion. Streaming text is not saved on every delta. The UI transcript excludes raw reasoning, tool arguments and tool output, but native `session.jsonl` files can contain additional conversation and tool data. Treat this directory as private. A copy of `messages.json` alone cannot restore a native session.

- **Stop or disable:** the process ends, but local data remains. An idle host also shuts down after ten minutes. Reopening a thread uses its native session ID. Switching threads may require another host startup.
- **Remove resources:** removes `resources/` plus per-thread `skills/bundled`, `plugins/cache` and `local-tracing` under the managed data directories. Native sessions and transcripts remain. Per-thread caches can grow back after resuming. This does not uninstall a separate Muse CLI.
- **Delete conversation:** removes the selected `threads/<id>/` directory, not the shared runtime. Delete unwanted conversations before removing resources if you want to avoid reinstalling to access the history menu.
- **Proxy logs:** request and response bodies can separately appear in the configured [logging database](../README.md#logging). Deleting a conversation does not delete those logs. Log retention and `logging.storeBodies: false` do not clear or disable chat history. The provider's own retention policy is separate.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No Muse tab | Use a desktop build that includes the experiment. Check that a desktop process runs the proxy and the experiment is enabled. The existing Agent and Playground are not the Muse tab. |
| Installation or checksum error | Check available space and access to Meta and npm. Use **Remove resources** and retry. Do not disable verification. |
| macOS asks to reset a keychain to store `meta` | Cancel. Do not reset the system keychain. Stop Muse and check that the build uses `runtime-config` and a per-process token rather than the old stored-key profile. Report persistent prompts without sharing tokens or session files. |
| No models or wrong route | Confirm the provider is enabled, the model is visible and `/openai/responses` is not blocked or pinned elsewhere. Try Playground first, then a tool request. |
| Unexpected usage or an empty result | Compare the model request counter with the dashboard. Check approval expiry, search availability, stored request rows and provider errors. A request count is not a price quote. |

For regression checks see [resource and protocol tests](../tests/unit/agent/muse.test.ts) and [session lifecycle tests](../tests/unit/agent/muse-session.test.ts). The tests use isolated data and mocks; they do not certify every commercial model or operating system.
