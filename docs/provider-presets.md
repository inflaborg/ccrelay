# Add-provider presets

Reviewed **2026-12-31** against the public API documentation below. These are starting points for new providers, not a list of model entitlements. Existing providers, mappings and saved model defaults are not rewritten. The first custom model is the default for connection tests and wildcard mappings. Optional models are appended, so they do not replace it.

| Brand | Models offered in the wizard | API and availability notes |
| --- | --- | --- |
| Azure OpenAI | GPT-6.3 Astra, 6.2 Astra/Sol, 6.1 Terra, 6 Sol/Luna | These [model IDs](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure) are examples. Keep only actual deployments and use your **deployment names** as IDs. A custom deployment name may need manual model defaults. |
| xAI Grok | `grok-4.7`, `grok-4.6`, `grok-4.5`, `grok-4.3` | [Grok API](https://docs.grok.com/developers/quickstart.md) uses `https://api.grok.com/v1` for Responses and [legacy Chat](https://docs.grok.com/developers/model-capabilities/legacy/chat-completions.md). [Context](https://docs.grok.com/developers/models.md) is 500K except for 4.3 (1M). [Parallel tool calls](https://docs.grok.com/developers/tools/function-calling.md) are supported; [reasoning levels](https://docs.grok.com/developers/model-capabilities/text/reasoning.md) vary by model. |
| Gemini (AI Studio) | `gemini-helium`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-3.5-flash-lite` | [Google's model guide](https://aistudio.google.com/docs/latest-model) suggests Helium for general use. The wizard uses [OpenAI-compatible Chat](https://aistudio.google.com/docs/openai). |
| Gemini (Vertex AI) | `gemini-3.8-flash`, `gemini-3.5-flash-lite` | [Google Cloud API-key endpoint](https://docs.cloud.google.com/gemini/platform/models/start/express-mode). [Helium, Neon, Carbon and Hydrogen](https://docs.cloud.google.com/gemini/platform/models/google-models) are optional; actual access depends on the project. |
| Z.ai / Zhipu | `glm-5.4`, `glm-5.3`, `glm-5.3-flash` | [Coding Plan](https://docs.z.ai/devpack/overview.md) supports all three. [FlashX](https://docs.z.ai/guides/vlm/glm-5.3-flash.md) is optional on the standard API. [GLM-5.4](https://docs.z.ai/guides/llm/glm-5.4.md) accepts images. For Codex, optionally add the dedicated `/api/v1` Responses endpoint ([international](https://docs.z.ai/devpack/tool/codex.md), [China](https://docs.bigmodel.cn/cn/coding-plan/tool/codex.md)). Both catalog examples specify 1,048,576 tokens for GLM-5.4; a lower local `model_context_window` still takes priority. |
| Xiaomi MiMo | `mimo-v2.6-pro`, `mimo-v2.6-flash` | [UltraSpeed](https://mimo.mi.com/docs/en-US/quick-start/summary/model.md) requires separate access. [Token Plan](https://mimo.mi.com/docs/en-US/tokenplan/Token%20Plan/quick-access.md) keys use a dedicated China, Singapore or Europe cluster. [Codex setup](https://mimo.mi.com/docs/en-US/integration/codex-configuration.md). |
| DeepSeek | `deepseek-flash`, `deepseek-v4-pro` | [Flash](https://api-docs.deepseek.com/quick_start/pricing/) currently points to V4.1 Flash and accepts images; Pro is text-only. Use the API ID, not a version inferred from the display name. [Responses API](https://api-docs.deepseek.com/guides/responses_api.md) and [Codex settings](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/). |
| MiniMax | `MiniMax-M4`, `MiniMax-M3.1-Flash` | [M4 Highspeed](https://platform.minimax.io/docs/guides/models-intro) is pay-as-you-go only. [Tool and reasoning defaults](https://platform.minimax.io/docs/guides/text-models-matrix.md) vary by model. [Server-side search](https://platform.minimax.io/docs/guides/server-tools) uses Anthropic or Responses. The [China endpoint](https://platform.minimax.cn/docs/m-plan/codex.md) uses `api.minimax.cn`; the previous hostname still matches the MiniMax rules. |
| Meituan LongCat | `LongCat-2.5` | [2.6 Flash Preview](https://longcat.chat/platform/docs/zh/change-log) is opt-in. Both have [1,048,576 tokens](https://longcat.chat/platform/docs/zh/api/model-params) and [image input](https://longcat.chat/platform/docs/zh/image-video-understanding). [Chat](https://longcat.chat/platform/docs/zh/api/chat) and [Responses](https://longcat.chat/platform/docs/zh/api/responses) share `/openai/v1`. |
| Astraflow / UCloud | From `/v1/models` | Use the [unified international or mainland China endpoint](https://astraflow.ucloud.cn/en-us/docs/modelverse/quick-start). Model IDs depend on the account. |

On shared Chat + Responses endpoints, Codex normally uses Responses. API compatibility does not guarantee that every tool or parameter works on every deployment. [Load tools on demand](codex-model-catalog.md#load-tools-on-demand) stays off unless you enable it for that model.

Brand marks are bundled locally. SVGs come from [Lobe Icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg` 1.107.0, [MIT license](../web/public/lobe-icons-LICENSE.txt)). The [Xiaomi](https://i02.appmifile.com/i18n/scm/favicon.png) and [Astraflow](https://astraflow.ucloud.cn/favicon.ico) icons are the respective vendors’ site icons. Trademarks belong to their respective owners.

## Google Cloud Gemini with an API key

Choose **Gemini (Vertex AI)** for the projectless API-key endpoint. This is separate from AI Studio and from the project-scoped OAuth gateway. The wizard uses an editable list instead of probing an OpenAI `/models` URL. Test the first model before adding more. HTTP 404 can mean a missing model or missing project access; HTTP 429 is a capacity or quota error.

```yaml
providers:
  gemini-vertex:
    name: Gemini-Vertex
    baseUrl: https://aiplatform.googleapis.com/v1/publishers/google
    providerType: openai_chat
    platformRule: gemini
    mode: inject
    authHeader: x-goog-api-key
    apiKey: "${GOOGLE_AIPLATFORM_APIKEY}"
    useCustomModelsList: true
    customModelsList:
      - gemini-3.8-flash;Gemini 3.8 Flash
      - gemini-3.5-flash-lite;Gemini 3.5 Flash-Lite
```

For YAML, make the variable available to the running CCRelay process. The wizard accepts the key directly. `openai_chat` is CCRelay's intermediate format: the exact publisher base URL selects `generateContent` or `streamGenerateContent` upstream, not `/chat/completions`. Chat, Anthropic Messages and Codex Responses clients can use the same provider. Native Gemini tool signatures are kept in a bounded in-memory cache for clients that return only a call ID. Start a fresh thread if a restart interrupts a tool exchange. Hosted search and deferred tool discovery are not enabled by this adapter.
