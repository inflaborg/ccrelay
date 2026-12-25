import * as fs from "fs";
import * as path from "path";

/** Persisted runtime state beside config.yaml */
export const STATE_FILENAME = "state.json";

export class ConfigState {
  constructor(private readonly statePath: string) {}

  private readState(): Record<string, unknown> {
    try {
      if (!fs.existsSync(this.statePath)) {
        return {};
      }
      const raw = JSON.parse(fs.readFileSync(this.statePath, "utf-8")) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
      }
      return Object.fromEntries(Object.entries(raw));
    } catch {
      return {};
    }
  }

  private writeState(next: Record<string, unknown>): void {
    const dir = path.dirname(this.statePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.statePath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
  }

  private mergedState(): Record<string, unknown> {
    const current = this.readState();
    return { ...current };
  }

  /** Read persisted provider id from state file (sync); ignores invalid JSON */
  readCurrentProviderId(): string | undefined {
    const raw = this.readState().currentProvider;
    return typeof raw === "string" ? raw : undefined;
  }

  writeCurrentProviderId(id: string): Promise<void> {
    const next = this.mergedState();
    next.currentProvider = id;
    this.writeState(next);
    return Promise.resolve();
  }

  /** API key id last written into Claude Desktop by CCRelay. */
  readClaudeDesktopApiKeyId(): string | undefined {
    const raw = this.readState().claudeDesktopApiKeyId;
    return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
  }

  writeClaudeDesktopApiKeyId(id: string | undefined): void {
    const next = this.mergedState();
    if (id && id.trim()) {
      next.claudeDesktopApiKeyId = id.trim();
    } else {
      delete next.claudeDesktopApiKeyId;
    }
    this.writeState(next);
  }
}
