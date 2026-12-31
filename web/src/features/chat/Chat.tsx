import { useModelProfiles, profileForSlug } from "@/features/model-meta/profiles";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eraser,
  ImagePlus,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  Square,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { modelSupportsImageInput } from "@ccrelay/model-meta";
import { api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/select-field";
import { MarkdownViewer } from "@/components/ui/markdown-viewer";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { INITIAL_MEMORY_MARKDOWN } from "./agent/memory";
import { runAgentLoop } from "./agent/harness";
import {
  clearPersistedChatStore,
  createSession,
  loadChatStore,
  newMessageId,
  saveChatStore,
  stripImagePayloadsFromStore,
  titleFromFirstUserMessage,
} from "./chatStorage";
import { defaultProtocolForProvider, fetchProxyModels, streamChat } from "./chatProxy";
import { resolveChatActiveProvider } from "./activeProvider";
import { modelsFromProvider } from "./models";
import type {
  ChatImageAttachment,
  ChatMessage,
  ChatMode,
  ChatProtocol,
  ChatSession,
  ChatStoreV1,
} from "./types";

const PROTOCOLS: ChatProtocol[] = ["openai_chat", "openai_responses", "anthropic"];
const MAX_PENDING_IMAGES = 4;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

function protocolLabelKey(p: ChatProtocol): string {
  switch (p) {
    case "openai_chat":
      return "chat.protocol.openaiChat";
    case "openai_responses":
      return "chat.protocol.openaiResponses";
    case "anthropic":
      return "chat.protocol.anthropic";
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read image"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
}

export default function Chat() {
  const { t } = useTranslation();
  const [store, setStore] = useState<ChatStoreV1>(() => loadChatStore());
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearSessionOpen, setClearSessionOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** True while IME (e.g. Chinese Pinyin) has an open candidate window. */
  const imeComposingRef = useRef(false);
  /** Latest memory for agent tools during an in-flight loop. */
  const memoryRef = useRef(INITIAL_MEMORY_MARKDOWN);

  const focusInput = useCallback(() => {
    // Keep caret in the composer after Enter / Send / Stop.
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  const { data: providersData, isLoading: providersLoading } = useQuery({
    queryKey: ["providers"],
    queryFn: () => api.getProviders(),
  });

  const activeProvider = useMemo(
    () => resolveChatActiveProvider(providersData, t("nav.smartRouting")),
    [providersData, t]
  );

  const configModels = useMemo(() => modelsFromProvider(activeProvider), [activeProvider]);

  const activeSession = useMemo(
    () => store.sessions.find(s => s.id === store.activeSessionId) ?? null,
    [store]
  );

  const { data: profiles } = useModelProfiles(activeSession?.mode === "playground");
  const supportsImageInput = useMemo(
    () =>
      Boolean(
        activeSession?.mode === "playground" &&
        activeSession?.model &&
        (profiles
          ? profileForSlug(profiles, activeSession.model).global.image
          : modelSupportsImageInput(activeSession.model))
      ),
    [activeSession?.mode, activeSession?.model, profiles]
  );

  const sessionMode: ChatMode = activeSession?.mode ?? "agent";

  const activeProtocol =
    activeSession?.protocol ?? defaultProtocolForProvider(activeProvider?.providerType);

  /** Agent always calls OpenAI Chat Completions (+ tools); use that for model list too. */
  const modelsProtocol: ChatProtocol = sessionMode === "agent" ? "openai_chat" : activeProtocol;

  useEffect(() => {
    memoryRef.current = activeSession?.memoryMarkdown ?? INITIAL_MEMORY_MARKDOWN;
  }, [activeSession?.id, activeSession?.memoryMarkdown]);

  const { data: upstreamModels, isFetching: upstreamFetching } = useQuery({
    queryKey: ["chat-proxy-models", activeProvider?.id, modelsProtocol],
    queryFn: () => fetchProxyModels(modelsProtocol),
    enabled: Boolean(activeProvider) && configModels.length === 0,
    retry: false,
    staleTime: 60_000,
  });

  const modelOptions = useMemo(() => {
    if (configModels.length > 0) {
      return configModels;
    }
    return (upstreamModels ?? []).map(id => ({ id, label: id }));
  }, [configModels, upstreamModels]);

  // Persist when idle. Skip mid-stream writes so a failed quota write cannot
  // leave "user + empty assistant" as the last successful snapshot.
  useEffect(() => {
    if (sending) {
      return;
    }
    saveChatStore(store);
  }, [store, sending]);

  // Ensure there is an active session when provider is ready
  useEffect(() => {
    if (!activeProvider) {
      return;
    }
    if (store.sessions.length > 0) {
      const exists =
        Boolean(store.activeSessionId) && store.sessions.some(s => s.id === store.activeSessionId);
      if (!exists) {
        setStore(prev => ({
          ...prev,
          activeSessionId: prev.sessions[0]?.id ?? null,
        }));
      }
      return;
    }
    const protocol = defaultProtocolForProvider(activeProvider.providerType);
    const model = modelOptions[0]?.id ?? "";
    const session = createSession(protocol, model);
    setStore({ version: 1, sessions: [session], activeSessionId: session.id });
  }, [activeProvider, store.sessions, store.activeSessionId, modelOptions]);

  // Keep model in sync when options load and session has empty/stale model
  useEffect(() => {
    if (!activeSession || modelOptions.length === 0) {
      return;
    }
    const ok = modelOptions.some(m => m.id === activeSession.model);
    if (!ok) {
      const next = modelOptions[0]!.id;
      setStore(prev => ({
        ...prev,
        sessions: prev.sessions.map(s =>
          s.id === activeSession.id ? { ...s, model: next, updatedAt: Date.now() } : s
        ),
      }));
    }
  }, [activeSession, modelOptions]);

  useEffect(() => {
    if (!activeSession?.messages.length) {
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeSession?.messages, sending]);

  // Drop pending images when switching to a text-only model.
  useEffect(() => {
    if (!supportsImageInput && pendingImages.length > 0) {
      setPendingImages([]);
    }
  }, [supportsImageInput, pendingImages.length]);

  const addImageFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!supportsImageInput) {
        return;
      }
      const list = Array.from(files);
      const next: ChatImageAttachment[] = [];
      for (const file of list) {
        const mime = (file.type || "").toLowerCase();
        if (!IMAGE_MIME.has(mime) && !mime.startsWith("image/")) {
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          continue;
        }
        try {
          const dataUrl = await readFileAsDataUrl(file);
          next.push({
            id: newMessageId(),
            mimeType: mime === "image/jpg" ? "image/jpeg" : mime || "image/png",
            dataUrl,
          });
        } catch {
          // skip unreadable file
        }
      }
      if (next.length === 0) {
        return;
      }
      setPendingImages(prev => [...prev, ...next].slice(0, MAX_PENDING_IMAGES));
    },
    [supportsImageInput]
  );

  const updateSession = useCallback((sessionId: string, patch: Partial<ChatSession>) => {
    setStore(prev => ({
      ...prev,
      sessions: prev.sessions.map(s =>
        s.id === sessionId ? { ...s, ...patch, updatedAt: Date.now() } : s
      ),
    }));
  }, []);

  const handleNewSession = () => {
    const protocol =
      activeSession?.protocol ?? defaultProtocolForProvider(activeProvider?.providerType);
    const model = activeSession?.model || modelOptions[0]?.id || "";
    const session = createSession(protocol, model);
    setStore(prev => ({
      ...prev,
      sessions: [session, ...prev.sessions],
      activeSessionId: session.id,
    }));
    setInput("");
    setEditingMessageId(null);
    setEditDraft("");
  };

  const handleDeleteSession = (id: string) => {
    setStore(prev => {
      const sessions = prev.sessions.filter(s => s.id !== id);
      let activeSessionId = prev.activeSessionId;
      if (activeSessionId === id) {
        activeSessionId = sessions[0]?.id ?? null;
      }
      if (sessions.length === 0 && activeProvider) {
        const protocol = defaultProtocolForProvider(activeProvider.providerType);
        const model = modelOptions[0]?.id ?? "";
        const session = createSession(protocol, model);
        return { version: 1, sessions: [session], activeSessionId: session.id };
      }
      return { ...prev, sessions, activeSessionId };
    });
  };

  const handleClearAll = () => {
    clearPersistedChatStore();
    setPendingImages([]);
    setInput("");
    if (!activeProvider) {
      setStore({ version: 1, sessions: [], activeSessionId: null });
      setClearAllOpen(false);
      return;
    }
    const protocol = defaultProtocolForProvider(activeProvider.providerType);
    const model = modelOptions[0]?.id ?? "";
    const session = createSession(protocol, model);
    setStore({ version: 1, sessions: [session], activeSessionId: session.id });
    setClearAllOpen(false);
  };

  const handleClearSessionMessages = () => {
    if (!activeSession) {
      return;
    }
    setPendingImages([]);
    updateSession(activeSession.id, {
      messages: [],
      title: "New chat",
      memoryMarkdown: INITIAL_MEMORY_MARKDOWN,
    });
    memoryRef.current = INITIAL_MEMORY_MARKDOWN;
    setClearSessionOpen(false);
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    focusInput();
  };

  const runPlaygroundTurn = useCallback(
    async (
      session: ChatSession,
      historyMessages: ChatMessage[],
      options?: { title?: string }
    ): Promise<void> => {
      const assistantId = newMessageId();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
      };

      setStore(prev => ({
        ...prev,
        sessions: prev.sessions.map(s =>
          s.id === session.id
            ? {
                ...s,
                ...(options?.title !== undefined ? { title: options.title } : {}),
                messages: [...historyMessages, assistantMsg],
                updatedAt: Date.now(),
              }
            : s
        ),
      }));

      const controller = new AbortController();
      abortRef.current = controller;
      setSending(true);
      focusInput();

      try {
        await streamChat({
          protocol: session.protocol,
          model: session.model,
          messages: historyMessages,
          signal: controller.signal,
          onDelta: chunk => {
            setStore(prev => ({
              ...prev,
              sessions: prev.sessions.map(s => {
                if (s.id !== session.id) {
                  return s;
                }
                return {
                  ...s,
                  updatedAt: Date.now(),
                  messages: s.messages.map(m =>
                    m.id === assistantId ? { ...m, content: m.content + chunk } : m
                  ),
                };
              }),
            }));
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setStore(prev => ({
            ...prev,
            sessions: prev.sessions.map(s => {
              if (s.id !== session.id) {
                return s;
              }
              return {
                ...s,
                messages: s.messages.map(m =>
                  m.id === assistantId && !m.content
                    ? { ...m, content: "", error: t("chat.stopped") }
                    : m
                ),
              };
            }),
          }));
        } else {
          const message = err instanceof Error ? err.message : String(err);
          setStore(prev => ({
            ...prev,
            sessions: prev.sessions.map(s => {
              if (s.id !== session.id) {
                return s;
              }
              return {
                ...s,
                messages: s.messages.map(m =>
                  m.id === assistantId ? { ...m, error: message, content: m.content || "" } : m
                ),
              };
            }),
          }));
        }
      } finally {
        abortRef.current = null;
        setStore(prev => {
          const next = stripImagePayloadsFromStore(prev);
          saveChatStore(next);
          return next;
        });
        setSending(false);
        focusInput();
      }
    },
    [focusInput, t]
  );

  const runAgentTurn = useCallback(
    async (
      session: ChatSession,
      historyMessages: ChatMessage[],
      options?: { title?: string }
    ): Promise<void> => {
      memoryRef.current = session.memoryMarkdown || INITIAL_MEMORY_MARKDOWN;

      setStore(prev => ({
        ...prev,
        sessions: prev.sessions.map(s =>
          s.id === session.id
            ? {
                ...s,
                ...(options?.title !== undefined ? { title: options.title } : {}),
                messages: historyMessages,
                updatedAt: Date.now(),
              }
            : s
        ),
      }));

      const controller = new AbortController();
      abortRef.current = controller;
      setSending(true);
      focusInput();

      const patchSessionMessages = (
        sessionId: string,
        updater: (messages: ChatMessage[]) => ChatMessage[]
      ) => {
        setStore(prev => ({
          ...prev,
          sessions: prev.sessions.map(s => {
            if (s.id !== sessionId) {
              return s;
            }
            return {
              ...s,
              updatedAt: Date.now(),
              messages: updater(s.messages),
            };
          }),
        }));
      };

      try {
        let webSearchAvailable = false;
        let webFetchAvailable = false;
        try {
          const status = await api.getWebSearchStatus();
          webSearchAvailable = Boolean(status.available);
          webFetchAvailable = Boolean(status.fetchAvailable);
        } catch {
          webSearchAvailable = false;
          webFetchAvailable = false;
        }

        await runAgentLoop({
          model: session.model,
          historyMessages,
          webSearchAvailable,
          webFetchAvailable,
          signal: controller.signal,
          callbacks: {
            appendMessage: message => {
              patchSessionMessages(session.id, msgs => [...msgs, message]);
            },
            patchMessage: (id, patch) => {
              patchSessionMessages(session.id, msgs =>
                msgs.map(m => (m.id === id ? { ...m, ...patch } : m))
              );
            },
            removeMessage: id => {
              patchSessionMessages(session.id, msgs => msgs.filter(m => m.id !== id));
            },
            getMemory: () => memoryRef.current,
            setMemory: markdown => {
              memoryRef.current = markdown;
              setStore(prev => ({
                ...prev,
                sessions: prev.sessions.map(s =>
                  s.id === session.id
                    ? { ...s, memoryMarkdown: markdown, updatedAt: Date.now() }
                    : s
                ),
              }));
            },
            onAssistantDelta: (assistantId, chunk) => {
              patchSessionMessages(session.id, msgs =>
                msgs.map(m => (m.id === assistantId ? { ...m, content: m.content + chunk } : m))
              );
            },
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setStore(prev => ({
            ...prev,
            sessions: prev.sessions.map(s => {
              if (s.id !== session.id) {
                return s;
              }
              const messages = [...s.messages];
              for (let i = messages.length - 1; i >= 0; i--) {
                const m = messages[i]!;
                if (m.role === "assistant" && !m.content && !m.error) {
                  messages[i] = { ...m, error: t("chat.stopped") };
                  break;
                }
                if (m.role === "tool" && m.toolStatus === "running") {
                  messages[i] = { ...m, toolStatus: "error", error: t("chat.stopped") };
                }
              }
              return { ...s, messages, updatedAt: Date.now() };
            }),
          }));
        } else {
          const message = err instanceof Error ? err.message : String(err);
          // Error already patched onto assistant when thrown from harness (non-abort).
          // If nothing was patched, append an error bubble.
          setStore(prev => {
            const current = prev.sessions.find(s => s.id === session.id);
            const last = current?.messages[current.messages.length - 1];
            if (last?.role === "assistant" && last.error) {
              return prev;
            }
            return {
              ...prev,
              sessions: prev.sessions.map(s =>
                s.id === session.id
                  ? {
                      ...s,
                      updatedAt: Date.now(),
                      messages: [
                        ...s.messages,
                        {
                          id: newMessageId(),
                          role: "assistant",
                          content: "",
                          error: message,
                        },
                      ],
                    }
                  : s
              ),
            };
          });
        }
      } finally {
        abortRef.current = null;
        setStore(prev => {
          const next = stripImagePayloadsFromStore(prev);
          saveChatStore(next);
          return next;
        });
        setSending(false);
        focusInput();
      }
    },
    [focusInput, t]
  );

  const runTurn = useCallback(
    async (
      session: ChatSession,
      historyMessages: ChatMessage[],
      options?: { title?: string }
    ): Promise<void> => {
      if (session.mode === "agent") {
        await runAgentTurn(session, historyMessages, options);
      } else {
        await runPlaygroundTurn(session, historyMessages, options);
      }
    },
    [runAgentTurn, runPlaygroundTurn]
  );

  const handleSend = async () => {
    if (!activeSession || sending) {
      return;
    }
    const text = input.trim();
    const images = supportsImageInput ? pendingImages : [];
    if (!text && images.length === 0) {
      return;
    }
    if (!activeSession.model.trim()) {
      return;
    }

    const userMsg: ChatMessage = {
      id: newMessageId(),
      role: "user",
      content: text,
      ...(images.length > 0 ? { images } : {}),
    };

    const nextMessages = [...activeSession.messages, userMsg];
    const title =
      activeSession.messages.length === 0
        ? titleFromFirstUserMessage(text || t("chat.imageMessageTitle"))
        : undefined;

    setInput("");
    setPendingImages([]);
    setEditingMessageId(null);
    await runTurn(activeSession, nextMessages, title !== undefined ? { title } : undefined);
  };

  const handleStartEdit = (msg: ChatMessage) => {
    if (sending || msg.role !== "user") {
      return;
    }
    setEditingMessageId(msg.id);
    setEditDraft(msg.content);
  };

  const handleCancelEdit = () => {
    setEditingMessageId(null);
    setEditDraft("");
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    const text = msg.content.trim() || msg.error?.trim() || "";
    if (!text) {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(msg.id);
      window.setTimeout(() => {
        setCopiedMessageId(prev => (prev === msg.id ? null : prev));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in some embeds.
    }
  };

  const handleSaveEdit = async (messageId: string) => {
    if (!activeSession || sending) {
      return;
    }
    if (!activeSession.model.trim()) {
      return;
    }

    const idx = activeSession.messages.findIndex(m => m.id === messageId);
    if (idx < 0) {
      return;
    }
    const original = activeSession.messages[idx]!;
    if (original.role !== "user") {
      return;
    }

    const text = editDraft.trim();
    const hasImages = (original.images?.length ?? 0) > 0;
    if (!text && !hasImages) {
      return;
    }

    const edited: ChatMessage = {
      ...original,
      content: text,
    };
    const history = [...activeSession.messages.slice(0, idx), edited];
    const isFirstUser = activeSession.messages.findIndex(m => m.role === "user") === idx;
    const title = isFirstUser
      ? titleFromFirstUserMessage(text || t("chat.imageMessageTitle"))
      : undefined;

    setEditingMessageId(null);
    setEditDraft("");
    await runTurn(activeSession, history, title !== undefined ? { title } : undefined);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey) {
      return;
    }
    // IME candidate confirm uses Enter — must not send mid-composition.
    // keyCode 229 is the legacy "IME processing" signal some browsers still emit.
    if (e.nativeEvent.isComposing || imeComposingRef.current || e.keyCode === 229) {
      return;
    }
    e.preventDefault();
    void handleSend();
  };

  const onCompositionStart = () => {
    imeComposingRef.current = true;
  };

  const onCompositionEnd = () => {
    imeComposingRef.current = false;
  };

  if (providersLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("chat.loading")}
      </div>
    );
  }

  if (!activeProvider) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground px-4 text-center">
        <MessageSquare className="h-8 w-8 opacity-50" />
        <p className="text-sm font-medium text-foreground">{t("chat.noProviderTitle")}</p>
        <p className="text-xs max-w-md">{t("chat.noProviderHint")}</p>
      </div>
    );
  }

  const sortedSessions = [...store.sessions].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="flex min-h-0 flex-1 gap-2">
      {/* Session sidebar */}
      <aside className="flex w-44 sm:w-52 shrink-0 flex-col rounded-md border border-border bg-card overflow-hidden">
        <div className="flex items-center gap-1 border-b border-border p-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-7 flex-1 text-xs gap-1"
            onClick={handleNewSession}
          >
            <Plus className="h-3 w-3" />
            {t("chat.newSession")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 shrink-0 p-0 text-muted-foreground"
            title={t("chat.clearAll")}
            onClick={() => setClearAllOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1 space-y-0.5">
          {sortedSessions.map(session => (
            <div
              key={session.id}
              className={cn(
                "group flex items-center gap-0.5 rounded-md px-1.5 py-1.5 cursor-pointer",
                session.id === store.activeSessionId
                  ? "bg-primary/15 text-foreground"
                  : "hover:bg-muted/60 text-muted-foreground"
              )}
              onClick={() => {
                setEditingMessageId(null);
                setEditDraft("");
                setStore(prev => ({ ...prev, activeSessionId: session.id }));
              }}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11px] font-medium text-foreground">
                  {session.title}
                </div>
                <div className="truncate text-[10px] opacity-70">{session.model || "—"}</div>
              </div>
              <button
                type="button"
                className="opacity-0 group-hover:opacity-100 h-5 w-5 shrink-0 rounded flex items-center justify-center hover:bg-destructive/15 text-muted-foreground hover:text-destructive"
                title={t("chat.deleteSession")}
                onClick={e => {
                  e.stopPropagation();
                  handleDeleteSession(session.id);
                }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        <div className="border-t border-border px-2 py-1.5 text-[10px] text-muted-foreground truncate">
          {t("chat.activeProvider", { name: activeProvider.name || activeProvider.id })}
        </div>
      </aside>

      {/* Main chat */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-md border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
          {sessionMode === "playground" ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] text-muted-foreground shrink-0">
                {t("chat.protocolLabel")}
              </span>
              <SelectField
                value={activeSession?.protocol ?? "openai_chat"}
                options={PROTOCOLS.map(p => ({
                  value: p,
                  label: t(protocolLabelKey(p)),
                }))}
                onChange={v => {
                  if (activeSession) {
                    updateSession(activeSession.id, { protocol: v as ChatProtocol });
                  }
                }}
                triggerClassName="w-[10.5rem]"
                disabled={!activeSession || sending}
              />
            </div>
          ) : null}
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[10px] text-muted-foreground shrink-0">
              {t("chat.modelLabel")}
            </span>
            <SelectField
              value={activeSession?.model ?? ""}
              options={
                modelOptions.length > 0
                  ? modelOptions.map(m => ({ value: m.id, label: m.label }))
                  : [{ value: "", label: t("chat.noModels") }]
              }
              onChange={v => {
                if (activeSession) {
                  updateSession(activeSession.id, { model: v });
                }
              }}
              triggerClassName="min-w-[8rem] max-w-full flex-1"
              className="flex-1 min-w-0"
              disabled={!activeSession || sending || modelOptions.length === 0}
            />
            {upstreamFetching && configModels.length === 0 ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" />
            ) : null}
          </div>
          <div
            className="inline-flex shrink-0 rounded-md border border-border p-0.5 bg-muted/40"
            title={t("chat.modeLabel")}
          >
            <button
              type="button"
              disabled={!activeSession || sending}
              className={cn(
                "h-6 px-2 rounded text-[10px] font-medium transition-colors",
                sessionMode === "agent"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => {
                if (activeSession) {
                  updateSession(activeSession.id, { mode: "agent" });
                  setPendingImages([]);
                }
              }}
            >
              {t("chat.modeAgent")}
            </button>
            <button
              type="button"
              disabled={!activeSession || sending}
              className={cn(
                "h-6 px-2 rounded text-[10px] font-medium transition-colors",
                sessionMode === "playground"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => {
                if (activeSession) {
                  updateSession(activeSession.id, { mode: "playground" });
                }
              }}
            >
              {t("chat.modePlayground")}
            </button>
          </div>
          {sessionMode === "agent" ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs gap-1 shrink-0"
              disabled={!activeSession}
              onClick={() => setMemoryOpen(v => !v)}
            >
              {memoryOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              <span className="hidden sm:inline">{t("chat.memoryTitle")}</span>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs gap-1 shrink-0"
            disabled={!activeSession?.messages.length || sending}
            onClick={() => setClearSessionOpen(true)}
          >
            <Eraser className="h-3 w-3" />
            <span className="hidden sm:inline">{t("chat.clearMessages")}</span>
          </Button>
        </div>

        {sessionMode === "agent" && memoryOpen && activeSession ? (
          <div className="border-b border-border bg-muted/30 px-3 py-2 max-h-40 overflow-y-auto">
            <p className="text-[10px] font-medium text-muted-foreground mb-1">
              {t("chat.memoryTitle")}
            </p>
            {activeSession.memoryMarkdown.trim() ? (
              <pre className="whitespace-pre-wrap text-[10px] leading-relaxed text-foreground/90 font-mono">
                {activeSession.memoryMarkdown}
              </pre>
            ) : (
              <p className="text-[10px] text-muted-foreground">{t("chat.memoryEmpty")}</p>
            )}
          </div>
        ) : null}

        <div
          className={cn(
            "min-h-0 flex-1 px-3 py-3",
            activeSession?.messages.length
              ? "overflow-y-auto space-y-3"
              : "overflow-hidden flex flex-col"
          )}
        >
          {!activeSession?.messages.length ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-muted-foreground gap-1 text-center px-4">
              <MessageSquare className="h-6 w-6 opacity-40" />
              <p className="text-xs">
                {sessionMode === "agent" ? t("chat.emptyHintAgent") : t("chat.emptyHint")}
              </p>
            </div>
          ) : (
            activeSession.messages.map(msg => {
              if (msg.role === "tool") {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div
                      className={cn(
                        "inline-flex max-w-[85%] items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1 text-[10px] text-muted-foreground",
                        msg.toolStatus === "error" && "border-destructive/40 text-destructive"
                      )}
                    >
                      {msg.toolStatus === "running" ? (
                        <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                      ) : (
                        <Wrench className="h-3 w-3 shrink-0 opacity-70" />
                      )}
                      <span className="truncate">{msg.content || msg.toolName || "tool"}</span>
                      <span className="opacity-60 shrink-0">
                        {msg.toolStatus === "running"
                          ? t("chat.toolRunning")
                          : msg.toolStatus === "error"
                            ? t("chat.toolError")
                            : t("chat.toolDone")}
                      </span>
                    </div>
                  </div>
                );
              }

              const isEditing = msg.role === "user" && editingMessageId === msg.id;
              const copyText = msg.content.trim() || msg.error?.trim() || "";
              const canCopy = Boolean(copyText) && !isEditing;
              const showCopied = copiedMessageId === msg.id;
              const actionBtnClass =
                "h-6 w-6 shrink-0 rounded opacity-0 group-hover/msg:opacity-100 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60";
              const streamingAssistantId = sending
                ? [...activeSession.messages].reverse().find(m => m.role === "assistant")?.id
                : undefined;
              return (
                <div
                  key={msg.id}
                  className={cn(
                    "group/msg flex items-end gap-1",
                    msg.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  {msg.role === "user" && !isEditing ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {canCopy ? (
                        <button
                          type="button"
                          className={actionBtnClass}
                          title={showCopied ? t("chat.copied") : t("chat.copy")}
                          onClick={() => void handleCopyMessage(msg)}
                        >
                          {showCopied ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      ) : null}
                      {!sending ? (
                        <button
                          type="button"
                          className={actionBtnClass}
                          title={t("chat.edit")}
                          onClick={() => handleStartEdit(msg)}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div
                    className={cn(
                      "max-w-[85%] rounded-md px-2.5 py-1.5 text-xs",
                      msg.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/60 text-foreground border border-border",
                      isEditing && "w-full max-w-[min(100%,28rem)]"
                    )}
                  >
                    {msg.role === "assistant" ? (
                      msg.error && !msg.content ? (
                        <p className="text-destructive whitespace-pre-wrap">{msg.error}</p>
                      ) : (
                        <>
                          {msg.content ? (
                            sending && msg.id === streamingAssistantId ? (
                              <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                            ) : (
                              <MarkdownViewer content={msg.content} />
                            )
                          ) : null}
                          {msg.error ? (
                            <p className="mt-1 text-destructive whitespace-pre-wrap text-[11px]">
                              {msg.error}
                            </p>
                          ) : null}
                          {sending &&
                          msg.id === streamingAssistantId &&
                          !msg.content &&
                          !msg.error ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                          ) : null}
                        </>
                      )
                    ) : isEditing ? (
                      <div className="space-y-1.5">
                        {msg.images && msg.images.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.images.map(img =>
                              img.dataUrl ? (
                                <img
                                  key={img.id}
                                  src={img.dataUrl}
                                  alt=""
                                  className="max-h-28 max-w-full rounded border border-primary-foreground/20 object-contain"
                                />
                              ) : (
                                <div
                                  key={img.id}
                                  className="flex h-14 min-w-[3.5rem] items-center justify-center rounded border border-primary-foreground/20 px-2 text-[10px] opacity-80"
                                >
                                  {t("chat.imageOmitted")}
                                </div>
                              )
                            )}
                          </div>
                        ) : null}
                        <textarea
                          value={editDraft}
                          onChange={e => setEditDraft(e.target.value)}
                          rows={3}
                          className="w-full resize-y rounded-md border border-primary-foreground/30 bg-primary-foreground/10 px-2 py-1.5 text-xs text-primary-foreground outline-none focus-visible:ring-1 focus-visible:ring-primary-foreground/40"
                          autoFocus
                          onKeyDown={e => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              handleCancelEdit();
                              return;
                            }
                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              void handleSaveEdit(msg.id);
                            }
                          }}
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[10px] text-primary-foreground/80 hover:text-primary-foreground hover:bg-primary-foreground/15"
                            onClick={handleCancelEdit}
                          >
                            {t("chat.cancelEdit")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-6 px-2 text-[10px] gap-1"
                            disabled={!editDraft.trim() && !(msg.images && msg.images.length > 0)}
                            onClick={() => void handleSaveEdit(msg.id)}
                          >
                            <Check className="h-3 w-3" />
                            {t("chat.saveEdit")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {msg.images && msg.images.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {msg.images.map(img =>
                              img.dataUrl ? (
                                <img
                                  key={img.id}
                                  src={img.dataUrl}
                                  alt=""
                                  className="max-h-28 max-w-full rounded border border-primary-foreground/20 object-contain"
                                />
                              ) : (
                                <div
                                  key={img.id}
                                  className="flex h-14 min-w-[3.5rem] items-center justify-center rounded border border-primary-foreground/20 px-2 text-[10px] opacity-80"
                                >
                                  {t("chat.imageOmitted")}
                                </div>
                              )
                            )}
                          </div>
                        ) : null}
                        {msg.content ? <p className="whitespace-pre-wrap">{msg.content}</p> : null}
                      </div>
                    )}
                  </div>
                  {msg.role === "assistant" && canCopy ? (
                    <button
                      type="button"
                      className={actionBtnClass}
                      title={showCopied ? t("chat.copied") : t("chat.copy")}
                      onClick={() => void handleCopyMessage(msg)}
                    >
                      {showCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
          {activeSession?.messages.length ? <div ref={bottomRef} /> : null}
        </div>

        <div className="border-t border-border p-2 space-y-1.5">
          {supportsImageInput && pendingImages.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {pendingImages.map(img => (
                <div key={img.id} className="relative group">
                  <img
                    src={img.dataUrl}
                    alt=""
                    className="h-14 w-14 rounded border border-border object-cover"
                  />
                  <button
                    type="button"
                    className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-background border border-border text-muted-foreground hover:text-destructive"
                    title={t("chat.removeImage")}
                    onClick={() => setPendingImages(prev => prev.filter(p => p.id !== img.id))}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            onPaste={e => {
              if (!supportsImageInput) {
                return;
              }
              const items = e.clipboardData?.items;
              if (!items) {
                return;
              }
              const files: File[] = [];
              for (const item of Array.from(items)) {
                if (item.kind === "file" && item.type.startsWith("image/")) {
                  const file = item.getAsFile();
                  if (file) {
                    files.push(file);
                  }
                }
              }
              if (files.length === 0) {
                return;
              }
              e.preventDefault();
              void addImageFiles(files);
            }}
            rows={2}
            placeholder={
              sessionMode === "agent"
                ? t("chat.inputPlaceholderAgent")
                : supportsImageInput
                  ? t("chat.inputPlaceholderWithImage")
                  : t("chat.inputPlaceholder")
            }
            disabled={!activeSession?.model}
            className="w-full resize-none rounded-md border border-border bg-background px-2.5 py-1.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
          />
          <div className="flex items-center justify-end gap-2">
            <div className="flex-1 min-w-0 text-[10px] text-muted-foreground">
              {sessionMode === "agent" ? (
                t("chat.enterHintAgent")
              ) : supportsImageInput ? (
                <span>
                  {t("chat.enterHintWithImage")}
                  <span className="block sm:inline sm:before:content-['·_'] text-amber-600/90 dark:text-amber-500/90">
                    {t("chat.imageHistoryHint")}
                  </span>
                </span>
              ) : (
                t("chat.enterHint")
              )}
            </div>
            {supportsImageInput ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={e => {
                    if (e.target.files?.length) {
                      void addImageFiles(e.target.files);
                    }
                    e.target.value = "";
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 w-7 shrink-0 p-0"
                  title={t("chat.addImage")}
                  disabled={
                    sending || !activeSession?.model || pendingImages.length >= MAX_PENDING_IMAGES
                  }
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : null}
            {sending ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={handleStop}
              >
                <Square className="h-3 w-3" />
                {t("chat.stop")}
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-7 text-xs gap-1 min-w-[5.5rem]"
                disabled={(!input.trim() && pendingImages.length === 0) || !activeSession?.model}
                onClick={() => void handleSend()}
              >
                <Send className="h-3 w-3" />
                {t("chat.send")}
              </Button>
            )}
          </div>
        </div>
      </div>

      <AlertDialog open={clearAllOpen} onOpenChange={setClearAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("chat.clearAllTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("chat.clearAllDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearAll}>{t("chat.clearAll")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={clearSessionOpen} onOpenChange={setClearSessionOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("chat.clearMessagesTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("chat.clearMessagesDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleClearSessionMessages}>
              {t("chat.clearMessages")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
