/**
 * In-memory ServerResponse stand-in for rule-test streaming checks.
 * Collects bytes and never writes to a real socket.
 */

import { EventEmitter } from "events";
import type * as http from "http";

export class MemoryClientResponse extends EventEmitter {
  writableEnded = false;
  writableFinished = false;
  headersSent = false;
  statusCode = 200;
  readonly chunks: Buffer[] = [];

  writeHead(status: number, _headers?: unknown): this {
    this.statusCode = status;
    this.headersSent = true;
    return this;
  }

  write(chunk: string | Buffer): boolean {
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf-8"));
    return true;
  }

  end(chunk?: string | Buffer): this {
    if (chunk !== undefined) {
      this.write(chunk);
    }
    this.writableEnded = true;
    this.writableFinished = true;
    this.emit("finish");
    this.emit("close");
    return this;
  }

  setHeader(): this {
    return this;
  }

  getHeader(): undefined {
    return undefined;
  }

  bodyText(): string {
    return Buffer.concat(this.chunks).toString("utf-8");
  }
}

export function asServerResponse(res: MemoryClientResponse): http.ServerResponse {
  return res as unknown as http.ServerResponse;
}
