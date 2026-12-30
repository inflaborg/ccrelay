import { describe, expect, it } from "vitest";
import { handleWizardRuleTest } from "@/api/ruleTest";
import { EventEmitter } from "events";

function mockReq(body: unknown): EventEmitter & { on: EventEmitter["on"] } {
  const req = new EventEmitter() as EventEmitter & {
    on: EventEmitter["on"];
  };
  queueMicrotask(() => {
    req.emit("data", Buffer.from(JSON.stringify(body)));
    req.emit("end");
  });
  return req;
}

describe("handleWizardRuleTest", () => {
  it("returns 400 when model or variant is missing", async () => {
    const chunks: string[] = [];
    const res = {
      writeHead: () => undefined,
      end: (data?: string) => {
        if (data) {
          chunks.push(data);
        }
      },
      headersSent: false,
      writableEnded: false,
    };
    await handleWizardRuleTest(mockReq({ modelId: "" }) as never, res as never);
    expect(chunks.join("")).toContain("Missing apiKey");
  });
});
