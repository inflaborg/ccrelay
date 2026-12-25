/**
 * Proxy API key authentication.
 * When `apiKeys.enabled` is true, every proxy request needs a valid key
 * (or the web UI management bearer, which is not attributed to a key).
 */

import * as crypto from "crypto";
import type * as http from "http";
import type { ApiKeyRecord, ApiKeysConfig, ApiSurface } from "../types";
import { detectApiSurface } from "./request/apiSurfaceDetector";
import { timingSafeBearerEqual } from "./httpAccessGate";

export const CCRELAY_API_KEY_HEADER = "x-ccrelay-api-key";

export interface ProxyAuthSuccess {
  ok: true;
  /** Omitted for management-token traffic and when the feature is off. */
  apiKeyId?: string;
  /** Undefined means unrestricted (feature off or management token). */
  allowedProviders?: string[];
}

export interface ProxyAuthFailure {
  ok: false;
}

export type ProxyAuthResult = ProxyAuthSuccess | ProxyAuthFailure;

function headerString(headers: http.IncomingHttpHeaders, name: string): string | undefined {
  const raw = headers[name];
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const trimmed = raw[0].trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function bearerFromAuthHeader(auth: string | undefined): string | undefined {
  if (!auth) {
    return undefined;
  }
  const m = /^Bearer\s+(\S+)/i.exec(auth.trim());
  return m?.[1];
}

/** First non-empty credential: x-ccrelay-api-key, then x-api-key, then Authorization Bearer. */
export function extractPresentedProxyCredential(
  headers: http.IncomingHttpHeaders
): string | undefined {
  const dedicated = headerString(headers, CCRELAY_API_KEY_HEADER);
  if (dedicated) {
    return dedicated;
  }
  const apiKey = headerString(headers, "x-api-key");
  if (apiKey) {
    return apiKey;
  }
  return bearerFromAuthHeader(headerString(headers, "authorization"));
}

function secretsEqual(provided: string, secret: string): boolean {
  if (!provided || !secret) {
    return false;
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function allowedProvidersForKey(record: ApiKeyRecord): string[] | undefined {
  if (record.allowAllProviders) {
    return undefined;
  }
  return [...record.providers];
}

export function authenticateProxyRequest(
  headers: http.IncomingHttpHeaders,
  apiKeys: ApiKeysConfig,
  managementBearer: string
): ProxyAuthResult {
  if (!apiKeys.enabled) {
    return { ok: true };
  }
  const presented = extractPresentedProxyCredential(headers);
  if (!presented) {
    return { ok: false };
  }
  if (timingSafeBearerEqual(presented, managementBearer)) {
    return { ok: true };
  }
  for (const record of apiKeys.keys) {
    if (!record.enabled) {
      continue;
    }
    if (secretsEqual(presented, record.key)) {
      return {
        ok: true,
        apiKeyId: record.id,
        allowedProviders: allowedProvidersForKey(record),
      };
    }
  }
  return { ok: false };
}

function headerCarriesSecret(value: string, secrets: string[]): boolean {
  const trimmed = value.trim();
  const bearer = bearerFromAuthHeader(trimmed);
  for (const secret of secrets) {
    if (!secret) {
      continue;
    }
    if (secretsEqual(trimmed, secret)) {
      return true;
    }
    if (bearer && secretsEqual(bearer, secret)) {
      return true;
    }
  }
  return false;
}

/**
 * Remove every header that carries a ccrelay key or the management bearer so
 * passthrough providers cannot forward them upstream.
 */
export function stripCcrelaySecretsFromHeaders(
  headers: http.IncomingHttpHeaders,
  secrets: string[]
): void {
  for (const name of Object.keys(headers)) {
    const lower = name.toLowerCase();
    if (lower === CCRELAY_API_KEY_HEADER) {
      delete headers[name];
      continue;
    }
    const raw = headers[name];
    const values = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    if (values.some(v => headerCarriesSecret(v, secrets))) {
      delete headers[name];
    }
  }
}

export function collectCcrelaySecrets(apiKeys: ApiKeysConfig, managementBearer: string): string[] {
  const secrets = [managementBearer];
  for (const record of apiKeys.keys) {
    secrets.push(record.key);
  }
  return secrets.filter(s => s.length > 0);
}

export function isProviderAllowed(
  providerId: string,
  allowedProviders: string[] | undefined
): boolean {
  if (allowedProviders === undefined) {
    return true;
  }
  return allowedProviders.includes(providerId);
}

function surfaceForError(method: string, path: string): ApiSurface {
  return detectApiSurface(method, path) ?? (path.startsWith("/openai") ? "openai" : "anthropic");
}

export function writeProxyAuthError(
  res: http.ServerResponse,
  status: 401 | 403,
  method: string,
  path: string,
  message: string
): void {
  const surface = surfaceForError(method, path);
  const body =
    surface === "anthropic"
      ? {
          type: "error",
          error: {
            type: status === 401 ? "authentication_error" : "permission_error",
            message,
          },
        }
      : {
          error: {
            message,
            type: status === 401 ? "invalid_request_error" : "permission_error",
            code: status === 401 ? "invalid_api_key" : "permission_denied",
          },
        };
  res.writeHead(status, {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- HTTP response header casing
    "Content-Type": "application/json",
  });
  res.end(JSON.stringify(body));
}
