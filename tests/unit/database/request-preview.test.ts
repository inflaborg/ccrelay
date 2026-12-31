/* eslint-disable @typescript-eslint/naming-convention -- API JSON fields */
import { describe, it, expect } from "vitest";
import { truncateLogRequest } from "@/database/requestPreview";
import { isRequestPreview } from "@/shared/logRequest";
import { analyzeLogRequest } from "../../../web/src/features/logs/requestAnalysis";

describe("stored request previews", () => {
  it("leaves small and unlimited requests unchanged, including whitespace", () => {
    const raw = '{ "input" : "hello 你好" }';
    expect(truncateLogRequest(raw, 0)).toBe(raw);
    expect(truncateLogRequest(raw, Buffer.byteLength(raw))).toBe(raw);
    expect(truncateLogRequest(undefined, 1)).toBeUndefined();
    expect(truncateLogRequest("plain text", 5)).toBe("plain\n…[truncated 5 bytes]");
  });

  it("preserves messages, the latest call and tools past a 1 MiB cutoff in reasoning", () => {
    const raw = JSON.stringify({
      model: "example",
      input: [
        { role: "user", content: "earlier question" },
        { type: "reasoning", encrypted_content: "x".repeat(1100000) },
        { type: "function_call", name: "lookup", arguments: "{}" },
        { type: "function_call_output", output: "answer" },
        {
          role: "user",
          content: [
            { type: "input_image", image_url: "data:image/png;base64," + "Y".repeat(300000) },
            { type: "input_text", text: "latest question" },
          ],
        },
      ],
      tools: [{ type: "function", name: "lookup" }],
    });
    const stored = truncateLogRequest(raw, 1048576)!;
    expect(isRequestPreview(stored)).toBe(true);
    expect(Buffer.byteLength(stored)).toBeLessThanOrEqual(1048576);
    expect(JSON.parse(stored)).toMatchObject({ model: "example", _ccrelayTruncated: true });
    expect(stored).not.toMatch(/x{20}|Y{20}/);
    const result = analyzeLogRequest(stored);
    expect(result.partial).toBe(true);
    expect(result.markdown).toContain("earlier question");
    expect(result.markdown).toContain("latest question");
    expect(result.markdown).toContain("Tool Result");
    expect(result.tools).toContain("lookup");
  });

  it.each(["input", "messages", "contents"])(
    "retains the newest complete %s items in order within a UTF-8 byte budget",
    field => {
      const items = Array.from({ length: 60 }, (_, i) => ({
        role: "user",
        content: `第 ${i} 轮：你好`,
      }));
      const raw = JSON.stringify({
        [field]: items,
        model: "chat",
        tools: Array.from({ length: 1000 }, (_, n) => ({ name: `tool${n}` })),
      });
      const stored = truncateLogRequest(raw, 385)!;
      const obj = JSON.parse(stored) as Record<string, unknown[]>;
      expect(Buffer.byteLength(stored)).toBeLessThanOrEqual(385);
      expect(obj[field].length).toBeGreaterThan(0);
      expect(obj[field]).toEqual(items.slice(-obj[field].length));
      expect(analyzeLogRequest(stored).markdown).toContain("第 59 轮：你好");
    }
  );

  it("keeps an oversized single input readable without breaking UTF-8", () => {
    const raw = JSON.stringify({ input: "你好".repeat(1000) });
    const stored = truncateLogRequest(raw, 500)!;
    expect(Buffer.byteLength(stored)).toBeLessThanOrEqual(500);
    expect(JSON.parse(stored)).toHaveProperty("input");
    expect(analyzeLogRequest(stored).markdown).toContain("你好");
    expect(stored).not.toContain("�");
  });
});
