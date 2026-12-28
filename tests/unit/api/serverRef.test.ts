/**
 * Leader-only guard for log storage HTTP APIs.
 */

import { describe, it, expect, beforeEach } from "vitest";
import type { ServerResponse } from "node:http";
import {
  rejectLogStorageApiIfNotLeader,
  resetProxyServerForApi,
  setProxyServerForApi,
} from "@/api/serverRef";
import type { ProxyServer } from "@/server/handler";
import { MockServerResponse } from "../../helpers/mock-http";

describe("api: serverRef rejectLogStorageApiIfNotLeader", () => {
  beforeEach(() => {
    resetProxyServerForApi();
  });

  it("returns true and sends 503 when proxy server ref is unset", () => {
    const res = new MockServerResponse() as unknown as ServerResponse;
    expect(rejectLogStorageApiIfNotLeader(res)).toBe(true);
    expect(res.statusCode).toBe(503);
    const parsed = JSON.parse((res as unknown as MockServerResponse).body) as { error?: string };
    expect(parsed.error).toMatch(/leader/i);
  });

  it("returns true when role is follower", () => {
    setProxyServerForApi({
      getRole: () => "follower",
    } as unknown as ProxyServer);

    const res = new MockServerResponse() as unknown as ServerResponse;
    expect(rejectLogStorageApiIfNotLeader(res)).toBe(true);
    expect(res.statusCode).toBe(503);
  });

  it("returns false when role is leader", () => {
    setProxyServerForApi({
      getRole: () => "leader",
    } as unknown as ProxyServer);

    const res = new MockServerResponse() as unknown as ServerResponse;
    expect(rejectLogStorageApiIfNotLeader(res)).toBe(false);
    expect(res.statusCode).toBe(200);
  });
});
