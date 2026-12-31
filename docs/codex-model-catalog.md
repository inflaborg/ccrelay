# Codex model catalog and context limits

## Where to change a limit

- **Providers → Model defaults** edits the base settings for a provider and upstream model ID. Choose a known ID or enter another one. A route's display name is not its identity: aliases pointing to the same upstream model on the same provider share settings. Two providers exposing the same model ID can have different limits.
- **Client configuration → Codex → View & edit** shows the selected model's limits and capabilities. This also works in the model picker. Check a box to edit a limit, or toggle a feature. Only settings you customize for Codex are saved in `codex`. Select **Use model defaults** and save to clear those changes. This does not change the model selected in TOML.
- After changing the catalog, restart Codex CLI or the ChatGPT desktop app and start a new thread. Run `codex debug models` where available to check the resolved catalog, not `--bundled` (which prints Codex's own defaults). This verifies local metadata, not the upstream server's capacity.

CCRelay initializes `~/.ccrelay/model-meta.json` at startup and adds missing models when loading settings or generating the catalog. This file is editable. Existing records are not reseeded on each update. Example with a Codex-only compression threshold:

```json
{
  "version": 2,
  "profiles": [
    {
      "providerId": "llm-router-dev",
      "modelId": "gpt-6.3-astra",
      "global": {
        "contextWindow": 1050000,
        "maxInputTokens": 922000,
        "image": true,
        "reasoning": true,
        "tools": "auto",
        "parallelTools": "auto"
      },
      "codex": { "autoCompactTokenLimit": 800000 }
    }
  ]
}
```

`maxInputTokens: null` means no separate input ceiling. In `codex`, an omitted field uses the model default. Set `maxInputTokens` to `null` to remove the separate input ceiling for Codex. An explicit Codex image setting takes precedence over the optional bulk vision list, then the global setting. On upgrade, older selective vision lists, exclusions and pinned models are retained. If images were enabled for all models by default, Codex now uses each model’s image input setting.

The [offline presets](../packages/core/src/converter/model-meta/profile-presets.json) are based on [model data from models.dev](https://models.dev/api.json), vendor specifications and aliases. Unrecognized models start at 128,000 tokens. Check limits for your actual endpoint, especially for local deployments, API gateways and aliases. These settings describe capabilities; they cannot enable unsupported features or raise a server limit.

`~/.codex/ccrelay-model-catalog.json` is generated output, not the place to save overrides. When `model_provider = "ccrelay"` and `model_catalog_json` points to this file, server startup and UI saves refresh it without editing TOML. For a new setup, apply the Codex client configuration first. Restart CCRelay after manually editing the metadata file.

## Tool calls and the upstream API

The model picker shows the **expected upstream API for Codex**, not a live test result. With **OpenAI Chat + Responses** or **OpenAI Responses**, Codex normally uses Responses. **OpenAI Chat** converts requests to Chat Completions. A platform rule may also reroute an individual request. CCRelay checks the final protocol after conversion.

- In **Model defaults**, `tools` and `parallelTools` accept `"auto"`, `true`, `false`, `"responses"`, `"chat"` or `"unknown"`. Use **Compare API features** to inspect the result. The first migration from version 1 replaces the old blanket `parallelTools: false` with Auto and keeps explicit per-client settings.
- In **Codex**, use **Auto**, **On** or **Off**. Auto omits the field. Turning off tool calls removes client-callable definitions, not hosted tools such as web search. Parallel calls require tool calls. When support is unverified, Codex defaults to no parallel calls. You can enable them for a compatible gateway. Explicit client opt-outs are respected.
- GPT-6 defaults to tool calls and parallel calls on Responses. [Azure's Chat restrictions](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning) apply to Azure endpoints and providers using the Azure platform rule, not every gateway. GPT-6 Astra, 6.1 Sol, 6.2 Astra/Sol and 6.3 Astra cannot call functions on Azure Chat. CCRelay rejects incompatible requests locally instead of sending an invalid effort. GPT-6 Sol/Luna and 6.1 Terra use `reasoning_effort: "none"` with functions on Azure Chat. A text-only turn retains its effort.
- Follow the warning to the provider settings to check API connectivity for the selected model. Detection does not test tool support. Switching the provider API affects all clients and requires saving the provider. No protocol is changed automatically.

The catalog still supplies `supports_parallel_tool_calls` for compatible clients. [Codex v0.180.0](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/client.rs#L1525) sets `parallel_tool_calls` independently. CCRelay identifies Codex Responses traffic by its `originator` or `User-Agent` header, and applies per-client tool preferences before forwarding. If another proxy removes both identifiers, only the shared settings apply. This flag allows multiple tool calls in a response; it does not guarantee concurrent execution.

### Load tools on demand (experimental)

In **Client configuration → Codex → View & edit**, enable **Load tools on demand** for one provider and model, then save and restart Codex. This is off by default, including for existing profiles. It lets Codex defer some tool definitions to save context. It does not change `web_search` or `web_search_tool_type`.

The saved `codex.toolSearch: true` sets `supports_search_tool` in the generated catalog only when using Responses with tool calls enabled. Switching to Chat or Messages suspends the setting without forgetting it. Provider compatibility is unverified; no probe is sent. If the provider rejects `tool_search` or tools disappear, uncheck this option and restart Codex. **Use model defaults** also clears this choice along with other Codex customizations.

## How Codex calculates the budget

The following describes Codex [rust-v0.180.0](https://github.com/openai/codex/tree/rust-v0.180.0), using the default `total` compaction scope.

1. [Config loading](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/config/mod.rs#L2475-L2508) reads `model_catalog_json` as a nonempty `models` list. The [model manager](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/models-manager/src/manager.rs#L1355-L1380) matches the longest slug prefix. CCRelay writes full routing slugs, e.g. `llm-router-dev:gpt-6.3-astra`.
2. [Model metadata](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/protocol/src/openai_models.rs#L607-L630) uses `context_window` first, falling back to `max_context_window`. A [TOML override](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/models-manager/src/model_info.rs#L20-L33) `model_context_window` replaces the former but is capped by the latter. Call the result `W`.
3. Usable context is `floor(W × effective_context_window_percent / 100)` (default 95%). The automatic threshold is `floor(W × 0.90)` or a **lower** explicit `auto_compact_token_limit`. `model_auto_compact_token_limit` in TOML replaces the catalog threshold before that 90% cap. The two percentages are **not multiplied together**. `truncation_policy.limit` limits tool output, not the context window.
4. [Session accounting](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/session/context_window.rs#L96-L155) checks active context, not cumulative billed tokens. The usable window is a separate hard stop. Pending input, switching models, fallback buffers, post-turn compaction or the alternate `body_after_prefix` scope can change the observed timing. The UI estimates the default mode using top-level TOML values, not CLI flags or other config layers.

## CCRelay's default headroom policy

CCRelay sets **both** catalog window fields to the total capacity `T`. Codex has no separate maximum-input field, so for input ceiling `I` (at most `T`) CCRelay sets the effective percentage to `min(95, floor(100 × I / T))` and the default explicit threshold to `floor(0.90 × I)`, capped by usable context. The threshold can be edited independently in Codex settings.

| Model / catalog | Total | Usable | Default automatic threshold |
| --- | ---: | ---: | ---: |
| Legacy CCRelay entry | 128,000 | 121,600 | 115,200 |
| GPT-6.3 Astra | 1,050,000 | 913,500 | 829,800 |
| GLM-5.4 | 1,000,000 | 950,000 | 900,000 |
| Grok-4.6 / 4.7 | 500,000 | 475,000 | 450,000 |

[OpenAI's Astra specifications](https://developers.openai.com/api/docs/models/gpt-6.3-astra/) distinguish 1,050,000 total tokens, 922,000 maximum input and 128,000 maximum output. Codex's raw 90% threshold would be 945,000, already above the maximum input. CCRelay uses 87% for the usable window (whole percentages only) and 90% of **922,000** for compaction. This policy is distinct from Codex's own bundled presets.
