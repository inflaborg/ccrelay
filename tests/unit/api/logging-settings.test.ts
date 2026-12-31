import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleGetConfig, handlePatchConfig, setServer } from "@/api/settings";
import type { ProxyServer } from "@/server/handler";
import { MockIncomingMessage, MockServerResponse } from "../../helpers/mock-http";

async function patchLogging(data: Record<string, unknown>) {
  const req = new MockIncomingMessage("/ccrelay/api/config", "PATCH");
  const res = new MockServerResponse();
  const done = handlePatchConfig(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse
  );
  req.receiveData(JSON.stringify({ section: "logging", data }));
  req.endData();
  await done;
  return res;
}

describe("logging settings API", () => {
  const getConfigRawForApi = vi.fn();
  const updateConfigSection = vi.fn(() => ({ ok: true }));
  beforeEach(() => {
    setServer({
      getConfig: () => ({ getConfigRawForApi, updateConfigSection }),
    } as unknown as ProxyServer);
  });
  afterEach(() => {
    vi.clearAllMocks();
    setServer(null);
  });

  it.each([
    [undefined, 1048576],
    [0, 0],
    [2097152, 2097152],
  ])("returns the effective limit for %s", (configured, expected) => {
    getConfigRawForApi.mockReturnValue({ logging: { maxBodyBytes: configured } });
    const res = new MockServerResponse();
    handleGetConfig(
      new MockIncomingMessage("/ccrelay/api/config") as unknown as IncomingMessage,
      res as unknown as ServerResponse
    );
    expect(JSON.parse(res.body)).toMatchObject({ logging: { maxBodyBytes: expected } });
  });

  it.each([0, 524288, 4194304])(
    "applies %i bytes without a restart or touching retention settings",
    async maxBodyBytes => {
      const res = await patchLogging({ storeBodies: true, maxBodyBytes });
      expect(updateConfigSection).toHaveBeenCalledWith("logging", {
        storeBodies: true,
        maxBodyBytes,
      });
      expect(JSON.parse(res.body)).toEqual({ status: "ok", restartRequired: false });
    }
  );

  it("still requires a restart for database changes", async () => {
    const res = await patchLogging({ database: { type: "sqlite", path: "logs2.db" } });
    expect(JSON.parse(res.body)).toMatchObject({ restartRequired: true });
  });

  it.each([-1, 0.5, null, "4", Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid byte counts before saving: %j",
    async maxBodyBytes => {
      const res = await patchLogging({ maxBodyBytes });
      expect(res.statusCode).toBe(400);
      expect(updateConfigSection).not.toHaveBeenCalled();
    }
  );
});
