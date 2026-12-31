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

  it("treats a model parameter rejection as inconclusive", () => {
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            message:
              "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
          },
        }),
      })
    ).toMatchObject({ status: "inconclusive", reason: "bad_request" });
  });

  it.each([
    [402, "Your prepayment credits are depleted.", "credits_depleted"],
    [
      403,
      "Requests to this API method GenerativeService.GenerateContent are blocked.",
      "method_blocked",
    ],
  ] as const)("does not treat a Gemini %s response as a wrong route", (status, message, reason) => {
    expect(
      classifyProtocolProbe({
        wire: "chat",
        status,
        contentType: "application/json",
        body: JSON.stringify([{ error: { code: status, message } }]),
      })
    ).toEqual({ status: "inconclusive", httpStatus: status, reason });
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

  it("sends Chat and Responses probes through model conversion rules", async () => {
    const bodies: { url: string; body: Record<string, unknown> }[] = [];
    const fetchImpl: ProtocolDetectFetch = (url, init) => {
      bodies.push({
        url,
        body: JSON.parse(init.body.toString("utf-8")) as Record<string, unknown>,
      });
      const chat = url.includes("chat/completions");
      return Promise.resolve(
        new Response(
          JSON.stringify(
            chat ? { object: "chat.completion", choices: [] } : { object: "response", output: [] }
          ),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    };
    const result = await executeProtocolDetect(
      {
        modelId: "gpt-5.6-terra",
        variant: {
          id: "router",
          name: "router",
          baseUrl: "https://llm-router.example.com/v1",
          providerType: "openai",
        },
      },
      "sk-test",
      fetchImpl
    );
    expect(result.chat.status).toBe("supported");
    expect(result.responses.status).toBe("supported");
    const chat = bodies.find(item => item.url.includes("chat/completions"));
    const responses = bodies.find(item => item.url.endsWith("/responses"));
    expect(chat?.body.max_tokens).toBeUndefined();
    expect(chat?.body.max_completion_tokens).toBe(16);
    expect(responses?.body.max_output_tokens).toBe(16);
    expect(responses?.body.max_tokens).toBeUndefined();
  });
});
