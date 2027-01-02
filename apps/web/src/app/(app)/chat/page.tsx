"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { ArrowUpRight, Loader2, Send } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { fetchApiText } from "@/lib/api";
import { useAiAccess } from "@/lib/use-ai-access";
import { AiGate } from "@/components/ai-gate";
import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

type Message = { role: "user" | "assistant"; content: string; fromSample?: boolean };

export default function ChatPage() {
  const { workspaceId } = useAuth();
  const { access, noteRefusal } = useAiAccess();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  async function send(question: string) {
    const text = question.trim();
    if (!text || !workspaceId || isLoading) return;

    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    setIsLoading(true);

    try {
      const response = await fetchApiText("/ai/ask", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          question: text,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const isSample = response.headers.get("X-Ask-From-Sample") === "true";
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: response.text, fromSample: isSample },
      ]);
    } catch (err) {
      noteRefusal(err);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: err instanceof Error ? err.message : "Sorry, I could not reach the server.",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  // Parse citations into clickable chips that open the task on the board
  function renderContent(content: string) {
    const parts = content.split(/(\[task:[a-fA-F0-9]{24}\])/g);
    return parts.map((part, i) => {
      if (part.startsWith("[task:") && part.endsWith("]")) {
        const taskId = part.slice(6, -1);
        return (
          <Link
            key={i}
            href={`/board?taskId=${taskId}`}
            className="mx-0.5 inline-block align-middle"
          >
            <Badge variant="outline" className="cursor-pointer hover:bg-background">
              Task <ArrowUpRight />
            </Badge>
          </Link>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  if (workspaceId && access !== "ready") {
    return (
      <PageShell title="Insight (RAG)" description="Ask about your tasks.">
        <AiGate />
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Insight (RAG)"
      description="Ask about your tasks. Answers link to the tasks they use."

      className="h-full min-h-[24rem]"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-card">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="max-w-md text-sm text-muted-foreground">
                Ask about a task or topic, for example &quot;Is the pricing table finished?&quot;
                Insight reads the closest matching tasks, not all of them. For everything overdue or
                due this week, use the Dashboard.
              </p>
            </div>
          )}

          {messages.map((msg, i) => (
            <div
              key={i}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-popover text-foreground"
                }`}
              >
                <div>{renderContent(msg.content)}</div>
                {msg.fromSample && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Sample answer (quota reached)
                  </p>
                )}
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 rounded-2xl bg-popover px-3.5 py-2 text-[13px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Thinking...
              </div>
            </div>
          )}
          <div ref={scrollRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="flex gap-2 border-t p-3"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your tasks"
            aria-label="Ask about your tasks"
            className="flex-1"
            disabled={isLoading}
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!input.trim() || isLoading}>
            <Send className="size-4" />
          </Button>
        </form>
      </div>
    </PageShell>
  );
}
