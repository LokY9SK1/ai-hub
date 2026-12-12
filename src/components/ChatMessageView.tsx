"use client";

import { HTMLAttributes, useState } from "react";
import ReactMarkdown, { ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

export interface MessageData {
  id: string;
  role: string;
  content: string;
  provider?: string | null;
  model?: string | null;
  routedReason?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  cost?: number;
  latencyMs?: number;
}

export default function ChatMessageView({ message }: { message: MessageData }) {
  const [showReason, setShowReason] = useState(false);
  const isUser = message.role === "user";

  return (
    <div className={`flex w-full ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] md:max-w-[75%] ${isUser ? "order-1" : ""}`}>
        <div
          className={
            isUser
              ? "rounded-2xl rounded-br-md bg-accent px-4 py-3 text-white"
              : "rounded-2xl rounded-bl-md border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900"
          }
        >
          {isUser ? (
            <p className="whitespace-pre-wrap text-[15px] leading-7">{message.content}</p>
          ) : (
            <div className="markdown-body">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code({ className, children, ...props }: HTMLAttributes<HTMLElement> & ExtraProps) {
                    const match = /language-(\w+)/.exec(className || "");
                    const text = String(children).replace(/\n$/, "");
                    if (match) {
                      return (
                        <SyntaxHighlighter
                          style={oneDark}
                          language={match[1]}
                          PreTag="div"
                          customStyle={{ margin: 0, background: "transparent" }}
                        >
                          {text}
                        </SyntaxHighlighter>
                      );
                    }
                    return (
                      <code className={className} {...props}>
                        {children}
                      </code>
                    );
                  },
                }}
              >
                {message.content || "…"}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {!isUser && (message.provider || message.tokensOut || message.latencyMs) && (
          <div className="relative mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px] text-gray-400 dark:text-gray-500">
            {message.provider && message.model && (
              <button
                onClick={() => setShowReason((v) => !v)}
                className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-600 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                {message.provider} · {message.model}
              </button>
            )}
            {typeof message.tokensOut === "number" && message.tokensOut > 0 && (
              <span>{message.tokensOut} out / {message.tokensIn} in tokens</span>
            )}
            {typeof message.cost === "number" && message.cost > 0 && (
              <span>· ${message.cost.toFixed(5)}</span>
            )}
            {typeof message.latencyMs === "number" && message.latencyMs > 0 && (
              <span>· {(message.latencyMs / 1000).toFixed(1)}s</span>
            )}
            {showReason && message.routedReason && (
              <div className="absolute left-1 top-6 z-10 max-w-sm rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-600 shadow-lg dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
                {message.routedReason}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
