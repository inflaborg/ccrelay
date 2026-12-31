/**
 * Response logger for database logging
 */

import * as zlib from "zlib";
import { ScopedLogger } from "../utils/logger";
import type { LogDatabase } from "../database";
import type { LogResponseTiming } from "../database/types";
import { isTokenUsageRequestPath } from "../converter/paths";
import { resolveLogTokenUsage, type LogTokenUsage } from "../database/logTokenUsage";

export { extractTokenUsage } from "../database/logTokenUsage";
export type LogResponseTokenOverrides = LogTokenUsage;

/**
 * Response logger handles logging request/response to database
 */
export class ResponseLogger {
  private log = new ScopedLogger("ResponseLogger");

  constructor(
    private database: Pick<LogDatabase, "enabled" | "logsEnabled" | "updateLogCompleted">
  ) {}

  /**
   * Check if the database driver is available (metrics can be persisted).
   */
  get enabled(): boolean {
    return this.database.enabled;
  }

  /**
   * Whether request/response body logging is enabled.
   */
  get logsEnabled(): boolean {
    return this.database.logsEnabled;
  }

  /**
   * Whether to capture response chunks for DB writes (body logs or token metrics).
   */
  shouldCaptureResponse(method: string, path: string): boolean {
    if (!this.database.enabled) {
      return false;
    }
    if (this.database.logsEnabled) {
      return true;
    }
    return isTokenUsageRequestPath(method, path);
  }

  /**
   * Log request/response to database - updates existing pending log by clientId
   */
  logResponse(
    clientId: string,
    duration: number,
    statusCode: number,
    responseChunks: Buffer[],
    errorMessage: string | undefined,
    originalResponseBody?: string,
    ttfb?: number,
    tokenOverrides?: LogResponseTokenOverrides,
    responseHeadersMasked?: string,
    timing?: LogResponseTiming
  ): void {
    if (!this.database.enabled) {
      this.log.info(`logResponse skipped - database not enabled. clientId=${clientId}`);
      return;
    }

    this.log.info(
      `logResponse called - clientId=${clientId}, status=${statusCode}, duration=${duration}ms`
    );

    let responseBodyLog: string | undefined;
    if (responseChunks.length > 0) {
      try {
        const rawBuffer = Buffer.concat(responseChunks);
        // Try to detect and decompress gzip data
        // Gzip magic number: 1f 8b
        const isGzip = rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;
        if (isGzip) {
          try {
            const decompressed = zlib.gunzipSync(rawBuffer);
            responseBodyLog = decompressed.toString("utf-8");
            this.log.debug(
              `Decompressed gzip response: ${rawBuffer.length} -> ${decompressed.length} bytes`
            );
          } catch (decompressErr: unknown) {
            const errMsg =
              decompressErr instanceof Error ? decompressErr.message : String(decompressErr);
            this.log.warn(`Failed to decompress gzip data: ${errMsg}`);
            responseBodyLog = rawBuffer.toString("utf-8");
          }
        } else {
          responseBodyLog = rawBuffer.toString("utf-8");
        }
      } catch {
        responseBodyLog = undefined;
      }
    }

    const success = statusCode >= 200 && statusCode < 300 && !errorMessage;

    const tokens = resolveLogTokenUsage(responseBodyLog, originalResponseBody);
    if (tokenOverrides?.inputTokens !== undefined) {
      tokens.inputTokens = tokenOverrides.inputTokens;
    }
    if (tokenOverrides?.outputTokens !== undefined) {
      tokens.outputTokens = tokenOverrides.outputTokens;
    }
    if (tokenOverrides?.cacheTokens !== undefined) {
      tokens.cacheTokens = tokenOverrides.cacheTokens;
    }

    this.database.updateLogCompleted(
      clientId,
      statusCode,
      responseBodyLog,
      duration,
      success,
      errorMessage,
      originalResponseBody,
      tokens.inputTokens,
      tokens.outputTokens,
      tokens.cacheTokens,
      ttfb,
      responseHeadersMasked,
      timing
    );
  }
}
