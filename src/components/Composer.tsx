"use client";

import { useEffect, useRef } from "react";

export interface ModelOption {
  key: string;
  providerName: string;
  label: string;
  modelId: string;
}

export default function Composer({
  value,
  onChange,
  onSend,
  disabled,
  streaming,
  onStop,
  models,
  mode,
  onModeChange,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  disabled: boolean;
  streaming: boolean;
  onStop: () => void;
  models: ModelOption[];
  mode: string;
  onModeChange: (mode: string) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!disabled) onSend();
    }
  }

  return (
    <div className="border-t border-gray-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-950/80">
      <div className="mx-auto max-w-3xl">
        <div className="mb-2 flex items-center gap-2">
          <select
            value={mode}
            onChange={(e) => onModeChange(e.target.value)}
            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-600 outline-none transition-colors focus:border-accent dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="auto">✨ Auto — pick best model</option>
            {models.map((m) => (
              <option key={m.key} value={m.key}>
                {m.providerName} · {m.label}
              </option>
            ))}
          </select>
          {mode === "auto" && (
            <span className="hidden text-[11px] text-gray-400 sm:inline">
              Routing handles fallback automatically
            </span>
          )}
        </div>

        <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white p-2 shadow-sm focus-within:border-accent dark:border-gray-700 dark:bg-gray-900">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Send a message… (Shift+Enter for newline)"
            rows={1}
            className="max-h-[200px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-gray-400"
          />
          {streaming ? (
            <button
              onClick={onStop}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-800 text-white transition-colors hover:bg-gray-700 dark:bg-gray-200 dark:text-gray-900"
              aria-label="Stop generating"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              onClick={onSend}
              disabled={disabled}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send message"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m22 2-7 20-4-9-9-4Z" />
                <path d="M22 2 11 13" />
              </svg>
            </button>
          )}
        </div>
        <p className="mt-1.5 text-center text-[11px] text-gray-400">
          AI Hub routes your request to the best available provider. Responses can make mistakes.
        </p>
      </div>
    </div>
  );
}
