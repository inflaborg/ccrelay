import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProxyServer } from "@/server/handler";
import { handleApiRequest } from "@/api";
import { handleGetConfig, handlePatchConfig, setServer } from "@/api/settings";
import { resetProxyServerForApi, setProxyServerForApi } from "@/api/serverRef";
import { MockIncomingMessage, MockServerResponse } from "../../helpers/mock-http";

const configPath = "/ccrelay/api/config";
function setup(desktop: boolean) {
  const saved = { museAgent: true, anotherExperiment: true };
  const updateConfigSection = vi.fn(() => ({ ok: true }));
  const getConfig = () => ({
    getConfigRawForApi: () => ({ experiments: saved }),
    updateConfigSection,
  });
  const handleRequest = vi.fn(() => Promise.resolve());
  const server = {
    getConfig,
    ...(desktop ? { muse: { handleRequest } } : {}),
  } as unknown as ProxyServer;
  setServer(server);
  setProxyServerForApi(server);
  return { saved, updateConfigSection, handleRequest };
}
function response() {
  return new MockServerResponse() as unknown as MockServerResponse & ServerResponse;
}
function request(path: string, method: string) {
  return new MockIncomingMessage(path, method) as unknown as MockIncomingMessage & IncomingMessage;
}
function getConfig() {
  const res = response();
  handleGetConfig(request(configPath, "GET"), res);
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body) as {
    experiments: Record<string, boolean>;
    availableExperiments: Record<string, boolean>;
  };
}
async function patch(data: Record<string, boolean>) {
  const req = request(configPath, "PATCH"),
    res = response();
  const pending = handlePatchConfig(req, res);
  req.receiveData(JSON.stringify({ section: "experiments", data }));
  req.endData();
  await pending;
  return res.statusCode;
}
afterEach(() => {
  resetProxyServerForApi();
  setServer(null);
});
describe("Muse desktop-only capability", () => {
  it("does not expose or overwrite a desktop opt-in when the extension owns the proxy", async () => {
    const { saved, updateConfigSection } = setup(false);
    expect(getConfig()).toMatchObject({ availableExperiments: { museAgent: false } });
    expect(getConfig().experiments).toEqual({ anotherExperiment: true });
    expect(await patch({ museAgent: true })).toBe(403);
    expect(await patch({ museAgent: false })).toBe(403);
    expect(updateConfigSection).not.toHaveBeenCalled();
    expect(saved.museAgent).toBe(true);
    expect(await patch({ anotherExperiment: false })).toBe(200);
  });
  it.each([
    ["GET", "/muse"],
    ["GET", "/muse/events"],
    ["POST", "/muse"],
  ])("rejects %s %s without a desktop host", (method, path) => {
    setup(false);
    const res = response();
    expect(handleApiRequest(request(`/ccrelay/api${path}`, method), res)).toBe(true);
    expect(res.statusCode).toBe(404);
  });
  it("advertises desktop support independently of the setting and dispatches the agent API", async () => {
    const { handleRequest, updateConfigSection, saved } = setup(true);
    saved.museAgent = false;
    expect(getConfig()).toMatchObject({
      availableExperiments: { museAgent: true },
      experiments: { museAgent: false },
    });
    expect(await patch({ museAgent: true })).toBe(200);
    expect(updateConfigSection).toHaveBeenCalledWith("experiments", { museAgent: true });
    const req = request("/ccrelay/api/muse", "GET"),
      res = response();
    expect(handleApiRequest(req, res)).toBe(true);
    expect(handleRequest).toHaveBeenCalledWith(req, res);
  });
});
