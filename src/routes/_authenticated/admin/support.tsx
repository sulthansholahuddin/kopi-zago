
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { createFileRoute } from "@tanstack/react-router";
import {
  Headset,
  Send,
  Loader2,
  MessageCircle,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute(
  "/_authenticated/admin/support",
)({
  head: () => ({
    meta: [{ title: "Chat Support — Admin Kopi Jago" }],
  }),
  component: AdminSupportPage,
});

type Conversation = {
  id: string;
  user_id: string;
  subject: string;
  status: string;
  created_at: string;
  updated_at: string;
};

type SupportMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_role: "customer" | "admin";
  body: string;
  created_at: string;
};

const db = supabase as any;

function AdminSupportPage() {
  const { session } = useAuth();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);

  async function loadConversations() {
    const { data, error: queryError } = await db
      .from("support_conversations")
      .select(
        "id, user_id, subject, status, created_at, updated_at",
      )
      .order("updated_at", {
        ascending: false,
      });

    if (queryError) throw queryError;

    setConversations((data ?? []) as Conversation[]);

    if (data?.length && !selectedId) {
      setSelectedId(data[0].id);
    }
  }

  useEffect(() => {
    let alive = true;

    setLoading(true);

    loadConversations()
      .catch((e: unknown) => {
        if (alive) {
          setError(
            e instanceof Error
              ? e.message
              : "Gagal memuat inbox.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    const channel = supabase
      .channel("admin-support-conversations")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "support_conversations",
        },
        () => {
          void loadConversations();
        },
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }

    let alive = true;

    async function loadMessages() {
      const { data, error: queryError } = await db
        .from("support_messages")
        .select(
          "id, conversation_id, sender_id, sender_role, body, created_at",
        )
        .eq("conversation_id", selectedId)
        .order("created_at", {
          ascending: true,
        });

      if (queryError) throw queryError;

      if (alive) {
        setMessages((data ?? []) as SupportMessage[]);
      }
    }

    loadMessages().catch((e: unknown) => {
      if (alive) {
        setError(
          e instanceof Error
            ? e.message
            : "Gagal memuat pesan.",
        );
      }
    });

    const channel = supabase
      .channel(`admin-support-messages-${selectedId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "support_messages",
          filter: `conversation_id=eq.${selectedId}`,
        },
        (payload) => {
          const incoming = payload.new as SupportMessage;

          setMessages((current) =>
            current.some((message) => message.id === incoming.id)
              ? current
              : [...current, incoming],
          );

          void loadConversations();
        },
      )
      .subscribe();

    return () => {
      alive = false;
      void supabase.removeChannel(channel);
    };
  }, [selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);

  async function sendReply(event: FormEvent) {
    event.preventDefault();

    const body = draft.trim();

    if (
      !body ||
      !selectedId ||
      !session?.user.id ||
      sending
    ) {
      return;
    }

    setSending(true);
    setError("");

    try {
      const { data, error: insertError } = await db
        .from("support_messages")
        .insert({
          conversation_id: selectedId,
          sender_id: session.user.id,
          sender_role: "admin",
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

      await loadConversations();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Balasan gagal dikirim.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <Headset className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold">Chat Support</h1>
        </div>

        <p className="mt-1 text-sm text-muted-foreground">
          Kelola percakapan dan balas pesan customer secara langsung.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid min-h-[620px] gap-4 lg:grid-cols-[320px_1fr]">
        <aside className="overflow-hidden rounded-xl border bg-card">
          <div className="border-b p-4 font-semibold">
            Daftar Percakapan ({conversations.length})
          </div>

          <div className="max-h-[560px] overflow-y-auto">
            {loading ? (
              <div className="p-6 text-center">
                <Loader2 className="mx-auto h-5 w-5 animate-spin" />
              </div>
            ) : conversations.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Belum ada pesan masuk.
              </p>
            ) : (
              conversations.map((conversation) => (
                <button
                  key={conversation.id}
                  onClick={() => setSelectedId(conversation.id)}
                  className={`w-full border-b p-4 text-left transition-colors hover:bg-muted/60 ${
                    selectedId === conversation.id
                      ? "bg-primary/10"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <MessageCircle className="h-4 w-4 text-primary" />

                    <span className="truncate text-sm font-semibold">
                      {conversation.subject || "Bantuan Customer"}
                    </span>
                  </div>

                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    Customer ID: {conversation.user_id}
                  </p>

                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {new Date(
                      conversation.updated_at,
                    ).toLocaleString("id-ID")}
                  </p>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="flex min-h-[620px] flex-col overflow-hidden rounded-xl border bg-card">
          <div className="border-b p-4">
            <p className="font-semibold">
              {selectedId
                ? "Percakapan Customer"
                : "Pilih percakapan"}
            </p>

            <p className="text-xs text-muted-foreground">
              {selectedId ??
                "Pilih customer di daftar sebelah kiri untuk mulai membalas."}
            </p>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4">
            {selectedId &&
              messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${
                    message.sender_role === "admin"
                      ? "justify-end"
                      : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${
                      message.sender_role === "admin"
                        ? "bg-primary text-primary-foreground"
                        : "bg-background shadow-sm"
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-bold opacity-70">
                      {message.sender_role === "admin"
                        ? "Admin"
                        : "Customer"}
                    </p>

                    <p className="whitespace-pre-wrap break-words">
                      {message.body}
                    </p>

                    <p className="mt-2 text-[10px] opacity-60">
                      {new Date(
                        message.created_at,
                      ).toLocaleString("id-ID")}
                    </p>
                  </div>
                </div>
              ))}

            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={sendReply}
            className="flex gap-2 border-t p-3"
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={4000}
              disabled={!selectedId || sending}
              placeholder="Tulis balasan untuk customer..."
              className="min-w-0 flex-1 rounded-full border bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
            />

            <button
              type="submit"
              disabled={!selectedId || !draft.trim() || sending}
              className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}

              <span>Kirim</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
