"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Sidebar, { ChatListItem } from "@/components/Sidebar";
import ChatMessageView, { MessageData, AnswerAnalysis } from "@/components/ChatMessageView";
import Composer, { ModelOption, Mode } from "@/components/Composer";

interface ProviderApiData {
  slug: string;
  name: string;
  accounts: Array<{ id: string; connected: boolean; enabled: boolean }>;
  models: Array<{ modelId: string; label: string; enabled: boolean }>;
}

export default function ChatPage() {
  const [chats, setChats] = useState<ChatListItem[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageData[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [connectedCount, setConnectedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("fast");
  const [selectedModel, setSelectedModel] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadChats = useCallback(async (q = "") => {
    try {
      const res = await fetch(`/api/chats${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      if (res.ok) setChats(await res.json());
    } catch {}
  }, []);

  const loadProviders = useCallback(async () => {
    try {
      const res = await fetch("/api/providers");
      if (!res.ok) return;
      const providers: ProviderApiData[] = await res.json();
      const accountIds = new Set<string>();
      const opts: ModelOption[] = [];
      const seen = new Set<string>();
      for (const p of providers) {
        for (const a of p.accounts.filter((a) => a.connected && a.enabled)) {
          accountIds.add(a.id);
          for (const m of p.models.filter((m) => m.enabled)) {
            const key = `${p.slug}:${m.modelId}`;
            if (!seen.has(key)) {
              seen.add(key);
              opts.push({
                key,
                providerSlug: p.slug,
                providerName: p.name.replace(/\s*\(.*\)$/, ""),
                label: m.label,
                modelId: m.modelId,
              });
            }
          }
        }
      }
      setConnectedCount(accountIds.size);
      setModels(opts);
    } catch {}
  }, []);

  useEffect(() => {
    loadChats();
    loadProviders();
  }, [loadChats, loadProviders]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  async function selectChat(id: string) {
    setSidebarOpen(false);
    setError(null);
    try {
      const res = await fetch(`/api/chats/${id}`);
      if (!res.ok) return;
      const data = await res.json();
      setActiveChatId(data.id);
      setMessages(data.messages);
    } catch {}
  }

  function newChat() {
    setSidebarOpen(false);
    setActiveChatId(null);
    setMessages([]);
    setError(null);
  }

  async function deleteChat(id: string) {
    await fetch(`/api/chats/${id}`, { method: "DELETE" }).catch(() => {});
    if (id === activeChatId) newChat();
    loadChats();
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatus(null);
  }

  function attachFile(name: string, content: string) {
    setInput((prev) => `${prev}${prev ? "\n\n" : ""}[Attached file: ${name}]\n\`\`\`\n${content}\n\`\`\`\n`);
  }

  async function send(overrideText?: string, opts?: { regenerate?: boolean }) {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;
    if (!overrideText) setInput("");
    setError(null);
    setStreaming(true);
    setStatus("Selecting the best available account…");

    const userMsg: MessageData = { id: `local-u-${Date.now()}`, role: "user", content: text };
    const assistantId = `local-a-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      ...(opts?.regenerate ? [] : [userMsg]),
      { id: assistantId, role: "assistant", content: "" },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const body: Record<string, unknown> = { chatId: activeChatId, message: text, mode };
      if (opts?.regenerate) body.regenerate = true;
      if (selectedModel) {
        const [providerSlug, modelId] = selectedModel.split(":");
        body.providerSlug = providerSlug;
        body.modelId = modelId;
      }

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const apply = (fn: (m: MessageData) => MessageData) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const eventLine = raw.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = raw.split("\n").find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(6).trim();
          let data: Record<string, unknown>;
          try {
            data = JSON.parse(dataLine.slice(5));
          } catch {
            continue;
          }

          if (event === "meta") {
            if (!activeChatId && data.chatId) setActiveChatId(data.chatId as string);
            setStatus(null);
            apply((m) => ({
              ...m,
              mode: (data.mode as string) ?? mode,
              provider: data.providerName as string,
              model: data.modelLabel as string,
              routedReason: data.reason as string,
            }));
          } else if (event === "status") {
            setStatus(data.text as string);
          } else if (event === "delta") {
            apply((m) => ({ ...m, content: m.content + (data.text as string) }));
          } else if (event === "analysis") {
            const analysis = data.analysis as AnswerAnalysis;
            apply((m) => ({ ...m, analysis: JSON.stringify(analysis) }));
          } else if (event === "done") {
            apply((m) => ({
              ...m,
              id: (data.messageId as string) ?? m.id,
              tokensIn: data.tokensIn as number,
              tokensOut: data.tokensOut as number,
              cost: data.cost as number,
              latencyMs: data.latencyMs as number,
            }));
          } else if (event === "error") {
            setError(data.message as string);
            apply((m) => (m.content ? m : { ...m, content: `⚠️ ${data.message}` }));
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        setError(err.message ?? "Request failed");
      }
    } finally {
      setStreaming(false);
      setStatus(null);
      abortRef.current = null;
      loadChats();
      loadProviders();
    }
  }

  async function regenerate(message: MessageData) {
    if (streaming) return;
    const idx = messages.findIndex((m) => m.id === message.id);
    if (idx === -1) return;
    const lastUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === "user");
    if (!lastUser?.content) return;
    if (message.id.startsWith("local-a-") === false && typeof message.id === "string") {
      await fetch(`/api/messages/${message.id}`, { method: "DELETE" }).catch(() => {});
    }
    setMessages((prev) => prev.slice(0, idx));
    send(lastUser.content, { regenerate: true });
  }

  const empty = messages.length === 0;

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        chats={chats}
        activeChatId={activeChatId}
        onNewChat={newChat}
        onSelectChat={selectChat}
        onDeleteChat={deleteChat}
        onSearch={(q) => loadChats(q)}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
          <button
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 md:hidden"
            aria-label="Open sidebar"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
          <h1 className="flex-1 truncate text-sm font-semibold">
            {chats.find((c) => c.id === activeChatId)?.title ?? "New chat"}
          </h1>
          {connectedCount !== null && (
            <span
              className={`hidden rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline ${
                connectedCount > 0
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
              }`}
            >
              {connectedCount > 0
                ? `${connectedCount} account${connectedCount === 1 ? "" : "s"} connected`
                : "No accounts connected"}
            </span>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {empty ? (
              <div className="flex flex-col items-center pt-16 text-center md:pt-24">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-xl font-bold text-white">
                  AI
                </div>
                <h2 className="text-xl font-semibold">Welcome to AI Hub</h2>
                <p className="mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">
                  One assistant across OpenAI, Claude, Gemini, DeepSeek and free-tier providers. Fast mode answers
                  instantly; Max Accuracy runs multiple models, an independent judge, live web verification and a
                  synthesized final answer.
                </p>
                {connectedCount === 0 && (
                  <a
                    href="/providers"
                    className="mt-5 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
                  >
                    Connect your first account →
                  </a>
                )}
              </div>
            ) : (
              messages.map((m, i) => (
                <ChatMessageView
                  key={m.id}
                  message={m}
                  onRegenerate={
                    m.role === "assistant" && !streaming && i === messages.length - 1
                      ? () => regenerate(m)
                      : undefined
                  }
                />
              ))
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {error && (
          <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-center text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSend={() => send()}
          disabled={streaming || !input.trim()}
          streaming={streaming}
          onStop={stop}
          models={models}
          mode={mode}
          onModeChange={setMode}
          selectedModel={selectedModel}
          onModelSelect={setSelectedModel}
          onFileContent={attachFile}
          status={status}
        />
      </main>
    </div>
  );
}
