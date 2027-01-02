# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Client configuration now backs up your settings and undoes only CCRelay’s own changes. Logs and the dashboard add conversation, storage and performance diagnostics.

`providerType` now means the protocol the upstream accepts. Clients can still connect with Claude, Chat Completions, or Responses. Only OpenAI Chat + Responses lets a platform rule switch between Chat and Responses.

From **0.3.7**, CCRelay no longer ships a built-in Claude Official provider. Passthrough is still available, but new providers default to inject. Passthrough forwards the client's own login to the upstream, and Anthropic, OpenAI, and similar services may treat that as a non-standard client. On upgrade, a factory Official entry is removed only when it is unused; an edited or currently selected Official provider is kept.

### Added

**Chat**

- In the desktop app only, turn on [Muse Code Agent](README.md#muse-code-agent) in **Settings → Experimental features** to investigate usage and recent requests with your chosen model, approve read-only tools and resume conversations. Download Muse on demand and remove its resources without deleting your history.

**Protocol/Conversion**

- The new **xAI Grok** preset uses Grok 4.7 by default and supports both Chat Completions and Responses.
- Choose **Gemini (Vertex AI)** to use a Google Cloud API key without entering a project ID or region. The new preset supports streaming, image input and multi-turn tool calls. The existing Gemini preset is now labeled **Gemini (AI Studio)**.
- The GLM wizard can add a separate Responses endpoint for Codex alongside Chat and Anthropic Messages.
- Added the `openai_responses` provider type for upstreams that accept only the Responses API. Older versions reject this type and fail the whole config.
- The provider form and generic OpenAI or Azure wizard can detect whether the selected model supports Chat Completions, Responses, or both, and suggest a type without changing it automatically.

**Config**

- **Client configuration** now previews tracked fields before restoring Claude Code, Claude Desktop or Codex. Restore previous settings without overwriting later edits, or switch to official models even if you connected before backups were available.

- Each provider can set `platformRule` to keep automatic hostname matching, force one built-in rule, or turn platform rules off. Enterprise domains can use the same vendor fixes as the official hosts.

**UI**

- Search conversations, match tool results to calls and compare request fields before and after conversion. Batch exports now show progress, support cancellation and report missing logs.
- Check storage use, review recent cleanups and run cleanup manually. Usage metrics can be kept longer than request logs.
- Compare model capabilities across providers and review latency percentiles, rate limits and server errors on the dashboard.

- In **Settings → Logging**, set the size limit per request or response body in MiB or choose **Unlimited**. Changes apply to new log entries without restarting.
- Partner presets now show brand logos, with Azure OpenAI, Grok and both Gemini options at the top.
- **Model defaults** lets you set the context window, maximum input and supported features for each model on each provider. In **Client configuration → Codex**, you can preview the usable context and automatic compaction threshold, then change individual settings for Codex only.
- **Load tools on demand** can reduce the space tool definitions take up in Codex. It is off by default and does not change web search.
- The provider form and wizard can pick a platform rule, show what automatic matching detected, and run **Pick for me** to test the applicable rules and adopt a recommendation.

### Changed

**UI**

- Browse request logs by page, choose 20, 50 or 100 rows, and select logs across pages for export.
- The navigation bar now switches to icons before labels get cut off. Narrow windows still use the navigation menu.

**Config**

- Refreshed the model lists for GLM, DeepSeek, MiniMax, LongCat, Azure OpenAI and Gemini. Preview and restricted models can be added separately without changing the default model.
- MiMo Token Plan now offers China, Singapore and Europe. Astraflow now reads the model list from your endpoint, and the retired Tuning Engines preset has been removed. Existing providers are unchanged.
- New installs no longer include Claude Official. `providers` starts empty, and `defaultProvider` stays empty until you add an upstream.
- New providers default to `inject`. `passthrough` remains available for clients that must send their own login.
- On upgrade to `0.3.7`, factory Official is deleted only when it is still the stock passthrough entry and `state.json` records a different current provider. If Official is in use, or no current provider is recorded, it is kept. A kept Official provider can be disabled, renamed, or deleted like any other.

**Protocol/Conversion**

- New MiMo, DeepSeek, MiniMax and LongCat presets support both Chat Completions and Responses. Codex shows which tools are available on the selected API and warns when using tools limits reasoning or requires Responses.
- An OpenAI Chat provider no longer sends Claude or Chat search requests to `/responses`. Search tools on those providers are dropped, and the UI asks to switch to OpenAI Chat + Responses or OpenAI Responses.
- Changing a provider type changes Claude model aliases. Rebuild the model map and apply again after a type switch.
- Non-stream Responses replies for an OpenAI Chat + Responses provider are passed through to Responses clients instead of being converted as Chat.

### Fixed

**Config and routing**

- Invalid settings no longer replace the last working configuration on reload. Edits preserve custom provider options, and renaming a provider updates its rules and model settings.
- Disabled providers are no longer selected by pinned routes or fallback. Smart routing refreshes changed model lists and updates the linked Codex catalog.
- Cancelling a rate-limited request now stops the retry wait immediately.

**Logs**

- CCRelay keeps running if a runtime log file cannot be opened or written, and retries file logging after a short delay.
- Fixed cached and streaming token counts across protocols and prevented cached tokens from being counted twice in API key totals.
- Cleanup now respects the row limit even when requests have identical timestamps.

- Request analysis now shows Responses conversations, tool calls and results, including provider-specific Chat, Messages and Gemini formats. Streaming responses now report input, output and cached tokens more reliably, and older log details recover missing counts when the response is still available.
- Oversized requests now keep a partial preview that favors recent messages. Log details can also show the saved portion of older requests cut off mid-message.
- SQLite now trims old requests based on the space needed. Exceeding the size limit no longer wipes a short history of large requests, and the newest request is always kept during size cleanup.

**UI**

- Connection tests now distinguish depleted credits, blocked requests and rate limits from invalid API keys. Fetching a model list no longer implies that every listed model can generate replies.

**Protocol/Conversion**

- Codex no longer treats every model as having a 128K context window. Known models use their own limits, preventing premature compaction on long-context models such as GPT-6.3 Astra.
- Corrected the DeepSeek Flash model ID and LongCat API address. New MiniMax providers in China use the current endpoint.
- Fixed parallel tool calls for GPT-6 over Responses. On Azure Chat, CCRelay now explains when a model needs Responses instead of sending an unsupported reasoning setting.
- Interface detection now sends the same converted request a live connection would, so models such as GPT-5.6 are not marked inconclusive when the connection test already succeeds.
- Azure Grok tool schemas keep root-level properties when union branches only list required fields.
- Rule tests count a search as successful only when the reply contains a real search record, citation, or search count. Echoed `tools` are not enough.

## [0.3.7] - 2026-12-28 (pre-release)

Pre-release line for 0.3.7.

### Changed

**Desktop/CI**

- Prod releases automatically publish the VSIX to the VS Code Marketplace after GitHub Release creation; a manual **Publish VS Marketplace** workflow can republish from an existing release.

### Fixed

**Protocol/Conversion**

- Codex and Claude Code can use Grok through the official xAI API and through Azure-hosted Grok. Tool schemas, stop sequences, and reasoning effort are adjusted so those requests are accepted and tool calls keep their arguments.

## [0.3.6] - 2026-12-28

Codex can use MCP tools again when the selected provider speaks Chat Completions or the Anthropic API.

### Fixed

**Protocol/Conversion**

- Codex MCP tools now work when the selected provider uses Chat Completions or the Anthropic API.

## [0.3.5] - 2026-12-25

Optional API keys can restrict who uses the proxy, with a dashboard tab to create keys and inspect usage. Client configuration can pin Claude Code's Fable, Opus, Sonnet, and Haiku models, including `/model` picker descriptions and capabilities. Settings can bind the server for local-only, public, or custom access, and the desktop app always starts the proxy on launch.

### Added

**Config**

- Optional API keys (`apiKeys`, off by default) control who can use the proxy. Each named key can allow all providers or a selected list; the management API keeps using its own token.

**UI**

- A new API Keys tab, left of Logs, creates and manages keys and shows usage for each one. Client configuration writes the chosen key into Claude Code, Claude Desktop, and Codex. Opening a key’s usage shows the same request, token, and breakdown detail as the Dashboard, in a larger window.
- After API keys are turned on, Client configuration shows an API key section so you can pick a key and write it into each client. Claude Desktop encrypts the saved key, and the page still reports that write as complete. The API Keys page reminds you only when a client is not configured, has no key, or still holds a plaintext key that is no longer valid.
- Client configuration can pin Claude Code's Fable, Opus, Sonnet, and Haiku models, and can set each model's `/model` picker description and supported capabilities. Suggested model IDs follow the detected Claude Code version, starting from 2.1.226.
- Settings can switch the server host between local-only access, public access, and a custom bind address.

### Changed

**Desktop**

- The desktop app always starts the local proxy on launch. Settings no longer shows the VS Code extension auto-start option.

### Fixed

**Desktop**

- The desktop dashboard now talks to the local proxy on `127.0.0.1` when the server binds `0.0.0.0`, so Client configuration and the other pages can load again.

## [0.3.4] - 2026-12-08

Fixes for a gateway that kept its port open but stopped answering ([#152](https://github.com/inflaborg/ccrelay/issues/152)). Stalled upstreams now time out, an aborted stream releases its queue worker, and the log database stays bounded. OpenAI-compatible streams reach Claude clients as real streams, and provider presets and model-alias history follow the current catalogs.

### Added

**Config**

- `concurrency.upstreamTimeout` (default 600 seconds) aborts a request when the upstream sends nothing for that long, before or during the response. The setting is also in the Settings page.
- `logging.retention` limits stored logs by age (30 days), count (10,000), and SQLite file size (256 MB). `logging.maxBodyBytes` caps each stored body at 1 MB by default.
- Providers can require one system message at the start of Chat Completions. Turn on `singleLeadingSystem` for gateways that reject system messages unless they are unique and first.

**Logs**

- Older request logs and usage stats still name the upstream model after a provider's model list changes. That history is removed only when statistics are cleared.

**UI**

- The status and queue APIs report event-loop lag. The dashboard queue card shows a warning badge when the gateway is blocked, and task tooltips show the provider and path.

### Changed

**Config**

- Add-provider presets for Xiaomi MiMo, GLM, DeepSeek, MiniMax, and Gemini offer their current model lists.

**Desktop**

- The macOS installer window shows the CCRelay name and a drag-to-Applications hint.

**Server**

- `concurrency.requestTimeout` only limits time spent waiting in the queue. Use `upstreamTimeout` to bound slow upstreams.
- A leader whose health check is briefly slow keeps serving; it gives up the port only after three failed checks in a row. If the port is held by an unresponsive process, VS Code and the desktop app show an error naming its PID.

**UI**

- The dashboard footer names the program that started the server (VS Code or Electron) in front of the version.

### Fixed

**Protocol/Conversion**

- Claude clients on OpenAI-compatible providers no longer get an error event wrapped around a successful streamed reply. Streaming requests are now streamed end to end, except on providers that need the full response first.
- Multi-byte characters split across stream chunks are no longer corrupted.
- OpenAI Responses cache usage is reported in Anthropic usage: cached input and cache writes are separate, and input tokens no longer include them.

**Logs**

- The SQLite log file no longer grows without limit. Old rows are removed hourly, deleted space is reclaimed in the background, and the write-ahead log is kept small. Clearing logs no longer blocks the gateway.

**Server**

- An upstream stream that aborts no longer keeps its queue worker. The next request runs instead of waiting until the client disconnects.

## [0.3.3] - 2026-09-28

The dashboard is available in Japanese and Korean. With Smart Routing on, auto routes follow the request model, and Codex can pin the model used for thread titles. The desktop app shows download progress and restarts into the new version on Windows.

### Added

**UI**

- The dashboard and docs are available in Japanese and Korean, in addition to English and Chinese.

### Changed

**Config**

- Smart Routing has a checkbox for catalog display names. Checked names include the provider; unchecked names use the model name only. Existing configs stay checked.
- The Codex model dialog can pin one model to the top of the Codex list. Codex uses that model for background work such as thread titles, and the choice survives provider switches.

**Routing**

- With Smart Routing on, auto forward rules pick the provider from the request model, and the selected provider no longer affects them. Unknown, excluded, or missing models are rejected instead of falling back to the selected provider.
- Request logs show the provider Smart Routing selected. Web search uses that provider. Block rules that filter by provider match Smart Routing instead of the provider selected in the dashboard.

**Desktop**

- The packaged app checks for updates every 30 minutes. A newer version still opens the download prompt.
- While an update is downloading, the dashboard footer shows progress next to the version.

### Fixed

**UI**

- The custom-model quick fill dialog keeps Cancel and Apply visible. Long model lists scroll inside the dialog instead of pushing those buttons off screen.

**Protocol/Conversion**

- ChatGPT and Codex can select max thinking on gpt-5.6 and gpt-6, and that level is forwarded upstream.
- Claude Code effort levels xhigh, max, ultracode, and auto map to the matching reasoning setting when the request is converted.

**Desktop**

- Windows auto-update now closes the running CCRelay, replaces the install, and starts the new version. Previously the update could fail because the app was still running, or finish without restarting.
- While an update is downloading, further update checks are ignored, so the download prompt does not open again.

## [0.3.2] - 2026-09-23

The Codex catalog accepts images, lists smart-routing models, and can leave other protocols out. Applying the Codex template keeps language, plugins, and other local settings. Chat stays available with smart routing on, and more models are recognized as image-capable.

### Fixed

**Config**

- Codex model catalog entries accept image input, so pasting an image is no longer rejected for models listed there.
- With smart routing on, the Codex model catalog lists the routed models from every provider, not only the selected provider.
- Codex configuration treats every catalog model as vision by default. Uncheck that option to choose which models accept images. The same dialog can exclude models by protocol (Anthropic Messages, OpenAI Chat + Responses, OpenAI Chat, or OpenAI Responses) or one by one, so other protocols in smart routing stay out of the Codex catalog.
- Applying the Codex template updates only the proxy fields in config.toml, so language, plugins, and other local settings stay in place.

**UI**

- Chat stays available when smart routing is on, instead of showing that there is no active provider.
- Chat recognizes image input from the model id after a smart-routing provider prefix. A provider name that itself looks like a model family, such as glm-intl-openai, no longer hides the real model. gpt-6-luna, gpt-5.6, glm-5.3-flash and newer flash models, claude-fable, muse-spark, and qwen3 are image-capable in Playground.

**Protocol/Conversion**

- gpt-6 and later Chat Completions requests that include function tools set reasoning effort to none, so names like gpt-6-luna-1 are not rejected. Full OpenAI upstreams still move those requests to Responses.

## [0.3.1] - 2026-09-23

Logs can be exported, and the dashboard shows per-provider usage. Provider switching and endpoint tests follow the form you are editing. gpt-6 and Claude Code forwarding are more reliable, and the Codex model catalog advertises reasoning levels.

### Added

**UI**

- Logs: multi-select rows and export a zip of per-id folders (converted request, original request, headers, and analysis).
- Quick fill can map Haiku, Sonnet, and Opus patterns to a chosen model (defaults to the first). Catch-all Claude and GPT patterns still map to the first model.
- Provider rows in the dashboard breakdown open model and daily token charts, including non-cache input, cache, and output.

### Changed

**Config**

- Request and response body logging is on by default. Existing configs that never set this get it turned on at startup; an older logging switch is still honored when the new field is absent.

**UI**

- Provider cards: click a card to select the routing source, then **Apply** in the header to switch. Toolbar **Select** is for export and delete.
- Provider endpoint test uses the current unsaved form, so mapping and extra headers are included. The probe no longer limits the reply to one token.
- Add, edit, and wizard dialogs always show the endpoint test control. It stays disabled, with a reason, when a test cannot run. Cancel and submit stay on the right.
- Routing, concurrency, and logging settings follow the UI language.

### Fixed

**Config**

- The Codex model catalog lists reasoning levels from low through extra-high, defaulting to high, so the thinking picker is not stuck on Medium and requests include the selected effort.

**Routing**

- Excluded smart-routing models are no longer forwarded. A request is rejected when the client sends an excluded id, or when a custom rule or the current provider's model map would send it there.

**UI**

- Provider endpoint test status shows the protocol (Anthropic, OpenAI, or OpenAI Chat) instead of the last part of the provider name.

**Protocol/Conversion**

- On full OpenAI, gpt-5.4 and later function-calling uses the Responses API and keeps reasoning. Chat-only upstreams stay on Chat Completions: gpt-5 turns reasoning off when tools are present; gpt-6 raises `none` and `minimal` to `low`.
- Chat traffic upgraded to Responses keeps images, image detail, prior-turn reasoning text, and strict function tools. Chat tool-call ids are no longer reused as Responses item ids.
- gpt-6 and later Chat Completions use the completion token limit field. Chat `tools` are capped at 128 on every Chat upstream path.
- Anthropic hosted web search is forwarded as Responses web search, including when the client forces that tool. Hosted web search on full OpenAI also uses Responses.
- Claude Code system reminders keep their original order when forwarded to OpenAI Chat.
- Deferred tool loading is stripped for OpenRouter stealth models and other unrecognized ids, which those gateways reject.
- Synthetic Anthropic streaming now sends tool arguments as deltas, so Claude Code no longer sees empty tool inputs.

## [0.3.0] - 2026-07-27

Chat gains an Agent mode with local log tools, optional web search, and session memory. The desktop app ships a frameless window and Stable/Dev update channel switching. Chat edit/retry and several desktop streaming fixes round out the release.

### Added

**UI**

- Chat Agent mode (default) for multi-step assistance with built-in tools: query local request logs and token stats, optional web search/fetch when Capabilities Search is configured, and rolling session memory (History / Plan / Insights).
- Chat Playground mode keeps the previous protocol-switching test chat.
- Chat user messages can be edited inline; saving truncates later turns and retries the assistant reply.

**Desktop**

- Frameless dashboard window (native macOS traffic lights; Windows/Linux caption buttons) with a draggable header; below the large breakpoint, tabs collapse into a dropdown.
- Packaged Electron apps can switch Stable vs Dev update feeds from the tray; preference is stored and the dashboard footer shows the active channel.

### Fixed

**Desktop**

- Tray Update Channel keeps the correct selection after restart (dev installs default to Dev; stable to Stable).
- Chat OpenAI protocol against Anthropic upstreams works again from the desktop dashboard (streaming CORS headers were being dropped).
- Dev Electron builds can check for updates again: the updater feed always uses `latest-*.yml` so prerelease versions no longer 404.

**UI**

- Leaving the Chat tab no longer cancels an in-flight Agent or Playground turn; the session keeps running until you return or press Stop.

## [0.2.9] - 2026-07-25

Chat testing lands in the dashboard with multimodal image input. Electron packaged builds can auto-update from the tray. Codex Client Config writes a model catalog and warns when the selected model is stale. Azure Chat conversion and Anthropic streaming through OpenAI-compatible upstreams are more reliable.

### Added

**UI**

- New Chat tab (left of Client Config) for a simple multi-session test chat against the current provider, with OpenAI Chat / Responses / Anthropic protocol switch, model picker, local history, and clear actions.
- Chat image input for multimodal models (attach or Ctrl+V paste), gated by model-meta input modalities.

**Desktop**

- Electron packaged builds auto-check for updates and can download/install from the tray menu (restart required). VS Code keeps the existing GitHub release prompt.

**Config**

- Codex Client configuration Apply now writes a model catalog (`ccrelay-model-catalog.json`) from the active provider’s models and points `model_catalog_json` at it, so Codex `/model` can list those models. Switching or saving the active provider refreshes the catalog when Codex already points at CCRelay.
- Client Config detects when Codex `model` is not in the active provider’s model list (e.g. after switching providers) and prompts you to update it.

### Fixed

**UI**

- Desktop Chat can call Anthropic endpoints: CORS now allows the `anthropic-version` request header (preflight was blocking cross-origin requests from the dashboard).
- Chat Anthropic protocol now shows replies correctly when the active provider is OpenAI-compatible (cross-protocol returned JSON while the UI expected SSE).
- Chat renders real SSE deltas as they arrive; when the proxy returns non-streaming JSON, the full reply is shown at once (no simulated typewriter).
- Chat history no longer persists image binaries (quota), and assistant reply text is saved after the turn finishes instead of mid-stream.

**Protocol/Conversion**

- Model metadata now includes `input.modalities` (default text-only; Claude / GPT / Gemini / Kimi / GLM families include image).
- Anthropic clients that request `stream: true` against an OpenAI-compatible upstream now receive synthesized Anthropic SSE instead of a plain JSON message.
- When Codex Responses traffic is converted to Chat Completions for OpenAI gpt-5 / o-series models, `reasoning_effort` is dropped if the request also has function tools (upstream Chat Completions rejects that combination).
- Codex Responses traffic converted to Chat Completions no longer fails validation on Azure or Azure-compatible Chat gateways: `developer` roles map to `system`, freeform `custom` tools are shimmed to `function`, and `input_image` blocks are preserved as Chat `image_url` parts.
- Custom-domain Azure-compatible routers (not only `*.cognitiveservices.azure.com`) can opt into the same Chat sanitization with provider field `openaiCompat: azure_openai`.

### Changed

**Config**

- Provider field `openaiCompat` is active again for Azure Chat shaping on custom hostnames; official Azure Cognitive Services hosts remain auto-detected.

## [0.2.8] - 2026-07-24

Gateway and Claude Code compatibility is tighter on Azure and similar Anthropic routes. Responses clients keep tools and history when upstream is Chat, and Meituan LongCat is easier to set up and use. Provider editing can test endpoints without re-entering a masked API key; GLM OpenAI hosted web search and the GLM web-search backend are gone.

### Added

**UI**

- Provider wizard includes a **Meituan LongCat** partner preset (OpenAI and Anthropic base URLs plus default custom models).
- Edit Provider dialog footer can run the same endpoint/model test as the wizard; when the API key is masked, the stored secret is used automatically.

### Changed

**Protocol/Conversion**

- GLM on the OpenAI Chat protocol no longer receives special hosted web search handling: outbound `web_search` tools are dropped (upstream no longer returns structured search results on that path). GLM Anthropic endpoint hosted search remains unchanged.

**Desktop/CI**

- Prod releases automatically publish the VSIX to Open VSX after GitHub Release creation; a manual **Publish Open VSX** workflow can republish from an existing release.
- CI no longer runs lint/tests in GitHub Actions; validate locally before merging.
- **Build Dev (Auto)** on `main` builds only targets whose source paths changed (shared core/web/scripts changes still build all); workflow-only pushes are ignored.

### Fixed

**Protocol/Conversion**

- Claude models routed through Azure or other Anthropic-compatible gateways no longer fail when the client sends `context_management`; that beta field is stripped by default before the request reaches upstream.
- Claude Code Stop hooks and other clients that request structured outputs no longer get a hard 400 from Azure Hosted-on-Azure or similar gateways; structured-output format fields are stripped by default while effort/thinking are preserved when supported.
- Long Claude Code sessions no longer get stuck on empty thinking blocks in message history; whitespace-only shells are removed before forwarding.
- Forwarding Claude Desktop / Cowork agent traffic to GLM via the Anthropic-compatible API no longer fails with parameter errors: adaptive thinking is mapped to a supported mode, and Claude-only fields are stripped or normalized before the request reaches GLM.
- Codex and other Responses clients no longer lose tools or assistant history when the upstream is OpenAI Chat: tools carried in the input list and `output_text` content are preserved through conversion.
- LongCat Chat responses that return tool calls as XML in content are normalized to standard OpenAI `tool_calls` for Chat, Responses, and Anthropic clients.

### Removed

**Config**

- Built-in web search backend **GLM (Z.ai)** removed; **Tavily** and **Parallel** remain. Legacy `webSearch.glm` and `defaultSearchBackend: glm` in YAML are ignored.

## [0.2.7] - 2026-07-16

External web search adds **Parallel** as a backend with configurable search modes and source policy. Web search settings now save explicitly instead of on backend switch, and request logs record metadata for locally handled service routes. Forwarding to upstream models is more reliable when clients send hashed model aliases, unsupported reasoning fields, or inline system messages.

### Added

**Config**

- External web search supports **Parallel** as a search backend (`webSearch.parallel`, `defaultSearchBackend: parallel`), with configurable mode (`turbo` / `basic` / `advanced`), result limit, source policy (freshness, location, domain allow/block lists), live fetch, and excerpt sizing.

**UI**

- Web Search settings include a **Parallel** backend with API key, search mode, and result limit; choosing **Advanced** mode reveals source policy, fetch policy, and excerpt options.
- Parallel location picker lists ISO country/region codes with localized labels.

### Changed

**UI**

- Web search configuration applies only when you click **Save**; switching backends no longer discards unsaved edits, and an unsaved-changes hint appears next to the save button.
- Search backend order in the dropdown is Tavily, then Parallel, then GLM (Zhipu).

**Logging**

- Request logs for locally handled service routes (such as web search) now record which handler served the request and optional metadata (e.g. the search backend used).

### Fixed

**Config**

- Saving Parallel web search settings with an empty excerpt limit no longer writes invalid `null` values that caused config reload failures.

**Protocol/Conversion**

- When a hashed model alias (e.g. `claude-93e5ab20`) is mapped to an upstream model, matching model mentions in the Anthropic system prompt are rewritten to the mapped model so upstream identity stays consistent.
- Strip unsupported reasoning parameters when forwarding to models that do not support them (e.g. effort on Claude Haiku), preventing client-injected fields from causing upstream errors.
- Strip inline `system` role messages when forwarding to models that reject them (e.g. Claude Haiku), merging content into the top-level `system` field.

## [0.2.6] - 2026-06-26

Request logs now capture request and response headers with sensitive auth values masked. Dashboard token and performance metrics are stored separately from request bodies, so clearing logs or resetting stats affects only the intended data. Relays from Claude or Cowork strip volatile billing metadata from system prompts so upstream prompt caching is not invalidated on every request.

### Added

**Logging**

- Request logs now record the request and response headers alongside the bodies (shown in the log detail panel). Sensitive auth headers, such as API keys and Bearer tokens, are masked before storage so secrets are never written to the log database.

### Changed

**UI**

- Token usage and performance metrics on the Dashboard are always recorded when the local database is available, even if request/response body logging is disabled. The logging toggle now only controls the Logs tab and stored request bodies.
- When the local database cannot be opened (for example, sqlite3 CLI is missing in the VS Code extension), the Dashboard shows a clear unavailable state instead of empty statistics.

**Logging database**

- Clearing all logs in the Logs tab removes only stored request/response bodies; dashboard token and performance metrics are kept.
- **Reset stats** on the Dashboard clears token and performance metrics only; stored request logs are not affected.

### Fixed

**Protocol/Conversion**

- Relaying requests from Claude or Cowork now removes volatile billing metadata injected into the system prompt, so prompt caching on upstream Anthropic-compatible providers is not invalidated on every request.

## [0.2.5] - 2026-06-02

Smart Routing aggregates provider models with unified `/v1/models` routing and optional `modelRules` for custom model mapping. The dashboard adds an offline gate, client configuration, release update checks, and log metrics that only count genuine SSE streams. Request log Analysis and model mapping are more reliable for large bodies and cross-protocol streams. Desktop can open the bundled UI without a running proxy; multi-instance leader election follows the active proxy port. Default queue wait timeout is removed (`requestTimeout` `0`).

### Added

**UI**

- When the proxy is stopped or unreachable, the dashboard shows a **Server not running** screen and polls until the server is back.
- **Smart Routing** tab between Dashboard and Providers: aggregates all provider model lists, exposes unified `/v1/models` with `<providerId>:<modelId>` ids, and routes requests by model without switching the active provider.
- **Providers** page: Smart Routing card and provider cards are mutually exclusive routing modes — enable Smart Routing from the Providers tab; selecting a fallback provider disables Smart Routing. Aggregated catalog shows provider fetch errors when upstream model lists fail.
- **Client configuration** page shows installed Claude Desktop claude-code bundles (scanned from the Claude-3p directory) and the Claude Code CLI version (via `claude --version`). CLI version detection can be disabled on the page.
- **Release update check** in the footer: compares your build to the latest formal GitHub Release (not the development version on `main`). Checks run about one minute after the proxy starts and once every 24 hours while it keeps running; you can also check immediately from the footer.
- When a newer release is available, the dashboard opens an update dialog with release notes and a link to download on GitHub (opened in your system browser on desktop). The dialog refreshes if a later release appears on a subsequent check.

**Smart Routing**

- `smartRouting.modelRules`: optional custom model routing checked before the aggregated catalog. Map client model ids (exact or `*`/`?` wildcards) to a target provider and upstream model; rules are not listed in `/v1/models`.

**Config**

- `smartRouting` section in `config.yaml` (`enabled`, include/exclude filters, alias prefix, upstream models cache TTL). Optional alias-drift migration when enabling smart routing updates legacy custom model aliases that collide across providers.
- `clientVersionDetection` section in `config.yaml` (`enabled`, default true) controls whether the dashboard runs `claude --version` for Client configuration.

**Desktop**

- Electron desktop app serves the dashboard from bundled UI assets, so the window can open even when the HTTP proxy is not running.
- Electron logs build version at startup (version, build hash, git hash), matching the VS Code extension.
- Dashboard external links (including the update download page on GitHub) open in the system default browser instead of inside the app window.

### Changed

**Logging database**

- Token usage, model, timing, and success status are stored separately from request log bodies, so clearing request logs does not reset dashboard statistics.
- Log database schema upgrades are version-tracked; startup logs report the current schema version and any migration steps applied.
- Native SQLite logging requires SQLite 3.35 or newer; older system SQLite disables request log storage (same behavior as when the sqlite3 CLI is unavailable).

**UI**

- Dashboard **Overview** combines server status, current provider, and total requests in one card, aligned with Performance and Token Usage.
- Provider wizard and Cowork quick-fill generate canonical alias hashes (`claude-{8 hex}` from `providerId:protocol:upstreamModelId`); the same upstream model on different providers or protocols gets a different alias.
- Request log **TTFB** and **TPS**, plus dashboard **Avg TTFB** and **Output TPS**, apply only to genuine SSE streaming; non-streaming and synthetic-stream responses show `-` instead of misleading values. Short streamed replies (e.g. a few tokens) now show TTFB/TPS in the log list when the proxy recorded stream metrics.

**Config**

- Default `concurrency.requestTimeout` is now `0` (no queue wait timeout). Configs below `configVersion` `0.2.5` are auto-upgraded on startup; installs that still had the previous default of `60` seconds are migrated to `0`. Set `requestTimeout` explicitly if you need a queue limit.

### Fixed

**UI**

- Dashboard and VS Code status bar show **Smart Routing** as the current provider when smart routing is enabled; the status bar **Switch Provider** menu can enable or disable Smart Routing.
- Smart Routing settings list excluded models again (non-excluded first) while runtime routing still omits them from `/v1/models`.
- Electron desktop dashboard no longer fails to load scripts and styles when opened while the proxy is stopped.
- Request log **Response → Analysis** now reconstructs OpenAI Chat Completions streaming bodies (including `reasoning_content` and streamed tool calls) and OpenAI Responses API streaming bodies, so MiMo and cross-protocol Responses streams show a readable merged JSON instead of a blank panel.
- Request log list **Model** column again shows client → upstream mapping for large Chat Completions bodies where `model` appears after a long `messages` array (previously only the first 500 bytes were scanned).

**Multi-instance**

- Leader election across VS Code extension and desktop instances now follows the active HTTP proxy port: only the serving instance holds the leader role, stale instances release coordination after reload or shutdown, and followers recover within a short polling window when the leader stops.

**Config**

- Smart Routing alias-drift migration rebuilds `modelMap` alongside `customModelsList`, keeping Cowork alias routing in sync after migration.
- Multi-variant wizard presets (e.g. GLM Anthropic + OpenAI) no longer share one alias set across provider variants.
- Cowork auto-generated `modelMap` now includes identity rules (`realId` → `realId`) before wildcard catch-alls, so clients sending real model ids are not misrouted by `claude-*` / `gpt-*`.
- **Rebuild model map** fully rebuilds from `customModelsList` and does not preserve manually added wildcard rules.

**Protocol/Conversion**

- Cross-protocol streaming now forwards upstream errors as native SSE events for Anthropic, OpenAI Chat, and OpenAI Responses clients instead of returning a misleading 502.
- Streaming requests that finish normally (e.g. Codex on Azure Responses API ending with `response.completed`) are no longer mislogged as 499 "Client disconnected" when the client tears down the connection after reading the final event, even when the upstream FIN is delayed.
- Cross-protocol Responses to OpenAI Chat now strips unsupported hosted tools on GLM, MiMo, DeepSeek, Gemini, and MiniMax; Codex `apply_patch` freeform tools are downgraded to string-arg functions so Chat-only upstreams no longer reject requests with `Param Incorrect`.
- Request logs for cross-protocol streaming (Chat SSE to Responses SSE) now update from `pending` to `completed` when the stream finishes, matching passthrough streaming behavior.
- Cross-protocol streaming request logs now store the converted Responses SSE sent to the client and the upstream wire body, not only status and duration.
- Cross-protocol Chat-to-Responses streaming no longer opens an empty assistant message item when the model goes from reasoning straight to tool calls; function calls keep the correct output index and clients parse the stream reliably.

## [0.2.4] - 2026-05-19

Admin UI on shadcn/ui, Claude Desktop and Web search controls, and **DeepSeek** / **Astraflow (UCloud)** add-provider presets. Request logs move to a compact v2 table with automatic migration; the desktop app uses in-process SQLite. Reasoning-effort mapping updates and macOS Tahoe fixes for desktop, VS Code, and proxy streaming.

### Added

**UI**

- Capabilities **Web search**: **Enable** toggle, **Select all**, and **Invert selection** for provider assignment.
- Dashboard **Client configuration**: **Claude Desktop** (macOS and Windows) with Claude Code and Codex; Apply/Restore for proxy settings in the platform `Claude-3p` config directory.
- **Add provider** wizard presets: **DeepSeek** (OpenAI Chat and Anthropic endpoints, common v4 model IDs) and **Astraflow (UCloud)** (international and China API hosts, OpenAI Chat, custom model list).

**Config**

- `webSearch.enabled` master switch in `config.yaml`. The `providers` list is kept when disabled; legacy configs without `enabled` still treat a non-empty `providers` list as on.

**Diagnostics**

- Dated runtime log files under `~/.ccrelay/logs/` (daily rotation, about one week retention), separate from dashboard request history.
- **Open Logs Folder** from the desktop tray or the VS Code command opens that directory.

**Desktop**

- In-process SQLite for request logs on Electron (faster than the CLI subprocess backend; the VS Code extension may still use the sqlite3 CLI). After upgrading Electron from source, run `npm install` to rebuild the native module.

**Protocol/Conversion**

- **DeepSeek**: Chat Completions requests to the official API host receive a compatible thinking toggle and normalized reasoning effort for extended-thinking mode.

### Changed

**Logging database**

- Request log bodies in `request_logs_v2` as binary BLOBs (~33% smaller than Base64-in-TEXT), with automatic migration from legacy rows. The sqlite3 CLI backend encodes BLOBs only for pipe transport.

**UI**

- Admin UI migrated to [shadcn/ui](https://ui.shadcn.com) across Settings, Providers, Capabilities, Logs, and Dashboard; layout conventions in `web/DESIGN.md`.
- Provider cards: protocol and status on one row (e.g. **OpenAI Chat**), name truncation when space is tight, updated tag padding and square header corners.

**Protocol/Conversion**

- **Reasoning effort**: Anthropic thinking/output effort and inbound OpenAI Chat map to standard `reasoning_effort` (better OpenAI, Gemini, Azure, and GLM compatibility); GLM outbound uses native thinking fields; `"none"` disables Anthropic thinking.
- **Gemini**: thought-signature handling in dedicated platform transforms; adapters emit one canonical OpenAI shape.

### Fixed

**UI**

- Admin UI theme and density after shadcn migration: restored dark semantic colors, compact typography, clearer control borders.
- Settings and Capabilities: save status hints sit left of **Save** so the button no longer shifts.
- Provider cards: header labels no longer overflow the card.
- Request logs: manual refresh always loads the latest entries.

**Desktop & platform**

- **macOS Tahoe (26)**: signed Electron builds include local-network entitlements; long proxy waits and streaming no longer drop (desktop app and VS Code extension).
- Request log list empty while the total count was non-zero with the sqlite3 CLI backend (including VS Code); list and detail views work again.

## [0.2.3] - 2026-05-12

Cowork-safe model aliases with an optional client header, quick-fill for custom model lists, optional **GLM (Z.ai)** web search next to Tavily, and clearer **MiniMax** reasoning handling for Anthropic clients. Build scripts for desktop releases are fixed.

### Added

**UI**

- Manual **Add provider** flow: **Quick fill custom models** builds the custom model list and model map from upstream model rows (optional display names) and can seed from the current textarea.

**Config**

- Built-in web search adds a **GLM (Z.ai)** backend alongside Tavily: set API key, endpoint, OpenAI Chat or Anthropic protocol, region, and optional default search backend in **Capabilities** (or YAML).

**Protocol**

- Custom model list lines support display names and per-model aliases (triple format). Synthesized model list and detail responses return real wire ids by default, or alias ids when the client sends the `x-ccrelay-model-alias` header.

**Docs**

- README and README_CN: WebP screenshots for custom model configuration, quick-fill, and Cowork **Gateway extra headers**.

### Changed

**UI**

- Add-provider dialog is wider so long model-ID labels wrap cleanly. Provider wizard help text is shorter; the Cowork / Claude Code / Codex option is relabeled and clarified; hash-based aliases in the generated custom list apply only when that option is on.

### Fixed

**Protocol**

- **MiniMax**: upstream reasoning output maps to Anthropic-style thinking blocks more reliably for streamed and non-streamed replies.

**Build**

- Version bump scripts (`version:bump`, `version:beta`, `version:release`) now correctly update all package files.

## [0.2.2] - 2026-05-10

Release **0.2.2** adds optional **Tavily**-backed web search for allowlisted providers, improves log inspection for Anthropic streaming replies, and ships the macOS Electron build as a **DMG** with a stricter CI upload check.

### Added

**Config**

- Optional **external web search**: set a **Tavily** API key and allowlist provider IDs so matching Anthropic-style web search tool calls are answered locally instead of being proxied to the upstream model.

**UI**

- Dashboard **Capabilities** tab for **Tavily** web search settings (API key, depth, max results, provider allowlist).
- Log detail **Response** analysis rebuilds Anthropic-style streaming bodies into a single merged **message** JSON for easier reading.

### Changed

**Desktop/CI**

- macOS Electron packaging switched from `.zip` to `.dmg`; CI now runs a post-build integrity check (size + disk-image signature) before uploading.

**Config**

- Removed deprecated `ccrelay.configPath` VS Code setting from documentation; config file path is fixed at `~/.ccrelay/config.yaml`.

**Docs**

- README and README_CN: Tavily web search configuration, **MiniMax** in the verified-upstreams table, screenshots as **WebP**, and a **Capabilities** / Tavily screenshot in the Web UI section.

**Proxy**

- When a built-in service handler claims a request (for example web search) but that work fails, the relay returns an error to the client instead of silently forwarding the same request upstream.

## [0.2.1] - 2026-05-09

This release expands the web dashboard (logs, stats, provider wizard) and tightens protocol handling for Gemini, GLM, MiMo, and Azure. **Desktop:** secure dashboard auth.

### Added

**UI**

- **Add provider** wizard: single scrollable flow with preset cards (manual setup, Zhipu GLM, Xiaomi MiMo, Azure OpenAI, Gemini OpenAI-compatible), connection fields, inline summary, and **Create**. Upstream model list and endpoint checks run via authenticated **same-origin** API routes so the browser does not call provider URLs directly (avoids CORS).

**Log Viewer**

- Model mapping in the log list when active (`original → mapped`, e.g. `claude-sonnet-4-6 → glm-5.1`).
- Token columns (input / output / cache), TTFB, output TPS, request path, and upstream URL in list and detail. TPS treats generation under 1s as 1s to avoid spikes.

**Dashboard**

- Stats time range (1d / 7d / 30d / All, default 7d); token totals and cache hit rate; TTFB average and P50/P90; output TPS for streamed requests only (generation over 500 ms); per-provider breakdown.

**Metrics**

- Tokens parsed from JSON and SSE responses; TTFB traced end-to-end; `request_logs` gains `input_tokens`, `output_tokens`, `cache_tokens`, `ttfb`; stats API accepts `?range=1d|7d|30d|all`.

**Protocol/Conversion**

- **Azure OpenAI**: Anthropic inbound requests using Web Search Server Tools are sent to the **Responses** API when Chat Completions would reject those tools.
- Hosted Chat **hosted-tool** shaping for outbound requests is inferred from the provider URL (no separate UI toggle).

**Desktop**

- HMAC-backed UI access token and session cookies for the dashboard WebView; followers can fetch the leader UI token from an internal API.

### Changed

**Config**

- Provider field **`openaiCompat`** is legacy (YAML/API may still include it); behavior no longer depends on it. Azure OpenAI Chat shaping applies when the upstream host matches **`*.cognitiveservices.azure.com`**.

**UI**

- Provider dialog drops the cross-protocol **Azure OpenAI** toggle; routing follows the configured upstream URL.

### Fixed

**Log Viewer**

- In-progress requests show a **Pending** badge instead of **Err**.
- Model name extraction works when request bodies are truncated base64.

**Protocol/Conversion**

- **Gemini** (OpenAI-compatible): strip unsupported URL query flags; outbound Chat bodies omit Responses-only fields and unsupported tool types.
- **Z.ai GLM** (including `open.bigmodel.cn`): preserve Web Search Server Tools across OpenAI Chat ↔ Anthropic; normalize streaming SSE (`web_search_prime` → standard `web_search` / `web_search_tool_result`) for **`/v1/messages`** and **`/anthropic/v1/messages`**; align assistant text that still references `web_search_prime`.
- **Xiaomi MiMo**: carry Web Search Server Tools in Anthropic ↔ OpenAI conversions; map **`url_citation`** to **`web_search` / `web_search_tool_result`** instead of a trailing JSON-only blob.

## [0.2.0] - 2026-05-04

Unified routing, Electron desktop tray, web i18n, config hot-reload, `providerType` split, and cross-protocol streaming. **Packaging:** `npm run package:beta` / `package:release` for pre-release vs stable VSIX.

### Added

**Routing & Config**

- Unified routing: `routing.forward` (path → provider, first match) and `routing.block` (path glob → custom response with optional conditions). Old `proxy`/`passthrough`/`openaiBlock` auto-migrated.
- Block rule conditions: `condition.providers` (allowlist) and `condition.providerNot` (exclusion list) for provider-aware routing.
- Inbound URL prefixes: `/openai/...` (OpenAI wire) and `/anthropic/v1/...` (Anthropic wire) on the same port.
- Config hot-reload: file changes picked up automatically with `fs.watch` (300ms debounce).
- Config change event bus + WebSocket `config_changed` broadcast to Followers.
- `configVersion` field in YAML; legacy configs auto-migrated on load.
- `mergeFileConfigWithDefaults`: list sections merge by identity key (your rows first, new defaults appended).

**UI & i18n**

- Web dashboard Settings tab: manage Logging, Concurrency, Server, Routing in the UI. Routing and concurrency hot-reload on save.
- i18n: Web UI supports English and Chinese. Language picker on first visit; persisted in `config.yaml` (`server.locale`).
- Provider import/export: multi-select providers and export as JSON; import merges by ID (overwrite existing, add new, never delete).
- Provider protocol badge: colored label (Anthropic / OpenAI / OpenAI Chat) on each provider card.
- Duplicate provider: editable new provider ID in the dialog.
- Delete provider: confirmation dialog before deleting.

**Client Integrations**

- Codex "Configure model" button: patches only the `model` field in `~/.codex/config.toml`.
- Codex model input dialog when applying the CCRelay template (defaults to `gpt-5.4-mini`).
- Claude Code template now sets `ANTHROPIC_BASE_URL` to `.../anthropic`; Codex uses `.../openai`.

**Protocol & Conversion**

- `providerType` split: `"anthropic"`, `"openai"` (full passthrough), `"openai_chat"` (Chat Completions only — Responses converted before forwarding).
- Synthetic SSE for `POST /v1/chat/completions` with `stream: true` when cross-protocol and upstream is non-streaming.
- Streaming Chat → Responses SSE: real-time Chat Completions SSE to Responses API SSE conversion.
- Responses request echo: client `tools`, `reasoning`, `tool_choice`, etc. echoed into `response.*` for both streaming and non-streaming.
- Cross-protocol error format conversion: error responses re-wrapped to match the client's expected shape.
- Bidirectional models list format conversion when entry path and upstream protocol differ.

**Desktop**

- Electron tray app: shared config + Leader election with VS Code extension. Opens dashboard in a `BrowserWindow` over HTTP.
- CI desktop installers: macOS (zip, x64 + arm64) and Windows (NSIS exe, x64 + arm64) built in GitHub Actions.
- Dashboard opens automatically on desktop app launch.
- Windows/Linux: hidden in-window menu bar; macOS uses system menu bar.

**Build & Packaging**

- Build fingerprint: per-build `BUILD_HASH` exposed via `/ccrelay/api/version`.
- CI selective build targets: `workflow_dispatch` input `build_targets` for partial builds (VSIX only, desktop only, per-OS, per-arch).
- Logging / SQLite CLI path: optional `logging.database.sqlite3_executable`; blank resolves from `PATH` only.

### Changed

- `modelMap` / `vlModelMap` apply only to request bodies; `GET /models` responses no longer rewritten.
- `modelsListFormat` and `openaiChatCompletionsPath` removed — protocol inferred from path, endpoint always `/chat/completions`.
- Multi-instance logging: SQLite logging runs on Leader only; Followers proxy to Leader.
- IPC leadership lifecycle: lock server closed on release; bounded retries on transient failures.
- Cross-protocol conversion guard: correctly distinguishes all three provider types.
- `routing.block[].condition.kind` removed (redundant with HTTP path).
- `GET /v1/models` remains legacy OpenAI-shaped; `GET /anthropic/v1/models` returns Anthropic-shaped list.
- Provider YAML keys written in stable order (`official` first, then sorted).

### Removed

- Undocumented root `POST /messages` (without `/v1`) — use `/v1/messages` or `/anthropic/v1/messages`.
- Synthetic fallback model list on upstream `GET /models` errors — real status/body forwarded.
- Temporary SSE debug dumps and verbose `ModelsDebug` logging.

### Fixed

- Cross-protocol `GET /models` path: avoids doubled `/v1/v1` in upstream URLs.
- Cross-protocol `GET /models` body: models list JSON no longer treated as Chat Completions body.
- Upstream path resolution: canonical wire paths without `/v1` dedup.
- IPC lock takeover after orphaned socket/pipe; cooldown-limited retries.
- Desktop CI artifact naming: per-arch filenames prevent parallel build overwrites.
- Desktop macOS: zip-only output (unsigned DMGs were invalid).
- SQLite log storage: proxy starts without logs when `sqlite3` not found (warning logged).
- SQLite CLI driver: eliminated race between restart and subprocess exit; backpressure-aware writes.
- VSIX packaging: explicit `.vscodeignore` whitelist prevents stray files.
- Anthropic → OpenAI: multiple thinking blocks merged; `stop_reason: "stop_sequence"` → `"stop"`.
- OpenAI → Anthropic: mixed system message content preserved; `tool_choice: "any"` → `"required"`.
- Orphaned tool messages skipped to prevent upstream 400 errors.
- Empty `choices` arrays handled gracefully in Responses converters.
- `stream: "true"` (string) detected and forced off for cross-protocol conversion.
- Custom `authHeader` values supported on providers.
- Deleting the active provider switches to default instead of leaving stale state.
- Streaming task lifecycle: avoids spurious cancellation and upstream aborts after successful response.
- Web dashboard in code-server: API calls use `vscode.env.asExternalUri` port proxy instead of hardcoded localhost.

## [0.1.6] - 2026-04-26

### Added

- Web dashboard: Client configuration for Claude Code (`~/.claude/settings.json` env), provider duplicate, and Configure default models UI.
- OpenAI `POST /v1/responses`: full cross-protocol path (Chat Completions hub); default routing includes `/v1/responses`.
- LLM router (`ApiSurface`): infer protocol from path/method; convert only when wire mismatches.
- Per-provider `modelsListFormat` and `openaiChatCompletionsPath` settings.
- Converters and tests: Responses ↔ Chat Completions; Anthropic ↔ Chat.
- Synthetic SSE for `POST /v1/responses` with `stream: true` when cross-protocol and non-streaming upstream.

### Fixed

- Config load: provider IDs no longer rewritten during YAML normalization.
- Delete/duplicate by ID: encoded segments resolve YAML keys correctly.
- Chat → Anthropic `tool_choice`: string values mapped to Anthropic object form.
- Proxy Responses (JSON): removed spurious 499 after successful 200 conversion.

### Changed

- Provider YAML keys in stable order on write.
- `GET /v1/models`: inbound surface follows `providerType` with `modelsListFormat: auto`.
- Build/packaging: `build:web` runs `npm install` in `web/`.
- Cross-protocol: streaming disabled on conversion paths; `stream` forced off.

### Dependencies

- `uuid` override `^14.0.0` for transitive audit [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq).

## [0.1.5] - 2026-02-27

### Added

- 429 retry handling in concurrency manager ([#20](https://github.com/inflaborg/ccrelay/pull/20))
- Tools tab in log details, Markdown viewer with syntax highlighting
- `useHashTab` hook for URL hash ↔ tab sync
- WebSocket heartbeat (30s ping interval)
- `package-lock.json` for reproducible installs

### Changed

- SQLite operations moved to dedicated worker thread ([#21](https://github.com/inflaborg/ccrelay/pull/21))
- `PriorityQueue` refactored to binary heap (O(log n))
- Logger supports non-VSCode environments (worker threads)

### Dependencies

- Added `react-markdown`, `remark-gfm`, `react-syntax-highlighter`, `@tailwindcss/typography`
- Bumped `@eslint/js` to 10.0.1

### CI/CD

- Replaced `npm ci` with `npm install` across all workflows
