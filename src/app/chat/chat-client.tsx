"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Msg {
  id: number;
  direction: "in" | "out";
  text: string;
  createdAt: string;
  pending?: boolean;
}

const SUGGESTIONS = [
  "2 chicken adobo, 1 kilo rice and a dozen eggs",
  "1 lechon manok and 2 java rice",
  "menu",
  "cart",
  "checkout",
  "status",
];

/** Renders *bold* and turns URLs into links. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+|\*[^*\n]+\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (/^https?:\/\//.test(p)) {
          return (
            <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2">
              {p}
            </a>
          );
        }
        if (/^\*[^*\n]+\*$/.test(p)) return <strong key={i}>{p.slice(1, -1)}</strong>;
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

export function ChatClient() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastId = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/chat?after=${lastId.current}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages: Msg[] };
      if (data.messages.length) {
        lastId.current = data.messages[data.messages.length - 1].id;
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev.filter((m) => !m.pending), ...data.messages.filter((m) => !seen.has(m.id))];
        });
      }
    } catch {
      /* offline for a moment; the next poll retries */
    }
  }, []);

  useEffect(() => {
    void poll();
    const t = setInterval(poll, 2500);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  async function send(body: string) {
    const msg = body.trim();
    if (!msg || sending) return;
    setText("");
    setError(null);
    setSending(true);
    setMessages((prev) => [...prev, { id: -Date.now(), direction: "in", text: msg, createdAt: new Date().toISOString(), pending: true }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: msg }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Couldn't send.");
      await poll();
    } catch (e) {
      setError((e as Error).message || "Couldn't send. Check your connection.");
      setMessages((prev) => prev.filter((m) => !m.pending));
      setText(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col bg-white shadow-sm sm:my-4 sm:h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border sm:border-slate-200">
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <div className="grid size-10 place-items-center rounded-full bg-brand text-lg font-bold text-white">P</div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Pabili</div>
          <div className="text-xs text-slate-500">Food, groceries and more in Taguig</div>
        </div>
        <a href="/" className="text-sm text-brand hover:underline">
          About
        </a>
      </header>

      <main className="flex-1 space-y-2 overflow-y-auto px-3 py-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="mx-auto mt-8 max-w-xs text-center text-sm text-slate-500">
            <p className="mb-1 font-medium text-slate-700">Text what you need.</p>
            <p>Order from several shops in one message. Say hi, or tap an example below.</p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.direction === "in" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[15px] leading-snug ${
                m.direction === "in" ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-slate-100 text-slate-900"
              } ${m.pending ? "opacity-70" : ""}`}
            >
              <RichText text={m.text} />
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md bg-slate-100 px-4 py-2.5 text-slate-500" aria-label="Typing">
              <span className="inline-flex gap-1">
                <span className="size-1.5 animate-bounce rounded-full bg-slate-400" />
                <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:120ms]" />
                <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:240ms]" />
              </span>
            </div>
          </div>
        )}
        <div ref={bottom} />
      </main>

      <div className="flex gap-2 overflow-x-auto border-t border-slate-100 px-3 pt-2 pb-1">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => send(s)}
            disabled={sending}
            className="shrink-0 rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-700 hover:border-brand hover:text-brand disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        className="flex items-end gap-2 px-3 pt-1 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <label htmlFor="msg" className="sr-only">
          Message
        </label>
        <textarea
          id="msg"
          rows={1}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(text);
            }
          }}
          placeholder="e.g. 2 adobo at isang kilo bigas"
          className="max-h-32 min-h-10 flex-1 resize-none rounded-2xl border border-slate-300 px-3.5 py-2 text-[15px] outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="h-10 rounded-full bg-brand px-4 font-medium text-white hover:bg-brand-dark disabled:opacity-50"
        >
          Send
        </button>
      </form>
      {error && <p className="px-4 pb-3 text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}
