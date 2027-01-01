import { memo, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Orbit,
  ChartNoAxesCombined,
  FileSearch,
  ArrowUp,
  Loader2,
  Trash2,
  Plus,
  History,
  ShieldCheck,
  Square,
  Wrench,
  CircleAlert,
  Check,
} from "lucide-react";
import type { MuseView, MuseMessage, MuseThread } from "@ccrelay/shared/muse";
import { museApi } from "@/api/client";
import { Button } from "@/components/ui/button";
import { MarkdownViewer } from "@/components/ui/markdown-viewer";
import { SelectField } from "@/components/select-field";
import { cn } from "@/lib/utils";
import { useModelProfiles, profileForSlug } from "../model-meta/profiles";
import { fetchProxyModels } from "../chat/chatProxy";
import { Confirmation, ResourceActions, Setup } from "./Resources";

function useMuseStream(active: boolean) {
  const client = useQueryClient();
  const [view, setView] = useState<MuseView>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const connect = async () => {
      try {
        await museApi.watch(controller.signal, state => {
          if (controller.signal.aborted) return;
          setView(state);
          setOffline(false);
          if (!state.enabled) void client.invalidateQueries({ queryKey: ["config"] });
        });
      } catch {
        /* Reconnect to the server snapshot; never retry a submitted message. */
      }
      if (!controller.signal.aborted) {
        setOffline(true);
        timer = window.setTimeout(connect, 2000);
      }
    };
    void connect();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [active, client]);
  return { view, offline };
}

export function MusePage({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const { view, offline } = useMuseStream(active);
  if (!view || offline || !view.enabled)
    return (
      <div className="m-auto flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t(offline ? "muse.reconnecting" : "chat.loading")}
      </div>
    );
  if (!view.installed) return <Setup state={view} />;
  return <Workspace view={view} active={active} />;
}

function ToolLabel({ name }: { name: string }) {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    mcp__ccrelay__get_stats: t("muse.readStats"),
    mcp__ccrelay__query_logs: t("muse.readLogs"),
    mcp__ccrelay__web_search: t("muse.search"),
    compaction: t("muse.compact"),
    subagent: t("muse.subagent"),
  };
  return (
    <span title={name} className="truncate">
      {Object.hasOwn(labels, name) ? labels[name] : name}
    </span>
  );
}

function Message({ message: m }: { message: MuseMessage }) {
  const { t } = useTranslation();
  if (m.role === "user")
    return (
      <div className="ml-auto max-w-[90%] w-fit rounded-2xl rounded-br-sm bg-muted px-4 py-2.5 text-[13px] whitespace-pre-wrap break-words">
        {m.text}
      </div>
    );
  if (m.role === "assistant")
    return m.text ? (
      <div className="flex min-w-0 gap-3">
        <Orbit className="mt-2 size-4 shrink-0 text-teal-300" />
        <div className="min-w-0 flex-1 break-words">
          <MarkdownViewer content={m.text} />
        </div>
      </div>
    ) : null;
  if (m.role === "tool")
    return (
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <Wrench className="size-3.5" />
        <ToolLabel name={m.text} />
        {m.status === "inProgress" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : m.status === "completed" ? (
          <Check className="size-3.5 text-teal-300" />
        ) : (
          <CircleAlert className="size-3.5 text-amber-500" />
        )}
      </div>
    );
  return (
    <p
      className={cn(
        "break-words",
        m.role === "error" ? "text-destructive" : "text-muted-foreground"
      )}
    >
      {m.text || t("chat.stopped")}
    </p>
  );
}

const MessageRow = /* @__PURE__ */ memo(Message);

function Thread({
  thread,
  phase,
  active,
}: {
  thread?: MuseThread;
  phase: MuseView["phase"];
  active: boolean;
}) {
  const { t } = useTranslation();
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = scroll.current;
    if (el && active && follow.current) el.scrollTop = el.scrollHeight;
  }, [thread, active, phase]);
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-2"
      ref={scroll}
      onScroll={e => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
      }}
    >
      <div className="mx-auto max-w-3xl space-y-4 py-4 sm:px-3">
        {thread?.messages.map(m => (
          <MessageRow key={m.id} message={m} />
        ))}
        {phase !== "idle" && (
          <p role="status" className="flex gap-2 items-center text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin text-teal-300" />
            {t(`muse.${phase}`)}
          </p>
        )}
      </div>
    </div>
  );
}

