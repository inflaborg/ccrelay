# CCRelay

[![Latest release](https://img.shields.io/github/v/release/inflaborg/ccrelay)](https://github.com/inflaborg/ccrelay/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/inflaborg/ccrelay/total)](https://github.com/inflaborg/ccrelay/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Daily tests](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Finflaborg%2Fccrelay%2Ftest-reports%2Fbadge.json)](https://github.com/inflaborg/ccrelay/tree/test-reports)

**Claude Code, Claude Desktop, ChatGPT 데스크톱 앱(ChatGPT Work와 Codex)에서 서드파티 모델을 사용합니다.**

**CCRelay**는 macOS와 Windows용 무료 오픈 소스 데스크톱 앱입니다. **Claude Code**, **Claude Desktop**(서드파티 추론과 Cowork), **ChatGPT 데스크톱 앱**(ChatGPT Work와 Codex), **Codex CLI**가 GLM, Kimi, DeepSeek, Gemini, Qwen, MiniMax, Xiaomi MiMo 같은 서드파티 모델이나 OpenAI 또는 Anthropic 호환 API를 쓰게 합니다. 이미 쓰는 클라이언트는 그대로 두고, 한곳에서 모델을 바꿉니다. 로컬 프록시가 Anthropic 형식과 OpenAI 형식을 자동으로 변환합니다. VS Code 확장도 있습니다.

**다운로드**: [최신 릴리스](https://github.com/inflaborg/ccrelay/releases/latest) — macOS `.dmg`(Apple Silicon, Intel) · Windows `.exe`(x64, arm64) · VS Code 확장은 [Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode)와 [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode)

**웹사이트**: [https://ccrelay.inflab.org](https://ccrelay.inflab.org) · **[English](./README.md)** · **[中文](./README_CN.md)** · **[日本語](./README_JA.md)** · **한국어**

![CCRelay 데스크톱 앱 — 제공자 목록](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

---

## 목차

- [지원 클라이언트](#지원-클라이언트)
- [3단계로 시작하기](#3단계로-시작하기)
- [핵심 기능](#핵심-기능)
- [자주 묻는 질문](#자주-묻는-질문)
- [개인정보와 로컬 데이터](#개인정보와-로컬-데이터)
- [지원 제공자](#지원-제공자)
- [설치](#설치)
- [수동 구성](#수동-구성)
- [클라이언트 연동](#클라이언트-연동)
- [사용 안내](#사용-안내)
  - [다중 인스턴스 모드](#다중-인스턴스-모드)
  - [제공자 모드](#제공자-모드)
  - [모델 매핑](#모델-매핑)
  - [Claude Desktop / Cowork 모델 ID 제한](#claude-desktop--cowork-모델-id-제한)
  - [OpenAI 형식 변환](#openai-형식-변환)
  - [Web UI 대시보드](#web-ui-대시보드)
  - [Muse Code Agent(데스크톱 전용)](#muse-code-agent)
- [구성](#구성)
  - [API 키](#api-키)
  - [외부 웹 검색](#외부-웹-검색)
- [API 엔드포인트](#api-엔드포인트)
- [명령](#명령)
- [개발](#개발)
- [파일 위치](#파일-위치)
- [라이선스](#라이선스)

---

## 지원 클라이언트

| 클라이언트                                         | 연결 방법                                                                                    |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Claude Code**(CLI와 IDE 확장)                    | 클라이언트 구성 → Claude Code → 적용                                                         |
| **Claude Desktop**(서드파티 추론, Cowork)          | 클라이언트 구성 → Claude Desktop → 적용한 뒤 Claude Desktop을 다시 시작합니다                |
| **Codex CLI**                                      | 클라이언트 구성 → Codex → 적용한 뒤 Codex를 다시 시작합니다                                  |
| **ChatGPT 데스크톱 앱**(ChatGPT Work, Codex)       | Codex CLI와 같은 `~/.codex/config.toml`: 적용한 뒤 ChatGPT 데스크톱 앱을 다시 시작합니다     |
| Anthropic 또는 OpenAI 사용자 지정 URL을 받는 도구  | `http://127.0.0.1:7575/anthropic` 또는 `http://127.0.0.1:7575/openai`                        |

클라이언트별 자세한 내용: [클라이언트 연동](#클라이언트-연동).

---

## 3단계로 시작하기

1. **데스크톱 앱을 설치합니다.** [Releases](https://github.com/inflaborg/ccrelay/releases/latest)에서 받아 엽니다. 로컬 프록시는 `http://127.0.0.1:7575`에서 시작됩니다.
2. **제공자를 추가합니다.** **제공자 → 제공자 추가**를 열고, 프리셋(Azure OpenAI, xAI Grok, Gemini (AI Studio / Vertex AI), GLM, Xiaomi MiMo, DeepSeek, MiniMax, Meituan LongCat, Astraflow)을 고르거나 아무 베이스 URL이나 입력한 다음 API 키를 붙여 넣고, 기본 제공 테스트를 실행한 뒤 만듭니다.
3. **클라이언트를 연결합니다.** **클라이언트 구성**을 열고 Claude Code, Claude Desktop 또는 Codex를 선택한 다음 **적용**을 클릭합니다. 위 표에 다시 시작하라고 되어 있으면 클라이언트를 다시 시작합니다.

나중에 모델을 바꾸려면 다른 제공자 카드를 선택하고 **적용**을 클릭하거나, **스마트 라우팅**을 켜서 모든 제공자의 모델을 한 목록으로 보고 클라이언트 안에서 고릅니다. 클라이언트 구성 페이지의 **복원**은 클라이언트 변경을 되돌립니다.

![클라이언트 구성](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

파일을 직접 편집하려면 [수동 구성](#수동-구성)을 보십시오.

---

## 핵심 기능

**이미 쓰는 클라이언트에서 아무 모델이나 사용**

- 로컬 주소 하나가 Claude Code, Claude Desktop, Codex CLI, ChatGPT 데스크톱 앱을 제공합니다.
- 요청은 Anthropic Messages, OpenAI Chat Completions, OpenAI Responses 사이에서 자동으로 변환됩니다.
- 모델 이름은 와일드카드로 매핑되고, Claude Desktop에는 받아들이는 Claude 형식 별칭이 붙습니다.
- 스마트 라우팅은 모든 제공자의 모델을 하나의 카탈로그에 나열하고, 요청마다 모델로 라우팅합니다.

**파일을 고치지 않고 설정**

- 제공자 마법사에는 인기 벤더 프리셋과 기본 제공 엔드포인트 테스트가 있습니다.
- 클라이언트 구성은 각 클라이언트의 설정을 한 번에 쓰고, 필요하면 API 키도 쓰며, 복원은 이를 되돌립니다.
- 구성 변경은 다시 시작하지 않아도 적용됩니다. 수동 편집용 `~/.ccrelay/config.yaml`도 그대로 있습니다.
- 제공자는 JSON으로 내보내고 가져올 수 있습니다.

**무슨 일이 일어나는지 보기**

- 로그 탭은 각 요청의 헤더와 본문을 보여주고, 고른 행을 zip으로 내보냅니다.
- 대시보드는 토큰 사용량, 캐시 적중률, 첫 토큰까지 시간, 출력 속도, 제공자별 차트를 보여 줍니다.
- 채팅에서 모델을 테스트하거나 선택 기능인 [Muse Code Agent(데스크톱 전용)](#muse-code-agent)로 요청 문제를 조사하고 나중에 작업을 이어갈 수 있습니다.
- 선택적 로컬 웹 검색(Tavily 또는 Parallel)이 자체 검색이 없는 제공자를 대신합니다.

**일하는 곳에서 실행**

- 데스크톱 앱은 macOS(Apple Silicon, Intel)와 Windows(x64, arm64)에서 동작하고 스스로 업데이트합니다.
- VS Code 확장은 데스크톱 앱과 같은 구성과 프록시를 공유합니다.

---

## 자주 묻는 질문

**Claude Desktop에서 GLM, Kimi, DeepSeek를 어떻게 쓰나요?**
CCRelay에 제공자를 추가한 다음 **클라이언트 구성 → Claude Desktop → 적용**을 클릭하고 Claude Desktop을 다시 시작합니다. CCRelay는 Claude Desktop을 서드파티 추론으로 바꾸고 각 모델에 Claude 형식 별칭을 줍니다. Claude Desktop은 `glm`, `kimi`, `deepseek` 같은 키워드가 들어간 모델 이름을 거부하기 때문입니다.

**ChatGPT 데스크톱 앱(ChatGPT Work 또는 Codex)에서 서드파티 모델을 어떻게 쓰나요?**
**클라이언트 구성 → Codex → 적용**을 클릭합니다. CCRelay는 `~/.codex/config.toml`과 모델 카탈로그를 씁니다. Codex CLI와 ChatGPT 데스크톱 앱이 둘 다 이를 읽습니다. ChatGPT 앱을 다시 시작한 다음 ChatGPT Work 또는 Codex의 목록에서 모델을 고릅니다.

**`settings.json`이나 `config.toml`을 손으로 고치지 않아도 되는 데스크톱 도구가 있나요?**
있습니다. **적용**을 클릭하면 CCRelay 데스크톱 앱이 Claude Code, Claude Desktop, Codex의 설정을 쓰고, **복원**이 되돌립니다.

**다른 설정을 유지하면서 CCRelay 연결을 해제하려면 어떻게 하나요?**
**클라이언트 설정 → 복원**에서 **연결 전 설정으로 복원**을 선택하면 현재 값이 CCRelay가 마지막으로 쓴 값과 같은 설정만 되돌립니다. 나중에 추가, 수정 또는 삭제한 내용은 유지되며 백업으로 파일 전체를 덮어쓰지 않습니다.

백업이 없어도 **공식 모델로 전환**을 선택할 수 있습니다. 관련 설정을 확인한 후 클라이언트를 다시 시작하세요. 백업할 때 이미 CCRelay를 사용 중이었다면 이후 변경만 취소할 수 있고 연결 전 상태로 돌아갈 수는 없습니다.

`~/.ccrelay/backups/clients/`의 로컬 백업에는 API 키가 포함될 수 있습니다. 공유하지 마세요.

**제공자에 OpenAI 호환 API만 있습니다. Claude Code가 쓸 수 있나요?**
쓸 수 있습니다. CCRelay는 Claude Code의 Anthropic 요청을 OpenAI Chat Completions 또는 Responses로 바꾸고, 도구 호출을 포함해 응답을 다시 변환합니다.

**제공자를 바꾼 뒤 클라이언트를 다시 시작해야 하나요?**
Claude Code는 다음 요청부터 새 제공자를 사용합니다. Codex CLI와 ChatGPT 데스크톱 앱은 모델 목록을 다시 읽으려면 다시 시작해야 합니다. Claude Desktop은 모델 목록을 새로 고치려면 다시 시작해야 할 수 있습니다.

**대화가 저장되나요?**
네. 일반 채팅 기록, Muse 대화, 프록시 로그는 별도로 저장됩니다. 본문 로깅을 꺼도 대화는 저장됩니다. [개인정보와 로컬 데이터](#개인정보와-로컬-데이터)를 참조하세요.

**CCRelay 자체에 API 키가 필요한가요?**
필요 없습니다. 제공자의 키만 있으면 됩니다. 프록시를 쓸 수 있는 사람을 제한하거나 사람 또는 도구별로 사용량을 보려면 [API 키](#api-키)를 켜십시오.

**CCRelay는 무료인가요?**
무료입니다. CCRelay는 MIT 라이선스의 오픈 소스입니다.

---

## 개인정보와 로컬 데이터

| 항목             | CCRelay가 하는 일                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 실행 위치        | 사용자 컴퓨터에서 실행됩니다. 프록시는 기본적으로 `127.0.0.1`에서 수신합니다.                                                        |
| 아웃바운드 트래픽 | 모델 요청은 설정한 제공자로 전송됩니다. CCRelay 웹 검색을 켜면 Tavily 또는 Parallel을 사용합니다. 업데이트 확인 시 GitHub Releases에, Muse 설치 시 Meta와 npm에 연결합니다. |
| 채팅 기록 | Agent와 Playground는 관리 화면의 로컬 스토리지를 사용합니다. Muse는 프록시를 실행하는 컴퓨터에 별도 파일을 저장합니다. 대화를 삭제해도 프록시 로그나 제공자가 보관한 데이터는 삭제되지 않습니다. |
| 텔레메트리       | 없습니다.                                                                                                                            |
| 요청 로그        | 요청과 응답 본문은 로그에서 볼 수 있도록 기본적으로 `~/.ccrelay/logs.db`에 저장됩니다. 30일, 10,000건 또는 256 MB를 넘는 오래된 로그는 삭제됩니다. |
| 로그 끄기        | `logging.storeBodies: false`로 설정하거나 설정에서 끕니다. 토큰과 속도 통계는 따로 유지됩니다.                                       |
| 데이터 삭제      | 로그 탭의 **모두 지우기**는 저장된 본문을 지웁니다. 대시보드의 **통계 초기화**는 사용량 숫자를 지웁니다.                             |
| API 키           | 제공자 키와 CCRelay 키는 `~/.ccrelay/config.yaml`에 저장됩니다. 제공자 키는 `${ENV_VAR}`를 쓰면 파일에 넣지 않아도 됩니다. 로그에 남는 헤더에서는 키가 가려집니다. |

---

## 지원 제공자

제공자 마법사에는 Azure OpenAI, xAI Grok, Gemini (AI Studio / Vertex AI), Z.ai GLM, Xiaomi MiMo, DeepSeek, MiniMax, Meituan LongCat, Astraflow(UCloud) 프리셋이 있습니다. 그 밖의 OpenAI 또는 Anthropic 호환 API(예: Kimi, Qwen, OpenRouter, 자체 호스팅 게이트웨이)도 사용자 지정 베이스 URL로 동작합니다.

**Google Gemini:** AI Studio 키는 **Gemini (AI Studio)**, Google Cloud AI Platform API 키는 **Gemini (Vertex AI)** 를 선택하세요. Vertex 프리셋은 Gemini 기본 API를 사용하므로 프로젝트 ID나 리전이 필요하지 않습니다. Gemini 3.8 Flash로 연결을 테스트한 후 프로젝트 권한에 맞게 다른 모델을 추가하세요.

### 제공자 API(호스트별)

모델 ID와 엔드포인트는 [제공자 프리셋](docs/provider-presets.md)을 참고하세요. CCRelay는 `baseUrl`의 호스트 이름으로 제공자를 구분합니다.

- **표에 있는 호스트**: 형식을 변환하고, 도구, 메시지, 요청 세부 사항을 벤더에 맞게 조정합니다.
- **그 밖의 호스트**: `platformRule`을 설정하거나 “골라 주기”를 쓰지 않으면 형식만 변환합니다.
- **클라이언트와 제공자의 형식이 같을 필요는 없습니다.** 표는 제공자가 지원하는 API를 보여 줍니다. 서로 다르면 CCRelay가 변환합니다.
- **웹 검색 서버 도구** 열은 제공자 자체 API 중 어디에서 웹 검색을 할 수 있는지 보여 줍니다.

**예:** Azure OpenAI는 Responses API에서만 웹 검색을 할 수 있습니다. 제공자 유형이 **OpenAI Chat + Responses** 또는 **OpenAI Responses**이면 Chat Completions 클라이언트도 검색할 수 있습니다. CCRelay가 그 요청을 Responses API로 보내기 때문입니다. **OpenAI Chat** 제공자는 Chat Completions에 머뭅니다.

| 제공자(대상 호스트)                                                    | Anthropic `/v1/messages` | OpenAI `/chat/completions` | OpenAI `/v1/responses` | 웹 검색 서버 도구        |
| ---------------------------------------------------------------------- | ------------------------ | -------------------------- | ---------------------- | ------------------------ |
| **Z.ai GLM**(`api.z.ai`, `open.bigmodel.cn`)                           | 지원                     | 지원                       | 별도 URL               | Anthropic 엔드포인트만   |
| **Xiaomi MiMo**(`api.xiaomimimo.com`)                                  | 지원                     | 지원                       | 지원                   | Chat만                   |
| **MiniMax**(`api.minimax.io`, `api.minimax.cn`, `api.minimaxi.com`)    | 지원                     | 지원                       | 지원                   | Anthropic / Responses |
| **Google Gemini**(OpenAI 호환, `generativelanguage.googleapis.com`)    | 지원하지 않음            | 지원                       | 지원하지 않음          | 지원하지 않음            |
| **Azure OpenAI**(`*.cognitiveservices.azure.com`)                      | 지원하지 않음            | 지원                       | 지원                   | Responses API만          |
| **xAI Grok**(`api.x.ai`, `api.grok.com`)                               | 지원하지 않음            | 지원                       | 지원                   | Responses API만          |
| _그 밖의 호스트_                                                       | _경우에 따라 다름_       | _경우에 따라 다름_         | _경우에 따라 다름_     | 일반 변환만              |

Azure에 올라간 Grok은 Azure OpenAI 행을 사용합니다. 제공자를 Azure 호환 호스트로 지정하고 `platformRule`을 `azure-openai`로 설정해야 CCRelay가 Grok 도구 보정을 적용합니다. 회사 도메인에서는 제공자 양식이나 일반 마법사 엔드포인트에서 “골라 주기”를 누르세요. 테스트는 소량의 과금 요청을 보내고 규칙을 추천합니다.

**스크린샷(CCRelay를 거친 Claude Code)**

![Claude Code — GLM 웹 검색 서버 도구](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-glm-web-search.webp)

![Claude Code — Xiaomi MiMo 웹 검색 서버 도구](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-claude-xiaomi-mimo-web-search.webp)

---

## 설치

### 데스크톱 앱(권장)

- [GitHub Releases](https://github.com/inflaborg/ccrelay/releases/latest)에서 받습니다:
  - **macOS**: `CCRelay-<version>-darwin-arm64.dmg`(Apple Silicon) 또는 `-darwin-x64.dmg`(Intel)
  - **Windows**: `CCRelay-<version>-win32-x64.exe` 또는 `-win32-arm64.exe`
- 앱은 트레이(macOS에서는 메뉴 막대)에 있습니다. 트레이 → **대시보드 열기**가 대시보드를 엽니다. **로그 폴더 열기**는 `~/.ccrelay/logs/` 아래의 런타임 진단을 엽니다.
- 업데이트는 실행 약 15초 뒤에 확인하고, 그다음부터 24시간마다 확인합니다. 트레이 → **업데이트 확인…**은 즉시 확인합니다. 확인하면 업데이트를 받아 앱을 다시 시작합니다.
- 트레이 → **업데이트 채널**은 **Stable**과 **Dev** 빌드를 전환합니다.
- 데스크톱 앱은 VS Code 확장과 `~/.ccrelay/` 구성 및 실행 중인 프록시를 공유합니다.

### VS Code 확장

- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=infLab.ccrelay-vscode) 또는 [Open VSX](https://open-vsx.org/extension/infLab/ccrelay-vscode)에서 **CCRelay**를 설치하거나, [Releases](https://github.com/inflaborg/ccrelay/releases)에서 `.vsix`를 받아 `Extensions: Install from VSIX...`를 실행합니다.
- VS Code 1.80.0 이상이 필요합니다.
- CCRelay 상태 표시줄 항목 또는 `CCRelay: Switch Provider`로 제공자를 바꿉니다. 대시보드는 `CCRelay: Open Dashboard`로 엽니다.

### 소스에서 빌드

```bash
git clone https://github.com/inflaborg/ccrelay.git
cd ccrelay
npm install
npm run build
npm run package        # dists/ccrelay-vscode-*.vsix 를 만듭니다
```

데스크톱 빌드: [개발](#개발)을 보십시오.

---

## 수동 구성

대시보드의 모든 내용은 `~/.ccrelay/config.yaml`에 저장됩니다. 파일 편집을 선호하면 다음 단계를 사용합니다.

### 1. 제공자 추가

`~/.ccrelay/config.yaml`을 편집합니다(첫 실행 시 자동 생성):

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

### 2. Claude Code를 CCRelay로 향하게 하기

`~/.claude/settings.json`에 추가합니다:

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

선택적 등급별 모델 이름 — Claude Code 기본값을 덮어쓰려는 경우에만 필요합니다:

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

웹 대시보드의 **클라이언트 구성** 탭에서도 설정할 수 있습니다. 제안 모델 ID는 감지된 Claude Code 버전을 따르며, 감지하지 못하면 위의 2.1.226 기본값을 사용합니다. 같은 대화 상자에서 각 모델의 `/model` 선택기 설명과 지원 기능도 설정할 수 있습니다.

### 3. 제공자 전환

- 데스크톱 앱 또는 대시보드: **제공자**에서 제공자 카드를 고른 다음 **적용**을 클릭합니다
- VS Code: CCRelay 상태 표시줄 항목을 클릭하거나 `CCRelay: Switch Provider`를 실행합니다
- 파일: `config.yaml`의 `defaultProvider`를 바꿉니다(자동으로 반영됩니다)

---

## 클라이언트 연동

CCRelay는 같은 포트(기본 **7575**)에서 **Anthropic**과 **OpenAI** 호환 경로를 모두 제공합니다. URL 접두사로 프로토콜을 고릅니다:

| 클라이언트                             | 프로토콜  | 베이스 URL                        |
| -------------------------------------- | --------- | --------------------------------- |
| **Claude Code**                        | Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Claude Desktop**(서드파티 추론 / Cowork) | Anthropic | `http://127.0.0.1:7575/anthropic` |
| **Codex CLI / ChatGPT 데스크톱 앱**    | OpenAI    | `http://127.0.0.1:7575/openai`    |

`http://127.0.0.1:7575`를 직접 가리키면 기존 `/v1/...` 경로도 계속 동작합니다.

[API 키](#api-키)를 켰다면 클라이언트마다 키도 필요합니다. **적용**이 자동으로 추가합니다.

### Claude Code

**클라이언트 구성 → Claude Code → 적용**을 사용하거나, `~/.claude/settings.json` 항목은 [수동 구성](#수동-구성)을 보십시오.

빠른 테스트(현재 셸만):

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:7575/anthropic
claude
```

### Claude Desktop(서드파티 추론과 Cowork)

**클라이언트 구성 → Claude Desktop → 적용**(macOS와 Windows)은 Claude Desktop을 CCRelay를 거친 서드파티 추론으로 바꿉니다. 게이트웨이 URL은 `http://127.0.0.1:7575/anthropic`, 자리 표시자 API 키, `x-ccrelay-model-alias` 헤더입니다. 그 뒤 Claude Desktop을 다시 시작합니다. **공식 모델로 전환**은 프로필 목록을 삭제하지 않고 Claude Desktop을 공식 모드로 되돌립니다.

직접 설정하려면 Claude Desktop에서 **서드파티 추론 구성**을 열고, 위의 게이트웨이 URL을 설정하고, 아무 API 키나 입력한 다음 `x-ccrelay-model-alias` 헤더를 추가합니다. 서드파티 모델 이름에는 Claude 형식 별칭이 필요합니다. [Claude Desktop / Cowork 모델 ID 제한](#claude-desktop--cowork-모델-id-제한)을 보십시오.

### Codex CLI와 ChatGPT 데스크톱 앱

Codex CLI와 ChatGPT 데스크톱 앱(ChatGPT Work와 Codex 모두)은 같은 `~/.codex/config.toml`을 읽습니다. **클라이언트 구성 → Codex → 적용**을 사용하거나, 파일을 직접 만듭니다:

```toml
model = "gpt-5.4-mini"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://localhost:7575/openai"
```

**적용**은 `~/.codex/ccrelay-model-catalog.json`도 씁니다. Codex가 `/model`에 보여 주는 모델 목록입니다.

- **컨텍스트 및 기능:** **제공자 → 모델 기본 설정**에서 모델별로 설정하세요. 설정은 `~/.ccrelay/model-meta.json`에 자동으로 저장됩니다. **클라이언트 구성 → Codex → 보기 및 편집**에서는 Codex에만 적용할 설정과 [자동 압축 임계값](docs/codex-model-catalog.md)을 변경할 수 있습니다.
- **표시되는 모델:** 활성 제공자의 사용자 지정 모델(또는 정확한 `modelMap` 항목). 스마트 라우팅이 켜져 있으면 모든 제공자의 라우팅된 모델.
- **기본 모델:** `model`을 목록에 있는 id 중 하나로 설정합니다.
- **추론 수준:** low, medium, high(기본값), xhigh. gpt-5.6과 gpt-6은 max도 지원합니다. `/model` 또는 `config.toml`의 `model_reasoning_effort`로 바꿉니다.
- 스레드 제목 생성 같은 **백그라운드 작업**은 목록의 첫 번째 모델을 사용합니다. Codex 모델 대화상자의 **모델 목록 및 백그라운드 작업 → 백그라운드 작업 모델**에서 지정합니다.
- 적용하거나 제공자를 바꾼 뒤에는 목록을 다시 읽도록 Codex CLI 또는 ChatGPT 데스크톱 앱을 **다시 시작**합니다.

---

## 사용 안내

### 다중 인스턴스 모드

VS Code 창이 여러 개 열려 있을 때:

- 한 인스턴스가 **Leader**가 되어 HTTP 서버를 실행하고, 나머지는 **Follower**입니다
- Leader는 WebSocket으로 제공자 변경을 Follower에 알립니다
- Leader가 종료되면 Follower가 자동으로 이어받습니다
- 상태 표시줄에 역할이 나옵니다: `$(broadcast)` = Leader, `$(radio-tower)` = Follower

**로깅**: 요청 로그는 Leader만 저장합니다. Follower는 로그 API 호출을 Leader로 프록시합니다. Leader에 닿지 않으면 그 호출은 503을 반환합니다.

**IPC 잠금**(Unix/macOS에서는 `~/.ccrelay/ccrelay-lock.sock`, Windows에서는 명명된 파이프)이 VS Code와 데스크톱 앱 사이의 Leader 선출을 조율합니다.

### 제공자 모드

| 모드          | 인증 동작                           | 용도                                          |
| ------------- | ----------------------------------- | --------------------------------------------- |
| `passthrough` | 원래 인증 헤더를 유지합니다         | 클라이언트 자신의 로그인을 보내야 하는 경우   |
| `inject`      | 인증을 제공자 API 키로 바꿉니다     | 서드파티 제공자(GLM, OpenRouter 등)           |

새 제공자의 기본값은 `inject`입니다. 클라이언트가 자신의 로그인을 전달해야 할 때만 `passthrough`를 사용합니다. 그 로그인은 그대로 업스트림으로 전달되며, Anthropic, OpenAI 등은 이를 비표준 클라이언트로 볼 수 있습니다.

**0.3.7**부터 CCRelay는 Claude Official을 기본 제공하지 않습니다. 업스트림은 직접 추가합니다. 업그레이드 때 삭제되는 것은 출고 상태이고 사용 중이 아닌 Official뿐입니다. 수정했거나 현재 사용 중인 Official은 남으며, 다른 제공자와 같이 비활성화, 이름 변경, 삭제할 수 있습니다.

### 모델 매핑

와일드카드를 지원하며 Claude 모델 이름을 제공자별 모델에 대응시킵니다:

```yaml
modelMap:
  - pattern: "claude-opus-*"
    model: "glm-5"
  - pattern: "claude-sonnet-*"
    model: "glm-4.7"
```

**비전 모델 매핑** — 멀티모달 요청용 별도 매핑:

```yaml
vlModelMap:
  - pattern: "claude-*"
    model: "vision-model"
```

`modelMap`은 요청 본문(`model` 필드)에만 적용됩니다. `GET /models` 응답은 다시 쓰지 않습니다.

### Claude Desktop / Cowork 모델 ID 제한

Claude Desktop 1.7196.0 이상은 `qwen`, `glm`, `kimi`, `deepseek` 같은 단어가 들어간 모델 이름을 거부합니다. 그래서 CCRelay는 각 모델에 Claude 형식 별칭을 줍니다. 예를 들어 `glm-5.1`은 `claude-363a702b`가 됩니다.

**대부분은 여기서 할 일이 없습니다.** 별칭은 제공자 마법사가 만들고, **클라이언트 구성 → Claude Desktop → 적용**이 켭니다.

동작 방식:

1. Claude Desktop은 모든 요청에 `x-ccrelay-model-alias` 헤더를 보냅니다. 값은 무엇이든 됩니다.
2. CCRelay는 모델 목록에서 별칭을 반환합니다. 이 헤더를 보내지 않는 클라이언트에는 실제 이름이 보입니다.
3. Claude Desktop이 별칭을 요청하면 `modelMap`이 실제 이름으로 되돌립니다.

#### 모델 목록 만들기

제공자 편집기의 **사용자 지정 모델 빠른 채우기**는 목록, 별칭, 모델 맵을 자동으로 만듭니다. 모델 ID와 표시 이름을 입력하십시오. Haiku, Sonnet, Opus에 어떤 모델이 응답할지도 고를 수 있습니다. 기본값은 첫 번째 모델입니다.

![사용자 지정 모델 빠른 채우기](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-2.webp)

![사용자 지정 모델 목록](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/provider-custom-model-1.webp)

#### 별칭을 직접 켜기

**적용**을 쓰지 않는다면 Claude Desktop에서 **서드파티 추론 구성**을 열고 **게이트웨이 추가 헤더**에 `x-ccrelay-model-alias`를 추가합니다.

![Cowork 게이트웨이 추가 헤더](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/cowork-ccrelay-model-alias.webp)

#### 구성 파일 편집하기

`customModelsList`의 각 줄은 `실제 모델 ID;표시 이름;별칭`입니다. 표시 이름이 ID와 같으면 비워 둘 수 있습니다. 별칭은 `claude-` 뒤에 하이픈이 없는 한 단어가 와야 합니다. `claude-a1b2c3d4`는 되지만 `claude-my-model`은 안 됩니다.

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

| `modelMap` 규칙                                      | 하는 일                                                        |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| `claude-363a702b` → `glm-5.1`                        | 별칭을 실제 이름으로 되돌립니다                                |
| `glm-5.1` → `glm-5.1`                                | 실제 이름이 와일드카드에 걸리지 않고 그대로 동작하게 합니다    |
| `claude-haiku-*`, `claude-sonnet-*`, `claude-opus-*` | Claude 계열마다 쓸 모델을 정합니다                             |
| `claude-*`, `gpt-*`                                  | 그 밖의 이름을 모두 첫 번째 모델로 보냅니다                    |

목록을 직접 편집한 뒤에는 제공자 편집기에서 **모델 맵 다시 만들기**를 클릭합니다. Haiku, Sonnet, Opus 선택은 해당 모델이 남아 있으면 유지됩니다. `gpt-*-mini`처럼 직접 추가한 다른 와일드카드 규칙은 다시 추가해야 합니다.

### OpenAI 형식 변환

`providerType`은 업스트림이 받는 프로토콜입니다. 모든 제공자는 Claude, Chat Completions, Responses 클라이언트를 받습니다. 같은 프로토콜은 그대로 전달하고, 다르면 변환한 뒤 응답을 클라이언트 프로토콜로 되돌립니다. **OpenAI Chat + Responses**(`openai`)만 플랫폼 규칙이 Chat과 Responses 사이를 바꿀 수 있습니다. 다른 유형은 설정한 프로토콜을 따릅니다.

CCRelay는 세 가지 요청 형식을 받습니다. 클라이언트 형식은 경로로 정해집니다:

| 인바운드 경로                                      | 클라이언트 프로토콜     |
| -------------------------------------------------- | ----------------------- |
| `/v1/messages`, `/anthropic/v1/messages`           | Anthropic Messages      |
| `/v1/chat/completions`, `/openai/chat/completions` | OpenAI Chat Completions |
| `/v1/responses`, `/openai/responses`               | OpenAI Responses API    |
| `/v1/models`, `/openai/models`                     | OpenAI 모델 목록        |
| `/anthropic/v1/models`                             | Anthropic 모델 목록     |

**변환되는 경우**

| 상황                                           | 동작                                                         |
| ---------------------------------------------- | ------------------------------------------------------------ |
| 클라이언트와 제공자의 형식이 같음              | 그대로 전달합니다. 모델 매핑과 인증은 적용됩니다             |
| 형식이 다름                                    | 도구 호출을 포함해 요청과 응답을 모두 변환합니다             |
| 유형이 OpenAI Chat + Responses이고 규칙이나 모델이 다른 OpenAI 인터페이스를 필요로 함 | Chat 또는 Responses로 보낸 뒤 응답을 되돌립니다 |
| 모델 목록(`GET /models`)의 형식이 다름         | 목록을 변환합니다. 제공자 오류는 그대로 반환합니다           |

**스트리밍**

응답은 실시간으로 스트리밍됩니다. 변환된 응답도 대부분 그렇습니다. **OpenAI Responses** 제공자는 검색이 아닌 응답을 도착하는 대로 변환합니다. 검색 응답과 OpenAI Chat + Responses 제공자가 Responses로 받은 응답은 검색 결과 블록이 빠지지 않도록 버퍼링합니다. 변환 전에 전체 응답이 필요할 때도 변환된 응답은 마지막에 한꺼번에 도착합니다.

**예: OpenAI 호환 제공자(Gemini)**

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

### Web UI 대시보드

기본 제공 웹 대시보드는 명령 팔레트 → `CCRelay: Open Dashboard`(VS Code) 또는 트레이 메뉴 → **대시보드 열기**(데스크톱 앱)로 엽니다.

| 탭 | 할 수 있는 일 |
| --- | --- |
| **채팅** | 다른 클라이언트를 열지 않고 아무 제공자나 시험합니다. |
| **클라이언트 설정** | Claude Code, Claude Desktop, Codex를 연결하고, **복원**으로 되돌립니다. 설치된 Claude Code 버전도 보여 줍니다. |
| **대시보드** | 서버 상태, 현재 제공자, 토큰 사용량, 속도를 선택한 기간으로 봅니다. |
| **스마트 라우팅** | 모든 제공자를 하나의 모델 목록으로 합쳐, 제공자를 바꾸지 않고 모델을 바꿉니다. [스마트 라우팅](#스마트-라우팅)을 보십시오. |
| **제공자** | 제공자를 추가하고 편집합니다. 카드를 클릭한 다음 **적용**을 누르면 바뀝니다. **선택**으로 내보내거나 삭제합니다. |
| **기능** | Tavily 또는 Parallel로 로컬 웹 검색을 설정합니다. [외부 웹 검색](#외부-웹-검색)을 보십시오. |
| **API 키** | 키를 만들고, 쓸 수 있는 제공자를 제한하고, 키별 사용량을 봅니다. 기본값은 꺼짐입니다. [API 키](#api-키)를 보십시오. |
| **로그** | 요청과 응답을 페이지별로 확인하고 여러 페이지에서 선택한 최대 100개 행을 zip으로 내보냅니다. 로깅이 꺼져 있으면 숨겨집니다. |
| **설정** | `config.yaml`을 편집합니다. 라우팅, 동시성, 로그 본문 및 보관 설정은 저장 시 적용됩니다. 서버 주소나 데이터베이스를 변경한 후에는 다시 시작하세요. |

> **참고**: 브라우저에서 `http://127.0.0.1:7575/ccrelay/`를 직접 열어서는 대시보드에 들어갈 수 없습니다. 접근은 내부 헤더를 포함하는 VS Code 확장 또는 데스크톱 앱에서 온 요청으로 제한됩니다. 확장 명령이나 데스크톱 트레이 메뉴로 대시보드를 여십시오.

**Web UI**

![클라이언트 구성](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-1.webp)

![기본 모델 구성](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-setup-2.webp)

![기능 — Tavily 웹 검색](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-capabilities-websearch-tavily.webp)

![요청 로그](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-1.webp)

![로그 상세](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-ccrelay-3.webp)

**데스크톱 앱**

![데스크톱 — 대시보드](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-1.webp)

![데스크톱 — 제공자 목록](https://raw.githubusercontent.com/inflaborg/ccrelay/main/docs/screenshot-desktop-2.webp)

### Muse Code Agent

**데스크톱 전용 실험 기능으로 기본값은 꺼짐입니다.** VS Code 확장에서는 Muse를 사용할 수 없습니다. 데스크톱 앱에서 프록시를 실행하고 해당 관리 화면을 여세요. VS Code 확장이 먼저 프록시를 시작했다면 확장의 서버를 중지하고 데스크톱 앱을 먼저 시작하세요. 기존 Agent 및 Playground는 두 환경 모두에서 사용할 수 있습니다.

CCRelay에 설정한 모델로 최근 실패한 요청을 조사하고 나중에 같은 대화에서 작업을 이어갈 수 있습니다. 별도의 Meta 로그인이나 제공자 키 재입력이 필요하지 않습니다. 설정에 스위치가 없으면 현재 버전에 아직 이 기능이 포함되지 않았을 수 있습니다.

| 채팅 모드 | 용도 | 기록 저장 위치 |
| --- | --- | --- |
| Playground | 프로토콜 테스트 또는 지원 모델로 이미지 전송 | 관리 화면 로컬 스토리지에 저장하며 이미지 본문은 제외 |
| Agent | 내장 도구와 대화 메모를 이용한 간단한 질문 | 관리 화면 로컬 스토리지 |
| Muse Code Agent(데스크톱 전용) | 여러 단계의 작업, 도구별 승인, 재시작 후 대화 재개 | CCRelay를 실행하는 컴퓨터의 별도 세션 |

**대화 시작**

1. **설정 → 실험 기능 → Muse Code Agent**를 켭니다(`experiments.museAgent: true`). 스위치만 켜면 다운로드가 시작되지 않습니다.
2. **채팅 → Muse Code Agent**에서 **다운로드 및 설치**를 선택합니다. CCRelay가 Meta와 npm에서 런타임과 SDK를 다운로드하고 검증합니다. 플랫폼에 따라 약 374~576 MiB를 다운로드하며 캐시를 위한 여유 공간도 필요합니다.
3. 현재 제공자 또는 스마트 라우팅에서 도구 호출을 지원하는 모델을 선택합니다. “최근 20건 중 실패한 요청을 모델과 상태 코드별로 정리해 줘”라고 물어보세요. 처음 시작할 때 수십 초가 걸릴 수 있습니다.

![Muse Code Agent 모델 선택, 작업 예시 및 컨텍스트 사용량](docs/screenshot-muse-agent-ko.webp)

**Muse의 접근 범위**: 프로젝트가 아닌 격리된 읽기 전용 공간을 사용합니다. 셸 실행 및 작업 공간 파일 쓰기는 비활성화됩니다. CCRelay 도구 요청에는 **한 번 허용** 또는 **거부**를 선택합니다. 2분 동안 응답하지 않으면 자동으로 거부됩니다. 대화와 승인한 결과는 선택한 모델로 전송됩니다.

| 작업 | CCRelay 도구가 반환하는 데이터 |
| --- | --- |
| 사용량 및 캐시 적중률 비교 | 지난 24시간 요청 및 토큰 통계 |
| 지연되거나 실패한 요청 찾기 | 최근 최대 20건의 시간, 제공자, 모델, 상태, 소요 시간 및 토큰 수. 헤더와 본문은 제외 |
| 공개된 오류 설명 확인 | **기능**에서 웹 검색을 설정하면 검색 결과를 가져옵니다. 검색어는 검색 서비스로 전송됩니다 |

**컨텍스트**는 사용한 토큰 수와 한도를 표시하며 청구 금액이 아닙니다. Muse는 Codex 전용 설정 대신 제공자의 모델 기본 설정을 사용합니다. 백그라운드 확인을 포함해 한 작업에 여러 번 요금이 부과될 수 있습니다. 오른쪽 아래에 이번 모델 요청 횟수가 표시됩니다. Playground에서 응답하는 모델이라도 도구 호출에 실패할 수 있습니다.

**대화 재개 및 공간 확보**

- 기록 목록에서 대화를 선택해 재개합니다. 기존 모델을 사용할 수 없으면 원래 제공자로 돌아가거나 **새로 만들기**를 눌러 다른 모델을 선택하세요. Muse 작업은 한 번에 하나만 실행할 수 있습니다.
- 입력창 옆의 **중지**는 현재 작업을 중단합니다. **실행 중지**는 Muse를 종료하며 10분간 사용하지 않아도 자동 종료됩니다. 실험 기능을 끄면 탭도 숨겨집니다. 어느 경우에도 Muse가 제거되지 않습니다.
- 채팅 또는 설정에서 **리소스 삭제**를 선택하면 Muse를 중지하고 CCRelay가 다운로드한 프로그램과 캐시를 삭제합니다. 다른 Muse 설치나 대화는 유지됩니다. 다시 설치하면 대화를 이어갈 수 있습니다.
- **대화 삭제**는 선택한 대화 기록과 해당 Muse 세션 데이터를 영구 삭제합니다. [프록시 로그](#로깅)는 별도 보관 규칙을 따릅니다.

[기술 문서: 설치, 권한, 저장소 및 문제 해결(영어)](docs/muse-code-agent.md)

---

## 구성

모든 설정은 `~/.ccrelay/config.yaml`에 있습니다. 첫 실행 시 만들어집니다.

- **직접 적은 값이 항상 우선합니다.** 적지 않은 항목은 기본값을 사용합니다.
- **목록**(`routing.forward`, `routing.block`, `concurrency.routes`)은 합쳐집니다. 직접 적은 행이 먼저이고 기본값이 그다음입니다. 목록을 비워 두려면 `[]`로 설정합니다.

> YAML 구성은 `camelCase`와 `snake_case` 키를 모두 지원합니다.

### 서버

| 설정               | 기본값      | 설명                                                                 |
| ------------------ | ----------- | -------------------------------------------------------------------- |
| `server.port`      | `7575`      | 프록시 서버 포트                                                     |
| `server.host`      | `127.0.0.1` | 바인드 주소. `127.0.0.1`은 이 기기에서만, `0.0.0.0`은 다른 기기에서도 접근할 수 있습니다. 다른 주소는 직접 입력할 수 있습니다. |
| `server.autoStart` | `true`      | VS Code 전용. 확장이 로드될 때 프록시를 자동 시작합니다. 데스크톱 앱은 항상 프록시를 시작합니다. |
| `server.locale`    | `""`        | Web UI 언어(`"en"`, `"zh"`, `"ja"`, `"ko"`). 설정되지 않으면 첫 방문 시 선택 화면을 표시합니다. |
| `server.apiBearerToken` | 자동 생성 | `/ccrelay/api/*`용 관리 토큰. 첫 실행 시 만들어집니다. 외부에 공개하지 마십시오. |

### 제공자

| 설정              | 기본값     | 설명                    |
| ----------------- | ---------- | ----------------------- |
| `defaultProvider` | 비어 있음  | 기본 제공자 ID. 제공자를 추가하기 전에는 비어 있음 |
| `providers`       | `{}`       | 제공자 맵(아래 참고). 새 설치에서는 비어 있음 |

각 제공자가 지원하는 항목:

| 필드           | 기본값            | 설명                                                                                         |
| -------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| `name`         | —                 | 표시 이름                                                                                    |
| `baseUrl`      | —                 | API 베이스 URL                                                                               |
| `mode`         | `"inject"`        | `passthrough`(인증 유지) 또는 `inject`(인증 교체). 새 제공자의 기본값은 `inject` |
| `providerType` | `"anthropic"`     | `"anthropic"`(Anthropic Messages), `"openai"`(OpenAI Chat + Responses), `"openai_chat"`(OpenAI Chat), 또는 `"openai_responses"`(OpenAI Responses). 이전 버전은 `openai_responses`를 거부합니다. |
| `platformRule` | `auto`            | 선택. `auto`는 호스트 이름으로 맞춥니다. 규칙 id(`glm`, `xiaomimimo`, `xiaomimimo-token-plan`, `minimax`, `azure-openai`, `gemini`, `deepseek`, `longcat`, `xai`)는 해당 규칙을 강제합니다. `none`은 플랫폼 규칙을 적용하지 않습니다. YAML은 `platform_rule`도 받습니다. |
| `openaiCompat` | —                 | 선택 레거시 필드. `platformRule`이 없고 호스트 이름이 맞지 않을 때 `azure_openai`는 계속 Azure Chat 형태를 적용합니다. `platformRule`을 권장합니다. |
| `singleLeadingSystem` | —          | 선택. `true`이면 Chat Completions 요청의 system과 developer를 하나로 합쳐 맨 앞에 둡니다. YAML은 `single_leading_system`도 받습니다. |
| `apiKey`       | —                 | inject 모드용 API 키. `${ENV_VAR}`를 지원합니다.                                             |
| `authHeader`   | `"authorization"` | 인증 헤더 이름                                                                               |
| `modelMap`     | —                 | 모델 이름 매핑(`[{pattern, model}]`, 와일드카드 지원)                                        |
| `vlModelMap`   | —                 | 비전 모델 매핑(멀티모달 요청용)                                                              |
| `headers`      | —                 | 사용자 지정 요청 헤더                                                                        |
| `enabled`      | `true`            | 사용/사용 안 함                                                                              |

### 스마트 라우팅

스마트 라우팅은 사용 중인 모든 제공자의 모델을 하나의 목록으로 합치고, 각 요청을 그 모델이 있는 제공자로 보냅니다.

- **켜기:** **제공자** 탭의 맨 위 카드를 사용합니다.
- **끄기:** 제공자 카드를 고르고 **적용**을 클릭합니다. 스마트 라우팅과 단일 제공자 중 하나만 켤 수 있습니다.
- **조정하기:** **스마트 라우팅** 탭에서 별칭 접두사, 제외할 모델, 사용자 지정 규칙, 제공자 접두사가 없는 모델의 처리 방법을 설정합니다.

| 설정                                  | 기본값          | 설명                                                                                                      |
| ------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------- |
| `smartRouting.enabled`                | `false`         | 제공자 탭에서 켭니다. 제공자 모델을 모으고 `<providerId>:<modelId>`로 라우팅합니다                        |
| `smartRouting.aliasPrefix`            | `"claude-"`     | 클라이언트가 `x-ccrelay-model-alias`를 보낼 때 표준 별칭 id(`claude-{8 hex}`)의 접두사                    |
| `smartRouting.exclude`                | —               | `/v1/models`에서 빼고 라우팅하지 않을 공개 모델 id의 와일드카드 목록. 제외된 id를 쓰는 요청은 거부됩니다 |
| `smartRouting.include`                | —               | 설정하면 일치하는 공개 id만 노출합니다(exclude와 동시에 쓸 수 없습니다)                                   |
| `smartRouting.modelsCache.ttlSeconds` | `600`           | 사용자 지정이 아닌 제공자의 업스트림 모델 목록 캐시 TTL                                                   |
| `smartRouting.bareModelFallback.mode` | `first-match`   | 클라이언트가 접두사 없는 모델 id를 보내면 YAML 순서의 첫 일치 제공자에 맞추거나 거부합니다                |
| `smartRouting.modelRules`             | —               | 카탈로그보다 먼저 맞추는 사용자 지정 규칙(`pattern`, `provider`, `model`). `/v1/models`에는 나오지 않습니다 |

### 라우팅

| 설정              | 기본값                                 | 설명                                                                                                                       |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `configVersion`   | `"0.3.7"`                              | 구성 스키마 버전. 더 오래된 구성은 시작 시 자동으로 올려집니다. 0.3.7부터 사용하지 않는 출고 Official은 업그레이드 때 삭제됩니다. |
| `routing.forward` | `[{path, provider}]`                   | 전달 규칙 — 첫 일치가 우선합니다. `provider: "auto"` = 스마트 라우팅이 켜져 있으면 스마트 라우팅(알 수 없는 모델 → 404), 아니면 현재 제공자. 일치하지 않으면 → 404. |
| `routing.block`   | `[{path, response, code, condition?}]` | 차단 규칙 — 사용자 지정 응답을 반환합니다. 선택적 `condition.providers`(허용 목록)와 `condition.providerNot`(제외 목록).   |

### 동시성

| 설정                         | 기본값 | 설명                              |
| ---------------------------- | ------ | --------------------------------- |
| `concurrency.enabled`        | `true` | 요청 대기열 사용                  |
| `concurrency.maxWorkers`     | `3`    | 동시 요청 최대 수                 |
| `concurrency.maxQueueSize`   | `100`  | 대기열 최대 수(0 = 제한 없음)     |
| `concurrency.requestTimeout` | `0` | 요청이 빈 워커를 기다리며 대기열에 머물 수 있는 최대 초. 넘으면 503을 반환합니다(0 = 제한 없음) |
| `concurrency.upstreamTimeout` | `600` | 업스트림이 응답 전이나 도중에 이 초 동안 데이터를 보내지 않으면 중단하고 504를 반환합니다(0 = 끔) |
| `concurrency.routes`         | `[]`   | 경로별 대기열 구성(`pattern` 기준) |

### API 키

API 키로 누가 프록시를 쓸 수 있는지 정하고, 키마다 쓸 수 있는 제공자를 제한하고, 키별 사용량을 볼 수 있습니다. 선택 기능이며 기본값은 꺼짐입니다. 꺼져 있는 동안 CCRelay는 클라이언트가 보내는 키를 확인하지 않습니다.

여기서 말하는 키는 CCRelay 자체 키(`sk-ccrelay-…`)입니다. 제공자에게서 받는 API 키와는 다릅니다.

#### API 키 켜기

1. **API 키** 탭에서 **키 만들기**를 클릭합니다. 이름을 입력하고 모든 제공자 또는 선택한 제공자만 허용합니다.
2. **API 키 인증 켜기**를 켭니다. 이때부터 유효한 키가 없는 요청은 이 컴퓨터에서 보낸 것이라도 401 오류를 받습니다.
3. **클라이언트 구성**의 API 키 영역에서 키를 고르고 각 클라이언트에 기록합니다. 필요한 클라이언트는 다시 시작합니다.

2단계와 3단계 사이에는 클라이언트가 동작하지 않으므로 이어서 진행하십시오.

#### 키가 쓰이는 곳

| 경로                                 | 용도        | 필요한 것                                                           |
| ------------------------------------ | ----------- | ------------------------------------------------------------------- |
| `/v1/…`, `/openai/…`, `/anthropic/…` | 모델 요청   | 기능이 켜져 있으면 API 키                                           |
| `/ccrelay/api/…`                     | 관리 API    | 관리 토큰(`server.apiBearerToken`). API 키는 거부됩니다             |
| `/ccrelay/`                          | 대시보드    | 데스크톱 앱이나 VS Code에서 엽니다. API 키는 쓰지 않습니다          |

관리 토큰은 모델 요청에도 쓸 수 있고 모든 제공자에 접근합니다. **채팅** 탭이 이 토큰을 쓰므로 채팅은 어떤 키의 사용량에도 잡히지 않습니다.

#### 다른 도구에서 키 보내기

| 헤더                         | 용도                                                                |
| ---------------------------- | ------------------------------------------------------------------- |
| `Authorization: Bearer <키>` | OpenAI 형식 클라이언트, Codex, Claude Code                          |
| `x-api-key: <키>`            | Anthropic 형식 클라이언트                                           |
| `x-ccrelay-api-key: <키>`    | `passthrough` 제공자. 헤더를 여러 개 보내면 가장 먼저 확인합니다    |

```bash
curl http://127.0.0.1:7575/openai/models \
  -H "Authorization: Bearer sk-ccrelay-your-key"
```

**패스스루 제공자**는 `Authorization`에서 클라이언트 자신의 로그인을 사용하므로, CCRelay 키에는 별도의 헤더가 필요합니다. 그 로그인은 업스트림으로 전달되며, Anthropic, OpenAI 등은 이를 비표준 클라이언트로 볼 수 있습니다. Claude Code에서는 `~/.claude/settings.json`에서 `ANTHROPIC_AUTH_TOKEN`을 지우고 다음을 추가합니다:

```json
{
  "env": {
    "ANTHROPIC_CUSTOM_HEADERS": "x-ccrelay-api-key: sk-ccrelay-your-key"
  }
}
```

#### 오류와 사용량

| 증상                                    | 이유                                                       |
| --------------------------------------- | ---------------------------------------------------------- |
| 401                                     | 키가 없거나, 틀렸거나, 사용 안 함 상태입니다               |
| 403                                     | 응답할 제공자를 쓸 권한이 키에 없습니다                    |
| 스마트 라우팅에서 모델이 적게 보임      | 목록에는 키가 쓸 수 있는 제공자의 모델만 나옵니다          |

**API 키** 탭은 키마다 요청, 오류, 토큰 수를 제공자별, 모델별, 일별로 보여 줍니다. 로그 본문을 저장하지 않아도 사용량은 기록됩니다. 대시보드의 **통계 초기화**가 이를 지웁니다.

#### 설정 항목

| 설정              | 기본값  | 설명                                                                                                                                     |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `apiKeys.enabled` | `false` | 모델 요청에 유효한 키를 요구합니다                                                                                                       |
| `apiKeys.keys`    | `[]`    | 내 키. 일반 텍스트로 저장됩니다: `id`, `name`, `key`, `enabled`, `allowAllProviders`, `providers`, `createdAt`. 탭에서 만드십시오        |

### 로깅

| 설정                     | 기본값     | 설명                                                                                         |
| ------------------------ | ---------- | -------------------------------------------------------------------------------------------- |
| `logging.storeBodies`    | `true`     | 로그 탭에 요청/응답 본문을 저장합니다. 토큰과 성능 지표는 따로 기록됩니다                    |
| `logging.maxBodyBytes` | `1048576` | 본문당 저장 한도(바이트, 0 = 제한 없음). 설정 → 로그에서 MiB 단위로 조정합니다. 한도를 넘는 요청은 최근 메시지를 우선 저장합니다. |
| `logging.retention.maxAgeDays` | `30` | 이 일수보다 오래된 로그를 삭제합니다(0 = 유지) |
| `logging.retention.metricsMaxAgeDays` | `maxAgeDays` | 사용량 및 성능 지표 보관 일수(0 = 무기한 보관) |
| `logging.retention.maxRows` | `10000` | 보관할 최대 로그 수(0 = 제한 없음) |
| `logging.retention.maxSizeMB` | `256` | SQLite 전용: 용량 초과 시 필요한 만큼 오래된 로그부터 삭제하고 최신 로그 1건은 유지합니다(0 = 제한 없음) |
| `logging.database.type`  | `"sqlite"` | `"sqlite"` 또는 `"postgres"`                                                                 |

`logging.enabled`는 더 이상 쓰이지 않습니다. `storeBodies`가 설정되지 않으면 `enabled`가 폴백으로 사용됩니다.

보관 규칙은 시작 약 1분 뒤 적용되고 이후 1시간마다 실행됩니다. SQLite 파일은 정리 후 백그라운드에서 줄어듭니다. **설정 → 로그**에서 저장 공간 사용량을 확인하고 저장된 제한에 따라 수동으로 정리할 수도 있습니다.

**SQLite:**

| 설정                                  | 기본값 | 설명                                             |
| ------------------------------------- | ------ | ------------------------------------------------ |
| `logging.database.path`               | `""`   | DB 파일 경로(비어 있으면 `~/.ccrelay/logs.db`)   |
| `logging.database.sqlite3_executable` | `""`   | `sqlite3` 바이너리 경로(비어 있으면 `PATH`에서 찾음) |

`sqlite3`를 찾지 못하면 프록시는 로그를 저장하지 않고 실행됩니다(로그에 경고가 남습니다).

**PostgreSQL:**

| 설정                        | 기본값      | 설명                         |
| --------------------------- | ----------- | ---------------------------- |
| `logging.database.host`     | `localhost` | 서버 호스트                  |
| `logging.database.port`     | `5432`      | 서버 포트                    |
| `logging.database.name`     | `ccrelay`   | 데이터베이스 이름            |
| `logging.database.user`     | `""`        | 사용자 이름                  |
| `logging.database.password` | `""`        | 비밀번호(`${ENV_VAR}` 지원)  |
| `logging.database.ssl`      | `false`     | SSL 사용                     |

### 외부 웹 검색

선택한 제공자에 대한 Anthropic 형식 **웹 검색**(서버 도구) 요청의 선택적 **로컬 처리**입니다. CCRelay는 **[Tavily](https://tavily.com/)** 또는 **[Parallel](https://parallel.ai/)**로 실시간 검색을 실행한 뒤 그 턴의 합성된 어시스턴트 응답을 반환하므로, 업스트림 채팅 모델이 도구를 직접 구현할 필요가 없습니다.

| 설정                             | 설명                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `webSearch.enabled`              | 마스터 스위치(`true` / `false`). 생략하면 비어 있지 않은 `providers`는 켬을 뜻합니다. |
| `webSearch.providers`            | 웹 검색에 할당할 제공자 ID(`providers:` 아래 키). 꺼도 유지됩니다.                    |
| `webSearch.defaultSearchBackend` | 선택: `tavily` 또는 `parallel`(요청마다 추론되지 않을 때의 기본값).                   |

#### Tavily

| 설정                           | 설명                                       |
| ------------------------------ | ------------------------------------------ |
| `webSearch.tavily.apiKey`      | Tavily API 키. `${ENV_VAR}`를 지원합니다.  |
| `webSearch.tavily.searchDepth` | `basic` 또는 `advanced`(선택).             |
| `webSearch.tavily.maxResults`  | 결과 수, 1–10(선택).                       |

#### Parallel

| 설정                               | 설명                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `webSearch.parallel.apiKey`        | Parallel API 키. `${ENV_VAR}`를 지원합니다.                                                   |
| `webSearch.parallel.mode`          | `turbo`, `basic`, 또는 `advanced`(선택, 기본값 `basic`).                                      |
| `webSearch.parallel.maxResults`    | 결과 수, 1–10(선택).                                                                          |
| `webSearch.parallel.publishedAfter` | 신선도 필터용 선택적 RFC 3339 날짜(`YYYY-MM-DD`).                                            |
| `webSearch.parallel.location`      | 지역 대상: 아무 ISO 3166-1 alpha-2 코드(예: `us`, `cn`, `gb`). 생략하면 자동. Parallel이 지원하지 않는 코드는 무시될 수 있습니다. |
| `webSearch.parallel.includeDomains` | 선택적 도메인 허용 목록(YAML 배열).                                                          |
| `webSearch.parallel.excludeDomains` | 선택적 도메인 차단 목록(YAML 배열).                                                          |
| `webSearch.parallel.liveFetch`     | 선택: 캐시가 오래되었을 때 실시간 가져오기를 켭니다(지연이 더 큽니다).                        |
| `webSearch.parallel.maxCharsPerResult` | 선택적, 결과 URL당 발췌 크기 제한.                                                        |

최상위 키는 `webSearch` 대신 `web_search`를 써도 됩니다(중첩 형태는 같습니다).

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

`enabled: false`로 두면 `providers` 프리셋 목록을 지우지 않고 웹 검색을 끕니다.

같은 항목은 대시보드 **기능** 탭에서 편집할 수 있습니다.

### 전체 예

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

## API 엔드포인트

이 엔드포인트로 스크립트에서 CCRelay를 제어할 수 있습니다. 모든 `/ccrelay/api/…` 요청에는 관리 토큰이 필요합니다. `~/.ccrelay/config.yaml`의 `server.apiBearerToken`입니다. 여기서는 [API 키](#api-키)를 쓸 수 없습니다.

```bash
curl http://127.0.0.1:7575/ccrelay/api/status \
  -H "Authorization: Bearer <관리 토큰>"
```

| 엔드포인트                      | 메서드     | 설명                           |
| ------------------------------- | ---------- | ------------------------------ |
| `/ccrelay/api/status`           | GET        | 프록시 상태와 이벤트 루프 지연 |
| `/ccrelay/api/providers`        | GET        | 제공자 목록                    |
| `/ccrelay/api/switch/{id}`      | GET        | 제공자로 전환                  |
| `/ccrelay/api/switch`           | POST       | 제공자 전환(JSON 본문)         |
| `/ccrelay/api/providers/export` | POST       | ID로 제공자 내보내기           |
| `/ccrelay/api/providers/import` | POST       | 제공자 가져오기(ID로 병합)     |
| `/ccrelay/api/queue`            | GET        | 대기열 통계와 이벤트 루프 지연 |
| `/ccrelay/api/logs`             | GET        | 요청 로그                      |
| `/ccrelay/api/config`           | GET, PATCH | 구성 절 읽기/쓰기              |
| `/ccrelay/api/muse` | GET, POST | [Muse 상태, 리소스 및 대화 작업](docs/muse-code-agent.md#management-api) |
| `/ccrelay/api/muse/events` | GET | Muse 대화 실시간 업데이트(SSE) |
| `/ccrelay/api/api-keys`         | GET, PATCH, POST | 키 목록, 기능 켜기/끄기, 키 만들기 |
| `/ccrelay/api/api-keys/{id}`    | PATCH, DELETE | 키 편집 또는 삭제           |
| `/ccrelay/api/api-keys/{id}/secret` | GET    | 보기와 복사용 전체 키 값     |
| `/ccrelay/api/api-keys/usage`   | GET        | 모든 키의 사용량 요약          |
| `/ccrelay/api/api-keys/{id}/usage` | GET     | 키 하나의 사용량 상세          |
| `/ccrelay/ws`                   | WebSocket  | Follower 동기화                |
| `/ccrelay/`                     | GET        | Web UI 대시보드                |

그 밖의 경로는 모델 요청입니다. `routing.forward` 규칙에 따라 전달되며, 맞는 규칙이 없는 경로는 404를 반환합니다. 지원하는 경로는 [OpenAI 형식 변환](#openai-형식-변환)을 보십시오.

---

## 명령

| 명령                     | ID                       | 설명               |
| ------------------------ | ------------------------ | ------------------ |
| CCRelay: Show Menu       | `ccrelay.showMenu`       | 주 메뉴 표시       |
| CCRelay: Switch Provider | `ccrelay.switchProvider` | 제공자 선택        |
| CCRelay: Start Server    | `ccrelay.startServer`    | 서버 시작          |
| CCRelay: Stop Server     | `ccrelay.stopServer`     | 서버 중지          |
| CCRelay: Open Settings   | `ccrelay.openSettings`   | 확장 설정          |
| CCRelay: Show Logs       | `ccrelay.showLogs`       | 출력 로그          |
| CCRelay: Clear Logs      | `ccrelay.clearLogs`      | 출력 로그 지우기   |
| CCRelay: Open Dashboard  | `ccrelay.openWebUI`      | 웹 대시보드        |

---

## 개발

```bash
npm run compile        # 타입 검사
npm run watch          # 감시하며 다시 컴파일
npm run lint           # Lint
npm run format         # 포맷
npm run test           # 단위 테스트
npm run test:integration
npm run test:all
npm run test:coverage
npm run package        # VSIX 빌드
npm run build:dev      # 개발 빌드
npm run build:prod     # 프로덕션 빌드

# Electron 데스크톱 앱
npm run desktop:start
npm run desktop:pack:mac
npm run desktop:pack:win
```

### 프로젝트 구조

```
ccrelay/
├── packages/
│   ├── core/              # 공유 런타임(프록시, 구성, 변환기)
│   ├── vscode/            # VS Code 확장
│   └── desktop/           # Electron 데스크톱 앱
├── web/                   # Web UI(React + Vite)
├── tests/                 # Vitest 단위 테스트와 통합 테스트
├── scripts/               # 빌드와 패키징 보조
└── dists/                 # 패키징된 .vsix
```

---

## 파일 위치

| 파일     | 위치                                                     | 설명                       |
| -------- | -------------------------------------------------------- | -------------------------- |
| 구성     | `~/.ccrelay/config.yaml`                                 | 주 구성(자동 생성)         |
| 상태     | `~/.ccrelay/state.json`                                  | 활성 제공자 ID             |
| IPC 잠금 | `~/.ccrelay/ccrelay-lock.sock`(Unix) / 명명된 파이프(Win) | Leader 선출                |
| 로그 DB  | `~/.ccrelay/logs.db`                                     | 요청 로그(Leader만)        |
| Muse 리소스 | `~/.ccrelay/experiments/muse/resources/` | 다운로드한 런타임, SDK 및 독립 실행 환경 |
| Muse 대화 | `~/.ccrelay/experiments/muse/threads/` | 대화별 기록 및 네이티브 세션 데이터 |

---

## 기여

로컬 테스트, 일일 테스트 보고서, 수동 공존 확인은 [CONTRIBUTING.md](CONTRIBUTING.md)를 참고하세요.

Issue와 Pull Request를 환영합니다.

---

## 감사의 말

CCRelay는 AI 코딩 도우미([Cursor](https://cursor.com)와
[Claude Code](https://claude.ai/code))로 개발됩니다.
유지 관리자가 모든 릴리스를 설계하고, 검토하고, 테스트합니다.

---

## 라이선스

[MIT 라이선스](LICENSE)

저작권 (c) 2026 [infLab](https://github.com/inflaborg)
