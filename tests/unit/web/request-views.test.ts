import { describe, it, expect } from "vitest";
import { timeline, requestDiff } from "../../../web/src/features/logs/requestViewData";
import { exportBatches } from "../../../web/src/features/logs/batchExport";
import { totalTokens } from "../../../web/src/lib/tokenCount";

describe("log diagnostics", () => {
  it("pairs out-of-order results with the right tool calls without exposing opaque data", () => {
    const rows = timeline(
      JSON.stringify({
        input: [
          { role: "user", content: "weather" },
          { type: "reasoning", ["encrypted_content"]: "private" },
          { type: "function_call", name: "one", ["call_id"]: "1" },
          { type: "function_call", name: "two", ["call_id"]: "2" },
          { type: "function_call_output", ["call_id"]: "2", output: "two-result" },
          { type: "function_call_output", ["call_id"]: "1", output: "one-result" },
        ],
      })
    );
    expect(rows).toHaveLength(3);
    expect(rows[1].markdown).toContain("one-result");
    expect(rows[2].markdown).toContain("two-result");
    expect(JSON.stringify(rows)).not.toContain("private");
  });
  it("reports only added, removed or changed top-level fields", () => {
    expect(
      requestDiff('{"a":1,"b":"x","same":0}', '{"a":2,"c":true,"same":0}').map(r => r.key)
    ).toEqual(["a", "b", "c"]);
  });
  it("keeps cached tokens a subset of total input", () => {
    const sample = { totalInputTokens: 112018, totalOutputTokens: 84, totalCacheTokens: 111393 };
    expect(totalTokens(sample)).toBe(112102);
  });
  it("exports in bounded batches and reports missing records", async () => {
    const batches: number[][] = [];
    const progress: number[] = [];
    const result = await exportBatches(
      [1, 2, 3, 4, 5],
      batch => {
        batches.push(batch);
        return Promise.resolve({
          logs: batch
            .filter(id => id !== 3)
            .map(id => ({
              id,
              timestamp: 10000,
              providerId: "a",
              providerName: "A",
              method: "POST",
              path: "/responses",
              statusCode: 200,
              success: true,
              duration: 1,
            })),
        });
      },
      new AbortController().signal,
      n => progress.push(n)
    );
    expect(batches).toEqual([[1, 2, 3, 4], [5]]);
    expect(progress).toEqual([4, 5]);
    expect(result.missing).toEqual([3]);
    const bytes = Buffer.from(await result.blob.arrayBuffer());
    expect(bytes.includes("5/meta.json")).toBe(true);
    expect(bytes.includes("3/meta.json")).toBe(false);
  });
  it("does not fetch the next export batch after cancellation", async () => {
    const ac = new AbortController();
    let loads = 0;
    await expect(
      exportBatches(
        [1, 2, 3, 4, 5],
        () => {
          loads++;
          return Promise.resolve({ logs: [] });
        },
        ac.signal,
        () => ac.abort()
      )
    ).rejects.toThrow();
    expect(loads).toBe(1);
  });
});
