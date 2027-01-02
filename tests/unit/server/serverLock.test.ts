import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const probeMock = vi.fn<(host: string, port: number, timeoutMs?: number) => Promise<boolean>>();

// Keep real IPC, but never open asynchronous log files in the per-test HOME.
vi.mock("@/utils/logger", () => ({
  // eslint-disable-next-line @typescript-eslint/naming-convention -- matches the module export
  Logger: {
    getInstance: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  },
}));

vi.mock("@/server/httpLeaderProbe", () => ({
  probeCcrelayHttp: (host: string, port: number, timeoutMs?: number) =>
    probeMock(host, port, timeoutMs),
  setLeaderHttpProbeBearer: vi.fn(),
}));

describe.skipIf(process.platform === "win32")("ServerLock", () => {
  let tmpHome: string;
  let originalHome: string | undefined;
  let serverLockClass: typeof import("@/server/serverLock").ServerLock;
  let getServerLock: typeof import("@/server/serverLock").getServerLock;
  let leaderLock: InstanceType<typeof serverLockClass> | undefined;
  let followerLock: InstanceType<typeof serverLockClass> | undefined;
  let singletonLock: InstanceType<typeof serverLockClass> | undefined;

  beforeEach(async () => {
    tmpHome = fs.mkdtempSync("/tmp/ccr-");
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
    expect(os.homedir()).toBe(tmpHome);
    expect(os.homedir()).not.toBe(originalHome);

    probeMock.mockReset();
    probeMock.mockResolvedValue(true);

    vi.resetModules();
    ({ ServerLock: serverLockClass, getServerLock } = await import("@/server/serverLock"));
  });

  afterEach(async () => {
    if (followerLock) {
      await followerLock.close();
      followerLock = undefined;
    }
    if (leaderLock) {
      await leaderLock.close();
      leaderLock = undefined;
    }
    if (singletonLock) {
      await singletonLock.close();
      singletonLock = undefined;
    }
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    fs.rmSync(tmpHome, { recursive: true, force: true });
    vi.useRealTimers();
  });

  async function startPair(): Promise<void> {
    leaderLock = new serverLockClass();
    followerLock = new serverLockClass();
    await leaderLock.initialize();
    await followerLock.initialize();
  }

  it("lets the first instance acquire the lock", async () => {
    await startPair();
    await expect(leaderLock!.ensureIpcServer()).resolves.toBe(true);
    await expect(leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).resolves.toBe(true);
    const leader = await leaderLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("leader-1");
    expect(leader?.port).toBe(7575);
  });

  it("rejects a second instance and exposes the current leader", async () => {
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);

    expect(await followerLock!.tryAclock("follower-1", 7575, "127.0.0.1")).toBe(false);
    const leader = await followerLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("leader-1");
    expect(leader?.host).toBe("127.0.0.1");
  });

  it("lets the second instance acquire after the leader releases", async () => {
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    await leaderLock!.release("leader-1");
    await expect(leaderLock!.isHolder("leader-1")).resolves.toBe(false);

    expect(await followerLock!.tryAclock("follower-1", 7575, "127.0.0.1")).toBe(true);
    const leader = await followerLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("follower-1");
  });

  it("lets another instance take over after the heartbeat expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const startedAt = Date.now();
    vi.setSystemTime(startedAt);

    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);

    vi.setSystemTime(startedAt + 10_001);
    expect(await followerLock!.tryAclock("follower-1", 7575, "127.0.0.1")).toBe(true);
    const leader = await followerLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("follower-1");
  });

  it("does not take over while the heartbeat is fresh and HTTP is serving", async () => {
    probeMock.mockResolvedValue(true);
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    await leaderLock!.updateHeartbeat("leader-1", 7575, "127.0.0.1");

    expect(await followerLock!.tryAclock("follower-1", 7575, "127.0.0.1")).toBe(false);
    const leader = await followerLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("leader-1");
  });

  it("creates the lock socket under the temporary HOME", async () => {
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    const socketPath = path.join(tmpHome, ".ccrelay", "ccrelay-lock.sock");
    expect(fs.existsSync(socketPath)).toBe(true);
  });

  it("reports no leader before anyone acquires the lock", async () => {
    await startPair();
    await expect(leaderLock!.getCurrentLeader()).resolves.toBeNull();
    await expect(followerLock!.getCurrentLeader()).resolves.toBeNull();
    await expect(leaderLock!.isHolder("leader-1")).resolves.toBe(false);
  });

  it("identifies which instance holds the lock", async () => {
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    await expect(leaderLock!.isHolder("leader-1")).resolves.toBe(true);
    await expect(followerLock!.isHolder("follower-1")).resolves.toBe(false);
    await expect(followerLock!.isHolder("leader-1")).resolves.toBe(true);
  });

  it("keeps leadership after the follower forwards a heartbeat", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const startedAt = Date.now();
    vi.setSystemTime(startedAt);

    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    vi.setSystemTime(startedAt + 4_000);
    await followerLock!.updateHeartbeat("leader-1", 7575, "127.0.0.1");
    vi.setSystemTime(startedAt + 12_000);

    expect(await followerLock!.tryAclock("follower-1", 7575, "127.0.0.1")).toBe(false);
    const leader = await followerLock!.getCurrentLeader();
    expect(leader?.instanceId).toBe("leader-1");
  });

  it("removes the lock socket when the IPC server closes", async () => {
    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    const socketPath = path.join(tmpHome, ".ccrelay", "ccrelay-lock.sock");
    expect(fs.existsSync(socketPath)).toBe(true);

    await followerLock!.close();
    followerLock = undefined;
    await leaderLock!.close();
    leaderLock = undefined;
    expect(fs.existsSync(socketPath)).toBe(false);
  });

  it("returns the same process-wide lock instance", async () => {
    const first = getServerLock();
    const second = getServerLock();
    singletonLock = first;
    expect(second).toBe(first);
    await first.initialize();
    expect(await first.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
  });

  it("clears a stale leader when cleanup runs after the heartbeat expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const startedAt = Date.now();
    vi.setSystemTime(startedAt);

    await startPair();
    expect(await leaderLock!.tryAclock("leader-1", 7575, "127.0.0.1")).toBe(true);
    vi.setSystemTime(startedAt + 10_001);
    await leaderLock!.cleanupStaleLocks();
    await followerLock!.cleanupStaleLocks();

    await expect(leaderLock!.getCurrentLeader()).resolves.toBeNull();
    await expect(followerLock!.getCurrentLeader()).resolves.toBeNull();
  });
});
