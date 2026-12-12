"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Agent {
  id: string;
  name: string;
  systemPrompt: string;
  modelId: string | null;
  providerSlug: string | null;
}

const EMPTY = { name: "", systemPrompt: "", modelId: "", providerSlug: "" };

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agents");
      if (res.ok) setAgents((await res.json()).agents ?? []);
    } catch {}
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setError(null);
    if (!form.name.trim() || !form.systemPrompt.trim()) {
      setError("Name and system prompt are required.");
      return;
    }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      systemPrompt: form.systemPrompt.trim(),
      modelId: form.modelId || null,
      providerSlug: form.providerSlug || null,
    };
    const res = await fetch(editingId ? `/api/agents/${editingId}` : "/api/agents", {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      setError(data?.error ?? "Failed to save agent.");
      return;
    }
    setForm(EMPTY);
    setEditingId(null);
    load();
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this agent?")) return;
    await fetch(`/api/agents/${id}`, { method: "DELETE" }).catch(() => {});
    if (editingId === id) {
      setEditingId(null);
      setForm(EMPTY);
    }
    load();
  }

  function edit(a: Agent) {
    setEditingId(a.id);
    setForm({ name: a.name, systemPrompt: a.systemPrompt, modelId: a.modelId ?? "", providerSlug: a.providerSlug ?? "" });
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Agents</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Reusable personas with their own system prompt. Pick one in the chat header to apply it to a conversation.
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-3 text-sm font-semibold">{editingId ? "Edit agent" : "New agent"}</h2>
        <div className="space-y-3">
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Name (e.g. Code Reviewer)"
            className="w-full rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          <textarea
            value={form.systemPrompt}
            onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
            placeholder="System prompt — instructions the model receives before every message (e.g. 'You are a meticulous code reviewer. Always point out security issues.')"
            rows={4}
            className="w-full resize-y rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={saving}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {saving ? "Saving…" : editingId ? "Save changes" : "Create agent"}
            </button>
            {editingId && (
              <button
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY);
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {agents.length === 0 && (
          <p className="text-sm text-gray-400">No agents yet — create your first one above.</p>
        )}
        {agents.map((a) => (
          <div key={a.id} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{a.name}</p>
                <p className="mt-1 line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{a.systemPrompt}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  onClick={() => edit(a)}
                  className="rounded px-2 py-1 text-xs text-gray-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
                >
                  Edit
                </button>
                <button
                  onClick={() => remove(a.id)}
                  className="rounded px-2 py-1 text-xs text-red-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
