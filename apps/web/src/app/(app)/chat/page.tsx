"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Bot, User, Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Message = { role: "user" | "assistant"; content: string; fromSample?: boolean };

export default function ChatPage() {
  const { workspaceId } = useAuth();
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi! I am Insight. Ask me anything about your workspace." },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !workspaceId || isLoading) return;

    const userMsg = input.trim();
    setMessages((prev) => [...prev, { role: "user", content: userMsg }]);
    setInput("");
    setIsLoading(true);

    try {
      const response = await fetch(`/api/ai/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ workspaceId, question: userMsg }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || "Failed to get answer");
      }

      const answerText = await response.text();
      const isSample = response.headers.get("X-Ask-From-Sample") === "true";

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: answerText, fromSample: isSample },
      ]);
    } catch (err) {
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

  // Parse citations into clickable Links to the board
  function renderContent(content: string) {
    const parts = content.split(/(\[task:[a-fA-F0-9]{24}\])/g);
    return parts.map((part, i) => {
      if (part.startsWith("[task:") && part.endsWith("]")) {
        const taskId = part.slice(6, -1);
        return (
          <Link key={i} href={`/board?taskId=${taskId}`} className="inline-block mx-1">
            <Badge
              variant="secondary"
              className="cursor-pointer hover:bg-primary/20 transition-colors"
            >
              <Sparkles className="mr-1 h-3 w-3 text-primary" /> View Task
            </Badge>
          </Link>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  return (
    <div className="flex h-[calc(100vh-8rem)] flex-col max-w-3xl mx-auto w-full">
      <div className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Sparkles className="h-6 w-6 text-primary" /> Insight
        </h1>
        <p className="text-sm text-muted-foreground">
          Ask questions about your tasks and get cited answers.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto rounded-xl border bg-card p-4 space-y-6">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {msg.role === "assistant" && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
                <Bot className="h-5 w-5" />
              </div>
            )}
            <div
              className={`rounded-xl px-4 py-2 text-sm max-w-[80%] leading-relaxed ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              <div className="mb-1">{renderContent(msg.content)}</div>
              {msg.fromSample && (
                <div className="mt-2 text-[10px] uppercase text-muted-foreground font-semibold">
                  Sample Answer (API Quota Reached)
                </div>
              )}
            </div>
            {msg.role === "user" && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <User className="h-5 w-5" />
              </div>
            )}
          </div>
        ))}
        <div ref={scrollRef} />
      </div>

      <form onSubmit={handleSend} className="mt-4 flex gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. What tasks are due this week?"
          className="flex-1"
          disabled={isLoading}
        />
        <Button type="submit" disabled={!input.trim() || isLoading}>
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
    </div>
  );
}
