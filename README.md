# CCRelay

[![Latest release](https://img.shields.io/github/v/release/inflaborg/ccrelay)](https://github.com/inflaborg/ccrelay/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/inflaborg/ccrelay/total)](https://github.com/inflaborg/ccrelay/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Daily tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Finflaborg%2Fccrelay%2Ftest-reports%2Fbadge.json)](https://github.com/inflaborg/ccrelay/tree/test-reports)

**Use third-party models in Claude Code, Claude Desktop, and the ChatGPT desktop app (ChatGPT Work and Codex).**

**CCRelay** is a free, open-source desktop app for macOS and Windows. It lets **Claude Code**, **Claude Desktop** (third-party inference and Cowork), the **ChatGPT desktop app** (ChatGPT Work and Codex), and **Codex CLI** use third-party models such as GLM, Kimi, DeepSeek, Gemini, Qwen, MiniMax, and Xiaomi MiMo, or any OpenAI- or Anthropic-compatible API. Keep the client you already use and switch models from one place. A local proxy converts between Anthropic and OpenAI formats automatically. A VS Code extension is also available.

**Download**: [Latest release](https://github.com/inflaborg/ccrelay/releases/latest) — macOS `.dmg` (Apple Silicon, Intel) · Windows `.exe` (x64, arm64) · VS Code extension on [Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) and [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode)

**Website**: [https://ccrelay.inflab.org](https://ccrelay.inflab.org) · **[中文文档](./README_CN.md)** · **[日本語](./README_JA.md)** · **[한국어](./README_KO.md)**

![CCRelay desktop app — provider list](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

---

## Table of Contents

- [Supported clients](#supported-clients)
- [Get started in 3 steps](#get-started-in-3-steps)
- [Core Features](#core-features)
- [FAQ](#faq)
- [Privacy and local data](#privacy-and-local-data)
- [Supported providers](#supported-providers)
- [Installation](#installation)
- [Manual configuration](#manual-configuration)
- [Client Integrations](#client-integrations)
- [Usage Guide](#usage-guide)
  - [Multi-Instance Mode](#multi-instance-mode)
  - [Provider Modes](#provider-modes)
  - [Model Mapping](#model-mapping)
  - [Claude Desktop / Cowork Model ID Restrictions](#claude-desktop--cowork-model-id-restrictions)
  - [OpenAI Format Conversion](#openai-format-conversion)
  - [Web UI Dashboard](#web-ui-dashboard)
  - [Muse Code Agent (desktop only)](#muse-code-agent)
- [Configuration](#configuration)
  - [API keys](#api-keys)
  - [External web search](#external-web-search)
- [API Endpoints](#api-endpoints)
- [Commands](#commands)
- [Development](#development)
- [File Locations](#file-locations)
- [License](#license)

---

## Supported clients

| Client                                                 | How to connect                                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| **Claude Code** (CLI and IDE extensions)               | Client configuration → Claude Code → Apply                                             |
| **Claude Desktop** (third-party inference, Cowork)     | Client configuration → Claude Desktop → Apply, then restart Claude Desktop             |
| **Codex CLI**                                          | Client configuration → Codex → Apply, then restart Codex                               |
| **ChatGPT desktop app** (ChatGPT Work, Codex)          | Same `~/.codex/config.toml` as Codex CLI: Apply, then restart the ChatGPT desktop app  |
| Any tool that accepts a custom Anthropic or OpenAI URL | `http://127.0.0.1:7575/anthropic` or `http://127.0.0.1:7575/openai`                    |

Details for each client: [Client Integrations](#client-integrations).

---

## Get started in 3 steps

1. **Install the desktop app.** Download it from [Releases](https://github.com/inflaborg/ccrelay/releases/latest) and open it. The local proxy starts on `http://127.0.0.1:7575`.
2. **Add a provider.** Open **Providers → Add provider**, pick a preset (Azure OpenAI, xAI Grok, Gemini (AI Studio / Vertex AI), GLM, Xiaomi MiMo, DeepSeek, MiniMax, Meituan LongCat, Astraflow) or enter any base URL, paste your API key, run the built-in test, and create it.
3. **Connect your client.** Open **Client configuration**, choose Claude Code, Claude Desktop, or Codex, and click **Apply**. Restart the client if the table above says so.

To switch models later, select another provider card and click **Apply**, or turn on **Smart Routing** to list models from every provider at once and pick one inside the client. **Restore** on the Client configuration page undoes the client changes.

![Client configuration](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

Prefer editing files? See [Manual configuration](#manual-configuration).

---

## Core Features

**Use any model in the client you already have**

- One local address serves Claude Code, Claude Desktop, Codex CLI, and the ChatGPT desktop app.
- Requests are converted automatically between Anthropic Messages, OpenAI Chat Completions, and OpenAI Responses.
- Model names are mapped with wildcards, and Claude Desktop gets Claude-style aliases it accepts.
- Smart Routing lists models from every provider in one catalog and routes each request by model.

**Set up without editing files**

- The provider wizard has presets for popular vendors and a built-in endpoint test.
- Client configuration writes each client's settings in one click, optionally with an API key, and Restore undoes it.
- Config changes apply without a restart; `~/.ccrelay/config.yaml` stays available for manual edits.
- Providers can be exported and imported as JSON.

**See what is happening**

- The Logs tab shows each request's headers and bodies, and exports selected rows as a zip.
- The Dashboard shows token usage, cache hit rate, time to first token, output speed, and per-provider charts.
- Test models in Chat or use the optional [Muse Code Agent (desktop only)](#muse-code-agent) to investigate traffic and resume a task later.
- Optional local web search (Tavily or Parallel) serves providers that lack their own.

**Runs where you work**

- The desktop app runs on macOS (Apple Silicon, Intel) and Windows (x64, arm64) and updates itself.
- The VS Code extension shares the same config and proxy as the desktop app.

---

## FAQ

**How do I use GLM, Kimi, or DeepSeek in Claude Desktop?**
Add the provider in CCRelay, then click **Client configuration → Claude Desktop → Apply** and restart Claude Desktop. CCRelay switches Claude Desktop to third-party inference and gives each model a Claude-style alias, because Claude Desktop rejects model names that contain `glm`, `kimi`, `deepseek`, and similar keywords.

**How do I use third-party models in the ChatGPT desktop app (ChatGPT Work or Codex)?**
Click **Client configuration → Codex → Apply**. CCRelay writes `~/.codex/config.toml` and a model catalog, which Codex CLI and the ChatGPT desktop app both read. Restart the ChatGPT app, then pick a model from the list in ChatGPT Work or Codex.

**Is there a desktop tool so I don't have to edit `settings.json` or `config.toml` by hand?**
Yes. The CCRelay desktop app writes the settings for Claude Code, Claude Desktop, and Codex when you click **Apply**, and **Restore** puts them back.

**How do I disconnect CCRelay without losing other settings?**
In **Client configuration → Restore**, choose **Restore previous settings** to undo only fields that still match CCRelay’s last changes. Your later additions, edits and deletions are preserved. A backup never replaces the entire file.

**Use official models** works even without a backup. Review the affected fields, confirm and restart the client. If a backup already used CCRelay, it can only undo later changes, not restore the settings from before you connected.

Local backups in `~/.ccrelay/backups/clients/` can contain API keys. Keep them private.

**My provider only has an OpenAI-compatible API. Can Claude Code use it?**
Yes. CCRelay converts Claude Code's Anthropic requests to OpenAI Chat Completions or Responses and converts the replies back, including tool calls.

**Do I need to restart the client after switching providers?**
Claude Code uses the new provider on its next request. Codex CLI and the ChatGPT desktop app need a restart to reload the model list. Claude Desktop may need a restart to refresh its model list.

**Are my conversations stored?**
Yes. Chat history, Muse sessions and proxy logs are separate. Chat history is still saved when body logging is off. See [Privacy and local data](#privacy-and-local-data).

**Do I need an API key for CCRelay itself?**
No. You only need your provider's key. If you want to limit who can use the proxy or track usage per person or tool, turn on [API keys](#api-keys).

**Is CCRelay free?**
Yes. CCRelay is open source under the MIT License.

---

## Privacy and local data

| Topic                | What CCRelay does                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Where it runs        | On your computer. The proxy listens on `127.0.0.1` by default.                                                                               |
| Outbound traffic | Model requests go to your configured provider. CCRelay web searches use Tavily or Parallel when enabled. Updates use GitHub Releases. Installing Muse contacts Meta and npm. |
| Chat history | Agent and Playground use local storage in the dashboard. Muse saves separate files on the proxy host. Deleting a conversation does not clear proxy logs or data retained by the provider. |
| Telemetry            | None.                                                                                                                                        |
| Request logs         | Request and response bodies are saved by default in `~/.ccrelay/logs.db` so you can inspect them in Logs. Old logs are removed after 30 days, 10,000 rows, or 256 MB. |
| Turning logs off     | Set `logging.storeBodies: false` or switch it off in Settings. Token and speed stats are kept separately.                                   |
| Deleting data        | **Clear All** on the Logs tab removes saved bodies; **Reset stats** on the Dashboard removes usage numbers.                                  |
| API keys             | Provider keys and CCRelay keys are stored in `~/.ccrelay/config.yaml`. For provider keys, use `${ENV_VAR}` to keep them out of the file. Keys are masked in logged headers. |

---

## Supported providers

The provider wizard includes presets for Azure OpenAI, xAI Grok, Gemini (AI Studio / Vertex AI), Z.ai GLM, Xiaomi MiMo, DeepSeek, MiniMax, Meituan LongCat, and Astraflow (UCloud). Any other OpenAI- or Anthropic-compatible API (for example Kimi, Qwen, OpenRouter, or a self-hosted gateway) works with a custom base URL.

**Google Gemini:** Choose **Gemini (AI Studio)** for an AI Studio key or **Gemini (Vertex AI)** for a Google Cloud AI Platform API key. The Vertex preset uses the native Gemini API without a project ID or region. Start with Gemini 3.8 Flash and test the connection before adding optional models.

### Provider APIs by host

See [provider presets](docs/provider-presets.md) for model IDs and endpoint details. CCRelay recognizes a provider by the hostname in its `baseUrl`.

- **Listed hosts** get format conversion plus vendor-specific fixes for tools, messages, and request details.
- **Other hosts** get format conversion only, unless you set `platformRule` or use **Pick for me**.
- **Your client does not need to use the same format as the provider.** The table shows what the provider offers; CCRelay converts when the two differ.
- **Web Search Server Tools** shows which of the provider's own APIs can search the web.

**Example:** Azure OpenAI can search the web only through its Responses API. A client that uses Chat Completions can still search when the provider type is **OpenAI Chat + Responses** or **OpenAI Responses**, because CCRelay then sends those requests to the Responses API. An **OpenAI Chat** provider stays on Chat Completions.

| Provider (target host)                                                     | Anthropic `/v1/messages` | OpenAI `/chat/completions` | OpenAI `/v1/responses` | Web Search Server Tools |
| -------------------------------------------------------------------------- | ------------------------ | -------------------------- | ---------------------- | ----------------------- |
| **Z.ai GLM** (`api.z.ai`, `open.bigmodel.cn`)                              | Supported                | Supported                  | Separate URL           | Anthropic endpoint only |
| **Xiaomi MiMo** (`api.xiaomimimo.com`)                                     | Supported                | Supported                  | Supported              | Chat only               |
| **MiniMax** (`api.minimax.io`, `api.minimax.cn`, `api.minimaxi.com`)       | Supported                | Supported                  | Supported              | Anthropic / Responses |
| **Google Gemini** (OpenAI-compatible, `generativelanguage.googleapis.com`) | Not supported            | Supported                  | Not supported          | Not supported           |
| **Azure OpenAI** (`*.cognitiveservices.azure.com`)                         | Not supported            | Supported                  | Supported              | Responses API only      |
| **xAI Grok** (`api.x.ai`, `api.grok.com`)                                  | Not supported            | Supported                  | Supported              | Responses API only      |
| _Other hosts_                                                              | _Varies_                 | _Varies_                   | _Varies_               | Generic conversion only |

Azure-hosted Grok uses the Azure OpenAI row. Point the provider at the Azure-compatible host and set `platformRule` to `azure-openai` so CCRelay can apply the Grok tool fixes. On a company domain, open the provider form or a generic wizard endpoint and click **Pick for me**. The test sends a small number of billed requests and recommends a rule.

**Screenshots (Claude Code through CCRelay)**

![Claude Code — GLM Web Search Server Tools](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-glm-web-search.webp)

![Claude Code — Xiaomi MiMo Web Search Server Tools](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-xiaomi-mimo-web-search.webp)

---

## Installation

### Desktop app (recommended)

- Download from [GitHub Releases](https://github.com/inflaborg/ccrelay/releases/latest):
  - **macOS**: `CCRelay-<version>-darwin-arm64.dmg` (Apple Silicon) or `-darwin-x64.dmg` (Intel)
  - **Windows**: `CCRelay-<version>-win32-x64.exe` or `-win32-arm64.exe`
- The app lives in the tray (menu bar on macOS). Tray → **Open Dashboard** opens the dashboard; **Open Logs Folder** opens runtime diagnostics under `~/.ccrelay/logs/`.
- Updates are checked about 15 seconds after launch and then every 24 hours. Tray → **Check for Updates…** checks immediately; confirming downloads the update and restarts the app.
- Tray → **Update Channel** switches between **Stable** and **Dev** builds.
- The desktop app shares `~/.ccrelay/` config and the running proxy with the VS Code extension.

### VS Code extension

- Install **CCRelay** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) or [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode), or download the `.vsix` from [Releases](https://github.com/inflaborg/ccrelay/releases) and run `Extensions: Install from VSIX...`.
- Requires VS Code 1.80.0 or higher.
- Switch providers from the CCRelay status bar item or `CCRelay: Switch Provider`; open the dashboard with `CCRelay: Open Dashboard`.

### Build from source

```bash
git clone https://github.com/inflaborg/ccrelay.git
cd ccrelay
npm install
npm run build
npm run package        # produces dists/ccrelay-vscode-*.vsix
```

Desktop builds: see [Development](#development).

---

## Manual configuration

Everything in the dashboard is stored in `~/.ccrelay/config.yaml`. Use these steps if you prefer editing files.

### 1. Add a provider

Edit `~/.ccrelay/config.yaml` (auto-created on first launch):

```yaml
providers:
  glm:
    name: "Z.AI-GLM-5"
    baseUrl: "https://api.z.ai/api/anthropic"
    mode: "inject"
    apiKey: "${GLM_API_KEY}"
    modelMap:
      - pattern: "claude-opus-*"
        model: "glm-5"
      - pattern: "claude-sonnet-*"
        model: "glm-5"
      - pattern: "claude-haiku-*"
        model: "glm-4.7"
    enabled: true

defaultProvider: "glm"
```

### 2. Point Claude Code at CCRelay

Add to `~/.claude/settings.json`:

```json
{
  "env": {
    "ANTHROPIC_AUTH_TOKEN": "ccrelay_apikey_placehold_do_not_need_to_setup_here",
    "ANTHROPIC_BASE_URL": "http://localhost:7575/anthropic",
    "API_TIMEOUT_MS": "3000000",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": 1
  }
}
```

Optional per-tier model names — only needed if you want to override Claude Code's defaults:

```json
{
  "env": {
    "ANTHROPIC_AUTH_TOKEN": "ccrelay_apikey_placehold_do_not_need_to_setup_here",
    "ANTHROPIC_BASE_URL": "http://localhost:7575/anthropic",
    "API_TIMEOUT_MS": "3000000",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": 1,
    "ANTHROPIC_DEFAULT_FABLE_MODEL": "claude-fable-5",
    "ANTHROPIC_DEFAULT_OPUS_MODEL": "claude-opus-5",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "claude-sonnet-5",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "claude-haiku-4-5"
  }
}
```

You can also set these from the Web dashboard: **Client configuration** tab. Suggested model IDs follow the detected Claude Code version, falling back to the 2.1.226 defaults shown above. The same dialog can set each model's `/model` picker description and supported capabilities.

### 3. Switch providers

- Desktop app or dashboard: select a provider card on **Providers**, then click **Apply**
- VS Code: click the CCRelay status bar item, or run `CCRelay: Switch Provider`
- File: change `defaultProvider` in `config.yaml` (picked up automatically)

---

## Client Integrations

CCRelay exposes both **Anthropic** and **OpenAI** compatible routes on the same port (default **7575**). Use URL prefixes to pick the right protocol:

| Client                                   | Protocol  | Base URL                          |
| ---------------------------------------- | --------- | --------------------------------- |
| **Claude Code**                          | Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Claude Desktop** (3P inference/Cowork) | Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Codex CLI / ChatGPT desktop app**      | OpenAI    | `http://127.0.0.1:7575/openai`    |

Legacy `/v1/...` paths still work when pointed at `http://127.0.0.1:7575` directly.

If you turned on [API keys](#api-keys), every client also needs a key. **Apply** adds it for you.

### Claude Code

Use **Client configuration → Claude Code → Apply**, or see [Manual configuration](#manual-configuration) for the `~/.claude/settings.json` entries.

Quick test (current shell only):

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:7575/anthropic
claude
```

### Claude Desktop (third-party inference and Cowork)

**Client configuration → Claude Desktop → Apply** (macOS and Windows) switches Claude Desktop to third-party inference through CCRelay: gateway URL `http://127.0.0.1:7575/anthropic`, a placeholder API key, and the `x-ccrelay-model-alias` header. Restart Claude Desktop afterwards. **Use official models** switches Claude Desktop to first-party mode without deleting the profile list.

To set it up by hand, open **Configure third-party inference** in Claude Desktop, set the gateway URL above, enter any API key, and add the `x-ccrelay-model-alias` header. Third-party model names need Claude-style aliases; see [Claude Desktop / Cowork Model ID Restrictions](#claude-desktop--cowork-model-id-restrictions).

### Codex CLI and the ChatGPT desktop app

Codex CLI and the ChatGPT desktop app (both ChatGPT Work and Codex) read the same `~/.codex/config.toml`. Use **Client configuration → Codex → Apply**, or create the file yourself:

```toml
model = "gpt-5.4-mini"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://localhost:7575/openai"
```

**Apply** also writes `~/.codex/ccrelay-model-catalog.json`, the model list that Codex shows in `/model`.

- **Context and features:** Set defaults for each model in **Providers → Model defaults**. CCRelay saves them in `~/.ccrelay/model-meta.json`. In **Client configuration → Codex → View & edit**, you can change settings just for Codex, including [when to auto-compact](docs/codex-model-catalog.md).
- **Which models are listed:** the active provider's custom models (or exact `modelMap` entries). With Smart Routing on, routed models from every provider.
- **Default model:** set `model` to one of the listed ids.
- **Reasoning level:** low, medium, high (default), or xhigh. gpt-5.6 and gpt-6 also offer max. Change it with `/model`, or with `model_reasoning_effort` in `config.toml`.
- **Background work**, such as thread titles, uses the first model in the list. Choose it with **Model list and background tasks → Background task model** in the Codex model dialog.
- **Restart** Codex CLI or the ChatGPT desktop app after you click Apply or switch providers, so the list reloads.

---

## Usage Guide

### Multi-Instance Mode

When multiple VS Code windows are open:

- One instance becomes the **Leader** and runs the HTTP server; others are **Followers**
- Leader broadcasts provider changes to Followers via WebSocket
- If the Leader exits, a Follower takes over automatically
- Status bar shows role: `$(broadcast)` = Leader, `$(radio-tower)` = Follower

**Logging**: request logs are persisted only by the Leader. Followers proxy log API calls to the Leader; if the Leader is unreachable, those calls return 503.

**IPC lock** (`~/.ccrelay/ccrelay-lock.sock` on Unix/macOS, named pipe on Windows) coordinates Leader election across VS Code and the desktop app.

### Provider Modes

| Mode          | Auth behavior                       | Use case                                      |
| ------------- | ----------------------------------- | --------------------------------------------- |
| `passthrough` | Preserves original auth headers     | Clients that must send their own login        |
| `inject`      | Replaces auth with provider API key | Third-party providers (GLM, OpenRouter, etc.) |

New providers default to `inject`. Use `passthrough` only when the client must forward its own login. That login is sent to the upstream as-is, and Anthropic, OpenAI, and similar services may treat it as a non-standard client.

From **0.3.7**, CCRelay no longer includes a built-in Claude Official provider. Add your own upstreams. On upgrade, factory Official is removed only when it is unused. If you edited it, or it is the current provider, it is kept and can be disabled, renamed, or deleted like any other provider.

### Model Mapping

Map Claude model names to provider-specific models with wildcard support:

```yaml
modelMap:
  - pattern: "claude-opus-*"
    model: "glm-5"
  - pattern: "claude-sonnet-*"
    model: "glm-4.7"
```

**Vision model mapping** — separate mapping for multimodal requests:

```yaml
vlModelMap:
  - pattern: "claude-*"
    model: "vision-model"
```

`modelMap` applies only to request bodies (`model` field). `GET /models` responses are not rewritten.

### Claude Desktop / Cowork Model ID Restrictions

Claude Desktop 1.7196.0 and later rejects model names that contain words such as `qwen`, `glm`, `kimi`, or `deepseek`. CCRelay gets around this by giving each model a Claude-style alias, for example `claude-363a702b` for `glm-5.1`.

**Most people do not need to do anything here.** The provider wizard creates the aliases, and **Client configuration → Claude Desktop → Apply** turns them on.

How it works:

1. Claude Desktop sends the `x-ccrelay-model-alias` header with every request. Any value works.
2. CCRelay answers with aliases in the model list. Clients that do not send the header see the real names.
3. When Claude Desktop asks for an alias, `modelMap` turns it back into the real name.

#### Create the model list

In the provider editor, **Quick fill custom models** builds the list, the aliases, and the model map for you. Enter the model IDs and display names. You can also choose which model answers for Haiku, Sonnet, and Opus; the default is the first one.

![Quick fill custom models](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-2.webp)

![Custom model list](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-1.webp)

#### Turn on aliases by hand

If you do not use **Apply**, open **Configure third-party inference** in Claude Desktop and add `x-ccrelay-model-alias` to **Gateway extra headers**.

![Cowork gateway extra headers](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/cowork-ccrelay-model-alias.webp)

#### Edit the config file

Each `customModelsList` line is `real model ID;display name;alias`. Leave the display name empty if it is the same as the ID. An alias must be `claude-` plus one word with no more hyphens: `claude-a1b2c3d4` works, `claude-my-model` does not.

```yaml
glm:
  name: "GLM"
  baseUrl: "https://api.z.ai/api/paas/v4"
  providerType: "openai_chat"
  mode: "inject"
  apiKey: "${GLM_API_KEY}"
  useCustomModelsList: true
  customModelsList:
    - "glm-5.1;GLM 5.1;claude-363a702b"
    - "glm-4.7;GLM 4.7;claude-02a1bc84"
  modelMap:
    - { pattern: "claude-363a702b", model: "glm-5.1" }
    - { pattern: "glm-5.1", model: "glm-5.1" }
    - { pattern: "claude-02a1bc84", model: "glm-4.7" }
    - { pattern: "glm-4.7", model: "glm-4.7" }
    - { pattern: "claude-haiku-*", model: "glm-5.1" }
    - { pattern: "claude-sonnet-*", model: "glm-5.1" }
    - { pattern: "claude-opus-*", model: "glm-5.1" }
    - { pattern: "claude-*", model: "glm-5.1" }
    - { pattern: "gpt-*", model: "glm-5.1" }
```

| `modelMap` rule                                         | What it does                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| `claude-363a702b` → `glm-5.1`                           | Turns an alias back into the real name                                      |
| `glm-5.1` → `glm-5.1`                                   | Keeps real names working, so a wildcard does not catch them                 |
| `claude-haiku-*`, `claude-sonnet-*`, `claude-opus-*`    | Chooses the model for each Claude family                                    |
| `claude-*`, `gpt-*`                                     | Sends any other name to the first model                                     |

After you edit the list by hand, click **Rebuild model map** in the provider editor. It keeps your Haiku, Sonnet, and Opus choices if those models still exist. Add other wildcard rules of your own, such as `gpt-*-mini`, again afterwards.

### OpenAI Format Conversion

`providerType` is the protocol the upstream accepts. Every provider still accepts Claude, Chat Completions, and Responses clients. The same protocol is passed through; a different protocol is converted, and the reply is converted back. Only **OpenAI Chat + Responses** (`openai`) lets a platform rule switch between Chat and Responses. Other types stay on the protocol you set.

CCRelay accepts three request formats. The path decides the client format:

| Inbound path                                       | Client protocol         |
| -------------------------------------------------- | ----------------------- |
| `/v1/messages`, `/anthropic/v1/messages`           | Anthropic Messages      |
| `/v1/chat/completions`, `/openai/chat/completions` | OpenAI Chat Completions |
| `/v1/responses`, `/openai/responses`               | OpenAI Responses API    |
| `/v1/models`, `/openai/models`                     | OpenAI models list      |
| `/anthropic/v1/models`                             | Anthropic models list   |

**When requests are converted**

| Situation                                             | What happens                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| Client and provider use the same format               | Passed through. Model mapping and auth still apply             |
| They use different formats                            | Request and reply are both converted, including tool calls     |
| Type is OpenAI Chat + Responses, and a rule or model needs the other OpenAI interface | The request is sent as Chat or Responses, then converted back |
| Model list (`GET /models`) in a different format      | The list is converted. Provider errors are returned unchanged  |

**Streaming**

Replies stream live, including most converted ones. An **OpenAI Responses** provider streams non-search replies as they arrive. Search replies, and Responses replies from an OpenAI Chat + Responses provider, are buffered so search result blocks stay complete. A converted reply also arrives at the end when CCRelay needs the provider's full reply before converting it.

**Example: OpenAI-compatible provider (Gemini)**

```yaml
gemini:
  name: "Gemini"
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai"
  providerType: "openai_chat"
  mode: "inject"
  apiKey: "${GEMINI_API_KEY}"
  modelMap:
    - pattern: "claude-*"
      model: "gemini-2.5-pro"
```

### Web UI Dashboard

Built-in web dashboard accessible via Command Palette → `CCRelay: Open Dashboard` (VS Code) or tray menu → **Open Dashboard** (desktop app).

| Tab | What you can do there |
| --- | --- |
| **Chat** | Test any provider without opening another client. |
| **Client Config** | Connect Claude Code, Claude Desktop, and Codex, or undo it with **Restore**. Also shows the installed Claude Code versions. |
| **Dashboard** | See server status, the current provider, token usage, and speed for a chosen time range. |
| **Smart Routing** | Combine all providers into one model list, so you can change models without switching providers. See [Smart Routing](#smart-routing). |
| **Providers** | Add and edit providers. Click a card, then **Apply**, to switch. **Select** exports or deletes. |
| **Capabilities** | Set up local web search with Tavily or Parallel. See [External web search](#external-web-search). |
| **API Keys** | Create keys, limit them to certain providers, and see usage per key. Off by default. See [API keys](#api-keys). |
| **Logs** | Browse logs by page, inspect requests and replies, and export up to 100 selected rows across pages as a zip. Hidden when logging is off. |
| **Settings** | Edit `config.yaml`. Routing, concurrency, body logging and retention take effect on save. Restart after changing the server address or database. |

> **Note**: The dashboard is not accessible by directly opening `http://127.0.0.1:7575/ccrelay/` in a browser. Access is restricted to requests originating from within the VS Code extension or the desktop app, which include an internal header. Open the dashboard via the extension command or the desktop tray menu instead.

**Web UI**

![Client configuration](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

![Configure default models](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-2.webp)

![Capabilities — Tavily web search](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-capabilities-websearch-tavily.webp)

![Request Logs](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-1.webp)

![Log Details](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-3.webp)

**Desktop app**

![Desktop — Dashboard](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-1.webp)

![Desktop — Provider list](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

### Muse Code Agent

**Desktop only · Experimental · Off by default.** Muse requires both the desktop dashboard and the desktop proxy. If the VS Code extension is running the proxy, stop it there and start it from the desktop app. Both the extension and desktop app retain Agent and Playground.

Ask the model you already use in CCRelay to investigate recent failures, then return to the same task later. No separate Meta login or provider key is needed. If the switch is missing, your build may not include the experiment yet.

| In Chat | Best for | History |
| --- | --- | --- |
| Playground | Test a protocol or send an image to a compatible model | Dashboard storage, without image payloads |
| Agent | Ask quick questions using built-in tools and session notes | Dashboard storage |
| Muse Code Agent (desktop only) | Run a multi-step task with tool approvals and resume it after restarting | Separate sessions on the CCRelay host |

**Start a conversation**

1. Turn on **Settings → Experimental features → Muse Code Agent** (`experiments.museAgent: true`). This alone downloads nothing.
2. Open **Chat → Muse Code Agent** and select **Download and install**. CCRelay verifies the runtime and SDK from Meta and npm. The download is about 374–576 MiB depending on platform, plus room for caches.
3. Pick a model that supports tools from the active provider or Smart Routing. Try: “Which of the last 20 requests failed? Group them by model and status code.” The first startup can take tens of seconds.

![Muse Code Agent with a model picker, suggested tasks and context indicator](docs/screenshot-muse-agent-en.webp)

**What can Muse access?** It works in an isolated read-only workspace, not your project. Shell and file writes are disabled. Choose **Allow once** or **Reject** for a CCRelay tool request. Unanswered requests expire after two minutes. Messages and approved results go to your chosen model.

| Ask Muse to… | Data the CCRelay tool can return |
| --- | --- |
| Compare usage and cache hits | Request and token statistics for the last 24 hours |
| Find slow or failed requests | Up to 20 recent requests: time, provider, model, status, duration and token counts. No headers or bodies. |
| Look up a public error message | Search results if you configured web search in **Capabilities**. The search service receives the query. |

**Context** shows tokens used against the model window, not the bill. Muse uses the provider’s model defaults, not Codex overrides. One turn can make several billable model requests, including background checks. The counter shows requests this turn. A model that answers in Playground may still have trouble calling tools.

**Resume or free space**

- Use the history menu to resume. If the route is unavailable, switch back to the original provider or choose **New** to use a different model. Only one Muse task can run at a time.
- **Stop** interrupts the turn. **Shut down** stops Muse, as does ten minutes of inactivity. Turning off the experiment also hides the tab. Neither action uninstalls Muse.
- **Remove resources** in Chat or Settings stops Muse and deletes CCRelay’s downloads and caches. Your other Muse installations and conversations stay intact. Reinstall to resume.
- **Delete conversation** permanently removes the selected transcript and its Muse session data. [Proxy logs](#logging) have separate retention rules.

[Technical notes: installation, permissions, storage and troubleshooting](docs/muse-code-agent.md)

---

## Configuration

All settings are in `~/.ccrelay/config.yaml`, which is created on first launch.

- **Your values always win.** Anything you leave out uses the default.
- **Lists** (`routing.forward`, `routing.block`, `concurrency.routes`) are combined: your rows come first, then the defaults. Set a list to `[]` to keep it empty.

> YAML config supports both `camelCase` and `snake_case` keys.

### Server

| Setting            | Default     | Description                                                              |
| ------------------ | ----------- | ------------------------------------------------------------------------ |
| `server.port`      | `7575`      | Proxy server port                                                        |
| `server.host`      | `127.0.0.1` | Bind address. `127.0.0.1` is local only; `0.0.0.0` allows other machines. Any other address can be entered as a custom host. |
| `server.autoStart` | `true`      | VS Code only: auto-start the proxy when the extension loads. The desktop app always starts the proxy. |
| `server.locale`    | `""`        | Web UI language (`"en"`, `"zh"`, `"ja"`, or `"ko"`). First visit shows a picker if unset. |
| `server.apiBearerToken` | generated | Management token for `/ccrelay/api/*`. Created on first launch. Keep it private. |

### Providers

| Setting           | Default    | Description              |
| ----------------- | ---------- | ------------------------ |
| `defaultProvider` | empty      | Default provider ID. Empty until you add a provider |
| `providers`       | `{}`       | Provider map (see below). New installs start with no providers |

Each provider supports:

| Field          | Default           | Description                                                                              |
| -------------- | ----------------- | ---------------------------------------------------------------------------------------- |
| `name`         | —                 | Display name                                                                             |
| `baseUrl`      | —                 | API base URL                                                                             |
| `mode`         | `"inject"`        | `passthrough` (keep auth) or `inject` (replace auth). New providers default to `inject` |
| `providerType` | `"anthropic"`     | `"anthropic"` (Anthropic Messages), `"openai"` (OpenAI Chat + Responses), `"openai_chat"` (OpenAI Chat), or `"openai_responses"` (OpenAI Responses). Older versions reject `openai_responses`. |
| `platformRule` | `auto`            | Optional. `auto` matches by hostname. A rule id (`glm`, `xiaomimimo`, `xiaomimimo-token-plan`, `minimax`, `azure-openai`, `gemini`, `deepseek`, `longcat`, `xai`) forces that rule. `none` applies no platform rule. YAML also accepts `platform_rule`. |
| `openaiCompat` | —                 | Optional legacy field. `azure_openai` still applies Azure Chat shaping when `platformRule` is unset and the hostname does not match. Prefer `platformRule`. |
| `singleLeadingSystem` | —          | Optional. When `true`, Chat Completions requests merge every system and developer message into one and place it first. YAML also accepts `single_leading_system`. |
| `apiKey`       | —                 | API key for inject mode. Supports `${ENV_VAR}`.                                          |
| `authHeader`   | `"authorization"` | Auth header name                                                                         |
| `modelMap`     | —                 | Model name mappings (`[{pattern, model}]`, wildcards supported)                          |
| `vlModelMap`   | —                 | Vision model mappings (for multimodal requests)                                          |
| `headers`      | —                 | Custom request headers                                                                   |
| `enabled`      | `true`            | Enable/disable                                                                           |

### Smart Routing

Smart Routing combines the models of all enabled providers into one list and sends each request to the provider that has the model.

- **Turn it on** with the top card on the **Providers** tab.
- **Turn it off** by selecting a provider card and clicking **Apply**. Only one of the two can be active: Smart Routing, or a single provider.
- **Adjust it** on the **Smart Routing** tab: alias prefix, excluded models, custom rules, and models requested without a provider prefix.

| Setting                          | Default         | Description                                                                                    |
| -------------------------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| `smartRouting.enabled`           | `false`         | Enable on the Providers tab. Aggregate provider models and route by `<providerId>:<modelId>`   |
| `smartRouting.aliasPrefix`       | `"claude-"`     | Prefix for canonical alias ids (`claude-{8 hex}`) when client sends `x-ccrelay-model-alias`       |
| `smartRouting.exclude`           | —               | Wildcard list of public model ids left out of `/v1/models` and not routed. Requests that would use an excluded id are rejected |
| `smartRouting.include`           | —               | When set, only matching public ids are exposed (mutually exclusive with exclude)               |
| `smartRouting.modelsCache.ttlSeconds` | `600`      | Upstream models list cache TTL for non-custom providers                                        |
| `smartRouting.bareModelFallback.mode` | `first-match` | When client sends a bare model id (no prefix), match first provider in YAML order or reject |
| `smartRouting.modelRules`           | —               | Custom rules (`pattern`, `provider`, `model`) matched before the catalog; not exposed in `/v1/models` |

### Routing

| Setting           | Default                                | Description                                                                                                                    |
| ----------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `configVersion`   | `"0.3.7"`                              | Config schema version. Older configs auto-upgraded on startup. From 0.3.7, unused factory Official is removed on upgrade. |
| `routing.forward` | `[{path, provider}]`                   | Forward rules — first match wins. `provider: "auto"` = Smart Routing when it is on (unknown models → 404), otherwise the current provider. Unmatched → 404. |
| `routing.block`   | `[{path, response, code, condition?}]` | Block rules — return custom response. Optional `condition.providers` (allowlist) and `condition.providerNot` (exclusion list). |

### Concurrency

| Setting                       | Default | Description                                                                                                  |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| `concurrency.enabled`         | `true`  | Enable request queue                                                                                         |
| `concurrency.maxWorkers`      | `3`     | Max concurrent requests                                                                                      |
| `concurrency.maxQueueSize`    | `100`   | Max queued requests (0 = unlimited)                                                                          |
| `concurrency.requestTimeout`  | `0`     | Max seconds a request waits in the queue for a free worker; returns 503 (0 = unlimited)                      |
| `concurrency.upstreamTimeout` | `600`   | Abort when the upstream sends nothing for this many seconds, before or during the response; returns 504 (0 = off) |
| `concurrency.routes`          | `[]`    | Per-route queue config (by `pattern`)                                                                        |

### API keys

API keys let you decide who can use the proxy, limit each key to certain providers, and see usage per key. They are optional and off by default. While they are off, CCRelay does not check the key a client sends.

These are CCRelay's own keys (`sk-ccrelay-…`). They are separate from the API keys you get from a provider.

#### Turn on API keys

1. On the **API Keys** tab, click **Create key**. Enter a name, then allow all providers or only the ones you select.
2. Turn on **Enable API key authentication**. From now on, a request without a valid key gets a 401 error, even from this computer.
3. In **Client configuration**, choose the key in the API key section and write it into each client. Restart the client if it needs it.

Clients stop working between steps 2 and 3, so do them together.

#### Where keys are used

| Path                                     | What it is                | What it needs                                                      |
| ---------------------------------------- | ------------------------- | ------------------------------------------------------------------ |
| `/v1/…`, `/openai/…`, `/anthropic/…`     | Model requests            | An API key, when the feature is on                                 |
| `/ccrelay/api/…`                         | Management API            | The management token (`server.apiBearerToken`). API keys are rejected |
| `/ccrelay/`                              | Dashboard                 | Open it from the desktop app or VS Code. API keys are not used     |

The management token also works for model requests, with access to every provider. The **Chat** tab uses it, so Chat does not count toward any key.

#### Send a key from another tool

| Header                          | Use it for                                                        |
| ------------------------------- | ----------------------------------------------------------------- |
| `Authorization: Bearer <key>`   | OpenAI-style clients, Codex, and Claude Code                      |
| `x-api-key: <key>`              | Anthropic-style clients                                           |
| `x-ccrelay-api-key: <key>`      | `passthrough` providers. Checked first if several headers are sent |

```bash
curl http://127.0.0.1:7575/openai/models \
  -H "Authorization: Bearer sk-ccrelay-your-key"
```

**Passthrough providers** use the client's own login in `Authorization`, so the CCRelay key needs its own header. That login is forwarded to the upstream, and Anthropic, OpenAI, and similar services may treat it as a non-standard client. For Claude Code, remove `ANTHROPIC_AUTH_TOKEN` from `~/.claude/settings.json` and add:

```json
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ccrelay-api-key: sk-ccrelay-your-key"
  }
}
```

#### Errors and usage

| You see                              | Why                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| 401                                  | The key is missing, wrong, or disabled                                       |
| 403                                  | The key is not allowed to use the provider that would answer                 |
| Fewer models with Smart Routing on   | The list only shows models from providers the key may use                     |

The **API Keys** tab shows requests, errors, and tokens for each key, by provider, model, and day. Usage is recorded even when log bodies are off. **Reset stats** on the Dashboard clears it.

#### Settings

| Setting           | Default | Description                                                                                                                  |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `apiKeys.enabled` | `false` | Require a valid key for model requests                                                                                       |
| `apiKeys.keys`    | `[]`    | Your keys, stored as plain text: `id`, `name`, `key`, `enabled`, `allowAllProviders`, `providers`, `createdAt`. Use the tab to create them |

### Logging

| Setting                          | Default    | Description                                                                                          |
| -------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| `logging.storeBodies`            | `true`     | Store request/response bodies in the Logs tab. Token and performance metrics are recorded separately |
| `logging.maxBodyBytes`           | `1048576`  | Bytes per body (0 = unlimited). Set in MiB under Settings → Logging. Oversized requests favor recent messages. |
| `logging.retention.maxAgeDays`   | `30`       | Delete logs older than this many days (0 = keep)                                                     |
| `logging.retention.metricsMaxAgeDays` | `maxAgeDays` | Days to keep usage and performance metrics (0 = keep indefinitely) |
| `logging.retention.maxRows`      | `10000`    | Keep at most this many logs (0 = unlimited)                                                          |
| `logging.retention.maxSizeMB`    | `256`      | SQLite only: trim oldest logs to fit, keeping the newest request (0 = unlimited)                     |
| `logging.database.type`          | `"sqlite"` | `"sqlite"` or `"postgres"`                                                                           |

`logging.enabled` is deprecated. If `storeBodies` is unset, `enabled` is used as a fallback.

Retention runs about a minute after startup and then every hour. SQLite files shrink in the background after cleanup. You can also review storage use and run cleanup with the saved limits in **Settings → Logging**.

**SQLite:**

| Setting                               | Default | Description                                            |
| ------------------------------------- | ------- | ------------------------------------------------------ |
| `logging.database.path`               | `""`    | DB file path (empty = `~/.ccrelay/logs.db`)            |
| `logging.database.sqlite3_executable` | `""`    | Path to `sqlite3` binary (empty = resolve from `PATH`) |

If `sqlite3` cannot be resolved, the proxy runs without log persistence (warning in logs).

**PostgreSQL:**

| Setting                     | Default     | Description                      |
| --------------------------- | ----------- | -------------------------------- |
| `logging.database.host`     | `localhost` | Server host                      |
| `logging.database.port`     | `5432`      | Server port                      |
| `logging.database.name`     | `ccrelay`   | Database name                    |
| `logging.database.user`     | `""`        | Username                         |
| `logging.database.password` | `""`        | Password (supports `${ENV_VAR}`) |
| `logging.database.ssl`      | `false`     | Enable SSL                       |

### External web search

Optional **local handling** of Anthropic-style **web search** (server tool) requests for selected providers. CCRelay can run live retrieval through **[Tavily](https://tavily.com/)** or **[Parallel](https://parallel.ai/)**, then return a synthesized assistant response for that turn so the upstream chat model does not need to implement the tool itself.

| Setting                         | Description                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `webSearch.enabled`             | Master switch (`true` / `false`). When omitted, non-empty `providers` means on. |
| `webSearch.providers`           | Provider IDs (keys under `providers:`) assigned to web search (kept when disabled). |
| `webSearch.defaultSearchBackend` | Optional: `tavily` or `parallel` (defaults when not inferred per request). |

#### Tavily

| Setting                         | Description                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `webSearch.tavily.apiKey`       | Tavily API key. Supports `${ENV_VAR}`.                        |
| `webSearch.tavily.searchDepth` | `basic` or `advanced` (optional).                             |
| `webSearch.tavily.maxResults`  | Number of results, 1–10 (optional).                           |

#### Parallel

| Setting                         | Description                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `webSearch.parallel.apiKey`     | Parallel API key. Supports `${ENV_VAR}`.                      |
| `webSearch.parallel.mode`       | `turbo`, `basic`, or `advanced` (optional; default `basic`).  |
| `webSearch.parallel.maxResults` | Number of results, 1–10 (optional).                           |
| `webSearch.parallel.publishedAfter` | Optional RFC 3339 date (`YYYY-MM-DD`) for freshness filter. |
| `webSearch.parallel.location`   | Geo target: any ISO 3166-1 alpha-2 code (e.g. `us`, `cn`, `gb`); omit for auto. Unsupported codes may be ignored by Parallel. |
| `webSearch.parallel.includeDomains` | Optional allow-list of domains (YAML array).                |
| `webSearch.parallel.excludeDomains` | Optional block-list of domains (YAML array).                |
| `webSearch.parallel.liveFetch`  | Optional: enable live fetch when cache is stale (higher latency). |
| `webSearch.parallel.maxCharsPerResult` | Optional excerpt size limit per result URL.              |

You may use the top-level key `web_search` instead of `webSearch` (same nested shape).

```yaml
webSearch:
  tavily:
    apiKey: "${TAVILY_API_KEY}"
    searchDepth: basic
    maxResults: 5
  defaultSearchBackend: tavily
  enabled: true
  providers:
    - my-provider
```

Set `enabled: false` to turn off web search without clearing the `providers` preset list.

Edit the same fields from the dashboard **Capabilities** tab.

### Full Example

```yaml
configVersion: "0.3.7"

server:
  port: 7575
  host: "127.0.0.1"
  autoStart: true

providers:
  glm:
    name: "Z.AI-GLM-5"
    baseUrl: "https://api.z.ai/api/anthropic"
    mode: "inject"
    apiKey: "${GLM_API_KEY}"
    modelMap:
      - pattern: "claude-opus-*"
        model: "glm-5"
      - pattern: "claude-sonnet-*"
        model: "glm-5"
      - pattern: "claude-haiku-*"
        model: "glm-4.7"
    enabled: true

  gemini:
    name: "Gemini"
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai"
    providerType: "openai_chat"
    mode: "inject"
    apiKey: "${GEMINI_API_KEY}"
    modelMap:
      - pattern: "claude-*"
        model: "gemini-2.5-pro"
    enabled: true

defaultProvider: "glm"

routing:
  forward:
    - path: "/v1/messages"
      provider: "auto"
    - path: "/v1/chat/completions"
      provider: "auto"
    - path: "/v1/responses"
      provider: "auto"
    - path: "/v1/models"
      provider: "auto"
    - path: "/v1/messages/count_tokens"
      provider: "auto"
  block:
    - path: "/api/event_logging/*"
      response: ""
      code: 200
    - path: "/v1/messages/count_tokens"
      response: '{"input_tokens": 0}'
      code: 200

concurrency:
  enabled: true
  maxWorkers: 3
  maxQueueSize: 100
  requestTimeout: 0
  upstreamTimeout: 600

apiKeys:
  enabled: false
  keys: []

logging:
  storeBodies: true
  maxBodyBytes: 1048576
  retention:
    maxAgeDays: 30
    maxRows: 10000
    maxSizeMB: 256
  database:
    type: "sqlite"
    path: ""
```

---

## API Endpoints

Use these endpoints to control CCRelay from a script. Every `/ccrelay/api/…` request needs the management token, which is `server.apiBearerToken` in `~/.ccrelay/config.yaml`. [API keys](#api-keys) do not work here.

```bash
curl http://127.0.0.1:7575/ccrelay/api/status \
  -H "Authorization: Bearer <management token>"
```

| Endpoint                        | Method     | Description                    |
| ------------------------------- | ---------- | ------------------------------ |
| `/ccrelay/api/status`           | GET        | Proxy status and event-loop lag |
| `/ccrelay/api/providers`        | GET        | List providers                 |
| `/ccrelay/api/switch/{id}`      | GET        | Switch to provider             |
| `/ccrelay/api/switch`           | POST       | Switch provider (JSON body)    |
| `/ccrelay/api/providers/export` | POST       | Export providers by ID         |
| `/ccrelay/api/providers/import` | POST       | Import providers (merge by ID) |
| `/ccrelay/api/queue`            | GET        | Queue statistics and event-loop lag |
| `/ccrelay/api/logs`             | GET        | Request logs                   |
| `/ccrelay/api/config`           | GET, PATCH | Read/write config sections     |
| `/ccrelay/api/muse` | GET, POST | [Muse status, resources and session actions](docs/muse-code-agent.md#management-api) |
| `/ccrelay/api/muse/events` | GET | Live Muse session updates (SSE) |
| `/ccrelay/api/api-keys`         | GET, PATCH, POST | List keys, turn the feature on or off, or create a key |
| `/ccrelay/api/api-keys/{id}`    | PATCH, DELETE | Edit or delete a key        |
| `/ccrelay/api/api-keys/{id}/secret` | GET    | Full key value for View and Copy |
| `/ccrelay/api/api-keys/usage`   | GET        | Usage summary for every key    |
| `/ccrelay/api/api-keys/{id}/usage` | GET     | Usage detail for one key       |
| `/ccrelay/ws`                   | WebSocket  | Follower sync                  |
| `/ccrelay/`                     | GET        | Web UI dashboard               |

Other paths are model requests. They follow the `routing.forward` rules, and a path with no matching rule returns 404. See [OpenAI Format Conversion](#openai-format-conversion) for the supported paths.

---

## Commands

| Command                  | ID                       | Description        |
| ------------------------ | ------------------------ | ------------------ |
| CCRelay: Show Menu       | `ccrelay.showMenu`       | Show main menu     |
| CCRelay: Switch Provider | `ccrelay.switchProvider` | Provider picker    |
| CCRelay: Start Server    | `ccrelay.startServer`    | Start server       |
| CCRelay: Stop Server     | `ccrelay.stopServer`     | Stop server        |
| CCRelay: Open Settings   | `ccrelay.openSettings`   | Extension settings |
| CCRelay: Show Logs       | `ccrelay.showLogs`       | Output logs        |
| CCRelay: Clear Logs      | `ccrelay.clearLogs`      | Clear output logs  |
| CCRelay: Open Dashboard  | `ccrelay.openWebUI`      | Web dashboard      |

---

## Development

```bash
npm run compile        # Type-check
npm run watch          # Watch & recompile
npm run lint           # Lint
npm run format         # Format
npm run test           # Unit tests
npm run test:integration
npm run test:all
npm run test:coverage
npm run package        # Build VSIX
npm run build:dev      # Dev build
npm run build:prod     # Prod build

# Electron desktop app
npm run desktop:start
npm run desktop:pack:mac
npm run desktop:pack:win
```

### Project Structure

```
ccrelay/
├── packages/
│   ├── core/              # Shared runtime (proxy, config, converters)
│   ├── vscode/            # VS Code extension
│   └── desktop/           # Electron desktop app
├── web/                   # Web UI (React + Vite)
├── tests/                 # Vitest unit + integration
├── scripts/               # Build & packaging helpers
└── dists/                 # Packaged .vsix
```

---

## File Locations

| File     | Location                                                 | Description                |
| -------- | -------------------------------------------------------- | -------------------------- |
| Config   | `~/.ccrelay/config.yaml`                                 | Main config (auto-created) |
| State    | `~/.ccrelay/state.json`                                  | Active provider ID         |
| IPC lock | `~/.ccrelay/ccrelay-lock.sock` (Unix) / named pipe (Win) | Leader election            |
| Log DB   | `~/.ccrelay/logs.db`                                     | Request logs (Leader only) |
| Muse resources | `~/.ccrelay/experiments/muse/resources/` | Downloaded runtime, SDK and isolated environment |
| Muse conversations | `~/.ccrelay/experiments/muse/threads/` | Transcripts and native session data, one directory per conversation |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local tests, the daily test report, and manual coexistence checks.

Issues and Pull Requests are welcome!

---

## Acknowledgments

CCRelay is developed with AI coding assistants ([Cursor](https://cursor.com) and
[Claude Code](https://claude.ai/code)).
The maintainers design, review, and test every release.

---

## License

[MIT License](LICENSE)

Copyright (c) 2026 [infLab](https://github.com/inflaborg)
