"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface LibraryMessage {
  id: string;
  chatId: string;
  chatTitle: string;
  content: string;
  provider: string | null;
  model: string | null;
  mode: string | null;
  createdAt: string;
}

export default function LibraryPage() {
  const [messages, setMessages] = useState<LibraryMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/library");
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages ?? []);
      }
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function unstar(id: string) {
    await fetch(`/api/messages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: false }),
    }).catch(() => {});
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Library</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Answers you saved with ☆ Save in a conversation.
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      {!loaded ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : messages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 p-10 text-center dark:border-gray-800">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Nothing saved yet. Open any assistant answer and press ☆ Save to keep it here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {messages.map((m) => (
            <div key={m.id} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.content.split("\n")[0] || "(empty)"}</p>
                  <p className="mt-1 text-[11px] text-gray-400">
                    {m.chatTitle} · {m.provider ?? "unknown"} · {m.model ?? "unknown"} ·{" "}
                    {new Date(m.createdAt).toLocaleDateString()}
                    {m.mode === "max" ? " · Max Accuracy" : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => setOpenId(openId === m.id ? null : m.id)}
                    className="rounded px-2 py-1 text-xs text-gray-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
                  >
                    {openId === m.id ? "Collapse" : "View"}
                  </button>
                  <button
                    onClick={() => unstar(m.id)}
                    className="rounded px-2 py-1 text-xs text-amber-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
                    title="Remove from Library"
                  >
                    ★
                  </button>
                </div>
              </div>
              {openId === m.id && (
                <div className="markdown-body mt-3 border-t border-gray-100 pt-3 text-sm dark:border-gray-800">
                  <p className="whitespace-pre-wrap">{m.content}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
