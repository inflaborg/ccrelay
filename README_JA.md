# CCRelay

[![Latest release](https://img.shields.io/github/v/release/inflaborg/ccrelay)](https://github.com/inflaborg/ccrelay/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/inflaborg/ccrelay/total)](https://github.com/inflaborg/ccrelay/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Daily tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Finflaborg%2Fccrelay%2Ftest-reports%2Fbadge.json)](https://github.com/inflaborg/ccrelay/tree/test-reports)

**Claude Code、Claude Desktop、および ChatGPT デスクトップアプリ（ChatGPT Work と Codex）でサードパーティのモデルを使います。**

**CCRelay** は、macOS と Windows 向けの無料オープンソースのデスクトップアプリです。**Claude Code**、**Claude Desktop**（サードパーティ推論と Cowork）、**ChatGPT デスクトップアプリ**（ChatGPT Work と Codex）、**Codex CLI** から、GLM、Kimi、DeepSeek、Gemini、Qwen、MiniMax、Xiaomi MiMo などのサードパーティモデル、または任意の OpenAI / Anthropic 互換 API を使えます。今使っているクライアントはそのままに、モデルの切り替えを一か所で行います。ローカルプロキシが Anthropic 形式と OpenAI 形式を自動で変換します。VS Code 拡張機能もあります。

**ダウンロード**: [最新リリース](https://github.com/inflaborg/ccrelay/releases/latest) — macOS `.dmg`（Apple Silicon、Intel）· Windows `.exe`（x64、arm64）· VS Code 拡張機能は [Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) と [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode)

**ウェブサイト**: [https://ccrelay.inflab.org](https://ccrelay.inflab.org) · **[English](./README.md)** · **[中文](./README_CN.md)** · **日本語** · **[한국어](./README_KO.md)**

![CCRelay デスクトップアプリ — プロバイダー一覧](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

---

## 目次

- [対応クライアント](#対応クライアント)
- [3 ステップではじめる](#3-ステップではじめる)
- [主な機能](#主な機能)
- [よくある質問](#よくある質問)
- [プライバシーとローカルデータ](#プライバシーとローカルデータ)
- [対応プロバイダー](#対応プロバイダー)
- [インストール](#インストール)
- [手動設定](#手動設定)
- [クライアント連携](#クライアント連携)
- [使い方](#使い方)
  - [マルチインスタンスモード](#マルチインスタンスモード)
  - [プロバイダーモード](#プロバイダーモード)
  - [モデルマッピング](#モデルマッピング)
  - [Claude Desktop / Cowork のモデル ID 制限](#claude-desktop--cowork-のモデル-id-制限)
  - [OpenAI 形式の変換](#openai-形式の変換)
  - [Web UI ダッシュボード](#web-ui-ダッシュボード)
  - [Muse Code Agent（デスクトップ版のみ）](#muse-code-agent)
- [設定](#設定)
  - [API キー](#api-キー)
  - [外部ウェブ検索](#外部ウェブ検索)
- [API エンドポイント](#api-エンドポイント)
- [コマンド](#コマンド)
- [開発](#開発)
- [ファイルの場所](#ファイルの場所)
- [ライセンス](#ライセンス)

---

## 対応クライアント

| クライアント                                           | 接続方法                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| **Claude Code**（CLI と IDE 拡張機能）                 | クライアント設定 → Claude Code → 適用                                                     |
| **Claude Desktop**（サードパーティ推論、Cowork）       | クライアント設定 → Claude Desktop → 適用し、その後 Claude Desktop を再起動する            |
| **Codex CLI**                                          | クライアント設定 → Codex → 適用し、その後 Codex を再起動する                              |
| **ChatGPT デスクトップアプリ**（ChatGPT Work、Codex）  | Codex CLI と同じ `~/.codex/config.toml`: 適用し、その後 ChatGPT デスクトップアプリを再起動する |
| Anthropic または OpenAI のカスタム URL を受け付けるツール | `http://127.0.0.1:7575/anthropic` または `http://127.0.0.1:7575/openai`                   |

各クライアントの詳細: [クライアント連携](#クライアント連携)。

---

## 3 ステップではじめる

1. **デスクトップアプリをインストールします。** [Releases](https://github.com/inflaborg/ccrelay/releases/latest) からダウンロードして開きます。ローカルプロキシは `http://127.0.0.1:7575` で起動します。
2. **プロバイダーを追加します。** **プロバイダー → プロバイダーを追加** を開き、プリセット（Azure OpenAI、xAI Grok、Gemini (AI Studio / Vertex AI)、GLM、Xiaomi MiMo、DeepSeek、MiniMax、Meituan LongCat、Astraflow）を選ぶか任意のベース URL を入力し、API キーを貼り付け、組み込みテストを実行して作成します。
3. **クライアントを接続します。** **クライアント設定** を開き、Claude Code、Claude Desktop、または Codex を選び、**適用** をクリックします。上の表に再起動とある場合は、クライアントを再起動します。

あとからモデルを切り替えるには、別のプロバイダーカードを選んで **適用** をクリックするか、**スマートルーティング** をオンにして全プロバイダーのモデルを一度に一覧し、クライアント内で選びます。クライアント設定ページの **復元** は、クライアントへの変更を元に戻します。

![クライアント設定](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

ファイルを直接編集する場合は、[手動設定](#手動設定) を参照してください。

---

## 主な機能

**今使っているクライアントで任意のモデルを使う**

- 1 つのローカルアドレスが Claude Code、Claude Desktop、Codex CLI、ChatGPT デスクトップアプリに対応します。
- リクエストは Anthropic Messages、OpenAI Chat Completions、OpenAI Responses の間で自動変換されます。
- モデル名はワイルドカードでマッピングされ、Claude Desktop には受け付ける Claude 形式のエイリアスが付きます。
- スマートルーティングは全プロバイダーのモデルを 1 つのカタログに一覧し、リクエストごとにモデルで振り分けます。

**ファイルを編集せずにセットアップする**

- プロバイダーウィザードには人気ベンダーのプリセットと、組み込みのエンドポイントテストがあります。
- クライアント設定は各クライアントの設定をワンクリックで書き込み、必要なら API キーも書き込み、復元で元に戻せます。
- 設定の変更は再起動なしで反映されます。手動編集用に `~/.ccrelay/config.yaml` も使えます。
- プロバイダーは JSON としてエクスポートおよびインポートできます。

**何が起きているかを見る**

- ログタブは各リクエストのヘッダーとボディを表示し、選択した行を zip としてエクスポートします。
- ダッシュボードはトークン使用量、キャッシュヒット率、最初のトークンまでの時間、出力速度、プロバイダー別のグラフを表示します。
- チャットでモデルを試したり、オプションの [Muse Code Agent（デスクトップ版のみ）](#muse-code-agent) でリクエストの問題を調べ、後から作業を再開したりできます。
- 任意のローカルウェブ検索（Tavily または Parallel）が、独自の検索を持たないプロバイダーを補います。

**作業している場所で動く**

- デスクトップアプリは macOS（Apple Silicon、Intel）と Windows（x64、arm64）で動作し、自身を更新します。
- VS Code 拡張機能は、デスクトップアプリと同じ設定とプロキシを共有します。

---

## よくある質問

**Claude Desktop で GLM、Kimi、DeepSeek を使うには？**
CCRelay にプロバイダーを追加し、**クライアント設定 → Claude Desktop → 適用** をクリックして Claude Desktop を再起動します。CCRelay は Claude Desktop をサードパーティ推論に切り替え、各モデルに Claude 形式のエイリアスを付けます。Claude Desktop は `glm`、`kimi`、`deepseek` などのキーワードを含むモデル名を拒否するためです。

**ChatGPT デスクトップアプリ（ChatGPT Work または Codex）でサードパーティモデルを使うには？**
**クライアント設定 → Codex → 適用** をクリックします。CCRelay は `~/.codex/config.toml` とモデルカタログを書き込みます。Codex CLI と ChatGPT デスクトップアプリの両方がこれらを読みます。ChatGPT アプリを再起動し、ChatGPT Work または Codex の一覧からモデルを選びます。

**`settings.json` や `config.toml` を手で編集しなくて済むデスクトップツールはありますか？**
あります。CCRelay デスクトップアプリは、**適用** をクリックすると Claude Code、Claude Desktop、Codex の設定を書き込み、**復元** で元に戻します。

**他の設定を残したまま CCRelay の接続を解除するには？**
**クライアント設定 → 復元** で **接続前の設定に戻す** を選ぶと、現在の値が CCRelay が最後に書き込んだ値と一致する設定だけを元に戻します。あとから追加、変更、削除した内容は保持され、バックアップでファイル全体を上書きすることはありません。

バックアップがなくても **公式モデルに戻す** を選べます。対象の設定を確認してからクライアントを再起動してください。バックアップ時点ですでに CCRelay を使用していた場合、その後の変更のみ取り消すことができ、接続前の状態には戻せません。

`~/.ccrelay/backups/clients/` のローカルバックアップには API キーが含まれる場合があります。共有しないでください。

**プロバイダーが OpenAI 互換 API しかない場合、Claude Code で使えますか？**
使えます。CCRelay は Claude Code の Anthropic リクエストを OpenAI Chat Completions または Responses に変換し、ツール呼び出しを含めて応答を戻します。

**プロバイダーを切り替えたあと、クライアントの再起動は必要ですか？**
Claude Code は次のリクエストから新しいプロバイダーを使います。Codex CLI と ChatGPT デスクトップアプリは、モデル一覧を再読み込みするために再起動が必要です。Claude Desktop は、モデル一覧を更新するために再起動が必要な場合があります。

**会話は保存されますか？**
はい。通常のチャット履歴、Muse の会話、プロキシログは別々に保存されます。本文のログをオフにしても会話は保存されます。[プライバシーとローカルデータ](#プライバシーとローカルデータ) を参照してください。

**CCRelay 自体に API キーは必要ですか？**
不要です。必要なのはプロバイダーのキーだけです。プロキシを使える人を制限したい場合や、人やツールごとに利用状況を把握したい場合は、[API キー](#api-キー) を有効にしてください。

**CCRelay は無料ですか？**
無料です。CCRelay は MIT ライセンスのオープンソースです。

---

## プライバシーとローカルデータ

| 項目                 | CCRelay の動作                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 実行場所             | お使いのコンピュータ上。プロキシはデフォルトで `127.0.0.1` を待ち受けます。                                                          |
| 外向きの通信 | モデルへのリクエストは設定したプロバイダーに送信されます。CCRelay のウェブ検索を有効にすると Tavily または Parallel を使います。更新確認では GitHub Releases、Muse のインストールでは Meta と npm に接続します。 |
| チャット履歴 | Agent と Playground は管理画面のローカルストレージを使います。Muse はプロキシを実行するコンピュータに別のファイルを保存します。会話を削除してもプロキシログやプロバイダー側のデータは削除されません。 |
| テレメトリ           | ありません。                                                                                                                         |
| リクエストログ       | リクエストとレスポンスのボディは、ログで確認できるようデフォルトで `~/.ccrelay/logs.db` に保存されます。30 日、10,000 件、または 256 MB を超えた古いログは削除されます。 |
| ログをオフにする     | `logging.storeBodies: false` を設定するか、設定でオフにします。トークンと速度の統計は別途保持されます。                              |
| データを削除する     | ログタブの **すべて消去** は保存されたボディを削除します。ダッシュボードの **統計をリセット** は使用量の数値を削除します。            |
| API キー             | プロバイダーのキーと CCRelay のキーは `~/.ccrelay/config.yaml` に保存されます。プロバイダーのキーは `${ENV_VAR}` を使うとファイルに書かずに済みます。ログに出るヘッダーではキーはマスクされます。 |

---

## 対応プロバイダー

プロバイダーウィザードには、Azure OpenAI、xAI Grok、Gemini (AI Studio / Vertex AI)、Z.ai GLM、Xiaomi MiMo、DeepSeek、MiniMax、Meituan LongCat、Astraflow（UCloud）のプリセットがあります。その他の OpenAI / Anthropic 互換 API（たとえば Kimi、Qwen、OpenRouter、またはセルフホストのゲートウェイ）も、カスタムのベース URL で動作します。

**Google Gemini：** AI Studio のキーには **Gemini（AI Studio）**、Google Cloud AI Platform の API キーには **Gemini（Vertex AI）** を選びます。Vertex プリセットはネイティブ Gemini API を使い、プロジェクト ID やリージョンの入力は不要です。まず Gemini 3.8 Flash で接続を確認し、権限に合わせて他のモデルを追加してください。

### プロバイダーの API（ホスト別）

モデル ID と接続先は[プロバイダーのプリセット](docs/provider-presets.md)をご覧ください。 CCRelay は `baseUrl` のホスト名でプロバイダーを判別します。

- **表にあるホスト**: 形式の変換に加えて、ツール、メッセージ、リクエストの細部をベンダーに合わせて調整します。
- **その他のホスト**: `platformRule` を設定するか「選んでもらう」を使わない限り、形式の変換のみです。
- **クライアントとプロバイダーの形式が同じである必要はありません。** 表はプロバイダーが提供する API を示します。異なる場合は CCRelay が変換します。
- **ウェブ検索サーバーツール** の列は、プロバイダー自身のどの API でウェブ検索ができるかを示します。

**例:** Azure OpenAI でウェブ検索ができるのは Responses API だけです。プロバイダーの種類が **OpenAI Chat + Responses** または **OpenAI Responses** なら、Chat Completions のクライアントでも検索できます。CCRelay がそのリクエストを Responses API に送るためです。**OpenAI Chat** のプロバイダーは Chat Completions のままです。

| プロバイダー（対象ホスト）                                             | Anthropic `/v1/messages` | OpenAI `/chat/completions` | OpenAI `/v1/responses` | ウェブ検索サーバーツール |
| ---------------------------------------------------------------------- | ------------------------ | -------------------------- | ---------------------- | ------------------------ |
| **Z.ai GLM**（`api.z.ai`、`open.bigmodel.cn`）                         | 対応                     | 対応                       | 別 URL                 | Anthropic エンドポイントのみ |
| **Xiaomi MiMo**（`api.xiaomimimo.com`）                                | 対応                     | 対応                       | 対応                   | Chat のみ                |
| **MiniMax**（`api.minimax.io`、`api.minimax.cn`、`api.minimaxi.com`）  | 対応                     | 対応                       | 対応                   | Anthropic / Responses |
| **Google Gemini**（OpenAI 互換、`generativelanguage.googleapis.com`）  | 非対応                   | 対応                       | 非対応                 | 非対応                   |
| **Azure OpenAI**（`*.cognitiveservices.azure.com`）                    | 非対応                   | 対応                       | 対応                   | Responses API のみ       |
| **xAI Grok**（`api.x.ai`、`api.grok.com`）                             | 非対応                   | 対応                       | 対応                   | Responses API のみ       |
| _その他のホスト_                                                       | _場合による_             | _場合による_               | _場合による_           | 汎用変換のみ             |

Azure 上の Grok は Azure OpenAI の行を使います。プロバイダーを Azure 互換ホストに向け、`platformRule` を `azure-openai` にすると、CCRelay が Grok 向けのツール修正を適用します。企業ドメインでは、プロバイダーフォームまたは汎用ウィザードで「選んでもらう」を押します。テストは少数の課金リクエストを送り、規則を提案します。

**スクリーンショット（CCRelay 経由の Claude Code）**

![Claude Code — GLM のウェブ検索サーバーツール](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-glm-web-search.webp)

![Claude Code — Xiaomi MiMo のウェブ検索サーバーツール](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-xiaomi-mimo-web-search.webp)

---

## インストール

### デスクトップアプリ（推奨）

- [GitHub Releases](https://github.com/inflaborg/ccrelay/releases/latest) からダウンロードします:
  - **macOS**: `CCRelay-<version>-darwin-arm64.dmg`（Apple Silicon）または `-darwin-x64.dmg`（Intel）
  - **Windows**: `CCRelay-<version>-win32-x64.exe` または `-win32-arm64.exe`
- アプリはトレイ（macOS ではメニューバー）に常駐します。トレイ → **ダッシュボードを開く** でダッシュボードを開きます。**ログフォルダを開く** で `~/.ccrelay/logs/` 配下の実行時診断を開きます。
- 更新は起動の約 15 秒後に確認され、その後 24 時間ごとに確認されます。トレイ → **アップデートを確認…** はすぐに確認します。確認すると更新をダウンロードしてアプリを再起動します。
- トレイ → **アップデートチャンネル** で **Stable** と **Dev** のビルドを切り替えます。
- デスクトップアプリは、VS Code 拡張機能と `~/.ccrelay/` の設定および実行中のプロキシを共有します。

### VS Code 拡張機能

- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) または [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode) から **CCRelay** をインストールするか、[Releases](https://github.com/inflaborg/ccrelay/releases) から `.vsix` をダウンロードして `Extensions: Install from VSIX...` を実行します。
- VS Code 1.80.0 以降が必要です。
- CCRelay のステータスバー項目または `CCRelay: Switch Provider` でプロバイダーを切り替えます。ダッシュボードは `CCRelay: Open Dashboard` で開きます。

### ソースからビルド

```bash
git clone https://github.com/inflaborg/ccrelay.git
cd ccrelay
npm install
npm run build
npm run package        # dists/ccrelay-vscode-*.vsix を生成します
```

デスクトップのビルド: [開発](#開発) を参照してください。

---

## 手動設定

ダッシュボードの内容はすべて `~/.ccrelay/config.yaml` に保存されます。ファイル編集を好む場合は次の手順を使います。

### 1. プロバイダーを追加する

`~/.ccrelay/config.yaml` を編集します（初回起動時に自動作成されます）:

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

### 2. Claude Code を CCRelay に向ける

`~/.claude/settings.json` に追加します:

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

任意のティア別モデル名 — Claude Code のデフォルトを上書きしたい場合のみ必要です:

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

Web ダッシュボードの **クライアント設定** タブからも設定できます。推奨モデル ID は検出した Claude Code のバージョンに合わせ、検出できない場合は上の 2.1.226 の既定値を使います。同じダイアログで、各モデルの `/model` ピッカー用の説明と対応能力も設定できます。

### 3. プロバイダーを切り替える

- デスクトップアプリまたはダッシュボード: **プロバイダー** でプロバイダーカードを選び、**適用** をクリックします
- VS Code: CCRelay のステータスバー項目をクリックするか、`CCRelay: Switch Provider` を実行します
- ファイル: `config.yaml` の `defaultProvider` を変更します（自動で読み込まれます）

---

## クライアント連携

CCRelay は同じポート（デフォルト **7575**）で **Anthropic** と **OpenAI** の両方に互換なルートを公開します。URL プレフィックスでプロトコルを選びます:

| クライアント                             | プロトコル | ベース URL                        |
| ---------------------------------------- | ---------- | --------------------------------- |
| **Claude Code**                          | Anthropic  | `http://127.0.0.1:7575/anthropic` |
| **Claude Desktop**（サードパーティ推論 / Cowork） | Anthropic  | `http://127.0.0.1:7575/anthropic` |
| **Codex CLI / ChatGPT デスクトップアプリ** | OpenAI     | `http://127.0.0.1:7575/openai`    |

`http://127.0.0.1:7575` を直接指定した場合、従来の `/v1/...` パスも引き続き動作します。

[API キー](#api-キー) を有効にした場合は、各クライアントにもキーが必要です。**適用** を使うと自動で追加されます。

### Claude Code

**クライアント設定 → Claude Code → 適用** を使うか、`~/.claude/settings.json` の項目については [手動設定](#手動設定) を参照してください。

クイックテスト（現在のシェルのみ）:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:7575/anthropic
claude
```

### Claude Desktop（サードパーティ推論と Cowork）

**クライアント設定 → Claude Desktop → 適用**（macOS と Windows）は、Claude Desktop を CCRelay 経由のサードパーティ推論に切り替えます。ゲートウェイ URL は `http://127.0.0.1:7575/anthropic`、プレースホルダーの API キー、および `x-ccrelay-model-alias` ヘッダーです。その後 Claude Desktop を再起動します。**公式モデルに戻す** はプロファイル一覧を削除せずに Claude Desktop を公式モードに戻します。

手で設定するには、Claude Desktop で **サードパーティ推論を設定** を開き、上記のゲートウェイ URL を設定し、任意の API キーを入力して `x-ccrelay-model-alias` ヘッダーを追加します。サードパーティのモデル名には Claude 形式のエイリアスが必要です。[Claude Desktop / Cowork のモデル ID 制限](#claude-desktop--cowork-のモデル-id-制限) を参照してください。

### Codex CLI と ChatGPT デスクトップアプリ

Codex CLI と ChatGPT デスクトップアプリ（ChatGPT Work と Codex の両方）は、同じ `~/.codex/config.toml` を読みます。**クライアント設定 → Codex → 適用** を使うか、自分でファイルを作成します:

```toml
model = "gpt-5.4-mini"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://localhost:7575/openai"
```

**適用** は `~/.codex/ccrelay-model-catalog.json` も書き込みます。これは Codex が `/model` に表示するモデル一覧です。

- **コンテキストと機能：** **プロバイダー → モデルの初期設定** でモデルごとに設定できます。設定は `~/.ccrelay/model-meta.json` に自動保存されます。**クライアント設定 → Codex → 確認と編集** では、Codex 専用の設定や[自動圧縮のしきい値](docs/codex-model-catalog.md)を変更できます。
- **表示されるモデル:** アクティブなプロバイダーのカスタムモデル（または完全一致の `modelMap` エントリ）。スマートルーティングがオンのときは、全プロバイダーのルーティング対象モデル。
- **デフォルトのモデル:** `model` を一覧の id のいずれかに設定します。
- **推論レベル:** low、medium、high（デフォルト）、xhigh。gpt-5.6 と gpt-6 では max も使えます。`/model` または `config.toml` の `model_reasoning_effort` で変更します。
- スレッドタイトル生成などの**バックグラウンド処理**は、一覧の先頭のモデルを使います。Codex モデルダイアログの **モデル一覧とバックグラウンド処理 → バックグラウンド処理のモデル** で指定できます。
- 適用またはプロバイダーの切り替え後は、一覧を読み込み直すために Codex CLI または ChatGPT デスクトップアプリを**再起動**します。

---

## 使い方

### マルチインスタンスモード

複数の VS Code ウィンドウが開いている場合:

- 1 つのインスタンスが **Leader** になり HTTP サーバーを実行します。ほかは **Follower** です
- Leader は WebSocket 経由でプロバイダーの変更を Follower に配信します
- Leader が終了すると、Follower が自動的に引き継ぎます
- ステータスバーに役割が表示されます: `$(broadcast)` = Leader、`$(radio-tower)` = Follower

**ログ**: リクエストログを永続化するのは Leader だけです。Follower はログ API 呼び出しを Leader にプロキシします。Leader に到達できない場合、それらの呼び出しは 503 を返します。

**IPC ロック**（Unix / macOS では `~/.ccrelay/ccrelay-lock.sock`、Windows では名前付きパイプ）が、VS Code とデスクトップアプリの間で Leader の選出を調整します。

### プロバイダーモード

| モード        | 認証の動作                          | 用途                                          |
| ------------- | ----------------------------------- | --------------------------------------------- |
| `passthrough` | 元の認証ヘッダーを保持する          | クライアント自身のログインを送る必要がある場合 |
| `inject`      | 認証をプロバイダーの API キーに置き換える | サードパーティのプロバイダー（GLM、OpenRouter など） |

新しいプロバイダーの既定は `inject` です。クライアント自身のログインを転送する必要があるときだけ `passthrough` を使います。そのログインはそのまま上流へ送られ、Anthropic や OpenAI などは非標準のクライアントとみなすことがあります。

**0.3.7** から、CCRelay は Claude Official を内蔵しません。上流は自分で追加します。アップグレード時に削除されるのは、出荷時のまま使われていない Official だけです。編集済み、または現在使用中の Official は残り、ほかのプロバイダーと同じく無効化、名前変更、削除ができます。

### モデルマッピング

ワイルドカード対応で、Claude のモデル名をプロバイダー固有のモデルに対応付けます:

```yaml
modelMap:
  - pattern: "claude-opus-*"
    model: "glm-5"
  - pattern: "claude-sonnet-*"
    model: "glm-4.7"
```

**ビジョンモデルのマッピング** — マルチモーダルリクエスト用の別マッピング:

```yaml
vlModelMap:
  - pattern: "claude-*"
    model: "vision-model"
```

`modelMap` はリクエストボディ（`model` フィールド）にのみ適用されます。`GET /models` のレスポンスは書き換えられません。

### Claude Desktop / Cowork のモデル ID 制限

Claude Desktop 1.7196.0 以降は、`qwen`、`glm`、`kimi`、`deepseek` などの語を含むモデル名を拒否します。そこで CCRelay は各モデルに Claude 形式のエイリアスを付けます。たとえば `glm-5.1` は `claude-363a702b` になります。

**ほとんどの場合、ここでの作業は不要です。** エイリアスはプロバイダーウィザードが作成し、**クライアント設定 → Claude Desktop → 適用** で有効になります。

仕組み:

1. Claude Desktop はすべてのリクエストに `x-ccrelay-model-alias` ヘッダーを付けます。値は何でもかまいません。
2. CCRelay はモデル一覧でエイリアスを返します。このヘッダーを送らないクライアントには実際の名前が表示されます。
3. Claude Desktop がエイリアスを要求すると、`modelMap` が実際の名前に戻します。

#### モデル一覧を作成する

プロバイダーエディターの **カスタムモデルをクイック入力** は、一覧、エイリアス、モデルマップを自動で作成します。モデル ID と表示名を入力してください。Haiku、Sonnet、Opus にどのモデルが応答するかも選べます。デフォルトは先頭のモデルです。

![カスタムモデルのクイック入力](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-2.webp)

![カスタムモデル一覧](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-1.webp)

#### エイリアスを手動で有効にする

**適用** を使わない場合は、Claude Desktop で **サードパーティ推論を設定** を開き、**ゲートウェイの追加ヘッダー** に `x-ccrelay-model-alias` を追加します。

![Cowork のゲートウェイ追加ヘッダー](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/cowork-ccrelay-model-alias.webp)

#### 設定ファイルを編集する

`customModelsList` の各行は `実際のモデル ID;表示名;エイリアス` です。表示名が ID と同じなら空にできます。エイリアスは `claude-` のあとにハイフンを含まない 1 語を続けます。`claude-a1b2c3d4` は使えますが、`claude-my-model` は使えません。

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

| `modelMap` のルール                                  | 役割                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `claude-363a702b` → `glm-5.1`                        | エイリアスを実際の名前に戻す                                     |
| `glm-5.1` → `glm-5.1`                                | 実際の名前がワイルドカードに取られず、そのまま使えるようにする   |
| `claude-haiku-*`、`claude-sonnet-*`、`claude-opus-*` | Claude の各ファミリーで使うモデルを決める                        |
| `claude-*`、`gpt-*`                                  | その他の名前をすべて先頭のモデルに送る                           |

一覧を手動で編集したら、プロバイダーエディターで **モデルマップを再構築** をクリックします。Haiku、Sonnet、Opus の選択は、そのモデルが残っていれば保持されます。`gpt-*-mini` など、自分で追加したほかのワイルドカードルールは追加し直してください。

### OpenAI 形式の変換

`providerType` は上流が受け付けるプロトコルです。どのプロバイダーも Claude、Chat Completions、Responses のクライアントを受け付けます。同じプロトコルはそのまま通し、違う場合は変換し、応答をクライアントのプロトコルに戻します。**OpenAI Chat + Responses**（`openai`）だけが、プラットフォーム規則で Chat と Responses を切り替えられます。ほかの種類は設定どおりに送ります。

CCRelay は 3 つのリクエスト形式を受け付けます。クライアントの形式はパスで決まります:

| 受信パス                                           | クライアントのプロトコル |
| -------------------------------------------------- | ------------------------ |
| `/v1/messages`、`/anthropic/v1/messages`           | Anthropic Messages       |
| `/v1/chat/completions`、`/openai/chat/completions` | OpenAI Chat Completions  |
| `/v1/responses`、`/openai/responses`                | OpenAI Responses API     |
| `/v1/models`、`/openai/models`                     | OpenAI モデル一覧        |
| `/anthropic/v1/models`                             | Anthropic モデル一覧     |

**変換されるとき**

| 状況                                                 | 動作                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| クライアントとプロバイダーが同じ形式                 | そのまま通します。モデルマッピングと認証は適用されます               |
| 形式が異なる                                         | ツール呼び出しを含め、リクエストと応答の両方を変換します             |
| 種類が OpenAI Chat + Responses で、規則またはモデルがもう一方の OpenAI インターフェースを必要とする | Chat または Responses で送り、応答を戻します |
| モデル一覧（`GET /models`）の形式が異なる            | 一覧を変換します。プロバイダーのエラーはそのまま返します             |

**ストリーミング**

応答はリアルタイムでストリーミングされます。変換された応答も、ほとんどの場合は同じです。**OpenAI Responses** のプロバイダーは、検索以外の応答を到着に合わせて変換します。検索の応答と、OpenAI Chat + Responses のプロバイダーが Responses で返した応答は、検索結果ブロックを欠けなくするためバッファします。変換の前に応答全体が必要な場合も、変換された応答は最後にまとめて届きます。

**例: OpenAI 互換プロバイダー（Gemini）**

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

### Web UI ダッシュボード

組み込みの Web ダッシュボードは、コマンドパレット → `CCRelay: Open Dashboard`（VS Code）、またはトレイメニュー → **ダッシュボードを開く**（デスクトップアプリ）から開けます。

| タブ | できること |
| --- | --- |
| **チャット** | 別のクライアントを開かずに、任意のプロバイダーを試せます。 |
| **クライアント設定** | Claude Code、Claude Desktop、Codex を接続します。**復元** で元に戻せます。インストール済みの Claude Code のバージョンも表示します。 |
| **ダッシュボード** | サーバーの状態、現在のプロバイダー、トークン使用量、速度を、選んだ期間で確認できます。 |
| **スマートルーティング** | 全プロバイダーを 1 つのモデル一覧にまとめ、プロバイダーを切り替えずにモデルを変更できます。[スマートルーティング](#スマートルーティング) を参照。 |
| **プロバイダー** | プロバイダーを追加、編集します。カードをクリックして **適用** を押すと切り替わります。**選択** でエクスポートまたは削除します。 |
| **機能** | Tavily または Parallel でローカルのウェブ検索を設定します。[外部ウェブ検索](#外部ウェブ検索) を参照。 |
| **API キー** | キーを作成し、使えるプロバイダーを制限し、キーごとの利用状況を確認します。デフォルトはオフです。[API キー](#api-キー) を参照。 |
| **ログ** | リクエストと応答をページごとに確認し、複数ページから選んだ最大 100 件を zip でエクスポートします。ログがオフのときは表示されません。 |
| **設定** | `config.yaml` を編集します。ルーティング、同時実行、ログ本文と保持設定は保存時に反映されます。サーバーアドレスやデータベースの変更後は再起動してください。 |

> **注意**: ブラウザで `http://127.0.0.1:7575/ccrelay/` を直接開いてもダッシュボードにはアクセスできません。アクセスは、内部ヘッダーを付ける VS Code 拡張機能またはデスクトップアプリからのリクエストに限られます。拡張機能のコマンドまたはデスクトップのトレイメニューからダッシュボードを開いてください。

**Web UI**

![クライアント設定](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

![デフォルトモデルの設定](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-2.webp)

![機能 — Tavily ウェブ検索](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-capabilities-websearch-tavily.webp)

![リクエストログ](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-1.webp)

![ログの詳細](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-3.webp)

**デスクトップアプリ**

![デスクトップ — ダッシュボード](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-1.webp)

![デスクトップ — プロバイダー一覧](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

### Muse Code Agent

**デスクトップ版のみの試験的な機能です。初期状態はオフです。** VS Code 拡張機能では Muse は利用できません。デスクトップアプリでプロキシを実行し、その管理画面を開きます。VS Code 拡張機能が先にプロキシを起動した場合は拡張機能のサーバーを停止し、デスクトップアプリを先に起動してください。従来の Agent と Playground はどちらでも利用できます。

CCRelay で設定済みのモデルに最近失敗したリクエストの調査を依頼し、後から同じ会話で作業を再開できます。Meta へのログインやプロバイダーキーの再入力は不要です。設定にスイッチがない場合は、まだこの機能が含まれていないバージョンの可能性があります。

| チャットのモード | 用途 | 履歴の保存場所 |
| --- | --- | --- |
| Playground | プロトコルのテストや対応モデルへの画像送信 | 管理画面のローカルストレージ。画像本体は保存しません |
| Agent | 内蔵ツールと会話メモを使った短い質問 | 管理画面のローカルストレージ |
| Muse Code Agent（デスクトップ版のみ） | 複数の手順を伴う作業、ツールの個別承認、再起動後の再開 | CCRelay を実行するコンピュータ上の独立したセッション |

**会話を始める**

1. **設定 → 試験的な機能 → Muse Code Agent** をオンにします（`experiments.museAgent: true`）。オンにするだけではダウンロードは始まりません。
2. **チャット → Muse Code Agent** で **ダウンロードしてインストール** を選びます。CCRelay は Meta と npm からランタイムと SDK を取得して検証します。ダウンロードは環境により約 374～576 MiB で、別途キャッシュ用の空き容量が必要です。
3. 現在のプロバイダーまたはスマートルーティングからツール呼び出しに対応するモデルを選びます。「直近 20 件のうち失敗したリクエストをモデルとステータスコード別にまとめて」と質問してみてください。初回起動には数十秒かかることがあります。

![Muse Code Agent のモデル選択、タスク例、コンテキスト使用量](docs/screenshot-muse-agent-ja.webp)

**Muse がアクセスできる範囲**：プロジェクトではなく専用の読み取り専用領域を使います。シェル実行と作業領域への書き込みは無効です。CCRelay ツールの要求には **今回のみ許可** または **拒否** を選びます。2 分以内に応答しないと拒否されます。会話と許可した結果は選択したモデルに送信されます。

| 調べたいこと | CCRelay ツールが返すデータ |
| --- | --- |
| 利用量とキャッシュヒットの比較 | 過去 24 時間のリクエストとトークン統計 |
| 遅いリクエストや失敗したリクエスト | 直近最大 20 件の日時、プロバイダー、モデル、状態、所要時間、トークン数。ヘッダーと本文は含みません |
| 公開されているエラー情報 | **機能** でウェブ検索を設定すると検索結果を取得できます。検索語は検索サービスに送信されます |

**コンテキスト** は使用済みトークンと上限を示し、料金ではありません。Muse はプロバイダーのモデルの初期設定を使い、Codex 専用設定は使いません。バックグラウンド確認を含め、1 回のタスクで複数回のモデル呼び出しが課金される場合があります。右下に今回の呼び出し回数が表示されます。Playground で応答できるモデルでもツール呼び出しに失敗することがあります。

**会話の再開と容量の確保**

- 履歴から会話を選択して再開します。元のモデルが使えない場合はプロバイダーを戻すか、**新規** で別のモデルを選んでください。同時に実行できる Muse タスクは 1 つです。
- 入力欄の **停止** でタスクを中断します。上部の **停止** で Muse を終了します。10 分間使わない場合も自動終了します。試験的な機能をオフにするとタブも非表示になります。いずれもアンインストールはしません。
- 設定またはチャットの **リソースを削除** は Muse を停止し、CCRelay がダウンロードしたプログラムとキャッシュを削除します。ほかの Muse や会話には影響しません。再インストールすると再開できます。
- **会話を削除** は選択した履歴と Muse セッションデータを完全に削除します。[プロキシログ](#ログ) の保持設定は別です。

[技術資料：インストール、権限、保存場所、トラブルシューティング（英語）](docs/muse-code-agent.md)

---

## 設定

すべての設定は `~/.ccrelay/config.yaml` にあります。初回起動時に作成されます。

- **自分で書いた値が常に優先されます。** 書いていない項目にはデフォルトが使われます。
- **リスト**（`routing.forward`、`routing.block`、`concurrency.routes`）は結合されます。自分の行が先、デフォルトが後です。リストを空のままにするには `[]` を設定します。

> YAML 設定は `camelCase` と `snake_case` の両方のキーに対応します。

### サーバー

| 設定               | デフォルト  | 説明                                                                 |
| ------------------ | ----------- | -------------------------------------------------------------------- |
| `server.port`      | `7575`      | プロキシサーバーのポート                                             |
| `server.host`      | `127.0.0.1` | バインドアドレス。`127.0.0.1` はこのマシンのみ、`0.0.0.0` は他のマシンからもアクセスできます。それ以外のアドレスはカスタムで入力できます。 |
| `server.autoStart` | `true`      | VS Code のみ。拡張機能の読み込み時にプロキシを自動起動します。デスクトップアプリは常にプロキシを起動します。 |
| `server.locale`    | `""`        | Web UI の言語（`"en"`、`"zh"`、`"ja"`、`"ko"`）。未設定の場合、初回アクセス時に選択画面を表示します。 |
| `server.apiBearerToken` | 自動生成 | `/ccrelay/api/*` 用の管理トークン。初回起動時に作成されます。他人に見せないでください。 |

### プロバイダー

| 設定              | デフォルト | 説明                         |
| ----------------- | ---------- | ---------------------------- |
| `defaultProvider` | 空         | デフォルトのプロバイダー ID。プロバイダーを追加するまで空 |
| `providers`       | `{}`       | プロバイダーのマップ（下記）。新規インストールでは空 |

各プロバイダーがサポートする項目:

| フィールド     | デフォルト        | 説明                                                                                         |
| -------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| `name`         | —                 | 表示名                                                                                       |
| `baseUrl`      | —                 | API のベース URL                                                                             |
| `mode`         | `"inject"`        | `passthrough`（認証を保持）または `inject`（認証を置き換え）。新しいプロバイダーの既定は `inject` |
| `providerType` | `"anthropic"`     | `"anthropic"`（Anthropic Messages）、`"openai"`（OpenAI Chat + Responses）、`"openai_chat"`（OpenAI Chat）、または `"openai_responses"`（OpenAI Responses）。古いバージョンは `openai_responses` を拒否します。 |
| `platformRule` | `auto`            | 任意。`auto` はホスト名で照合します。規則 id（`glm`、`xiaomimimo`、`xiaomimimo-token-plan`、`minimax`、`azure-openai`、`gemini`、`deepseek`、`longcat`、`xai`）はその規則を強制します。`none` はプラットフォーム規則を適用しません。YAML では `platform_rule` も使えます。 |
| `openaiCompat` | —                 | 任意の旧フィールド。`platformRule` が未設定でホスト名が一致しないとき、`azure_openai` は引き続き Azure Chat の整形を行います。`platformRule` を推奨します。 |
| `singleLeadingSystem` | —          | 任意。`true` のとき、Chat Completions リクエストの system と developer を1件にまとめて先頭に置きます。YAML は `single_leading_system` も受け付けます。 |
| `apiKey`       | —                 | inject モード用の API キー。`${ENV_VAR}` に対応します。                                      |
| `authHeader`   | `"authorization"` | 認証ヘッダー名                                                                               |
| `modelMap`     | —                 | モデル名のマッピング（`[{pattern, model}]`、ワイルドカード対応）                             |
| `vlModelMap`   | —                 | ビジョンモデルのマッピング（マルチモーダルリクエスト用）                                     |
| `headers`      | —                 | カスタムリクエストヘッダー                                                                   |
| `enabled`      | `true`            | 有効／無効                                                                                   |

### スマートルーティング

スマートルーティングは、有効な全プロバイダーのモデルを 1 つの一覧にまとめ、各リクエストをそのモデルを持つプロバイダーに送ります。

- **オンにする:** **プロバイダー** タブの一番上のカードを使います。
- **オフにする:** プロバイダーカードを選んで **適用** をクリックします。有効にできるのは、スマートルーティングと単一のプロバイダーのどちらか一方だけです。
- **調整する:** **スマートルーティング** タブで、エイリアスのプレフィックス、除外するモデル、カスタムルール、プロバイダーのプレフィックスがないモデルの扱いを設定します。

| 設定                                  | デフォルト      | 説明                                                                                                      |
| ------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------- |
| `smartRouting.enabled`                | `false`         | プロバイダータブで有効にします。プロバイダーのモデルを集約し、`<providerId>:<modelId>` で振り分けます     |
| `smartRouting.aliasPrefix`            | `"claude-"`     | クライアントが `x-ccrelay-model-alias` を送るときの正規エイリアス id（`claude-{8 hex}`）のプレフィックス   |
| `smartRouting.exclude`                | —               | `/v1/models` から外し、振り分けない公開モデル id のワイルドカード一覧。除外 id を使うリクエストは拒否されます |
| `smartRouting.include`                | —               | 設定すると、一致する公開 id だけを公開します（exclude とは同時に使えません）                              |
| `smartRouting.modelsCache.ttlSeconds` | `600`           | カスタム以外のプロバイダー向け、アップストリームのモデル一覧キャッシュ TTL                                |
| `smartRouting.bareModelFallback.mode` | `first-match`   | クライアントがプレフィックスなしのモデル id を送ったとき、YAML 順で最初に一致したプロバイダーに合わせるか拒否します |
| `smartRouting.modelRules`             | —               | カタログより前に照合するカスタムルール（`pattern`、`provider`、`model`）。`/v1/models` には出ません       |

### ルーティング

| 設定              | デフォルト                             | 説明                                                                                                                       |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `configVersion`   | `"0.3.7"`                              | 設定スキーマのバージョン。古い設定は起動時に自動アップグレードされます。0.3.7 以降、未使用の出荷時 Official はアップグレード時に削除されます。 |
| `routing.forward` | `[{path, provider}]`                   | 転送ルール — 最初の一致が優先されます。`provider: "auto"` = スマートルーティング有効時はスマートルーティング（未知のモデル → 404）、それ以外は現在のプロバイダー。未一致 → 404。 |
| `routing.block`   | `[{path, response, code, condition?}]` | ブロックルール — カスタムレスポンスを返します。任意の `condition.providers`（許可リスト）と `condition.providerNot`（除外リスト）。 |

### 同時実行

| 設定                         | デフォルト | 説明                                 |
| ---------------------------- | ---------- | ------------------------------------ |
| `concurrency.enabled`        | `true`     | リクエストキューを有効にする         |
| `concurrency.maxWorkers`     | `3`        | 同時リクエストの最大数               |
| `concurrency.maxQueueSize`   | `100`      | キューに入れられる最大数（0 = 無制限） |
| `concurrency.requestTimeout` | `0` | 空きワーカーを待ってキューにいられる最大秒数。超えると 503 を返します（0 = 無制限） |
| `concurrency.upstreamTimeout` | `600` | 上流がレスポンス前または途中でこの秒数データを送らないと中断し、504 を返します（0 = オフ） |
| `concurrency.routes`         | `[]`       | ルートごとのキュー設定（`pattern` 単位） |

### API キー

API キーを使うと、プロキシを使える人を決め、キーごとに使えるプロバイダーを制限し、キーごとの利用状況を確認できます。任意の機能で、デフォルトはオフです。オフの間、CCRelay はクライアントが送るキーを確認しません。

ここでいうキーは CCRelay 独自のキー（`sk-ccrelay-…`）です。プロバイダーから取得する API キーとは別のものです。

#### API キーを有効にする

1. **API キー** タブで **キーを作成** をクリックします。名前を入力し、すべてのプロバイダー、または選択したプロバイダーだけを許可します。
2. **API キー認証を有効にする** をオンにします。これ以降、有効なキーのないリクエストは、このコンピュータからのものでも 401 エラーになります。
3. **クライアント設定** の API キー欄でキーを選び、各クライアントに書き込みます。必要なクライアントは再起動します。

手順 2 と 3 の間はクライアントが動作しないため、続けて行ってください。

#### キーが使われる場所

| パス                                 | 用途                 | 必要なもの                                                             |
| ------------------------------------ | -------------------- | ---------------------------------------------------------------------- |
| `/v1/…`、`/openai/…`、`/anthropic/…` | モデルへのリクエスト | 機能がオンのとき、API キー                                             |
| `/ccrelay/api/…`                     | 管理 API             | 管理トークン（`server.apiBearerToken`）。API キーは拒否されます        |
| `/ccrelay/`                          | ダッシュボード       | デスクトップアプリまたは VS Code から開きます。API キーは使いません    |

管理トークンはモデルへのリクエストにも使え、すべてのプロバイダーにアクセスできます。**チャット** タブはこのトークンを使うため、チャットの利用はどのキーにも計上されません。

#### ほかのツールからキーを送る

| ヘッダー                       | 用途                                                                       |
| ------------------------------ | -------------------------------------------------------------------------- |
| `Authorization: Bearer <キー>` | OpenAI 形式のクライアント、Codex、Claude Code                              |
| `x-api-key: <キー>`            | Anthropic 形式のクライアント                                               |
| `x-ccrelay-api-key: <キー>`    | `passthrough` のプロバイダー。複数のヘッダーがある場合は最初に確認されます |

```bash
curl http://127.0.0.1:7575/openai/models \
  -H "Authorization: Bearer sk-ccrelay-your-key"
```

**パススルーのプロバイダー**は、`Authorization` でクライアント自身のログインを使います。そのため CCRelay のキーには専用のヘッダーが必要です。そのログインは上流へ転送され、Anthropic や OpenAI などは非標準のクライアントとみなすことがあります。Claude Code では、`~/.claude/settings.json` から `ANTHROPIC_AUTH_TOKEN` を削除し、次を追加します:

```json
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ccrelay-api-key: sk-ccrelay-your-key"
  }
}
```

#### エラーと利用状況

| 症状                                         | 理由                                                         |
| -------------------------------------------- | ------------------------------------------------------------ |
| 401                                          | キーがない、間違っている、または無効になっている             |
| 403                                          | 応答するプロバイダーの使用がキーに許可されていない           |
| スマートルーティングでモデルが少なく見える   | 一覧には、キーが使えるプロバイダーのモデルだけが表示される   |

**API キー** タブには、キーごとのリクエスト数、エラー数、トークン数が、プロバイダー別、モデル別、日別に表示されます。ログのボディを保存しない場合でも、利用状況は記録されます。ダッシュボードの **統計をリセット** で消去されます。

#### 設定項目

| 設定              | デフォルト | 説明                                                                                                                                       |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `apiKeys.enabled` | `false`    | モデルへのリクエストに有効なキーを必須にする                                                                                               |
| `apiKeys.keys`    | `[]`       | 自分のキー。平文で保存されます: `id`、`name`、`key`、`enabled`、`allowAllProviders`、`providers`、`createdAt`。作成にはタブを使ってください |

### ログ

| 設定                     | デフォルト | 説明                                                                                             |
| ------------------------ | ---------- | ------------------------------------------------------------------------------------------------ |
| `logging.storeBodies`    | `true`     | ログタブにリクエスト／レスポンスのボディを保存します。トークンと性能指標は別に記録されます       |
| `logging.maxBodyBytes` | `1048576` | 本文ごとの保存上限（バイト、0 = 無制限）。「設定 → ログ」で MiB 単位で変更できます。上限を超えたリクエストは直近のメッセージを優先して保存します。 |
| `logging.retention.maxAgeDays` | `30` | この日数より古いログを削除します（0 = 保持） |
| `logging.retention.metricsMaxAgeDays` | `maxAgeDays` | 使用量とパフォーマンス指標の保持日数（0 = 無期限） |
| `logging.retention.maxRows` | `10000` | 保持するログの最大件数（0 = 無制限） |
| `logging.retention.maxSizeMB` | `256` | SQLite のみ：上限を超えた分だけ古いログから削除し、最新の 1 件は残します（0 = 無制限） |
| `logging.database.type`  | `"sqlite"` | `"sqlite"` または `"postgres"`                                                                   |

`logging.enabled` は非推奨です。`storeBodies` が未設定の場合、フォールバックとして `enabled` が使われます。

保持ルールは起動の約 1 分後に適用され、その後は 1 時間ごとに実行されます。SQLite ファイルはクリーンアップ後にバックグラウンドで縮小されます。 **設定 → ログ** でストレージ使用量を確認し、保存済みの制限に従って手動でクリーンアップすることもできます。

**SQLite:**

| 設定                                  | デフォルト | 説明                                               |
| ------------------------------------- | ---------- | -------------------------------------------------- |
| `logging.database.path`               | `""`       | DB ファイルのパス（空 = `~/.ccrelay/logs.db`）     |
| `logging.database.sqlite3_executable` | `""`       | `sqlite3` バイナリのパス（空 = `PATH` から解決）   |

`sqlite3` を解決できない場合、プロキシはログを永続化せずに動作します（ログに警告が出ます）。

**PostgreSQL:**

| 設定                        | デフォルト  | 説明                         |
| --------------------------- | ----------- | ---------------------------- |
| `logging.database.host`     | `localhost` | サーバーホスト               |
| `logging.database.port`     | `5432`      | サーバーポート               |
| `logging.database.name`     | `ccrelay`   | データベース名               |
| `logging.database.user`     | `""`        | ユーザー名                   |
| `logging.database.password` | `""`        | パスワード（`${ENV_VAR}` 対応） |
| `logging.database.ssl`      | `false`     | SSL を有効にする             |

### 外部ウェブ検索

選択したプロバイダーに対する、Anthropic 形式の **ウェブ検索**（サーバーツール）リクエストの任意の **ローカル処理** です。CCRelay は **[Tavily](https://tavily.com/)** または **[Parallel](https://parallel.ai/)** でライブ検索を実行し、そのターンの合成されたアシスタント応答を返すため、アップストリームのチャットモデル自身がツールを実装する必要はありません。

| 設定                             | 説明                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `webSearch.enabled`              | マスタースイッチ（`true` / `false`）。省略したとき、空でない `providers` はオンを意味します。 |
| `webSearch.providers`            | ウェブ検索に割り当てるプロバイダー ID（`providers:` 配下のキー）。無効時も保持されます。 |
| `webSearch.defaultSearchBackend` | 任意: `tavily` または `parallel`（リクエストごとに推定されないときのデフォルト）。    |

#### Tavily

| 設定                           | 説明                                          |
| ------------------------------ | --------------------------------------------- |
| `webSearch.tavily.apiKey`      | Tavily の API キー。`${ENV_VAR}` に対応します。 |
| `webSearch.tavily.searchDepth` | `basic` または `advanced`（任意）。           |
| `webSearch.tavily.maxResults`  | 結果数、1–10（任意）。                        |

#### Parallel

| 設定                               | 説明                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `webSearch.parallel.apiKey`        | Parallel の API キー。`${ENV_VAR}` に対応します。                                             |
| `webSearch.parallel.mode`          | `turbo`、`basic`、または `advanced`（任意。デフォルトは `basic`）。                           |
| `webSearch.parallel.maxResults`    | 結果数、1–10（任意）。                                                                        |
| `webSearch.parallel.publishedAfter` | 新しさフィルター用の任意の RFC 3339 日付（`YYYY-MM-DD`）。                                   |
| `webSearch.parallel.location`      | 地域ターゲット: 任意の ISO 3166-1 alpha-2 コード（例: `us`、`cn`、`gb`）。省略すると自動。Parallel が未対応のコードは無視されることがあります。 |
| `webSearch.parallel.includeDomains` | 任意のドメイン許可リスト（YAML 配列）。                                                      |
| `webSearch.parallel.excludeDomains` | 任意のドメイン拒否リスト（YAML 配列）。                                                      |
| `webSearch.parallel.liveFetch`     | 任意: キャッシュが古いときにライブ取得を有効にします（レイテンシは高くなります）。            |
| `webSearch.parallel.maxCharsPerResult` | 任意の、結果 URL ごとの抜粋サイズ上限。                                                   |

トップレベルのキーは `webSearch` の代わりに `web_search` も使えます（ネストの形は同じです）。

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

`enabled: false` にすると、`providers` のプリセット一覧を消さずにウェブ検索をオフにできます。

同じ項目はダッシュボードの **機能** タブから編集できます。

### 完全な例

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

## API エンドポイント

これらのエンドポイントを使うと、スクリプトから CCRelay を操作できます。`/ccrelay/api/…` へのリクエストにはすべて管理トークンが必要です。これは `~/.ccrelay/config.yaml` の `server.apiBearerToken` です。ここでは [API キー](#api-キー) は使えません。

```bash
curl http://127.0.0.1:7575/ccrelay/api/status \
  -H "Authorization: Bearer <管理トークン>"
```

| エンドポイント                  | メソッド   | 説明                           |
| ------------------------------- | ---------- | ------------------------------ |
| `/ccrelay/api/status`           | GET        | プロキシの状態とイベントループ遅延 |
| `/ccrelay/api/providers`        | GET        | プロバイダーの一覧             |
| `/ccrelay/api/switch/{id}`      | GET        | プロバイダーへ切り替え         |
| `/ccrelay/api/switch`           | POST       | プロバイダーを切り替え（JSON ボディ） |
| `/ccrelay/api/providers/export` | POST       | ID でプロバイダーをエクスポート |
| `/ccrelay/api/providers/import` | POST       | プロバイダーをインポート（ID でマージ） |
| `/ccrelay/api/queue`            | GET        | キューの統計とイベントループ遅延 |
| `/ccrelay/api/logs`             | GET        | リクエストログ                 |
| `/ccrelay/api/config`           | GET, PATCH | 設定の節を読み書き             |
| `/ccrelay/api/muse` | GET, POST | [Muse の状態、リソースと会話の操作](docs/muse-code-agent.md#management-api) |
| `/ccrelay/api/muse/events` | GET | Muse の会話のリアルタイム更新（SSE） |
| `/ccrelay/api/api-keys`         | GET, PATCH, POST | キーの一覧、機能のオン／オフ、キーの作成 |
| `/ccrelay/api/api-keys/{id}`    | PATCH, DELETE | キーの編集または削除        |
| `/ccrelay/api/api-keys/{id}/secret` | GET    | 表示とコピー用の完全なキー値 |
| `/ccrelay/api/api-keys/usage`   | GET        | すべてのキーの利用状況の要約   |
| `/ccrelay/api/api-keys/{id}/usage` | GET     | 1 つのキーの利用状況の詳細     |
| `/ccrelay/ws`                   | WebSocket  | Follower の同期                |
| `/ccrelay/`                     | GET        | Web UI ダッシュボード          |

その他のパスはモデルへのリクエストです。`routing.forward` のルールに従って転送され、一致するルールがないパスは 404 を返します。対応するパスは [OpenAI 形式の変換](#openai-形式の変換) を参照してください。

---

## コマンド

| コマンド                 | ID                       | 説明               |
| ------------------------ | ------------------------ | ------------------ |
| CCRelay: Show Menu       | `ccrelay.showMenu`       | メインメニューを表示 |
| CCRelay: Switch Provider | `ccrelay.switchProvider` | プロバイダー選択   |
| CCRelay: Start Server    | `ccrelay.startServer`    | サーバーを起動     |
| CCRelay: Stop Server     | `ccrelay.stopServer`     | サーバーを停止     |
| CCRelay: Open Settings   | `ccrelay.openSettings`   | 拡張機能の設定     |
| CCRelay: Show Logs       | `ccrelay.showLogs`       | 出力ログ           |
| CCRelay: Clear Logs      | `ccrelay.clearLogs`      | 出力ログを消去     |
| CCRelay: Open Dashboard  | `ccrelay.openWebUI`      | Web ダッシュボード |

---

## 開発

```bash
npm run compile        # 型チェック
npm run watch          # 監視して再コンパイル
npm run lint           # Lint
npm run format         # フォーマット
npm run test           # ユニットテスト
npm run test:integration
npm run test:all
npm run test:coverage
npm run package        # VSIX をビルド
npm run build:dev      # 開発ビルド
npm run build:prod     # 本番ビルド

# Electron デスクトップアプリ
npm run desktop:start
npm run desktop:pack:mac
npm run desktop:pack:win
```

### プロジェクト構成

```
ccrelay/
├── packages/
│   ├── core/              # 共有ランタイム（プロキシ、設定、コンバーター）
│   ├── vscode/            # VS Code 拡張機能
│   └── desktop/           # Electron デスクトップアプリ
├── web/                   # Web UI（React + Vite）
├── tests/                 # Vitest のユニットテストと統合テスト
├── scripts/               # ビルドとパッケージの補助
└── dists/                 # パッケージされた .vsix
```

---

## ファイルの場所

| ファイル | 場所                                                     | 説明                       |
| -------- | -------------------------------------------------------- | -------------------------- |
| 設定     | `~/.ccrelay/config.yaml`                                 | メイン設定（自動作成）     |
| 状態     | `~/.ccrelay/state.json`                                  | アクティブなプロバイダー ID |
| IPC ロック | `~/.ccrelay/ccrelay-lock.sock`（Unix）/ 名前付きパイプ（Win） | Leader の選出          |
| ログ DB  | `~/.ccrelay/logs.db`                                     | リクエストログ（Leader のみ） |
| Muse リソース | `~/.ccrelay/experiments/muse/resources/` | ダウンロードしたランタイム、SDK、専用の実行環境 |
| Muse の会話 | `~/.ccrelay/experiments/muse/threads/` | 会話ごとの履歴とネイティブセッションデータ |

---

## 貢献

ローカルテスト、日次テストレポート、手動の共存確認は [CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

Issue と Pull Request を歓迎します。

---

## 謝辞

CCRelay は AI コーディングアシスタント（[Cursor](https://cursor.com) と
[Claude Code](https://claude.ai/code)）を使って開発されています。
メンテナーがすべてのリリースを設計し、レビューし、テストします。

---

## ライセンス

[MIT ライセンス](LICENSE)

著作権 (c) 2026 [infLab](https://github.com/inflaborg)
