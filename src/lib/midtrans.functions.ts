
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// 1. SNAP PAYMENT 

const SNAP_EXPIRY_MINUTES = 15;

export const createMidtransPayment = createServerFn({
  method: "POST",
})
  .middleware([requireSupabaseAuth])
  .validator(z.object({
    orderId: z.number().int().positive(),
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId, claims } = context;

    const {
      createSnapTransaction,
      midtransConfig,
    } = await import("@/lib/midtrans.server");

    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );

    const cfg = midtransConfig();

    const { data: order, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", data.orderId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!order) throw new Error("Order tidak ditemukan");

    if (order.payment_method !== "midtrans") {
      throw new Error("Order ini bukan pembayaran Midtrans");
    }

    if (
      order.payment_status !== "pending" ||
      order.status === "cancelled"
    ) {
      throw new Error("Order sudah tidak bisa dibayar");
    }

    const base = {
      clientKey: cfg.clientKey,
      isProduction: cfg.isProduction,
    };

    const ageMs =
      Date.now() - new Date(order.created_at).getTime();

    if (
      order.snap_token &&
      ageMs < (SNAP_EXPIRY_MINUTES - 1) * 60_000
    ) {
      return {
        ...base,
        token: order.snap_token,
        redirectUrl: order.snap_redirect_url,
      };
    }

    if (order.snap_token) {
      throw new Error(
        "Waktu pembayaran Snap habis. Buat pesanan baru."
      );
    }

    const { data: items, error: itemsErr } = await supabase
      .from("order_items")
      .select("id,name,size,qty,price")
      .eq("order_id", order.id);

    if (itemsErr) throw new Error(itemsErr.message);

    const item_details = (items ?? []).map((i) => ({
      id: String(i.id),
      price: Math.round(Number(i.price)),
      quantity: Number(i.qty),
      name: `${i.name} (${i.size})`.slice(0, 50),
    }));

    const gross = item_details.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    if (gross !== Math.round(Number(order.total_amount))) {
      throw new Error("Total order tidak konsisten");
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("name,phone")
      .eq("id", userId)
      .maybeSingle();

    const snap = await createSnapTransaction({
      transaction_details: {
        order_id: order.order_number,
        gross_amount: gross,
      },
      item_details,
      customer_details: {
        first_name: profile?.name ?? undefined,
        email: (claims as { email?: string }).email,
        phone: profile?.phone ?? undefined,
      },
      expiry: {
        unit: "minutes",
        duration: SNAP_EXPIRY_MINUTES,
      },
    });

    const { error: upErr } = await supabaseAdmin
      .from("orders")
      .update({
        snap_token: snap.token,
        snap_redirect_url: snap.redirectUrl,
      })
      .eq("id", order.id);

    if (upErr) throw new Error(upErr.message);

    return {
      ...base,
      token: snap.token,
      redirectUrl: snap.redirectUrl,
    };
  });

// ============================================
// 2. MIDTRANS QRIS CORE API
// ============================================

export const createMidtransQrisPayment = createServerFn({
  method: "POST",
})
  .middleware([requireSupabaseAuth])
  .validator(z.object({
    orderId: z.number().int().positive(),
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId, claims } = context;

    const {
      createMidtransQrisTransaction,
    } = await import("@/lib/midtrans.server");

    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );

    // ----------------------------------------
    // A. Ambil order milik user yang login
    // ----------------------------------------

    const { data: order, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", data.orderId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!order) throw new Error("Order tidak ditemukan");

    if (order.payment_method !== "midtrans") {
      throw new Error(
        "Order ini bukan pembayaran Midtrans"
      );
    }

    if (
      order.payment_status !== "pending" ||
      order.status === "cancelled"
    ) {
      throw new Error(
        "Order sudah tidak bisa dibayar"
      );
    }

    // ----------------------------------------
    // B. Periksa QRIS yang sudah pernah dibuat
    // ----------------------------------------

    if (
      order.midtrans_transaction_id &&
      order.midtrans_qr_url
    ) {
      const expiresAt = order.midtrans_expires_at
        ? new Date(order.midtrans_expires_at).getTime()
        : null;

      if (expiresAt !== null && expiresAt <= Date.now()) {
        throw new Error(
          "QRIS sudah kedaluwarsa. Silakan buat pesanan baru."
        );
      }

      // Jangan membuat transaksi kedua dengan order_number
      // yang sama jika QRIS sebelumnya sudah tersedia.
      return {
        transactionId: order.midtrans_transaction_id,
        orderId: order.order_number,
        qrUrl: order.midtrans_qr_url,
        expiresAt: order.midtrans_expires_at ?? null,
        paymentStatus: order.payment_status,
      };
    }

    // ----------------------------------------
    // C. Ambil item pesanan
    // ----------------------------------------

    const { data: items, error: itemsErr } = await supabase
      .from("order_items")
      .select("id,name,size,qty,price")
      .eq("order_id", order.id);

    if (itemsErr) throw new Error(itemsErr.message);

    if (!items || items.length === 0) {
      throw new Error("Item pesanan tidak ditemukan");
    }

    const item_details = items.map((item) => ({
      id: String(item.id),
      price: Math.round(Number(item.price)),
      quantity: Number(item.qty),
      name: `${item.name} (${item.size})`.slice(0, 50),
    }));

    const gross = item_details.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    if (
      gross !== Math.round(Number(order.total_amount))
    ) {
      throw new Error(
        "Total order tidak konsisten dengan item pesanan"
      );
    }

    // ----------------------------------------
    // D. Ambil profil pelanggan
    // ----------------------------------------

    const { data: profile } = await supabase
      .from("profiles")
      .select("name,phone")
      .eq("id", userId)
      .maybeSingle();

    const email = (
      claims as { email?: string }
    ).email;

    // ----------------------------------------
    // E. Buat transaksi QRIS di Midtrans
    // ----------------------------------------

    const qris = await createMidtransQrisTransaction({
      transaction_details: {
        order_id: order.order_number,
        gross_amount: gross,
      },

      item_details,

      customer_details: {
        first_name: profile?.name ?? undefined,
        email: email ?? undefined,
        phone: profile?.phone ?? undefined,
      },
    });

    if (!qris.transactionId || !qris.qrUrl) {
      throw new Error(
        "Midtrans tidak mengembalikan data QRIS yang lengkap"
      );
    }

    // ----------------------------------------
    // F. Simpan transaksi QRIS ke Supabase
    // ----------------------------------------

    const { data: updatedOrder, error: updateError } =
      await supabaseAdmin
        .from("orders")
        .update({
          midtrans_transaction_id: qris.transactionId,
          midtrans_qr_url: qris.qrUrl,
          midtrans_expires_at: qris.expiresAt,
        })
        .eq("id", order.id)
        .eq("payment_status", "pending")
        .eq("status", "pending")
        .select("id")
        .maybeSingle();

    if (updateError) {
      throw new Error(
        "Gagal menyimpan transaksi QRIS: " +
        updateError.message
      );
    }

    if (!updatedOrder) {
      throw new Error(
        "Status order berubah. QRIS tidak dapat disimpan."
      );
    }

    // ----------------------------------------
    // G. Kembalikan data QRIS ke checkout
    // ----------------------------------------

    return {
      transactionId: qris.transactionId,
      orderId: order.order_number,
      qrUrl: qris.qrUrl,
      expiresAt: qris.expiresAt,
      paymentStatus: "pending",
    };
  });
