/** Management UI contract. Never send SDK objects, credentials, raw tool output or reasoning. */
export type MusePhase =
  | "idle"
  | "downloading"
  | "verifying"
  | "starting"
  | "running"
  | "stopping"
  | "removing";
export interface MuseStatus {
  enabled: boolean;
  supported: boolean;
  installed: boolean;
  resources: boolean;
  online: boolean;
  version: string;
  bytes: number;
  received: number;
  phase: MusePhase;
  error?: string;
}
export interface MuseMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "error" | "cancelled";
  text: string;
  status?: string;
}
export interface MuseSummary {
  id: string;
  title: string;
  model: string;
  provider: string;
  updated: number;
}
export interface MuseThread extends MuseSummary {
  messages: MuseMessage[];
  context?: { used: number; limit: number };
  calls: number;
}
export interface MuseView extends MuseStatus {
  sessions: MuseSummary[];
  current?: MuseThread;
  approval?: { id: string; tool: string; args: string };
}
export type MuseAction =
  | { action: "install" | "stop" | "remove" | "interrupt" }
  | { action: "select"; id?: string }
  | { action: "delete"; id: string }
  | { action: "approve"; id: string; allow: boolean }
  | { action: "send"; id?: string; model: string; provider: string; text: string };

/** Each connection begins with a full snapshot. During generation only repeat
 * the live turn, not the potentially very large transcript of previous turns. */
export type MuseFrame = MuseView & { keepMessages?: number };
export function museFrame(view: MuseView, previous?: { id: string; length: number }): MuseFrame {
  const thread = view.current;
  if (!thread || thread.id !== previous?.id || view.phase !== "running") {
    return view;
  }
  let start = thread.messages.length - 1;
  while (start > 0 && thread.messages[start].role !== "user") {
    start--;
  }
  if (start <= 0 || start > previous.length) {
    return view;
  }
  return {
    ...view,
    keepMessages: start,
    current: { ...thread, messages: thread.messages.slice(start) },
  };
}
export function mergeMuseFrame(frame: MuseFrame, previous?: MuseView): MuseView {
  const { keepMessages, ...view } = frame;
  if (keepMessages) {
    const thread = previous?.current;
    if (
      !thread ||
      !view.current ||
      thread.id !== view.current.id ||
      thread.messages.length < keepMessages
    ) {
      throw new Error("Missing Muse history");
    }
    view.current = {
      ...view.current,
      messages: [...thread.messages.slice(0, keepMessages), ...view.current.messages],
    };
  }
  return view;
}
