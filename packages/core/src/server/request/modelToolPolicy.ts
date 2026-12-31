import { activeModelProfile } from "../../config/modelProfiles";
import { defaultModelCapabilities } from "../../converter/model-meta/profiles";
import {
  modelConnection,
  resolveModelCapabilities,
} from "../../converter/model-meta/toolCapabilities";
import type { RoutingContext } from "./context";
import type { UpstreamWire } from "./upstreamWire";

// A Responses request may also be from another SDK. Never apply Codex-only
// preferences based on the path or model name alone. These aren't auth checks.
function isCodex(routing: RoutingContext) {
  const headers = routing.clientHeaders;
  return (
    routing.clientSurface === "openai_responses" &&
    [headers?.originator, headers?.["user-agent"]].some(
      value => value && /^codex(?:$|[ _\/-])/i.test(value)
    )
  );
}

function callable(tool: unknown, wire: UpstreamWire) {
  if (!tool || typeof tool !== "object") {
    return false;
  }
  const { type, name } = tool as { type?: string; name?: string };
  if (wire === "anthropic") {
    return !type && !!name;
  }
  return type === "function" || type === "namespace" || type === "custom" || "function" in tool;
}

/** Run after mapping, wire selection and transforms, before logging and dispatch.
 * Preserve hosted tools and explicit client opt-outs. Do not mutate storage here. */
export function applyModelToolPolicy(
  body: Buffer,
  routing: RoutingContext,
  wire: UpstreamWire
): { body: Buffer; toolError?: string } {
  if (routing.method !== "POST" || !body.includes('"tools"')) {
    return { body };
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return { body };
  }
  if (
    !data ||
    typeof data.model !== "string" ||
    !Array.isArray(data.tools) ||
    !data.tools.some(t => callable(t, wire))
  ) {
    return { body };
  }
  const modelId = data.model;
  const profile = activeModelProfile({ providerId: routing.provider.id, modelId });
  const codex = isCodex(routing);
  const client = codex ? profile?.codex : undefined;
  const policy = resolveModelCapabilities(
    modelId,
    { ...modelConnection(routing.provider), wire },
    profile?.global ?? defaultModelCapabilities(modelId),
    client
  );
  if (policy.requiresResponses && client?.tools !== false) {
    return {
      body,
      toolError: `${modelId} cannot use function tools over Azure Chat Completions. In CCRelay, select OpenAI Responses or OpenAI Chat + Responses for a compatible provider and use the Responses API.`,
    };
  }
  if (policy.tools === false) {
    const hosted = data.tools.filter(t => !callable(t, wire));
    if (hosted.length) {
      data.tools = hosted;
    } else {
      delete data.tools;
    }
    delete data.tool_choice;
    delete data.parallel_tool_calls;
  } else {
    if (policy.noReasoningWithTools) {
      data.reasoning_effort = "none";
      delete data.reasoning;
    }
    const disabled = codex ? !policy.allowParallel : policy.parallelTools === false;
    if (wire === "anthropic") {
      if (!disabled) {
        return { body };
      }
      const choice = (data.tool_choice ?? { type: "auto" }) as { type?: string };
      if (choice.type === "none") {
        return { body };
      }
      // eslint-disable-next-line @typescript-eslint/naming-convention
      data.tool_choice = { ...choice, disable_parallel_tool_use: true };
    } else if (disabled) {
      data.parallel_tool_calls = false;
    } else if (codex && policy.allowParallel && data.parallel_tool_calls === undefined) {
      data.parallel_tool_calls = true;
    } else if (!policy.noReasoningWithTools) {
      return { body };
    }
  }
  return { body: Buffer.from(JSON.stringify(data)) };
}
