
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  MessageSquare,
  X,
  Send,
  Loader2,
  Headset,
} from "lucide-react";

import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";

type SupportMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_role: "customer" | "admin";
  body: string;
  created_at: string;
};

const db = supabase as any;

export function ChatBubble() {
  const { session, displayName } = useAuth();

  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !session?.user.id) return;

    let alive = true;

    setLoading(true);
    setError("");

    async function loadChat() {
      const { data: conversation, error: conversationError } =
        await db
          .from("support_conversations")
          .select("id")
          .eq("user_id", session!.user.id)
          .maybeSingle();

      if (conversationError) throw conversationError;

      if (!alive) return;

      if (!conversation) {
        setConversationId(null);
        setMessages([]);
        return;
      }

      setConversationId(conversation.id);

      const { data, error: messagesError } = await db
        .from("support_messages")
        .select(
          "id, conversation_id, sender_id, sender_role, body, created_at",
        )
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: true });

      if (messagesError) throw messagesError;

      if (alive) {
        setMessages((data ?? []) as SupportMessage[]);
      }
    }

    loadChat()
      .catch((e: unknown) => {
        if (alive) {
          setError(
            e instanceof Error
              ? e.message
              : "Gagal memuat percakapan.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [open, session?.user.id]);

  useEffect(() => {
    if (!open || !conversationId) return;

    const channel = supabase
      .channel(`customer-support-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "support_messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const incoming = payload.new as SupportMessage;

          setMessages((current) =>
            current.some((message) => message.id === incoming.id)
              ? current
              : [...current, incoming],
          );
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [open, conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages, open]);

  async function sendMessage(event: FormEvent) {
    event.preventDefault();

    const body = draft.trim();

    if (!body || !session?.user.id || sending) return;

    setSending(true);
    setError("");

    try {
      let activeConversationId = conversationId;

      if (!activeConversationId) {
        const { data: created, error: createError } = await db
          .from("support_conversations")
          .insert({
            user_id: session.user.id,
            subject: "Bantuan Customer",
          })
          .select("id")
          .single();

        if (createError) throw createError;

        activeConversationId = created.id as string;

        setConversationId(activeConversationId);
      }

      const { data, error: insertError } = await db
        .from("support_messages")
        .insert({
          conversation_id: activeConversationId,
          sender_id: session.user.id,
          sender_role: "customer",
          body,
        })
        .select(
          "id, conversation_id, sender_id, sender_role, body, created_at",
        )
        .single();

      if (insertError) throw insertError;

      setMessages((current) =>
        current.some((message) => message.id === data.id)
          ? current
          : [...current, data as SupportMessage],
      );

      setDraft("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Pesan gagal dikirim. Coba lagi.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {open && (
        <section
          className="fixed bottom-24 right-5 z-[100] flex h-[min(520px,70vh)] w-[min(360px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
          aria-label="Chat Support Kopi Jago"
        >
          <header className="flex items-center justify-between bg-primary px-4 py-3 text-primary-foreground">
            <div className="flex items-center gap-2">
              <Headset className="h-5 w-5" />

              <div>
                <h3 className="font-bold">Chat Support</h3>
                <p className="text-xs opacity-80">
                  Tim bantuan Kopi Jago
                </p>
              </div>
            </div>

            <button
              onClick={() => setOpen(false)}
              aria-label="Tutup chat"
            >
              <X className="h-5 w-5" />
            </button>
          </header>

          {!session ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <MessageSquare className="h-10 w-10 text-primary" />

              <p className="text-sm text-muted-foreground">
                Silakan login terlebih dahulu agar percakapan tersimpan
                dan dapat dilanjutkan kapan saja.
              </p>

              <Link
                to="/login"
                className="rounded-full bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground"
              >
                Login untuk chat
              </Link>
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto bg-muted/30 p-4">
                <div className="rounded-xl bg-card p-3 text-sm shadow-sm">
                  <b>Jago Support</b>

                  <p className="mt-1 text-muted-foreground">
                    Halo {displayName || "Jagoan"}! Ada yang bisa kami bantu?
                  </p>
                </div>

                {loading && (
                  <div className="flex justify-center py-4">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                )}

                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex ${
                      message.sender_role === "customer"
                        ? "justify-end"
                        : "justify-start"
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                        message.sender_role === "customer"
                          ? "bg-primary text-primary-foreground"
                          : "bg-card shadow-sm"
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">
                        {message.body}
                      </p>

                      <p
                        className={`mt-1 text-[10px] ${
                          message.sender_role === "customer"
                            ? "text-primary-foreground/70"
                            : "text-muted-foreground"
                        }`}
                      >
                        {new Date(message.created_at).toLocaleString(
                          "id-ID",
                          {
                            dateStyle: "short",
                            timeStyle: "short",
                          },
                        )}
                      </p>
                    </div>
                  </div>
                ))}

                <div ref={bottomRef} />
              </div>

              {error && (
                <p className="px-3 py-2 text-xs text-destructive">
                  {error}
                </p>
              )}

              <form
                onSubmit={sendMessage}
                className="flex gap-2 border-t bg-card p-3"
              >
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={4000}
                  placeholder="Tulis pesan..."
                  className="min-w-0 flex-1 rounded-full border bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
                  aria-label="Tulis pesan"
                />

                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  aria-label="Kirim pesan"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            </>
          )}
        </section>
      )}

      <button
        onClick={() => setOpen((value) => !value)}
        aria-label="Chat Support"
        className="fixed bottom-6 right-5 z-[100] flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl transition-transform hover:scale-105"
      >
        {open ? (
          <X className="h-6 w-6" />
        ) : (
          <MessageSquare className="h-6 w-6" />
        )}
      </button>
    </>
  );
}
