"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

interface StatsData {
  total: {
    tokensIn: number;
    tokensOut: number;
    cost: number;
    requests: number;
    failures: number;
  };
  providers: Array<{
    name: string;
    slug: string;
    enabled: boolean;
    connected: boolean;
    tokensIn: number;
    tokensOut: number;
    cost: number;
    requests: number;
    failures: number;
    circuitOpen: boolean;
    cooldownUntil: string | null;
  }>;
}

function formatNumber(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

export default function StatsPage() {
  const [data, setData] = useState<StatsData | null>(null);

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => {});
  }, []);

  const cards = data
    ? [
        { label: "Requests", value: formatNumber(data.total.requests) },
        { label: "Tokens in", value: formatNumber(data.total.tokensIn) },
        { label: "Tokens out", value: formatNumber(data.total.tokensOut) },
        { label: "Estimated cost", value: `$${data.total.cost.toFixed(4)}` },
      ]
    : [];

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <Link href="/" className="text-sm font-medium text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
          ← Back to chat
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold">Usage &amp; Statistics</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Token consumption and estimated spend per provider, tracked from actual API usage.
        </p>

        {!data ? (
          <p className="mt-8 text-sm text-gray-400">Loading…</p>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {cards.map((c) => (
                <div
                  key={c.label}
                  className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
                >
                  <p className="text-xs text-gray-400">{c.label}</p>
                  <p className="mt-1 text-xl font-semibold">{c.value}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-400 dark:bg-gray-900">
                  <tr>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Requests</th>
                    <th className="px-4 py-3 text-right">Tokens</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3 text-right">Failures</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-800 dark:bg-gray-950">
                  {data.providers.map((p) => (
                    <tr key={p.slug}>
                      <td className="px-4 py-3 font-medium">{p.name}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            p.circuitOpen
                              ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                              : p.connected && p.enabled
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                          }`}
                        >
                          {p.circuitOpen ? "Cooling down" : p.connected && p.enabled ? "Available" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">{formatNumber(p.requests)}</td>
                      <td className="px-4 py-3 text-right">{formatNumber(p.tokensIn + p.tokensOut)}</td>
                      <td className="px-4 py-3 text-right">${p.cost.toFixed(4)}</td>
                      <td className={`px-4 py-3 text-right ${p.failures > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>
                        {p.failures}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Costs are estimates based on public per-token pricing for each model. Providers
              marked “Cooling down” hit repeated errors and are paused for 60 seconds before being
              retried automatically.
            </div>
          </>
        )}
      </main>
    </div>
  );
}
