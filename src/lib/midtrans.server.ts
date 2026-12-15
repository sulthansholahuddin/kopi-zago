
// SERVER ONLY.
// Jangan import file ini secara statis dari komponen atau route client.
// Gunakan dynamic import di dalam server handler:
// await import("@/lib/midtrans.server")

// ============================================
// 1. KONFIGURASI MIDTRANS
// ============================================

export function midtransConfig() {
  const serverKey = process.env["MIDTRANS_SERVER_KEY"];
  const clientKey = process.env["MIDTRANS_CLIENT_KEY"];

  if (!serverKey || !clientKey) {
    throw new Error(
      "MIDTRANS_SERVER_KEY / MIDTRANS_CLIENT_KEY belum di-set"
    );
  }

  const isProduction =
    process.env["MIDTRANS_IS_PRODUCTION"] === "true";

  return {
    serverKey,
    clientKey,
    isProduction,

    snapApi: isProduction
      ? "https://app.midtrans.com/snap/v1/transactions"
      : "https://app.sandbox.midtrans.com/snap/v1/transactions",

    coreApi: isProduction
      ? "https://api.midtrans.com/v2"
      : "https://api.sandbox.midtrans.com/v2",
  };
}

// ============================================
// 2. BASIC AUTHENTICATION
// ============================================

function basicAuth(serverKey: string) {
  return "Basic " + btoa(serverKey + ":");
}

// ============================================
// 3. SIGNATURE VERIFICATION
// ============================================

export async function sha512Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-512",
    new TextEncoder().encode(input)
  );

  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Signature:
 * SHA512(order_id + status_code + gross_amount + ServerKey)
 */

export async function isValidSignature(n: {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
}) {
  const { serverKey } = midtransConfig();

  const expected = await sha512Hex(
    n.order_id +
    n.status_code +
    n.gross_amount +
    serverKey
  );

  if (expected.length !== n.signature_key.length) {
    return false;
  }

  let diff = 0;

  for (let i = 0; i < expected.length; i++) {
    diff |=
      expected.charCodeAt(i) ^
      n.signature_key.charCodeAt(i);
  }

  return diff === 0;
}

// ============================================
// 4. SNAP PAYMENT
// ============================================

export type SnapPayload = {
  transaction_details: {
    order_id: string;
    gross_amount: number;
  };

  item_details: {
    id: string;
    price: number;
    quantity: number;
    name: string;
  }[];

  customer_details?: {
    first_name?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
  };

  expiry?: {
    unit:
      | "minute"
      | "minutes"
      | "hour"
      | "hours"
      | "day"
      | "days";
    duration: number;
  };

  callbacks?: {
    finish?: string;
  };
};

export async function createSnapTransaction(
  payload: SnapPayload
) {
  const cfg = midtransConfig();

  const res = await fetch(cfg.snapApi, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: basicAuth(cfg.serverKey),
    },

    body: JSON.stringify(payload),
  });

  const json = (await res.json().catch(() => ({}))) as {
    token?: string;
    redirect_url?: string;
    error_messages?: string[];
  };

  if (!res.ok || !json.token) {
    throw new Error(
      "Midtrans: " +
      (
        json.error_messages?.join(", ") ??
        `HTTP ${res.status}`
      )
    );
  }

  return {
    token: json.token,
    redirectUrl: json.redirect_url ?? null,
  };
}

// ============================================
// 5. QRIS CORE API
// ============================================

export type QrisPayload = {
  transaction_details: {
    order_id: string;
    gross_amount: number;
  };

  item_details?: {
    id: string;
    price: number;
    quantity: number;
    name: string;
  }[];

  customer_details?: {
    first_name?: string;
    email?: string;
    phone?: string;
  };
};

type MidtransQrisResponse = {
  transaction_id?: string;
  order_id?: string;
  gross_amount?: string;
  transaction_status?: string;
  transaction_time?: string;
  expiry_time?: string;

  actions?: {
    name: string;
    url: string;
    method?: string;
  }[];

  error_messages?: string[];
  status_message?: string;
};

/**
 * Membuat transaksi QRIS dinamis melalui Midtrans Core API.
 * Fungsi ini hanya boleh dijalankan di server.
 */

export async function createMidtransQrisTransaction(
  payload: QrisPayload
) {
  const cfg = midtransConfig();

  const res = await fetch(`${cfg.coreApi}/charge`, {
    method: "POST",

    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: basicAuth(cfg.serverKey),
    },

    body: JSON.stringify({
      payment_type: "qris",

      ...payload,

      qris: {
        acquirer: "gopay",
      },
    }),
  });

  const json = (
    await res.json().catch(() => ({}))
  ) as MidtransQrisResponse;

  if (!res.ok || !json.transaction_id) {
    throw new Error(
      "Midtrans QRIS: " +
      (
        json.error_messages?.join(", ") ??
        json.status_message ??
        `HTTP ${res.status}`
      )
    );
  }

  // Cari URL QRIS dari response Midtrans.
  const qrAction = json.actions?.find(
    (action) => action.name === "generate-qr-code"
  );

  if (!qrAction?.url) {
    throw new Error(
      "URL QRIS tidak ditemukan dari Midtrans"
    );
  }

  // Validasi URL QRIS.
  let qrUrl: URL;

  try {
    qrUrl = new URL(qrAction.url);
  } catch {
    throw new Error("URL QRIS Midtrans tidak valid");
  }

  const allowedHosts = [
    "api.sandbox.midtrans.com",
    "api.midtrans.com",
  ];

  if (
    qrUrl.protocol !== "https:" ||
    !allowedHosts.includes(qrUrl.hostname)
  ) {
    throw new Error("URL QRIS Midtrans tidak valid");
  }

  return {
    transactionId: json.transaction_id,
    orderId: json.order_id,
    grossAmount: json.gross_amount,
    transactionStatus: json.transaction_status,
    qrUrl: qrUrl.toString(),
    expiresAt: json.expiry_time ?? null,
  };
}

// ============================================
// 6. MIDTRANS TRANSACTION STATUS
// ============================================

export type MidtransStatus = {
  order_id: string;
  status_code: string;
  gross_amount: string;
  transaction_status: string;
  fraud_status?: string;
  payment_type?: string;
  transaction_id?: string;
};

/**
 * Mengambil status transaksi langsung dari Midtrans.
 * Return null jika order tidak dikenal (404).
 */

export async function fetchTransactionStatus(
  orderId: string
): Promise<MidtransStatus | null> {
  const cfg = midtransConfig();

  const res = await fetch(
    `${cfg.coreApi}/${encodeURIComponent(orderId)}/status`,
    {
      headers: {
        Accept: "application/json",
        Authorization: basicAuth(cfg.serverKey),
      },
    }
  );

  const json = (
    await res.json().catch(() => null)
  ) as (
    MidtransStatus & {
      status_code?: string;
    }
  ) | null;

  if (!json) {
    throw new Error(
      `Midtrans status HTTP ${res.status}`
    );
  }

  if (json.status_code === "404") {
    return null;
  }

  return json;
}
