import { EventEmitter } from "node:events";

export class MockIncomingMessage extends EventEmitter {
  url: string;
  method: string;
  headers: Record<string, string>;

  constructor(url: string, method = "GET") {
    super();
    this.url = url;
    this.method = method;
    this.headers = {};
  }

  receiveData(chunk: string): void {
    this.emit("data", Buffer.from(chunk));
  }

  endData(): void {
    this.emit("end");
  }

  emitError(err: Error): void {
    this.emit("error", err);
  }
}

export class MockServerResponse extends EventEmitter {
  statusCode = 200;
  headers: Record<string, string> = {};
  body = "";
  headersSent = false;
  ended = false;

  writeHead(statusCode: number, headers?: Record<string, string>): this {
    this.statusCode = statusCode;
    if (headers) {
      this.headers = { ...this.headers, ...headers };
    }
    this.headersSent = true;
    return this;
  }

  setHeader(name: string, value: string | string[]): this {
    this.headers[name] = Array.isArray(value) ? value.join(", ") : value;
    return this;
  }

  getHeader(name: string): string | string[] | undefined {
    return this.headers[name];
  }

  write(chunk: string): boolean {
    this.body += chunk;
    return true;
  }

  end(data?: string): this {
    if (data) {
      this.body += data;
    }
    this.ended = true;
    this.emit("finish");
    return this;
  }
}
