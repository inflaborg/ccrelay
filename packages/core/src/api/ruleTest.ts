/**
 * NDJSON platform-rule batch test endpoint.
 */

/* eslint-disable @typescript-eslint/naming-convention -- HTTP header names */

import type * as http from "http";
import { parseJsonBody, sendJson } from "./httpJson";
import { resolveWizardApiKey, type WizardEndpointVariantInput } from "./wizardUpstream";
import { runRuleTest } from "../server/ruleTest";
import type { RuleTestRequest } from "../server/ruleTest/types";
import { Logger } from "../utils/logger";

const log = Logger.getInstance();

function isVariant(value: unknown): value is WizardEndpointVariantInput {
  if (!value || typeof value !== "object") {
    return false;
  }
  const v = value as WizardEndpointVariantInput;
  return (
    typeof v.baseUrl === "string" &&
    (v.providerType === "anthropic" ||
      v.providerType === "openai" ||
      v.providerType === "openai_chat")
  );
}

export async function handleWizardRuleTest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  let body: RuleTestRequest;
  try {
    body = await parseJsonBody<RuleTestRequest>(req);
  } catch {
    sendJson(res, 400, { error: "Invalid JSON body" });
    return;
  }

  const apiKey = resolveWizardApiKey(body.apiKey, body.providerId);
  if (!apiKey || !body.modelId?.trim() || !isVariant(body.variant)) {
    sendJson(res, 400, { error: "Missing apiKey, modelId, or variant" });
    return;
  }

  const abort = new AbortController();
  const onClose = (): void => abort.abort();
  req.on("close", onClose);

  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-cache",
  });

  try {
    await runRuleTest({ ...body, apiKey }, apiKey, {
      signal: abort.signal,
      onEvent: event => {
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(event)}\n`);
        }
      },
    });
  } catch (err) {
    log.warn(`[wizard/rule-test] ${err instanceof Error ? err.message : String(err)}`);
    if (!res.writableEnded) {
      res.write(
        `${JSON.stringify({ type: "done", outcome: "unreachable", reasons: ["network"] })}\n`
      );
    }
  } finally {
    req.off("close", onClose);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
