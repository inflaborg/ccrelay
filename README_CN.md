# CCRelay

[![Latest release](https://img.shields.io/github/v/release/inflaborg/ccrelay)](https://github.com/inflaborg/ccrelay/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/inflaborg/ccrelay/total)](https://github.com/inflaborg/ccrelay/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Daily tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Finflaborg%2Fccrelay%2Ftest-reports%2Fbadge.json)](https://github.com/inflaborg/ccrelay/tree/test-reports)

**在 Claude Code、Claude Desktop 和 ChatGPT 桌面应用（ChatGPT Work 与 Codex）中使用第三方模型。**

**CCRelay** 是免费开源的 macOS / Windows 桌面应用。它让 **Claude Code**、**Claude Desktop**（第三方推理与 Cowork）、**ChatGPT 桌面应用**（ChatGPT Work 与 Codex）以及 **Codex CLI** 使用 GLM、Kimi、DeepSeek、Gemini、Qwen、MiniMax、小米 MiMo 等第三方模型，或任意 OpenAI / Anthropic 兼容接口。继续用你熟悉的客户端，在一个地方切换模型。本地代理自动在 Anthropic 与 OpenAI 格式之间转换。另提供 VS Code 扩展。

**下载**：[最新版本](https://github.com/inflaborg/ccrelay/releases/latest) —— macOS `.dmg`（Apple 芯片、Intel）· Windows `.exe`（x64、arm64）· VS Code 扩展见 [Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) 与 [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode)

**项目官网**：[https://ccrelay.inflab.org](https://ccrelay.inflab.org) · **[English Documentation](./README.md)** · **[日本語](./README_JA.md)** · **[한국어](./README_KO.md)**

![CCRelay 桌面应用 —— 提供商列表](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

---

## 目录

- [支持的客户端](#支持的客户端)
- [三步上手](#三步上手)
- [核心特性](#核心特性)
- [常见问题](#常见问题)
- [隐私与本机数据](#隐私与本机数据)
- [支持的提供商](#支持的提供商)
- [安装](#安装)
- [手动配置](#手动配置)
- [客户端对接](#客户端对接)
- [使用指南](#使用指南)
  - [多实例模式](#多实例模式)
  - [Provider 模式](#provider-模式)
  - [模型映射](#模型映射)
  - [Claude Desktop / Cowork 模型 ID 限制](#claude-desktop--cowork-模型-id-限制)
  - [OpenAI 格式转换](#openai-格式转换)
  - [Web UI 管理界面](#web-ui-管理界面)
  - [Muse Code Agent（仅桌面版）](#muse-code-agent)
- [配置](#配置)
  - [API 密钥](#api-密钥)
  - [外部联网搜索](#外部联网搜索)
- [API 端点](#api-端点)
- [命令](#命令)
- [开发](#开发)
- [文件位置](#文件位置)
- [许可证](#许可证)

---

## 支持的客户端

| 客户端                                             | 接入方式                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| **Claude Code**（CLI 与 IDE 扩展）                 | 客户端配置 → Claude Code → 应用                                      |
| **Claude Desktop**（第三方推理、Cowork）           | 客户端配置 → Claude Desktop → 应用，然后重启 Claude Desktop          |
| **Codex CLI**                                      | 客户端配置 → Codex → 应用，然后重启 Codex                            |
| **ChatGPT 桌面应用**（ChatGPT Work、Codex）        | 与 Codex CLI 共用 `~/.codex/config.toml`：点应用，然后重启 ChatGPT 桌面应用 |
| 任何可自定义 Anthropic 或 OpenAI 地址的工具        | `http://127.0.0.1:7575/anthropic` 或 `http://127.0.0.1:7575/openai`  |

各客户端的详细说明见[客户端对接](#客户端对接)。

---

## 三步上手

1. **安装桌面应用。** 从 [Releases](https://github.com/inflaborg/ccrelay/releases/latest) 下载并打开，本地代理会在 `http://127.0.0.1:7575` 启动。
2. **添加提供商。** 打开 **提供商 → 添加提供商**，选择预设（Azure OpenAI、xAI Grok、Gemini (AI Studio / Vertex AI)、GLM、小米 MiMo、DeepSeek、MiniMax、美团 LongCat、Astraflow）或填写任意 Base URL，粘贴 API Key，运行内置测试后创建。
3. **连接客户端。** 打开 **客户端配置**，选择 Claude Code、Claude Desktop 或 Codex，点击 **应用**。若上表注明需要重启，请重启该客户端。

之后要切换模型，选中另一张提供商卡片并点击 **应用**；或开启 **智能路由**，一次列出所有提供商的模型，直接在客户端里选择。客户端配置页的 **还原** 可撤销对客户端的修改。

![客户端配置](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

习惯编辑配置文件？见[手动配置](#手动配置)。

---

## 核心特性

**在现有客户端里用任意模型**

- 一个本地地址同时服务 Claude Code、Claude Desktop、Codex CLI 和 ChatGPT 桌面应用。
- 请求在 Anthropic Messages、OpenAI Chat Completions 与 OpenAI Responses 之间自动转换。
- 模型名支持通配符映射，并为 Claude Desktop 生成它能接受的 Claude 风格别名。
- 智能路由把所有提供商的模型汇总到一个列表，按模型把每个请求路由到对应提供商。

**不用手改配置文件**

- 提供商向导内置常用厂商预设和接口测试。
- 客户端配置一键写入各客户端的设置，可选写入 API 密钥，「还原」可撤销。
- 配置修改无需重启即可生效；仍可手动编辑 `~/.ccrelay/config.yaml`。
- 提供商可导出、导入为 JSON。

**看清每一次请求**

- 日志页显示每个请求的请求头和正文，可多选导出为 zip。
- 仪表盘显示 Token 用量、缓存命中率、首字延迟、输出速度和按提供商的图表。
- 在聊天页直接测试模型，或用可选的 [Muse Code Agent（仅桌面版）](#muse-code-agent) 排查请求问题，稍后继续任务。
- 可选本地联网搜索（Tavily 或 Parallel），为没有自带搜索的提供商补上。

**在你工作的地方运行**

- 桌面应用支持 macOS（Apple 芯片、Intel）和 Windows（x64、arm64），并自动更新。
- VS Code 扩展与桌面应用共用同一份配置和同一个代理。

---

## 常见问题

**如何在 Claude Desktop 中使用 GLM、Kimi 或 DeepSeek？**
在 CCRelay 中添加该提供商，然后点击 **客户端配置 → Claude Desktop → 应用**，并重启 Claude Desktop。CCRelay 会把 Claude Desktop 切换为第三方推理，并为每个模型生成 Claude 风格的别名，因为 Claude Desktop 会拒绝包含 `glm`、`kimi`、`deepseek` 等关键词的模型名。

**如何让 ChatGPT 桌面应用（ChatGPT Work 或 Codex）使用第三方模型？**
点击 **客户端配置 → Codex → 应用**。CCRelay 会写入 `~/.codex/config.toml` 和模型目录，Codex CLI 与 ChatGPT 桌面应用都读取这两个文件。重启 ChatGPT 应用后，在 ChatGPT Work 或 Codex 中从列表选择模型。

**有没有桌面工具，不用手动编辑 `settings.json` 或 `config.toml`？**
有。点击 **应用** 时，CCRelay 桌面应用会为 Claude Code、Claude Desktop 和 Codex 写好设置，**还原** 可撤销。

**如何退出 CCRelay，又不丢失其他设置？**
在 **客户端配置 → 还原** 中选择 **还原到接入前的配置**，只撤销当前值仍与 CCRelay 最后写入值相同的设置。你后来新增、修改或删除的内容都会保留，不会用备份覆盖整个文件。

没有备份也可以选择 **切回官方模型**。查看涉及的设置，确认后重启客户端。如果备份时已经在使用 CCRelay，该备份只能撤销后续修改，不能还原到接入前的状态。

本地备份保存在 `~/.ccrelay/backups/clients/`，可能包含 API 密钥，请勿分享。

**我的提供商只有 OpenAI 兼容接口，Claude Code 能用吗？**
能。CCRelay 会把 Claude Code 的 Anthropic 请求转换为 OpenAI Chat Completions 或 Responses，再把回复转换回来，工具调用也包括在内。

**切换提供商后需要重启客户端吗？**
Claude Code 在下一次请求时就会使用新的提供商。Codex CLI 和 ChatGPT 桌面应用需要重启才能重新加载模型列表。Claude Desktop 可能需要重启才能刷新模型列表。

**对话内容会被保存吗？**
会。普通聊天记录、Muse 会话和代理日志分开保存。即使关闭日志正文记录，聊天历史仍会保存。见[隐私与本机数据](#隐私与本机数据)。

**使用 CCRelay 本身需要 API 密钥吗？**
不需要，只需要提供商的 Key。如果想限制谁能使用代理，或按人、按工具统计用量，可以开启 [API 密钥](#api-密钥)。

**CCRelay 免费吗？**
免费。CCRelay 基于 MIT 许可证开源。

---

## 隐私与本机数据

| 项目         | CCRelay 的做法                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------- |
| 运行位置     | 在你的电脑上运行，代理默认只监听 `127.0.0.1`。                                                     |
| 对外连接 | 模型请求发往你配置的提供商。启用后，CCRelay 联网搜索使用 Tavily 或 Parallel。检查更新时访问 GitHub Releases，安装 Muse 时访问 Meta 和 npm。 |
| 聊天记录 | Agent 和 Playground 使用管理界面的本地存储。Muse 在运行代理的电脑上单独保存文件。删除对话不会清除代理日志或提供商留存的数据。 |
| 遥测         | 无。                                                                                               |
| 请求日志     | 默认把请求与响应正文保存在 `~/.ccrelay/logs.db`，便于在日志页查看。旧日志超过 30 天、10,000 条或 256 MB 时会被清理。 |
| 关闭日志     | 设置 `logging.storeBodies: false`，或在设置页关闭。Token 与速度统计单独保存，不受影响。            |
| 删除数据     | 日志页的 **清空全部** 删除已保存的正文；仪表盘的 **复位统计** 删除用量数据。                       |
| API 密钥     | 提供商的 Key 和 CCRelay 密钥都保存在 `~/.ccrelay/config.yaml`。提供商的 Key 可用 `${ENV_VAR}` 引用环境变量，避免写入文件。日志中的请求头会隐藏密钥。 |

---

## 支持的提供商

提供商向导内置 Azure OpenAI、xAI Grok、Gemini (AI Studio / Vertex AI)、Z.ai GLM、小米 MiMo、DeepSeek、MiniMax、美团 LongCat、Astraflow（UCloud）预设。其他任意 OpenAI / Anthropic 兼容接口（如 Kimi、Qwen、OpenRouter 或自建网关）填写自定义 Base URL 即可使用。

**Google Gemini：** AI Studio 密钥请选择 **Gemini（AI Studio）**，Google Cloud AI Platform 密钥请选择 **Gemini（Vertex AI）**。后者使用原生 Gemini 接口，不需要填写项目 ID 或地区。先用 Gemini 3.8 Flash 测试连接，再按项目权限添加其他模型。

### 供应商接口（按主机名）

各品牌的模型 ID 和接口地址见[供应商预设](docs/provider-presets.md)。 CCRelay 根据 `baseUrl` 中的主机名识别提供商。

- **表中列出的主机**：转换格式，并针对该厂商修正工具、消息和请求细节。
- **其他主机**：只转换格式，除非设置了 `platformRule`，或使用了「帮我选」。
- **客户端不必与提供商使用同一种格式。** 表中列出的是提供商支持的接口；两边不同时由 CCRelay 转换。
- **服务端联网搜索工具**一列表示提供商自己的哪个接口能联网搜索。

**示例：** Azure OpenAI 只能通过 Responses API 联网搜索。提供商类型为 **OpenAI Chat + Responses** 或 **OpenAI Responses** 时，使用 Chat Completions 的客户端同样可以搜索，因为 CCRelay 会把这类请求发到 Responses API。**OpenAI Chat** 的提供商会留在 Chat Completions。

| 提供商（目标主机）                                                    | Anthropic `/v1/messages` | OpenAI `/chat/completions` | OpenAI `/v1/responses` | 服务端联网搜索工具 |
| --------------------------------------------------------------------- | ------------------------ | -------------------------- | ---------------------- | ------------------ |
| **Z.ai GLM**（`api.z.ai`、`open.bigmodel.cn`）                        | 支持                     | 支持                       | 独立地址               | 仅 Anthropic 端点  |
| **小米 MiMo**（`api.xiaomimimo.com`）                                 | 支持                     | 支持                       | 支持                   | 仅 Chat            |
| **MiniMax**（`api.minimax.io`、`api.minimax.cn`、`api.minimaxi.com`） | 支持                     | 支持                       | 支持                   | Anthropic / Responses |
| **Google Gemini**（`generativelanguage.googleapis.com`，OpenAI 兼容） | 不支持                   | 支持                       | 不支持                 | 不支持             |
| **Azure OpenAI**（`*.cognitiveservices.azure.com`）                   | 不支持                   | 支持                       | 支持                   | 仅 Responses API   |
| **xAI Grok**（`api.x.ai`、`api.grok.com`）                            | 不支持                   | 支持                       | 支持                   | 仅 Responses API   |
| _其他主机_                                                            | _视情况_                 | _视情况_                   | _视情况_               | 仅通用转换         |

Azure 上的 Grok 使用 Azure OpenAI 这一行。把提供商指向 Azure 兼容主机，并把 `platformRule` 设为 `azure-openai`，CCRelay 才会应用 Grok 的工具修正。企业域名可在提供商表单或通用向导端点里点「帮我选」。测试会发送少量计费请求，并给出规则建议。

**截图示例（Claude Code 经 CCRelay）**

![Claude Code — 使用 GLM 服务端联网搜索工具](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-glm-web-search.webp)

![Claude Code — 使用小米 MiMo 服务端联网搜索工具](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-xiaomi-mimo-web-search.webp)

---

## 安装

### 桌面应用（推荐）

- 从 [GitHub Releases](https://github.com/inflaborg/ccrelay/releases/latest) 下载：
  - **macOS**：`CCRelay-<版本>-darwin-arm64.dmg`（Apple 芯片）或 `-darwin-x64.dmg`（Intel）
  - **Windows**：`CCRelay-<版本>-win32-x64.exe` 或 `-win32-arm64.exe`
- 应用常驻托盘（macOS 为菜单栏）。托盘 → **打开控制台** 打开管理界面；**打开日志目录** 打开 `~/.ccrelay/logs/` 下的运行诊断日志。
- 启动约 15 秒后检查一次更新，之后每 24 小时检查一次。托盘 → **Check for Updates…** 可立即检查；确认后下载并重启应用完成更新。
- 托盘 → **Update Channel** 可在 **Stable** 与 **Dev** 版本之间切换。
- 桌面应用与 VS Code 扩展共用 `~/.ccrelay/` 配置和正在运行的代理。

### VS Code 扩展

- 在 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) 或 [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode) 安装 **CCRelay**，或从 [Releases](https://github.com/inflaborg/ccrelay/releases) 下载 `.vsix` 后运行 `Extensions: Install from VSIX...`。
- 需要 VS Code 1.80.0 或更高版本。
- 通过 CCRelay 状态栏项或 `CCRelay: Switch Provider` 切换提供商；用 `CCRelay: Open Dashboard` 打开控制台。

### 从源码构建

```bash
git clone https://github.com/inflaborg/ccrelay.git
cd ccrelay
npm install
npm run build
npm run package        # 产出 dists/ccrelay-vscode-*.vsix
```

桌面版构建见[开发](#开发)。

---

## 手动配置

控制台中的所有设置都保存在 `~/.ccrelay/config.yaml`。如果你习惯编辑文件，可按以下步骤操作。

### 1. 添加提供商

编辑 `~/.ccrelay/config.yaml`（首次启动时自动创建）：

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

### 2. 将 Claude Code 指向 CCRelay

在 `~/.claude/settings.json` 中添加：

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

可选——按档位设置默认模型名（仅在需要覆盖 Claude Code 默认值时配置）：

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

也可以在 Web 面板 **客户端配置** 页中设置。建议的模型 ID 会跟随检测到的 Claude Code 版本，检测不到时使用上面这组 2.1.226 默认值。同一对话框还可以填写各模型在 `/model` 选择器中的描述和支持的能力。

### 3. 切换提供商

- 桌面应用或控制台：在 **提供商** 页选中提供商卡片，点击 **应用**
- VS Code：点击 CCRelay 状态栏项，或运行 `CCRelay: Switch Provider`
- 配置文件：修改 `config.yaml` 中的 `defaultProvider`（自动生效）

---

## 客户端对接

CCRelay 在同一端口（默认 **7575**）上提供 **Anthropic** 和 **OpenAI** 兼容路由。通过 URL 前缀选择协议：

| 客户端                                   | 协议      | Base URL                          |
| ---------------------------------------- | --------- | --------------------------------- |
| **Claude Code**                          | Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Claude Desktop**（第三方推理 / Cowork）| Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Codex CLI / ChatGPT 桌面应用**         | OpenAI    | `http://127.0.0.1:7575/openai`    |

直接使用 `http://127.0.0.1:7575` 时，legacy `/v1/...` 路径仍然有效。

如果开启了 [API 密钥](#api-密钥)，每个客户端还需要一个密钥。点击 **应用** 会自动写入。

### Claude Code

使用 **客户端配置 → Claude Code → 应用**，或参考[手动配置](#手动配置)中的 `~/.claude/settings.json` 配置项。

快速测试（仅当前终端）：

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:7575/anthropic
claude
```

### Claude Desktop（第三方推理与 Cowork）

**客户端配置 → Claude Desktop → 应用**（macOS 与 Windows）会把 Claude Desktop 切换为经 CCRelay 的第三方推理：网关地址 `http://127.0.0.1:7575/anthropic`、占位 API Key，以及 `x-ccrelay-model-alias` 请求头。完成后请重启 Claude Desktop。选择 **切回官方模型** 会让 Claude Desktop 回到官方模式，不删除配置列表。

如需手动设置，在 Claude Desktop 中打开 **Configure third-party inference**，填入上述网关地址和任意 API Key，并添加 `x-ccrelay-model-alias` 请求头。第三方模型名需要 Claude 风格的别名，见 [Claude Desktop / Cowork 模型 ID 限制](#claude-desktop--cowork-模型-id-限制)。

### Codex CLI 与 ChatGPT 桌面应用

Codex CLI 与 ChatGPT 桌面应用（ChatGPT Work 与 Codex）读取同一份 `~/.codex/config.toml`。使用 **客户端配置 → Codex → 应用**，或自行创建该文件：

```toml
model = "gpt-5.4-mini"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://localhost:7575/openai"
```

**应用**还会写入 `~/.codex/ccrelay-model-catalog.json`，也就是 Codex 在 `/model` 中显示的模型列表。

- **上下文与功能：** 在 **供应商 → 模型默认设置** 中为每个模型设置上下文窗口和支持的功能。CCRelay 会自动保存到 `~/.ccrelay/model-meta.json`。在 **客户端配置 → Codex → 查看与编辑** 中，可以单独为 Codex 调整这些设置和[自动压缩阈值](docs/codex-model-catalog.md)。
- **列出哪些模型：** 当前提供商的自定义模型（或精确的 `modelMap` 条目）。开启智能路由时，列出所有提供商中已路由的模型。
- **默认模型：** 将 `model` 设为列表中的某个 id。
- **推理档位：** low、medium、high（默认）或 xhigh。gpt-5.6 和 gpt-6 还支持 max。可用 `/model` 或 `config.toml` 中的 `model_reasoning_effort` 修改。
- **后台任务**（例如生成对话标题）使用列表中的第一个模型，可在 Codex 模型对话框的 **模型列表与后台任务 → 后台任务模型** 中指定。
- 点击应用或切换提供商后，请**重启** Codex CLI 或 ChatGPT 桌面应用，以重新加载列表。

---

## 使用指南

### 多实例模式

打开多个 VS Code 窗口时：

- 一个实例成为 **Leader** 并运行 HTTP 服务器，其余为 **Follower**
- Leader 通过 WebSocket 向 Follower 广播提供商变更
- Leader 退出时 Follower 自动接管
- 状态栏显示角色：`$(broadcast)` = Leader，`$(radio-tower)` = Follower

**日志**：请求日志仅由 Leader 持久化。Follower 的日志 API 调用代理到 Leader；若 Leader 不可达则返回 503。

**IPC 锁**（macOS: `~/.ccrelay/ccrelay-lock.sock`，Windows: 命名管道）协调 VS Code 和桌面应用之间的 Leader 选举。

### Provider 模式

| 模式          | 认证行为                  | 适用场景                           |
| ------------- | ------------------------- | ---------------------------------- |
| `passthrough` | 保留原始认证头            | 必须由客户端自己发送登录信息的场景 |
| `inject`      | 用提供商 API Key 替换认证 | 第三方提供商（GLM、OpenRouter 等） |

新建提供商默认使用 `inject`。只有客户端必须转发自己的登录信息时才用 `passthrough`。该登录信息会原样交给上游，Anthropic、OpenAI 等可能把它当成不规范客户端。

从 **0.3.7** 起，CCRelay 不再内置 Claude Official。请自行添加上游。升级时，只有出厂且未使用的 Official 会被删除。如果你改过它，或当前正在使用它，则会保留，并且可以像普通提供商一样禁用、改名或删除。

### 模型映射

用通配符将 Claude 模型名映射为提供商模型：

```yaml
modelMap:
  - pattern: "claude-opus-*"
    model: "glm-5"
  - pattern: "claude-sonnet-*"
    model: "glm-4.7"
```

**视觉模型映射**——为多模态请求单独配置：

```yaml
vlModelMap:
  - pattern: "claude-*"
    model: "vision-model"
```

`modelMap` 仅作用于请求体中的 `model` 字段。`GET /models` 响应不会被改写。

### Claude Desktop / Cowork 模型 ID 限制

Claude Desktop 1.7196.0 及以上版本会拒绝包含 `qwen`、`glm`、`kimi`、`deepseek` 等词的模型名。为此，CCRelay 给每个模型一个 Claude 风格的别名，例如 `glm-5.1` 对应 `claude-363a702b`。

**大多数人不需要做任何设置。** 提供商向导会生成别名，**客户端配置 → Claude Desktop → 应用** 会启用别名。

工作方式：

1. Claude Desktop 在每个请求中带上 `x-ccrelay-model-alias` 请求头，值任意。
2. CCRelay 在模型列表中返回别名。不带该请求头的客户端看到的是真实名称。
3. Claude Desktop 请求某个别名时，`modelMap` 把它换回真实名称。

#### 创建模型列表

在提供商编辑器中，**自定义模型快捷填写** 会替你生成列表、别名和模型映射。填写模型 ID 与展示名即可。还可以选择由哪个模型响应 Haiku、Sonnet 和 Opus，默认为第一个。

![自定义模型快捷填写](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-2.webp)

![自定义模型列表](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-1.webp)

#### 手动启用别名

如果不使用 **应用**，请在 Claude Desktop 中打开 **Configure third-party inference**，把 `x-ccrelay-model-alias` 添加到 **Gateway extra headers**。

![Cowork gateway extra headers](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/cowork-ccrelay-model-alias.webp)

#### 编辑配置文件

`customModelsList` 的每一行为 `真实模型 ID;展示名;别名`。展示名与 ID 相同时可留空。别名必须是 `claude-` 加一个不含连字符的词：`claude-a1b2c3d4` 可以，`claude-my-model` 不行。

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

| `modelMap` 规则                                      | 作用                                   |
| ---------------------------------------------------- | -------------------------------------- |
| `claude-363a702b` → `glm-5.1`                        | 把别名换回真实名称                     |
| `glm-5.1` → `glm-5.1`                                | 让真实名称继续可用，不被通配规则截走   |
| `claude-haiku-*`、`claude-sonnet-*`、`claude-opus-*` | 为每个 Claude 系列指定模型             |
| `claude-*`、`gpt-*`                                  | 把其他名称都发给第一个模型             |

手动编辑列表后，请在提供商编辑器中点击 **重建 modelMap**。只要对应模型还在，Haiku、Sonnet 和 Opus 的选择就会保留。你自己添加的其他通配规则（如 `gpt-*-mini`）需要重新添加。

### OpenAI 格式转换

`providerType` 表示上游接受的协议。所有提供商仍接受 Claude、Chat Completions 和 Responses 客户端。协议相同则透传，不同则转换，回复再转回客户端协议。只有 **OpenAI Chat + Responses**（`openai`）允许平台规则在 Chat 和 Responses 之间切换。其他类型严格按设置走。

CCRelay 接受三种请求格式。客户端格式由路径决定：

| 入站路径                                           | 客户端协议              |
| -------------------------------------------------- | ----------------------- |
| `/v1/messages`、`/anthropic/v1/messages`           | Anthropic Messages      |
| `/v1/chat/completions`、`/openai/chat/completions` | OpenAI Chat Completions |
| `/v1/responses`、`/openai/responses`                | OpenAI Responses API    |
| `/v1/models`、`/openai/models`                     | OpenAI 模型列表         |
| `/anthropic/v1/models`                             | Anthropic 模型列表      |

**何时转换**

| 情况                                   | 处理方式                                 |
| -------------------------------------- | ---------------------------------------- |
| 客户端与提供商格式相同                 | 直接透传，模型映射和认证仍然生效         |
| 两者格式不同                           | 请求和回复都会转换，包括工具调用         |
| 类型为 OpenAI Chat + Responses，且规则或模型需要另一种 OpenAI 接口 | 请求按 Chat 或 Responses 发出，回复再转回 |
| 模型列表（`GET /models`）格式不同      | 转换列表格式，提供商返回的错误保持原样   |

**流式输出**

回复会实时流式返回，大多数经过转换的回复也是如此。**OpenAI Responses** 的提供商对非搜索请求会边收边转。搜索请求，以及 OpenAI Chat + Responses 发往 Responses 的请求，会先缓冲再返回，以保证搜索结果块完整。CCRelay 需要先拿到完整回复才能转换时，转换后的回复也会在最后一次性返回。

**示例：OpenAI 兼容提供商（Gemini）**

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

### Web UI 管理界面

内置 Web 面板，通过命令面板 → `CCRelay: Open Dashboard`（VS Code）或托盘菜单 → **打开控制台**（桌面应用）访问。

| 页面 | 可以做什么 |
| --- | --- |
| **聊天** | 无需打开其他客户端，直接测试任意提供商。 |
| **客户端配置** | 连接 Claude Code、Claude Desktop 和 Codex，或用 **还原** 撤销。同时显示已安装的 Claude Code 版本。 |
| **仪表盘** | 按所选时间范围查看服务器状态、当前提供商、Token 用量和速度。 |
| **智能路由** | 把所有提供商合并成一个模型列表，换模型时无需切换提供商。见[智能路由](#智能路由)。 |
| **提供商** | 添加和编辑提供商。点击卡片再点 **应用** 即可切换。**选择** 用于导出或删除。 |
| **能力** | 用 Tavily 或 Parallel 设置本地联网搜索。见[外部联网搜索](#外部联网搜索)。 |
| **API 密钥** | 创建密钥、限制可用的提供商，并查看每个密钥的用量。默认关闭。见 [API 密钥](#api-密钥)。 |
| **日志** | 分页查看请求和响应，可跨页选择并导出为 zip（每次最多 100 条）。日志关闭时隐藏。 |
| **设置** | 编辑 `config.yaml`。路由、并发、日志正文与保留策略保存后立即生效。修改服务器地址或数据库后需重启。 |

> **注意**：直接在浏览器中打开 `http://127.0.0.1:7575/ccrelay/` 无法访问面板。面板仅允许来自 VS Code 扩展或桌面应用内部的请求（通过内部请求头验证）。请通过扩展命令或桌面托盘菜单打开面板。

**Web UI**

![Client configuration](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

![Configure default models](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-2.webp)

![Capabilities — Tavily 联网搜索配置](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-capabilities-websearch-tavily.webp)

![请求日志](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-1.webp)

![日志详情](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-3.webp)

**桌面应用**

![桌面 — 控制台](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-1.webp)

![桌面 — Provider 列表](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

### Muse Code Agent

**仅桌面版 · 实验性功能，默认关闭。** VS Code 扩展不提供 Muse。使用 Muse 时，请在桌面版中启动代理。如果代理正由 VS Code 扩展运行，请先停止扩展的代理服务，再从桌面版启动。两端均保留原有的 Agent 和 Playground。

你可以让 CCRelay 中已配置的模型排查最近的失败请求，稍后回到同一会话继续分析。无需单独登录 Meta，也不必重复填写提供商密钥。如果设置中没有开关，当前版本可能尚未包含此功能。

| 聊天模式 | 适合做什么 | 记录保存在哪里 |
| --- | --- | --- |
| Playground | 测试接口协议，或向支持图片的模型发送图片 | 管理界面的本地存储，不保存图片内容 |
| Agent | 使用内置工具和会话笔记快速问答 | 管理界面的本地存储 |
| Muse Code Agent（仅桌面版） | 分步执行任务，逐次审批工具请求，重启后继续对话 | 在运行 CCRelay 的电脑上单独保存会话 |

**开始对话**

1. 开启 **设置 → 实验性功能 → Muse Code Agent**（`experiments.museAgent: true`）。仅打开开关不会下载资源。
2. 进入 **聊天 → Muse Code Agent**，点击 **下载并安装**。CCRelay 会从 Meta 和 npm 下载并校验运行程序及 SDK。下载量因平台而异，约为 374–576 MiB，另需预留缓存空间。
3. 从当前提供商或智能路由中选择支持工具调用的模型。试着问：「最近 20 条请求中哪些失败了？按模型和状态码分组。」首次启动可能需要几十秒。

![Muse Code Agent 的模型选择、任务示例和上下文用量](docs/screenshot-muse-agent-zh.webp)

**Muse 能访问什么？** 它在独立的只读工作区运行，不使用你的项目目录，不能运行 Shell 或写入工作区文件。遇到 CCRelay 工具请求时，选择 **允许一次** 或 **拒绝**。两分钟内未确认会自动拒绝。对话和获准的工具结果会发送给所选模型。

| 想解决的问题 | CCRelay 工具能返回的数据 |
| --- | --- |
| 比较用量和缓存命中情况 | 过去 24 小时的请求与 Token 统计 |
| 找出耗时较长或失败的请求 | 最近最多 20 条请求的时间、提供商、模型、状态、耗时和 Token 数，不含请求头或正文 |
| 查找公开的报错说明 | 在 **能力** 中配置联网搜索后可返回搜索结果；搜索服务会收到查询词 |

**上下文** 显示已用 Token 数和上下文窗口大小，不代表账单。Muse 使用提供商的模型默认设置，不使用 Codex 专属设置。一次任务可能触发多次计费请求，包括后台检查。右下角显示本轮模型请求次数。模型能在 Playground 中正常回复，不代表一定能正确调用工具。

**继续会话或释放空间**

- 在历史列表中选择会话即可继续。如果原模型不可用，请切回原提供商，或点击 **新建** 改用其他模型。一次只能运行一个 Muse 任务。
- 输入框旁的 **停止** 会中断当前任务。**停止运行** 会关闭 Muse 进程，空闲 10 分钟后也会自动关闭。关闭实验功能还会隐藏标签页。这些操作都不会卸载 Muse。
- 在聊天页或设置中选择 **清理资源**，会停止 Muse，删除 CCRelay 下载的程序和缓存，不影响系统中已有的 Muse 或对话记录。重新安装后可继续对话。
- **删除此对话** 会永久删除选中的聊天记录及其 Muse 会话数据。[代理日志](#日志)按独立的保留规则清理。

[技术说明：安装、权限、存储和故障排查（英文）](docs/muse-code-agent.md)

---

## 配置

所有设置都在 `~/.ccrelay/config.yaml` 中，首次启动时自动创建。

- **始终以你写的值为准。** 没写的项使用默认值。
- **列表**（`routing.forward`、`routing.block`、`concurrency.routes`）会合并：你的条目在前，默认条目在后。想让列表保持为空，请设为 `[]`。

> YAML 配置同时支持 `camelCase` 和 `snake_case` 键名。

### 服务器

| 设置               | 默认值      | 描述                                                          |
| ------------------ | ----------- | ------------------------------------------------------------- |
| `server.port`      | `7575`      | 代理服务器端口                                                |
| `server.host`      | `127.0.0.1` | 绑定地址。`127.0.0.1` 仅本机可访问；`0.0.0.0` 允许其他机器访问。其他地址可自定义填写。 |
| `server.autoStart` | `true`      | 仅 VS Code：扩展加载时自动启动代理。桌面应用始终启动代理。 |
| `server.locale`    | `""`        | Web UI 语言（`"en"`、`"zh"`、`"ja"` 或 `"ko"`）。未设置时首次访问弹出选择器。 |
| `server.apiBearerToken` | 自动生成 | `/ccrelay/api/*` 的管理令牌。首次启动时创建，请勿外泄。 |

### 提供商

| 设置              | 默认值     | 描述                 |
| ----------------- | ---------- | -------------------- |
| `defaultProvider` | 空         | 默认提供商 ID。添加提供商之前为空 |
| `providers`       | `{}`       | 提供商配置（见下方）。新安装时为空 |

每个提供商支持：

| 字段           | 默认值            | 描述                                                                           |
| -------------- | ----------------- | ------------------------------------------------------------------------------ |
| `name`         | —                 | 显示名称                                                                       |
| `baseUrl`      | —                 | API 基础 URL                                                                   |
| `mode`         | `"inject"`        | `passthrough`（保留认证）或 `inject`（替换认证）。新建提供商默认为 `inject` |
| `providerType` | `"anthropic"`     | `"anthropic"`（Anthropic Messages）、`"openai"`（OpenAI Chat + Responses）、`"openai_chat"`（OpenAI Chat）或 `"openai_responses"`（OpenAI Responses）。旧版本不认识 `openai_responses`。 |
| `platformRule` | `auto`            | 可选。`auto` 按主机名匹配。规则 id（`glm`、`xiaomimimo`、`xiaomimimo-token-plan`、`minimax`、`azure-openai`、`gemini`、`deepseek`、`longcat`、`xai`）会强制使用该规则。`none` 不套用平台规则。YAML 也接受 `platform_rule`。 |
| `openaiCompat` | —                 | 可选的旧字段。未设置 `platformRule` 且主机名未匹配时，`azure_openai` 仍会做 Azure Chat 整形。建议改用 `platformRule`。 |
| `singleLeadingSystem` | —          | 可选。为 `true` 时，Chat Completions 请求会把全部 system 与 developer 合并成一条并放到最前。YAML 也接受 `single_leading_system`。 |
| `apiKey`       | —                 | inject 模式的 API Key。支持 `${ENV_VAR}`。                                     |
| `authHeader`   | `"authorization"` | 认证头名称                                                                     |
| `modelMap`     | —                 | 模型名映射（`[{pattern, model}]`，支持通配符）                                 |
| `vlModelMap`   | —                 | 视觉模型映射（用于多模态请求）                                                 |
| `headers`      | —                 | 自定义请求头                                                                   |
| `enabled`      | `true`            | 是否启用                                                                       |

### 智能路由

智能路由把所有已启用提供商的模型合并成一个列表，并把每个请求发给拥有该模型的提供商。

- **开启：** 使用 **提供商** 页顶部的卡片。
- **关闭：** 选中某个提供商卡片并点击 **应用**。智能路由与单个提供商只能启用其一。
- **调整：** 在 **智能路由** 页设置别名前缀、排除的模型、自定义规则，以及如何处理不带提供商前缀的模型。

| 设置                                  | 默认值          | 描述                                                                                 |
| ------------------------------------- | --------------- | ------------------------------------------------------------------------------------ |
| `smartRouting.enabled`                | `false`         | 在提供商页面启用。聚合各 provider 模型，按 `<providerId>:<modelId>` 路由             |
| `smartRouting.aliasPrefix`            | `"claude-"`     | canonical alias id 前缀（客户端带 `x-ccrelay-model-alias` 时返回 `claude-{8 hex}`）     |
| `smartRouting.exclude`                | —               | 从 `/v1/models` 隐藏、且不参与路由的 public id 通配符列表。命中被排除的 id 时请求会被拒绝 |
| `smartRouting.include`                | —               | 白名单（与 exclude 互斥）                                                            |
| `smartRouting.modelsCache.ttlSeconds` | `600`           | 非自定义 models list 的上游缓存 TTL（秒）                                            |
| `smartRouting.bareModelFallback.mode` | `first-match`   | 裸 model id（无前缀）时按 provider 排序首个匹配，或 reject                           |
| `smartRouting.modelRules`             | —               | 自定义规则（`pattern`、`provider`、`model`），优先于目录匹配；不出现在 `/v1/models`  |

### 路由

| 设置              | 默认值                                 | 描述                                                                                                   |
| ----------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `configVersion`   | `"0.3.7"`                              | 配置架构版本。低于该版本的配置在启动时自动升级。从 0.3.7 起，升级时会删除未使用的出厂 Official。 |
| `routing.forward` | `[{path, provider}]`                   | 转发规则——首条匹配生效。`provider: "auto"` = 开启智能路由时走智能路由（未知模型 → 404），否则为当前提供商。未匹配 → 404。 |
| `routing.block`   | `[{path, response, code, condition?}]` | 拦截规则——返回自定义响应。可选 `condition.providers`（白名单）和 `condition.providerNot`（排除列表）。 |

### 并发控制

| 设置                         | 默认值 | 描述                             |
| ---------------------------- | ------ | -------------------------------- |
| `concurrency.enabled`        | `true` | 启用请求队列                     |
| `concurrency.maxWorkers`     | `3`    | 最大并发数                       |
| `concurrency.maxQueueSize`   | `100`  | 最大队列大小（0 = 无限制）       |
| `concurrency.requestTimeout` | `0` | 请求在队列中等待空闲 worker 的最长秒数，超时返回 503（0 = 无限制） |
| `concurrency.upstreamTimeout` | `600` | 上游在响应前或响应中连续这么多秒没有数据就中止，返回 504（0 = 关闭） |
| `concurrency.routes`         | `[]`   | 按路由的队列配置（按 `pattern`） |

### API 密钥

API 密钥用来决定谁能使用代理、限制每个密钥可用的提供商，并查看每个密钥的用量。该功能可选，默认关闭。关闭时，CCRelay 不检查客户端发送的密钥。

这里指 CCRelay 自己的密钥（`sk-ccrelay-…`），与你从提供商处获得的 API Key 是两回事。

#### 开启 API 密钥

1. 在 **API 密钥** 页点击 **创建密钥**。填写名称，然后允许全部提供商，或只允许选中的提供商。
2. 打开 **启用 API 密钥认证**。从这时起，没有有效密钥的请求会收到 401 错误，本机发出的请求也不例外。
3. 在 **客户端配置** 页的 API 密钥区块中选择该密钥，并写入每个客户端。需要重启的客户端请重启。

第 2 步与第 3 步之间客户端无法使用，请连续完成。

#### 密钥用在哪里

| 路径                                 | 用途         | 需要什么                                                       |
| ------------------------------------ | ------------ | -------------------------------------------------------------- |
| `/v1/…`、`/openai/…`、`/anthropic/…` | 模型请求     | 功能开启时需要 API 密钥                                        |
| `/ccrelay/api/…`                     | 管理 API     | 管理令牌（`server.apiBearerToken`），不接受 API 密钥           |
| `/ccrelay/`                          | 管理界面     | 从桌面应用或 VS Code 打开，不使用 API 密钥                     |

管理令牌也可用于模型请求，并能访问所有提供商。**聊天** 页使用的就是它，因此聊天不计入任何密钥的用量。

#### 在其他工具中使用密钥

| 请求头                        | 适用场景                                               |
| ----------------------------- | ------------------------------------------------------ |
| `Authorization: Bearer <密钥>` | OpenAI 风格的客户端、Codex 和 Claude Code              |
| `x-api-key: <密钥>`           | Anthropic 风格的客户端                                 |
| `x-ccrelay-api-key: <密钥>`   | `passthrough` 提供商。同时发送多个请求头时最先检查它   |

```bash
curl http://127.0.0.1:7575/openai/models \
  -H "Authorization: Bearer sk-ccrelay-your-key"
```

**透传提供商**要用 `Authorization` 传递客户端自己的登录信息，因此 CCRelay 密钥需要单独的请求头。该登录信息会转发给上游，Anthropic、OpenAI 等可能把它当成不规范客户端。对于 Claude Code，请从 `~/.claude/settings.json` 中删除 `ANTHROPIC_AUTH_TOKEN`，并添加：

```json
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ccrelay-api-key: sk-ccrelay-your-key"
  }
}
```

#### 错误与用量

| 现象                       | 原因                                       |
| -------------------------- | ------------------------------------------ |
| 401                        | 密钥缺失、错误或已禁用                     |
| 403                        | 该密钥无权使用将要响应的提供商             |
| 开启智能路由后模型变少     | 列表只显示该密钥可用的提供商的模型         |

**API 密钥** 页按提供商、模型和日期显示每个密钥的请求数、错误数和 Token 数。即使不保存日志正文，用量也会记录。仪表盘上的 **复位统计** 会清除用量。

#### 设置项

| 设置              | 默认值  | 描述                                                                                                                         |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `apiKeys.enabled` | `false` | 模型请求必须携带有效密钥                                                                                                     |
| `apiKeys.keys`    | `[]`    | 你的密钥，以明文保存：`id`、`name`、`key`、`enabled`、`allowAllProviders`、`providers`、`createdAt`。请在页面中创建          |

### 日志

| 设置                     | 默认值     | 描述                                                                 |
| ------------------------ | ---------- | -------------------------------------------------------------------- |
| `logging.storeBodies`    | `true`     | 在日志页保存请求/响应正文。Token 与性能指标另行记录，不受此开关影响 |
| `logging.maxBodyBytes` | `1048576` | 每个正文的保存上限（字节，0 = 无限制）。可在「设置 → 日志」中用 MiB 调整；请求超限时优先保留最近的消息。 |
| `logging.retention.maxAgeDays` | `30` | 删除早于该天数的日志（0 = 不按时间删除） |
| `logging.retention.metricsMaxAgeDays` | `maxAgeDays` | 用量与性能指标的保留天数（0 = 永久保留） |
| `logging.retention.maxRows` | `10000` | 最多保留的日志条数（0 = 无限制） |
| `logging.retention.maxSizeMB` | `256` | 仅 SQLite：超限时按需删除最旧的日志，保留最新一条（0 = 无限制） |
| `logging.database.type`  | `"sqlite"` | `"sqlite"` 或 `"postgres"`                                           |

`logging.enabled` 已弃用。未设置 `storeBodies` 时回退到 `enabled`。

清理在启动约 1 分钟后执行，之后每小时一次。SQLite 文件在清理后于后台收缩。 也可以在 **设置 → 日志** 中查看存储占用，并按已保存的限制手动清理。

**SQLite：**

| 设置                                  | 默认值 | 描述                                        |
| ------------------------------------- | ------ | ------------------------------------------- |
| `logging.database.path`               | `""`   | 数据库文件路径（空 = `~/.ccrelay/logs.db`） |
| `logging.database.sqlite3_executable` | `""`   | `sqlite3` 二进制路径（空 = 从 `PATH` 解析） |

若无法解析 `sqlite3`，代理仍可运行但不持久化日志（日志中会给出警告）。

**PostgreSQL：**

| 设置                        | 默认值      | 描述                      |
| --------------------------- | ----------- | ------------------------- |
| `logging.database.host`     | `localhost` | 服务器主机                |
| `logging.database.port`     | `5432`      | 服务器端口                |
| `logging.database.name`     | `ccrelay`   | 数据库名                  |
| `logging.database.user`     | `""`        | 用户名                    |
| `logging.database.password` | `""`        | 密码（支持 `${ENV_VAR}`） |
| `logging.database.ssl`      | `false`     | 启用 SSL                  |

### 外部联网搜索

可选为指定提供商**在本地处理** Anthropic 形态的 **web search**（服务端工具）请求。CCRelay 可通过 **[Tavily](https://tavily.com/)** 或 **[Parallel](https://parallel.ai/)** 搜索 API 执行检索，并为该轮对话合成助手回复，上游对话模型自身无需实现该工具。

| 设置                             | 说明                                                         |
| -------------------------------- | ------------------------------------------------------------ |
| `webSearch.enabled`              | 总开关（`true` / `false`）。省略时，非空 `providers` 视为启用。 |
| `webSearch.providers`            | 分配网络搜索的 **提供商 ID**（关闭时仍保留预设列表）。       |
| `webSearch.defaultSearchBackend` | 可选：`tavily` 或 `parallel`（未按请求推断时使用的默认后端）。 |

#### Tavily

| 设置                           | 说明                                                       |
| ------------------------------ | ---------------------------------------------------------- |
| `webSearch.tavily.apiKey`      | Tavily API Key。支持 `${ENV_VAR}`。                        |
| `webSearch.tavily.searchDepth` | `basic` 或 `advanced`（可选）。                            |
| `webSearch.tavily.maxResults`  | 返回条数，1–10（可选）。                                   |

#### Parallel

| 设置                              | 说明                                                         |
| --------------------------------- | ------------------------------------------------------------ |
| `webSearch.parallel.apiKey`       | Parallel API Key。支持 `${ENV_VAR}`。                        |
| `webSearch.parallel.mode`         | `turbo`、`basic` 或 `advanced`（可选；默认 `basic`）。     |
| `webSearch.parallel.maxResults`   | 返回条数，1–10（可选）。                                     |
| `webSearch.parallel.publishedAfter` | 可选，RFC 3339 日期（`YYYY-MM-DD`）用于过滤发布时间。      |
| `webSearch.parallel.location`     | 地区：任意 ISO 3166-1 alpha-2 代码（如 `us`、`cn`、`gb`）；省略为自动。Parallel 不支持的代码可能被忽略。 |
| `webSearch.parallel.includeDomains` | 可选，仅包含这些域名（YAML 数组）。                        |
| `webSearch.parallel.excludeDomains` | 可选，排除这些域名（YAML 数组）。                          |
| `webSearch.parallel.liveFetch`    | 可选，缓存过期时实时抓取（延迟更高）。                       |
| `webSearch.parallel.maxCharsPerResult` | 可选，单条结果摘要字符上限。                            |

顶层键也可写为 `web_search`（嵌套字段形状相同）。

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

设置 `enabled: false` 可关闭网络搜索，且不会清空 `providers` 预设列表。

控制台 **能力** 页可编辑上述字段，无需手改文件。

### 完整配置示例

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

## API 端点

可以在脚本中用这些端点控制 CCRelay。每个 `/ccrelay/api/…` 请求都需要管理令牌，即 `~/.ccrelay/config.yaml` 中的 `server.apiBearerToken`。[API 密钥](#api-密钥)在这里无效。

```bash
curl http://127.0.0.1:7575/ccrelay/api/status \
  -H "Authorization: Bearer <管理令牌>"
```

| 端点                            | 方法       | 描述                     |
| ------------------------------- | ---------- | ------------------------ |
| `/ccrelay/api/status`           | GET        | 代理状态与事件循环延迟 |
| `/ccrelay/api/providers`        | GET        | 列出提供商               |
| `/ccrelay/api/switch/{id}`      | GET        | 切换到指定提供商         |
| `/ccrelay/api/switch`           | POST       | 切换提供商（JSON body）  |
| `/ccrelay/api/providers/export` | POST       | 按 ID 导出提供商         |
| `/ccrelay/api/providers/import` | POST       | 导入提供商（按 ID 合并） |
| `/ccrelay/api/queue`            | GET        | 队列统计与事件循环延迟 |
| `/ccrelay/api/logs`             | GET        | 请求日志                 |
| `/ccrelay/api/config`           | GET、PATCH | 读写配置节               |
| `/ccrelay/api/muse` | GET, POST | [Muse 状态、资源与会话操作](docs/muse-code-agent.md#management-api) |
| `/ccrelay/api/muse/events` | GET | Muse 会话实时更新（SSE） |
| `/ccrelay/api/api-keys`         | GET、PATCH、POST | 列出密钥、开关功能或创建密钥 |
| `/ccrelay/api/api-keys/{id}`    | PATCH、DELETE | 编辑或删除密钥        |
| `/ccrelay/api/api-keys/{id}/secret` | GET    | 查看和复制用的完整密钥值 |
| `/ccrelay/api/api-keys/usage`   | GET        | 所有密钥的用量汇总       |
| `/ccrelay/api/api-keys/{id}/usage` | GET     | 单个密钥的用量明细       |
| `/ccrelay/ws`                   | WebSocket  | Follower 同步            |
| `/ccrelay/`                     | GET        | Web UI 管理界面          |

其他路径都是模型请求，按 `routing.forward` 规则转发，没有匹配规则的路径返回 404。支持的路径见 [OpenAI 格式转换](#openai-格式转换)。

---

## 命令

| 命令                     | ID                       | 描述             |
| ------------------------ | ------------------------ | ---------------- |
| CCRelay: Show Menu       | `ccrelay.showMenu`       | 显示主菜单       |
| CCRelay: Switch Provider | `ccrelay.switchProvider` | 打开提供商选择器 |
| CCRelay: Start Server    | `ccrelay.startServer`    | 启动服务器       |
| CCRelay: Stop Server     | `ccrelay.stopServer`     | 停止服务器       |
| CCRelay: Open Settings   | `ccrelay.openSettings`   | 打开扩展设置     |
| CCRelay: Show Logs       | `ccrelay.showLogs`       | 查看输出日志     |
| CCRelay: Clear Logs      | `ccrelay.clearLogs`      | 清除输出日志     |
| CCRelay: Open Dashboard  | `ccrelay.openWebUI`      | 打开管理面板     |

---

## 开发

```bash
npm run compile        # 类型检查
npm run watch          # 监听并重新编译
npm run lint           # Lint
npm run format         # 格式化
npm run test           # 单元测试
npm run test:integration
npm run test:all
npm run test:coverage
npm run package        # 构建 VSIX
npm run build:dev      # 开发构建
npm run build:prod     # 生产构建

# Electron 桌面应用
npm run desktop:start
npm run desktop:pack:mac
npm run desktop:pack:win
```

### 项目结构

```
ccrelay/
├── packages/
│   ├── core/              # 共享运行时（代理、配置、转换器）
│   ├── vscode/            # VS Code 扩展
│   └── desktop/           # Electron 桌面应用
├── web/                   # Web UI（React + Vite）
├── tests/                 # Vitest 单元测试与集成测试
├── scripts/               # 构建和打包辅助脚本
└── dists/                 # 打包的 .vsix
```

---

## 文件位置

| 文件       | 位置                                                    | 说明                       |
| ---------- | ------------------------------------------------------- | -------------------------- |
| 配置       | `~/.ccrelay/config.yaml`                                | 主配置文件（自动创建）     |
| 状态       | `~/.ccrelay/state.json`                                 | 当前激活的提供商 ID        |
| IPC 锁     | `~/.ccrelay/ccrelay-lock.sock`（Unix）/ 命名管道（Win） | Leader 选举                |
| 日志数据库 | `~/.ccrelay/logs.db`                                    | 请求日志（仅 Leader 写入） |
| Muse 资源 | `~/.ccrelay/experiments/muse/resources/` | 下载的运行程序、SDK 和独立运行环境 |
| Muse 会话 | `~/.ccrelay/experiments/muse/threads/` | 每个对话一个目录，包含聊天记录和原生会话数据 |

---

## 贡献

本地测试、每日测试报告和手工共存检查见 [CONTRIBUTING.md](CONTRIBUTING.md)。

欢迎提交 Issue 和 Pull Request！

---

## 致谢

CCRelay 借助 AI 编程助手（[Cursor](https://cursor.com) 与 [Claude Code](https://claude.ai/code)）开发。
每个版本都由维护者设计、审查并测试。

---

## 许可证

[MIT License](LICENSE)

Copyright (c) 2026 [infLab](https://github.com/inflaborg)
