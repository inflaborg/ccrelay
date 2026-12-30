/**
 * Hosted `web_search` tool entries on Responses requests converted from Claude or Chat.
 * Codex-native Responses tools are left as the client sent them.
 */

/* eslint-disable @typescript-eslint/naming-convention -- wire API keys */

function isHostedWebSearchToolType(typ: unknown): boolean {
  return typeof typ === "string" && (typ === "web_search" || typ.startsWith("web_search"));
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const out = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return out.length > 0 ? out : undefined;
}

/**
 * Keep `type`, `user_location`, and domain filters. Claude sends `allowed_domains` /
 * `blocked_domains`; both xAI and Azure Responses accept them under `filters`.
 * `max_uses` and other Chat-only fields are dropped.
 */
export function mapResponsesWebSearchTool(tool: Record<string, unknown>): Record<string, unknown> {
  if (!isHostedWebSearchToolType(tool.type)) {
    return tool;
  }
  const out: Record<string, unknown> = { type: "web_search" };
  const location = tool.user_location;
  if (location && typeof location === "object" && !Array.isArray(location)) {
    out.user_location = location;
  }
  const existing =
    tool.filters && typeof tool.filters === "object" && !Array.isArray(tool.filters)
      ? (tool.filters as Record<string, unknown>)
      : {};
  const allowed = stringList(tool.allowed_domains) ?? stringList(existing.allowed_domains);
  const blocked = stringList(tool.blocked_domains) ?? stringList(existing.blocked_domains);
  if (allowed || blocked) {
    out.filters = {
      ...(allowed ? { allowed_domains: allowed } : {}),
      ...(blocked ? { blocked_domains: blocked } : {}),
    };
  }
  return out;
}

/** In-place: normalize every hosted `web_search` entry in `request.tools`. */
export function sanitizeResponsesWebSearchTools(request: Record<string, unknown>): void {
  const tools = request.tools;
  if (!Array.isArray(tools)) {
    return;
  }
  request.tools = tools.map((entry: unknown): unknown => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }
    return mapResponsesWebSearchTool(entry as Record<string, unknown>);
  });
}