// Match the compact toolbar buttons, including the Radix trigger's size variant.
const pickerClass =
  "min-w-0 flex-1 py-0 data-[size=sm]:rounded-lg [&_[data-slot=select-value]]:truncate";

function Workspace({ view, active }: { view: MuseView; active: boolean }) {
  const { t } = useTranslation();
  const thread = view.current;
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState("");
  const [deleting, setDeleting] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { data: profiles, error: profileError } = useModelProfiles(active);
  const remote = useQuery({
    queryKey: ["chat-proxy-models", profiles?.providerId, "openai_chat"],
    queryFn: () => fetchProxyModels("openai_chat"),
    enabled: active && !!profiles?.providerId && !profiles.routes.length,
    retry: false,
  });
  const routes = profiles?.routes.length
    ? profiles.routes
    : (remote.data ?? []).map(slug => ({ slug, providerId: profiles?.providerId ?? "" }));
  const model =
    thread?.model ?? (routes.some(r => r.slug === selected) ? selected : (routes[0]?.slug ?? ""));
  const route = routes.find(r => r.slug === model);
  const provider = thread?.provider ?? route?.providerId;
  const valid = !!provider && route?.providerId === provider;
  const limit =
    thread?.context?.limit ||
    (profiles && model ? profileForSlug(profiles, model).global.contextWindow : 0);
  const used = thread?.context?.used ?? 0;
  const command = useMutation({
    mutationFn: museApi.action,
    onSuccess: (_, a) => {
      if (a.action === "send" || a.action === "select" || a.action === "delete") setDraft("");
    },
  });
  const busy = view.phase !== "idle" || command.isPending;
  const generating = view.phase === "running" || view.phase === "starting";
  const send = () => {
    if (!provider || !valid || busy || !draft.trim()) return;
    command.mutate({ action: "send", id: thread?.id, text: draft, model, provider });
  };
  const approval = view.approval;
  const error =
    command.error?.message ?? view.error ?? profileError?.message ?? remote.error?.message;
  const prompt = (text: string) => {
    setDraft(text);
    input.current?.focus();
  };
  return (
    <div className="min-h-0 flex flex-1 flex-col gap-2 rounded-xl border bg-card/40 p-2 sm:p-3">
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          <History className="size-4 text-muted-foreground hidden sm:block" />
          <SelectField
            className={cn(pickerClass, "sm:max-w-64")}
            value={thread?.id ?? ""}
            options={[
              { value: "", label: t("muse.new") },
              ...view.sessions.map(s => ({ value: s.id, label: s.title })),
            ]}
            disabled={busy || !view.sessions.length}
            onChange={id => command.mutate({ action: "select", id: id || undefined })}
          />
          <Button
            size="sm"
            className="rounded-lg"
            variant="outline"
            disabled={busy}
            onClick={() => command.mutate({ action: "select" })}
          >
            <Plus />
            {t("chat.newSession")}
          </Button>
          {thread && (
            <Button
              size="icon-sm"
              className="rounded-lg"
              variant="ghost"
              disabled={busy}
              title={t("muse.delete")}
              aria-label={t("muse.delete")}
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
            </Button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span
            className={cn(
              "size-1.5 rounded-full",
              view.online ? "bg-teal-400" : "bg-muted-foreground"
            )}
          />
          <span className="text-[11px] text-muted-foreground">
            {t(view.online ? "muse.online" : "muse.standby")}
          </span>
          <ResourceActions state={view} />
        </div>
      </div>
      {thread ? (
        <Thread key={thread.id} thread={thread} phase={view.phase} active={active} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
          <div className="m-auto w-full max-w-lg py-5 text-center">
            <Orbit className="mx-auto mb-3 size-9 text-teal-300" />
            <h2 className="mb-1 text-lg font-semibold tracking-tight">Muse Code Agent</h2>
            <p className="text-muted-foreground text-xs leading-relaxed">{t("muse.welcome")}</p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              {(["stats", "diagnose"] as const).map((key, i) => {
                const Icon = i ? FileSearch : ChartNoAxesCombined;
                return (
                  <button
                    key={key}
                    className="flex items-start gap-2 rounded-xl border bg-card p-3 text-left leading-relaxed transition hover:border-teal-300/40 hover:bg-teal-300/5"
                    onClick={() => prompt(t(`muse.${key}`))}
                  >
                    <Icon className="size-4 mt-0.5 shrink-0 text-teal-300" />
                    {t(`muse.${key}`)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <div className="mx-auto w-full min-w-0 max-w-3xl space-y-2">
        {approval && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3"
          >
            <strong>{t("muse.approval")}</strong>
            <p>
              <ToolLabel name={approval.tool} />
            </p>
            {approval.args !== "{}" && (
              <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap break-all text-[11px]">
                {approval.args}
              </pre>
            )}
            <p className="text-muted-foreground text-[11px]">{t("muse.approvalHint")}</p>
            <div className="flex justify-end gap-2">
              {[false, true].map(allow => (
                <Button
                  size="xs"
                  key={String(allow)}
                  disabled={command.isPending}
                  variant={allow ? "default" : "outline"}
                  onClick={() => command.mutate({ action: "approve", id: approval.id, allow })}
                >
                  {t(allow ? "muse.allow" : "muse.reject")}
                </Button>
              ))}
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="max-h-20 overflow-auto break-words text-destructive">
            {error}
          </p>
        )}
        {!error && !valid && profiles && !remote.isFetching && (
          <p className="text-amber-400 text-xs">
            {t(thread ? "muse.changed" : "chat.noProviderHint")}
          </p>
        )}
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-2.5 transition-colors focus-within:border-teal-400/60">
          <textarea
            ref={input}
            aria-label={t("muse.prompt")}
            placeholder={t("muse.prompt")}
            className="block w-full resize-none border-0 bg-transparent px-0.5 py-0 text-sm leading-5 placeholder:text-muted-foreground focus:shadow-none focus:outline-none"
            rows={2}
            maxLength={200000}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="flex items-center gap-2">
            {thread ? (
              <span className="min-w-0 truncate px-0.5 font-mono text-xs" title={model}>
                {model}
              </span>
            ) : (
              <SelectField
                className={cn(pickerClass, "max-w-64 bg-background/60")}
                value={model}
                disabled={busy || !routes.length}
                options={routes.map(r => ({ value: r.slug, label: r.slug }))}
                onChange={setSelected}
              />
            )}
            <div
              title={t("muse.readOnly")}
              className="ml-auto flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground"
            >
              <ShieldCheck className="size-3.5" />
              <span className="hidden sm:inline">{t("muse.readOnly")}</span>
            </div>
            <Button
              size="icon-sm"
              variant={generating ? "outline" : "default"}
              aria-label={t(generating ? "chat.stop" : "chat.send")}
              title={t(generating ? "chat.stop" : "chat.send")}
              disabled={generating ? command.isPending : busy || !draft.trim() || !valid}
              className={cn(
                "rounded-lg",
                !generating && "bg-teal-300 text-zinc-950 hover:bg-teal-200"
              )}
              onClick={generating ? () => command.mutate({ action: "interrupt" }) : send}
            >
              {generating ? <Square className="size-3 fill-current" /> : <ArrowUp />}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 text-[10px] leading-4 text-muted-foreground tabular-nums">
          {limit > 0 && (
            <span className="flex items-center gap-2">
              <progress
                aria-label={t("muse.context")}
                max={limit}
                value={Math.min(used, limit)}
                className="h-1 w-12 overflow-hidden rounded-full bg-muted sm:w-14 [&::-moz-progress-bar]:bg-teal-400 [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-teal-400"
              />
              <span>
                {t("muse.context")} {used.toLocaleString()} / {limit.toLocaleString()}
              </span>
            </span>
          )}
          <span className="ml-auto">{t("muse.calls", { count: thread?.calls ?? 0 })}</span>
        </div>
      </div>
      {deleting && thread && (
        <Confirmation
          title={t("muse.delete")}
          hint={t("muse.deleteHint")}
          cancel={() => setDeleting(false)}
          confirm={() => command.mutate({ action: "delete", id: thread.id })}
        />
      )}
    </div>
  );
}
