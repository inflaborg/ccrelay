/* eslint-disable @typescript-eslint/naming-convention -- HTTP header names */
import { describe, expect, it, vi } from "vitest";
import type { ApiKeysConfig } from "@/types";
import {
  authenticateProxyRequest,
  collectCcrelaySecrets,
  extractPresentedProxyCredential,
  isProviderAllowed,
  stripCcrelaySecretsFromHeaders,
  writeProxyAuthError,
} from "@/server/apiKeyAuth";

const KEY = "sk-ccrelay-test-secret-value";
const MANAGEMENT = "mgmt-bearer-token-value";

function keysConfig(overrides: Partial<ApiKeysConfig> = {}): ApiKeysConfig {
  return {
    enabled: true,
    keys: [
      {
        id: "key_1",
        name: "laptop",
        key: KEY,
        enabled: true,
        allowAllProviders: false,
        providers: ["glm"],
        createdAt: 1,
      },
    ],
    ...overrides,
  };
}

describe("extractPresentedProxyCredential", () => {
  it("prefers x-ccrelay-api-key over x-api-key and Authorization", () => {
    expect(
      extractPresentedProxyCredential({
        "x-ccrelay-api-key": "dedicated",
        "x-api-key": "xapi",
        authorization: "Bearer bearer",
      })
    ).toBe("dedicated");
  });

  it("falls back to x-api-key then Authorization Bearer", () => {
    expect(
      extractPresentedProxyCredential({ "x-api-key": "xapi", authorization: "Bearer b" })
    ).toBe("xapi");
    expect(extractPresentedProxyCredential({ authorization: "Bearer from-auth" })).toBe(
      "from-auth"
    );
  });
});

describe("authenticateProxyRequest", () => {
  it("allows every request when the feature is off", () => {
    expect(authenticateProxyRequest({}, keysConfig({ enabled: false }), MANAGEMENT)).toEqual({
      ok: true,
    });
  });

  it("rejects a missing or unknown key when enabled", () => {
    expect(authenticateProxyRequest({}, keysConfig(), MANAGEMENT).ok).toBe(false);
    expect(authenticateProxyRequest({ "x-api-key": "wrong" }, keysConfig(), MANAGEMENT).ok).toBe(
      false
    );
  });

  it("rejects a disabled key", () => {
    const cfg = keysConfig();
    const first = cfg.keys[0];
    if (!first) {
      throw new Error("expected a key");
    }
    first.enabled = false;
    expect(authenticateProxyRequest({ "x-ccrelay-api-key": KEY }, cfg, MANAGEMENT).ok).toBe(false);
  });

  it("accepts a valid key and returns its allow list", () => {
    expect(authenticateProxyRequest({ "x-api-key": KEY }, keysConfig(), MANAGEMENT)).toEqual({
      ok: true,
      apiKeyId: "key_1",
      allowedProviders: ["glm"],
    });
  });

  it("accepts the management bearer without attributing a key", () => {
    expect(
      authenticateProxyRequest({ authorization: `Bearer ${MANAGEMENT}` }, keysConfig(), MANAGEMENT)
    ).toEqual({ ok: true });
  });
});

describe("stripCcrelaySecretsFromHeaders", () => {
  it("removes every header that carries a ccrelay key or the management bearer", () => {
    const headers = {
      "x-ccrelay-api-key": KEY,
      "x-api-key": KEY,
      authorization: `Bearer ${KEY}`,
      "anthropic-version": "2023-06-01",
    };
    stripCcrelaySecretsFromHeaders(headers, collectCcrelaySecrets(keysConfig(), MANAGEMENT));
    expect(headers["x-ccrelay-api-key"]).toBeUndefined();
    expect(headers["x-api-key"]).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("keeps a passthrough Authorization value that is not a ccrelay secret", () => {
    const headers = {
      "x-ccrelay-api-key": KEY,
      authorization: "Bearer official-oauth-token",
    };
    stripCcrelaySecretsFromHeaders(headers, collectCcrelaySecrets(keysConfig(), MANAGEMENT));
    expect(headers["x-ccrelay-api-key"]).toBeUndefined();
    expect(headers.authorization).toBe("Bearer official-oauth-token");
  });
});

describe("isProviderAllowed", () => {
  it("treats undefined as unrestricted and an empty list as no providers", () => {
    expect(isProviderAllowed("glm", undefined)).toBe(true);
    expect(isProviderAllowed("glm", [])).toBe(false);
    expect(isProviderAllowed("glm", ["glm"])).toBe(true);
    expect(isProviderAllowed("official", ["glm"])).toBe(false);
  });
});

describe("writeProxyAuthError", () => {
  it("writes Anthropic 401 and 403 bodies", () => {
    const res = {
      writeHead: vi.fn(),
      end: vi.fn(),
    };
    writeProxyAuthError(res as never, 401, "POST", "/anthropic/v1/messages", "need key");
    expect(res.writeHead).toHaveBeenCalledWith(401, { "Content-Type": "application/json" });
    expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({
      type: "error",
      error: { type: "authentication_error", message: "need key" },
    });

    writeProxyAuthError(res as never, 403, "POST", "/anthropic/v1/messages", "denied");
    expect(JSON.parse(String(res.end.mock.calls[1]?.[0]))).toEqual({
      type: "error",
      error: { type: "permission_error", message: "denied" },
    });
  });

  it("writes OpenAI 401 and 403 bodies", () => {
    const res = {
      writeHead: vi.fn(),
      end: vi.fn(),
    };
    writeProxyAuthError(res as never, 401, "POST", "/openai/chat/completions", "need key");
    expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({
      error: {
        message: "need key",
        type: "invalid_request_error",
        code: "invalid_api_key",
      },
    });

    writeProxyAuthError(res as never, 403, "POST", "/openai/chat/completions", "denied");
    expect(JSON.parse(String(res.end.mock.calls[1]?.[0]))).toEqual({
      error: {
        message: "denied",
        type: "permission_error",
        code: "permission_denied",
      },
    });
  });
});
