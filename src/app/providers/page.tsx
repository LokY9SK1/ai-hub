"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

interface AccountData {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  connected: boolean;
  keyHint: string | null;
  baseUrl: string | null;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  requests: number;
  failures: number;
  rateLimits: number;
  lastError: string | null;
  circuitOpen: boolean;
  cooldownUntil: string | null;
  lastRateInfo: { remainingRequests?: number; remainingTokens?: number; limitRequests?: number; limitTokens?: number } | null;
}

interface ProviderModel {
  id: string;
  modelId: string;
  label: string;
  enabled: boolean;
  strengths: string[];
  costPer1kIn: number;
  costPer1kOut: number;
}

interface ProviderData {
  id: string;
  slug: string;
  name: string;
  custom: boolean;
  notes: string | null;
  defaultBaseUrl: string | null;
  catalog: string | null;
  authType?: string;
  authMethods?: string[];
  oauthSupported?: boolean;
  authNote?: string;
  models: ProviderModel[];
  accounts: AccountData[];
}

interface CatalogEntry {
  name: string;
  slug: string;
  baseUrl: string;
  docsUrl: string;
  keysUrl: string;
  kind: "free" | "trial";
  notes: string;
}

export default function AccountsPage() {
  const [providers, setProviders] = useState<ProviderData[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [searchCfg, setSearchCfg] = useState<{ provider: string | null; connected: boolean } | null>(null);
  const [maxParticipants, setMaxParticipantsState] = useState(6);
  const [summary, setSummary] = useState<{ catalogProviders: number; totalProviders: number; connectedProviders: number; availableModels: number } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [searchKey, setSearchKey] = useState("");
  const [showAdd, setShowAdd] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; apiKey: string; baseUrl: string }>({ name: "", apiKey: "", baseUrl: "" });
  const [customForm, setCustomForm] = useState({ name: "", baseUrl: "", notes: "" });
  const [testResult, setTestResult] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function fail(msg: string) {
    setFormError(msg);
    setTimeout(() => setFormError((prev) => (prev === msg ? null : prev)), 6000);
  }

  async function runTest(id: string): Promise<boolean> {
    setTestResult((prev) => ({ ...prev, [id]: "Testing connection…" }));
    const res = await fetch(`/api/accounts/${id}`);
    let j: { ok?: boolean; error?: string; models?: string[] } = {};
    try {
      j = await res.json();
    } catch {
      setTestResult((prev) => ({ ...prev, [id]: `Failed: unexpected server response (HTTP ${res.status})` }));
      return false;
    }
    if (res.ok && j.ok) {
      setTestResult((prev) => ({ ...prev, [id]: `OK — ${j.models?.length ?? 0} model(s) visible` }));
      return true;
    }
    setTestResult((prev) => ({ ...prev, [id]: `Failed: ${j.error ?? `HTTP ${res.status}`}` }));
    return false;
  }

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([fetch("/api/providers"), fetch("/api/settings")]);
    if (p.ok) setProviders(await p.json());
    if (s.ok) {
      const sj = await s.json();
      setCatalog(sj.catalog ?? []);
      setSearchCfg(sj.search ?? null);
      setMaxParticipantsState(sj.maxParticipants ?? 6);
      setSummary(sj.summary ?? null);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function done(msg = "Saved ✓") {
    setFlash(msg);
    setTimeout(() => setFlash(null), 1500);
  }

  async function patchAccount(id: string, data: Record<string, unknown>, msg?: string) {
    setSaving(id);
    try {
      const res = await fetch(`/api/accounts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({} as { error?: string }));
        fail(j.error ?? `Update failed (HTTP ${res.status})`);
        return;
      }
      done(msg);
      await load();
    } finally {
      setSaving(null);
    }
  }

  async function addAccount(providerSlug: string, catalogSlug?: string, allowKeyless?: boolean) {
    if (!form.apiKey.trim() && !allowKeyless) return;
    setSaving(providerSlug);
    setFormError(null);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerSlug,
          catalogSlug,
          name: form.name.trim() || "Account",
          apiKey: form.apiKey.trim(),
          baseUrl: form.baseUrl.trim() || undefined,
          test: true,
        }),
      });
      const j = await res.json().catch(() => ({} as { error?: string; id?: string }));
      if (!res.ok) {
        fail(j.error ?? `Saving failed (HTTP ${res.status})`);
        return;
      }
      setForm({ name: "", apiKey: "", baseUrl: "" });
      setShowAdd(null);
      await load();
      if (j.id) await runTest(j.id);
    } finally {
      setSaving(null);
    }
  }

  async function addCatalogAccount(entry: CatalogEntry) {
    if (!form.apiKey.trim()) return;
    setSaving(entry.slug);
    setFormError(null);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerSlug: entry.slug,
          catalogSlug: entry.slug,
          name: form.name.trim() || entry.name,
          apiKey: form.apiKey.trim(),
          test: true,
        }),
      });
      const j = await res.json().catch(() => ({} as { error?: string; id?: string }));
      if (!res.ok) {
        fail(j.error ?? `Saving failed (HTTP ${res.status})`);
        return;
      }
      setForm({ name: "", apiKey: "", baseUrl: "" });
      setShowAdd(null);
      await load();
      if (j.id) await runTest(j.id);
    } finally {
      setSaving(null);
    }
  }

  async function removeAccount(id: string) {
    await fetch(`/api/accounts/${id}`, { method: "DELETE" });
    await load();
  }

  async function removeProvider(id: string) {
    await fetch(`/api/providers/${id}`, { method: "DELETE" });
    await load();
  }

  async function discoverModels(providerId: string, accountId: string) {
    setTestResult((prev) => ({ ...prev, [accountId]: "Discovering models…" }));
    const res = await fetch(`/api/providers/${providerId}/discover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId }),
    });
    let j: { ok?: boolean; error?: string; imported?: number; total?: number } = {};
    try {
      j = await res.json();
    } catch {
      setTestResult((prev) => ({ ...prev, [accountId]: `Failed: unexpected server response (HTTP ${res.status})` }));
      return;
    }
    if (!res.ok || !j.ok) {
      setTestResult((prev) => ({ ...prev, [accountId]: `Failed: ${j.error ?? `HTTP ${res.status}`}` }));
      return;
    }
    setTestResult((prev) => ({ ...prev, [accountId]: `Imported ${j.imported ?? 0} new model(s) (${j.total ?? 0} visible)` }));
    await load();
  }

  async function addCustomProvider() {
    if (!customForm.name.trim() || !customForm.baseUrl.trim()) return;
    setFormError(null);
    const res = await fetch("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(customForm),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({} as { error?: string }));
      fail(j.error ?? `Creating the provider failed (HTTP ${res.status})`);
      return;
    }
    setCustomForm({ name: "", baseUrl: "", notes: "" });
    await load();
  }

  async function saveSearchKey(provider: string, apiKey: string) {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setSearch", provider, apiKey }),
    });
    await load();
  }

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <Link href="/" className="text-sm font-medium text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
          ← Back to chat
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold">Accounts &amp; Providers</h1>
        {summary && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-gray-200 bg-white p-3 text-center dark:border-gray-800 dark:bg-gray-900">
              <p className="text-lg font-semibold">{summary.catalogProviders}</p>
              <p className="text-[11px] text-gray-400">catalog providers</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 text-center dark:border-gray-800 dark:bg-gray-900">
              <p className="text-lg font-semibold">{summary.totalProviders}</p>
              <p className="text-[11px] text-gray-400">registered providers</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 text-center dark:border-gray-800 dark:bg-gray-900">
              <p className="text-lg font-semibold">{summary.connectedProviders}</p>
              <p className="text-[11px] text-gray-400">connected providers</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-3 text-center dark:border-gray-800 dark:bg-gray-900">
              <p className="text-lg font-semibold">{summary.availableModels}</p>
              <p className="text-[11px] text-gray-400">available models</p>
            </div>
          </div>
        )}
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
          Connect any number of accounts per provider with your own API keys. Keys are encrypted server-side (AES-256-GCM)
          and never exposed to the browser. Higher priority makes an account more likely to be selected. Fallback between
          accounts is automatic.
        </p>

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Connected providers</h2>
          <div className="mt-4 space-y-6">
            {providers.map((p) => (
              <div key={p.id} className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">{p.name}</h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { setShowAdd(showAdd === p.id ? null : p.id); setForm({ name: "", apiKey: "", baseUrl: "" }); }}
                      className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
                    >
                      + Add account
                    </button>
                    {p.custom && (
                      <button
                        onClick={() => removeProvider(p.id)}
                        className="rounded-lg px-3 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800"
                      >
                        Delete provider
                      </button>
                    )}
                  </div>
                </div>
                {p.notes && <p className="mt-1 text-xs text-gray-400">{p.notes}</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {(p.authMethods ?? (p.authType === "local" ? ["local"] : ["api-key"])).map((m) => (
                    <span
                      key={m}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        m === "local"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                          : m === "keyless"
                            ? "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
                            : "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300"
                      }`}
                      title={
                        m === "local"
                          ? "Runs locally — no account, key, or registration needed."
                          : m === "keyless"
                            ? "API key optional — servers without authentication are supported."
                            : "Official API-key authentication (encrypted at rest)."
                      }
                    >
                      {m === "local" ? "🔒 Local" : m === "keyless" ? "Keyless OK" : "🔑 API key"}
                    </span>
                  ))}
                  {p.oauthSupported && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                      OAuth
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-gray-400 dark:text-gray-500">
                  {p.authType === "local"
                    ? "🔒 Local authentication — no account, key, or registration needed."
                    : "🔑 API-key authentication" + (p.authNote ? ` — ${p.authNote}` : "")}
                </p>

                {showAdd === p.id && (
                  <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-950">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        placeholder="Account name (e.g. Work)"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                      />
                      <input
                        type="password"
                        placeholder={p.custom ? "API key (optional for keyless servers)" : "API key"}
                        value={form.apiKey}
                        onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                        className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                      />
                      <input
                        type="text"
                        placeholder={`Base URL (default: ${p.defaultBaseUrl ?? "provider default"})`}
                        value={form.baseUrl}
                        onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                        className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                      />
                    </div>
                    {formError && (
                      <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-900/20 dark:text-red-400">
                        {formError}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        onClick={() => addAccount(p.slug, undefined, p.custom)}
                        disabled={saving === p.slug || (!form.apiKey.trim() && !p.custom)}
                        className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
                      >
                        {saving === p.slug ? "Saving & testing…" : "Save & test account"}
                      </button>
                      {p.custom && (
                        <span className="text-[11px] text-gray-400">
                          Custom providers use the OpenAI-compatible /chat/completions API. The key is optional — leave it empty for servers without authentication.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-4 space-y-3">
                  {p.accounts.length === 0 && (
                    <p className="text-xs text-gray-400">No accounts connected yet.</p>
                  )}
                  {p.accounts.map((a) => (
                    <div key={a.id} className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              a.connected && a.enabled && !a.circuitOpen
                                ? "bg-emerald-500"
                                : a.circuitOpen
                                  ? "bg-red-500"
                                  : "bg-gray-300 dark:bg-gray-600"
                            }`}
                            title={a.circuitOpen ? `Cooling down until ${a.cooldownUntil}` : a.enabled ? "Available" : "Disabled"}
                          />
                          <div>
                            <input
                              type="text"
                              defaultValue={a.name}
                              onBlur={(e) => {
                                if (e.target.value.trim() && e.target.value !== a.name) {
                                  patchAccount(a.id, { name: e.target.value.trim() });
                                }
                              }}
                              className="w-40 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium outline-none hover:border-gray-200 focus:border-accent dark:hover:border-gray-700"
                            />
                            <p className="px-1 text-xs text-gray-400">
                              {a.keyHint ? `Key ${a.keyHint}` : a.connected ? "Keyless connection" : "Not connected"}
                              {a.baseUrl ? ` · ${a.baseUrl}` : ""}
                              {a.requests > 0 && ` · ${a.requests} req · ${a.failures} fail · ${a.rateLimits} rate-limits · $${a.cost.toFixed(4)}`}
                              {a.lastRateInfo?.remainingRequests !== undefined &&
                                ` · provider-reported remaining: ${a.lastRateInfo.remainingRequests} req${
                                  a.lastRateInfo.remainingTokens !== undefined ? ` / ${a.lastRateInfo.remainingTokens} tok` : ""
                                }`}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button onClick={() => runTest(a.id)} className="rounded-lg px-2.5 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800">
                            Test
                          </button>
                          <button onClick={() => discoverModels(p.id, a.id)} className="rounded-lg px-2.5 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-100 dark:hover:bg-gray-800" title="Fetch the model list this account can see and import it">
                            Discover models
                          </button>
                          {a.circuitOpen && (
                            <button onClick={() => patchAccount(a.id, { resetCircuit: true })} className="rounded-lg px-2.5 py-1.5 text-xs text-amber-600 transition-colors hover:bg-amber-50 dark:hover:bg-amber-900/20">
                              Reset circuit
                            </button>
                          )}
                          <button onClick={() => removeAccount(a.id)} className="rounded-lg px-2.5 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800">
                            Remove
                          </button>
                          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-500">
                            <input
                              type="checkbox"
                              checked={a.enabled}
                              disabled={!a.connected}
                              onChange={(e) => patchAccount(a.id, { enabled: e.target.checked })}
                              className="h-4 w-4 accent-[#6d5ae0] disabled:opacity-30"
                            />
                            Enabled
                          </label>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <label className="whitespace-nowrap text-xs text-gray-400">Priority</label>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={a.priority}
                          onChange={(e) => patchAccount(a.id, { priority: Number(e.target.value) })}
                          className="flex-1 accent-[#6d5ae0]"
                        />
                        <span className="w-8 text-right text-xs text-gray-400">{a.priority}</span>
                      </div>
                      {testResult[a.id] && (
                        <p className={`mt-1 text-xs ${testResult[a.id].startsWith("OK") || testResult[a.id].startsWith("Imported") ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                          {testResult[a.id]}
                        </p>
                      )}
                      {a.lastError && !testResult[a.id] && (
                        <p className="mt-1 truncate text-xs text-red-500 dark:text-red-400" title={a.lastError}>
                          Last error: {a.lastError}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {p.models.map((m) => (
                    <button
                      key={m.id}
                      onClick={async () => {
                        await fetch(`/api/providers/${p.id}/models`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ modelId: m.modelId, enabled: !m.enabled }),
                        });
                        await load();
                      }}
                      className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                        m.enabled
                          ? "border-accent bg-accent/10 text-accent"
                          : "border-gray-200 text-gray-400 hover:border-gray-300 dark:border-gray-700"
                      }`}
                      title={`${m.modelId} · $${m.costPer1kIn}/1k in, $${m.costPer1kOut}/1k out · strengths: ${m.strengths.join(", ")}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold">Add a custom OpenAI-compatible provider</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Any service exposing an OpenAI-compatible <code className="rounded bg-gray-200 px-1 dark:bg-gray-800">/chat/completions</code> endpoint
            (Groq, OpenRouter, GitHub Models, Ollama, vLLM, OpenRouter-based aggregators…) can be added. Model discovery
            uses the standard <code className="rounded bg-gray-200 px-1 dark:bg-gray-800">/models</code> endpoint when available.
          </p>
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Provider name (e.g. Groq)"
                value={customForm.name}
                onChange={(e) => setCustomForm({ ...customForm, name: e.target.value })}
                className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
              />
              <input
                type="text"
                placeholder="Base URL (e.g. https://api.groq.com/openai/v1)"
                value={customForm.baseUrl}
                onChange={(e) => setCustomForm({ ...customForm, baseUrl: e.target.value })}
                className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
              />
              <input
                type="text"
                placeholder="Notes (optional)"
                value={customForm.notes}
                onChange={(e) => setCustomForm({ ...customForm, notes: e.target.value })}
                className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
              />
            </div>
            <button
              onClick={addCustomProvider}
              disabled={!customForm.name.trim() || !customForm.baseUrl.trim()}
              className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
            >
              Create provider
            </button>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold">Free-tier provider catalog</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Verified against each provider&apos;s official documentation. Free-tier terms change frequently — the notes
            below are indicative, never guaranteed; always confirm current limits on the provider&apos;s own docs page.
            Quotas quoted by third-party tracker repositories are not treated as guaranteed here.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {catalog.map((c) => (
              <div key={c.slug} className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">{c.name}</h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      c.kind === "free"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                    }`}
                  >
                    {c.kind === "free" ? "Recurring free tier" : "Trial credits only"}
                  </span>
                </div>
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{c.notes}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a href={c.keysUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-600 underline dark:text-indigo-400">
                    Get API key
                  </a>
                  <a href={c.docsUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-600 underline dark:text-indigo-400">
                    Official docs
                  </a>
                  <button
                    onClick={() => { setShowAdd(c.slug); setForm({ name: c.name, apiKey: "", baseUrl: "" }); }}
                    className="ml-auto rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                  >
                    Use in a form below ↓
                  </button>
                </div>
                {showAdd === c.slug && (
                  <div className="mt-3 flex gap-2">
                    <input
                      type="password"
                      placeholder="API key for this provider"
                      value={form.apiKey}
                      onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                      className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                    />
                    <button
                      onClick={() => addCatalogAccount(c)}
                      disabled={saving === c.slug || !form.apiKey.trim()}
                      className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
                    >
                      {saving === c.slug ? "Saving…" : "Connect"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold">Routing preferences</h2>
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            <label className="block text-sm font-medium">
              Maximum Accuracy ensemble size: <span className="text-accent">{maxParticipants}</span> model(s)
            </label>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Upper bound on how many models participate in a Max Accuracy run (cost control). All connected, available
              and enabled models participate up to this limit; anything beyond it is listed as skipped in the answer
              analysis.
            </p>
            <input
              type="range"
              min={1}
              max={20}
              value={maxParticipants}
              onChange={(e) => setMaxParticipantsState(Number(e.target.value))}
              onMouseUp={async (e) => {
                await fetch("/api/settings", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "setMaxParticipants", value: Number((e.target as HTMLInputElement).value) }),
                });
                done("Ensemble size saved ✓");
              }}
              onTouchEnd={async (e) => {
                await fetch("/api/settings", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "setMaxParticipants", value: Number((e.target as HTMLInputElement).value) }),
                });
                done("Ensemble size saved ✓");
              }}
              className="mt-3 w-full accent-[#6d5ae0]"
            />
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold">Model catalog refresh</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            AI Hub automatically refreshes each connected account&apos;s model list at least every 12 hours and whenever
            you ask it to. New models appear with default $0 cost until you configure pricing.
          </p>
          <button
            onClick={async () => {
              setFlash("Refreshing model catalogs…");
              const res = await fetch("/api/providers/discover-all", { method: "POST" });
              const j = await res.json();
              setFlash(`Imported ${j.modelsImported} new model(s) from ${j.accountsChecked} account(s)${j.errors?.length ? ` — ${j.errors.length} error(s)` : ""}`);
              setTimeout(() => setFlash(null), 2500);
              await load();
            }}
            className="mt-3 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            Refresh models on all accounts
          </button>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold">Web verification (fact-checking)</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Max Accuracy mode verifies factual claims with live web search. Configure a search API key — sources are
            retrieved from the provider you choose and cited in answers. Nothing is verified unless a key is configured,
            and AI Hub will always say so explicitly.
          </p>
          <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
            {searchCfg?.connected ? (
              <div className="flex items-center justify-between">
                <p className="text-sm">
                  Connected: <span className="font-medium">{searchCfg.provider}</span>
                </p>
                <button
                  onClick={async () => {
                    await fetch("/api/settings", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "clearSearch" }),
                    });
                    await load();
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800"
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  placeholder="Tavily or Brave Search API key"
                  value={searchKey}
                  onChange={(e) => setSearchKey(e.target.value)}
                  className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                />
                <button
                  onClick={() => {
                    if (searchKey.trim()) {
                      saveSearchKey("tavily", searchKey.trim());
                      setSearchKey("");
                    }
                  }}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
                >
                  Save key
                </button>
                <span className="self-center text-[11px] text-gray-400">
                  Get a key at <a href="https://tavily.com" target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline dark:text-indigo-400">tavily.com</a> (free tier) or{" "}
                  <a href="https://brave.com/search/api/" target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline dark:text-indigo-400">Brave Search API</a>
                </span>
              </div>
            )}
          </div>
        </section>

        {flash && <div className="fixed bottom-4 right-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white shadow-lg">{flash}</div>}
      </main>
    </div>
  );
}
