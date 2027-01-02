import * as fs from "fs";
import { PassThrough, Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Logger, LogLevel } from "@/utils/logger";

// Exercise real Node stream callbacks and error events without touching the user's logs.
vi.mock("fs", () => ({
  createWriteStream: vi.fn(),
  mkdirSync: vi.fn(),
  readdirSync: () => [],
}));

function queueStream(stream: Writable) {
  vi.mocked(fs.createWriteStream).mockReturnValueOnce(stream as fs.WriteStream);
}

function nextOutput() {
  const stream = new PassThrough();
  stream.setEncoding("utf8");
  queueStream(stream);
  return stream;
}

function failingStreamClosed(stream: Writable) {
  queueStream(stream);
  return new Promise<void>(resolve => stream.once("close", resolve));
}

const start = Date.parse("2026-01-01T12:00:00Z");

describe("runtime file logging", () => {
  let logger: Logger;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    logger = Logger.getInstance();
    logger.setMinLevel(LogLevel.INFO);
  });

  afterEach(() => {
    logger.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it("handles an asynchronous open failure and retries on a later log message", async () => {
    const closed = failingStreamClosed(
      new Writable({
        construct(done) {
          queueMicrotask(() => done(new Error("ENOENT")));
        },
      })
    );
    logger.info("initial");
    await closed;
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "[CCRelay] File log write failed:",
      "ENOENT"
    );

    logger.info("during backoff");
    expect(fs.createWriteStream).toHaveBeenCalledTimes(1);
    expect(logger.getRecentLogs(1)[0]).toContain("during backoff");
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("during backoff"));

    vi.setSystemTime(start + 5_000);
    const recovered = nextOutput();
    logger.info("recovered");
    expect(recovered.read()).toContain("recovered");
  });

  it("reports a disk write failure only once across callbacks, events and failed retries", async () => {
    for (const offset of [0, 5_000]) {
      vi.setSystemTime(start + offset);
      const closed = failingStreamClosed(
        new Writable({
          write(_chunk, _encoding, done) {
            queueMicrotask(() => done(new Error("ENOSPC")));
          },
        })
      );
      logger.info("first");
      logger.info("queued");
      await closed;
    }
    expect(fs.createWriteStream).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "[CCRelay] File log write failed:",
      "ENOSPC"
    );
  });

  it("backs off after synchronous directory errors without losing in-memory logs", () => {
    vi.mocked(fs.mkdirSync).mockImplementationOnce(() => {
      throw new Error("EACCES");
    });
    logger.info("one");
    logger.info("two");
    expect(fs.mkdirSync).toHaveBeenCalledTimes(1);
    expect(fs.createWriteStream).not.toHaveBeenCalled();
    expect(logger.getRecentLogs()).toHaveLength(2);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("keeps the new day's stream active when the previous stream fails late", () => {
    const previous = nextOutput();
    const current = nextOutput();
    logger.info("before midnight");
    vi.setSystemTime(start + 86_400_000);
    logger.info("after midnight");
    expect(previous.writableEnded).toBe(true);
    previous.emit("error", new Error("late close"));
    logger.info("still writable");
    expect(current.read()).toContain("still writable");
    expect(fs.createWriteStream).toHaveBeenCalledTimes(2);
  });

  it("ends the stream once and handles a late error without reopening on a disposed logger", () => {
    const stream = nextOutput();
    const end = vi.spyOn(stream, "end");
    logger.info("before shutdown");
    logger.dispose();
    logger.dispose();
    stream.emit("error", new Error("late open failure"));
    logger.info("late callback");
    expect(end).toHaveBeenCalledTimes(1);
    expect(fs.createWriteStream).toHaveBeenCalledTimes(1);
  });
});
