/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import {
  classifyProtocolProbe,
  executeProtocolDetect,
  type ProtocolDetectFetch,
} from "@/api/protocolDetect";

describe("classifyProtocolProbe", () => {
  it("accepts a protocol-shaped 2xx body", () => {
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ object: "chat.completion", choices: [] }),
      }).status
    ).toBe("supported");
    expect(
      classifyProtocolProbe({
        wire: "responses",
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ object: "response", output: [] }),
      }).status
    ).toBe("supported");
  });

  it("treats a missing path as unsupported and an unknown model as inconclusive", () => {
    expect(
      classifyProtocolProbe({
        wire: "responses",
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "Not Found" } }),
      }).status
    ).toBe("unsupported");
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "The model `nope` does not exist" } }),
      })
    ).toMatchObject({ status: "inconclusive", reason: "model" });
  });

  it("does not recommend a switch on auth, rate limit, HTML, or timeout-class errors", () => {
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 401,
        contentType: "application/json",
        body: "{}",
      }).reason
    ).toBe("auth");
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 429,
        contentType: "application/json",
        body: "{}",
      }).reason
    ).toBe("rate_limit");
    expect(
      classifyProtocolProbe({
        wire: "responses",
        status: 404,
        contentType: "text/html",
        body: "<html>missing</html>",
      }).status
    ).toBe("unsupported");
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 503,
        contentType: "application/json",
        body: "{}",
      }).status
    ).toBe("inconclusive");
  });
});

describe("executeProtocolDetect", () => {
  it("does not echo the API key", async () => {
    const secret = "sk-detect-secret-value";
    const fetchImpl: ProtocolDetectFetch = url => {
      const chat = url.includes("chat/completions");
      return Promise.resolve(
        new Response(
          JSON.stringify(chat ? { object: "chat.completion", choices: [] } : { error: "no" }),
          { status: chat ? 200 : 404, headers: { "content-type": "application/json" } }
        )
      );
    };
    const result = await executeProtocolDetect(
      {
        modelId: "glm-5.4",
        variant: {
          id: "glm",
          name: "glm",
          baseUrl: "https://api.example.com/v1",
          providerType: "openai_chat",
        },
      },
      secret,
      fetchImpl
    );
    expect(result.chat.status).toBe("supported");
    expect(result.responses.status).toBe("unsupported");
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});
