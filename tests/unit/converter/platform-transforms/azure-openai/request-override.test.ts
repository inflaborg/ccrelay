import { describe, it, expect } from "vitest";
import { sanitizeResponsesWebSearchTools } from "@/converter/platform-transforms/responses-web-search-tools";

/* eslint-disable @typescript-eslint/naming-convention -- OpenAI wire fixtures */

describe("sanitizeResponsesWebSearchTools", () => {
  it("keeps type, user_location, and domain filters, and drops max_uses", () => {
    const body: Record<string, unknown> = {
      tools: [
        { type: "web_search", max_uses: 8 },
        {
          type: "web_search",
          user_location: { type: "approximate", country: "IN" },
          allowed_domains: ["nodejs.org"],
        },
      ],
    };
    sanitizeResponsesWebSearchTools(body);
    expect(body.tools).toEqual([
      { type: "web_search" },
      {
        type: "web_search",
        user_location: { type: "approximate", country: "IN" },
        filters: { allowed_domains: ["nodejs.org"] },
      },
    ]);
  });
});
