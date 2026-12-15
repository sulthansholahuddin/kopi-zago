import { createFileRoute } from "@tanstack/react-router";

type Notification = {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
};

export const Route = createFileRoute("/api/midtrans-notification")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isValidSignature, fetchTransactionStatus } = await import("@/lib/midtrans.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        let n: Notification;
        try {
          n = (await request.json()) as Notification;
        } catch {
          return new Response("bad json", { status: 400 });
        }
        if (!n?.order_id || !n.status_code || !n.gross_amount || !n.signature_key) {
          return new Response("bad payload", { status: 400 });
        }

        // 1) Tanda tangan harus cocok, kalau tidak: bukan dari Midtrans.
        if (!(await isValidSignature(n))) return new Response("invalid signature", { status: 403 });

        try {
          // 2) Jangan percaya body. Tanya status resmi ke Midtrans.
          const s = await fetchTransactionStatus(n.order_id);
          if (!s) return new Response("ignored", { status: 200 }); // mis. tombol "Test" di dashboard

          const { error } = await supabaseAdmin.rpc("apply_midtrans_status", {
            p_order_number: s.order_id,
            p_transaction_status: s.transaction_status,
            p_fraud_status: s.fraud_status ?? "accept",
            p_payment_type: s.payment_type ?? "",
            p_transaction_id: s.transaction_id ?? "",
            p_gross_amount: Number(s.gross_amount),
          });
          if (error) {
            console.error("[midtrans] rpc error", error.message);
            // nominal/order tidak cocok = salah permanen, jangan di-retry
            const permanent = /Nominal|Order tidak ditemukan/.test(error.message);
            return new Response(error.message, { status: permanent ? 400 : 500 });
          }
          return new Response("ok", { status: 200 });
        } catch (e) {
          console.error("[midtrans] notification error", e);
          return new Response("error", { status: 500 }); // Midtrans akan retry
        }
      },
    },
  },
});
