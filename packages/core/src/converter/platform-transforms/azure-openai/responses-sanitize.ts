/**
 * Azure OpenAI Responses request cleanup for Grok models. Tool shapes are left as sent,
 * so Codex-native hosted tools reach Azure unchanged.
 */

export { azureGrokResponsesSanitize as azureResponsesSanitize } from "../grok/request-sanitize";
