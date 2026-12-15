
import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, QrCode } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, errorMessage } from "@/lib/auth";
import { cartQuery } from "@/lib/queries";
import {
  BANKS,
  energyForOrder,
  formatRupiah,
  SIZE_LABELS,
  type BankCode,
} from "@/lib/jago";
import { FALLBACK_DRINK_IMAGE } from "@/lib/assets";
import {
  CustomerShell,
  EmptyState,
  LoadingBlock,
} from "@/components/jago/CustomerShell";
import { Receipt, type ReceiptOrder } from "@/components/jago/Receipt";
import { createMidtransQrisPayment } from "@/lib/midtrans.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — Kopi Jago" },
      {
        name: "description",
        content: "Pilih metode pembayaran dan selesaikan pesananmu.",
      },
      { property: "og:title", content: "Checkout — Kopi Jago" },
      {
        property: "og:description",
        content: "Pilih metode pembayaran dan selesaikan pesananmu.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Checkout,
});

type PlacedOrder = ReceiptOrder & { id: number };

type PaymentChoice = "qris" | "bank";

type QrisPayment = {
  transactionId: string;
  orderId: string;
  qrUrl: string;
  expiresAt: string | null;
  paymentStatus: string;
};

function Checkout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session } = useAuth();

  const cart = useQuery(cartQuery(session?.user.id));
  const items = cart.data ?? [];
  const subtotal = items.reduce((s, i) => s + i.subtotal, 0);

  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);

  // Metode pembayaran yang dipilih customer.
  const [paymentChoice, setPaymentChoice] =
    useState<PaymentChoice>("qris");

  // Bank yang dipilih customer.
  const [selectedBank, setSelectedBank] =
    useState<BankCode | null>(null);

  const [activePayment, setActivePayment] =
    useState<PaymentChoice | null>(null);

  const [qrisPayment, setQrisPayment] =
    useState<QrisPayment | null>(null);

  const qrisFn = useServerFn(createMidtransQrisPayment);

  async function refreshPlaced() {
    if (!placed) return;

    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", placed.id)
      .maybeSingle();

    if (!error && data) {
      setPlaced((current) =>
        current
          ? { ...current, ...data, items: current.items }
          : current,
      );
    }

    queryClient.invalidateQueries();
  }

  // Membuat pembayaran QRIS melalui Midtrans.
  async function openQris(orderId: number) {
    const result = await qrisFn({
      data: { orderId },
    });

    setQrisPayment(result as QrisPayment);
    toast.success("QRIS berhasil dibuat");
  }

  // Proses checkout.
  async function submit() {
    if (submitting) return;

    // Validasi pilihan bank.
    if (paymentChoice === "bank" && !selectedBank) {
      toast.error("Pilih bank tujuan terlebih dahulu.");
      return;
    }

    setSubmitting(true);
    setQrisPayment(null);
    setActivePayment(paymentChoice);

    /*
     * QRIS tetap menggunakan Midtrans.
     * Pembayaran bank menggunakan kode bank
     * yang dipilih customer.
     */
    const paymentMethod =
      paymentChoice === "qris"
        ? "midtrans"
        : selectedBank!;

    const { data, error } = await supabase.rpc(
      "place_order",
      {
        p_payment_method: paymentMethod,
      },
    );

    if (error) {
      setSubmitting(false);

      toast.error(
        "Gagal memproses pesanan: " +
          errorMessage(error),
      );

      return;
    }

    const order = data as unknown as PlacedOrder;

    setPlaced(order);
    queryClient.invalidateQueries();

    try {
      if (paymentChoice === "qris") {
        // Tidak mengubah alur QRIS.
        await openQris(order.id);
      } else {
        /*
         * Pembayaran bank mengikuti mekanisme
         * database yang sudah tersedia.
         *
         * payment_status = paid
         * status = completed
         */
        toast.success("Pesanan berhasil diselesaikan");
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  // Membuat ulang QRIS jika diperlukan.
  async function retryQris() {
    if (!placed || submitting) return;

    setSubmitting(true);

    try {
      await openQris(placed.id);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  /*
   * Polling status pembayaran.
   * Tetap digunakan untuk QRIS yang masih pending.
   */
  useEffect(() => {
    if (
      !placed ||
      placed.payment_status === "paid" ||
      placed.status === "cancelled"
    ) {
      return;
    }

    const timer = setInterval(refreshPlaced, 3000);

    return () => clearInterval(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    placed?.id,
    placed?.payment_status,
    placed?.status,
  ]);

  // Tampilan ketika keranjang kosong.
  if (
    !cart.isLoading &&
    items.length === 0 &&
    !placed
  ) {
    return (
      <CustomerShell title="Checkout">
        <EmptyState
          icon="🛒"
          title="Keranjang Kosong"
          message="Tambahkan minuman ke keranjang dulu sebelum checkout."
          action={
            <Button asChild variant="jago" size="lg">
              <Link to="/home" hash="menu">
                Lihat Menu
              </Link>
            </Button>
          }
        />
      </CustomerShell>
    );
  }

  return (
    <CustomerShell title="Checkout">
      {cart.isLoading ? (
        <LoadingBlock />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">

          {/* DETAIL PESANAN */}
          <div className="jago-card p-7">
            <h2 className="text-lg text-ink">
              Detail Pesanan
            </h2>

            <ul className="mt-4 divide-y">
              {items.map((item) => (
                <li
                  key={`${item.menu_id}-${item.size}`}
                  className="flex items-center gap-4 py-3"
                >
                  <img
                    src={
                      item.image_url ??
                      FALLBACK_DRINK_IMAGE
                    }
                    alt={item.name}
                    className="h-16 w-16 rounded-lg object-contain"
                  />

                  <div className="flex-1">
                    <p className="font-semibold">
                      {item.name}
                    </p>

                    <p className="text-sm text-muted-foreground">
                      {SIZE_LABELS[item.size]} · x
                      {item.qty}
                    </p>
                  </div>

                  <span className="font-semibold">
                    {formatRupiah(item.subtotal)}
                  </span>
                </li>
              ))}
            </ul>

            {/* PILIH METODE PEMBAYARAN */}
            <h2 className="mt-8 text-lg text-ink">
              Metode Pembayaran
            </h2>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">

              {/* METODE QRIS */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPaymentChoice("qris")}
                className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
                  paymentChoice === "qris"
                    ? "border-primary bg-accent"
                    : "border-border hover:border-primary/50"
                }`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <QrCode className="h-6 w-6" />
                </span>

                <span>
                  <span className="jago-label block text-sm">
                    QRIS
                  </span>

                  <span className="mt-1 block text-xs text-muted-foreground">
                    QR Code dinamis dari Midtrans.
                  </span>
                </span>
              </button>

              {/* METODE TRANSFER BANK */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPaymentChoice("bank")}
                className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition ${
                  paymentChoice === "bank"
                    ? "border-primary bg-accent"
                    : "border-border hover:border-primary/50"
                }`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Building2 className="h-6 w-6" />
                </span>

                <span>
                  <span className="jago-label block text-sm">
                    Transfer Bank
                  </span>

                  <span className="mt-1 block text-xs text-muted-foreground">
                    Pilih bank sebelum menyelesaikan pesanan.
                  </span>
                </span>
              </button>
            </div>

            {/* PILIH BANK */}
            {paymentChoice === "bank" && (
              <div className="mt-5 rounded-xl border border-border p-4">
                <h3 className="font-semibold text-ink">
                  Pilih Bank
                </h3>

                <p className="mt-1 text-xs text-muted-foreground">
                  Pilih bank yang akan digunakan untuk pembayaran pesanan.
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {BANKS.map((bank) => (
                    <button
                      key={bank.code}
                      type="button"
                      disabled={submitting}
                      aria-pressed={
                        selectedBank === bank.code
                      }
                      onClick={() =>
                        setSelectedBank(bank.code)
                      }
                      className={`rounded-lg border-2 px-3 py-3 text-sm font-semibold transition ${
                        selectedBank === bank.code
                          ? "border-primary bg-accent text-primary"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      {bank.name}
                    </button>
                  ))}
                </div>

                {!selectedBank && (
                  <p className="mt-3 text-xs text-warning">
                    Bank wajib dipilih sebelum pesanan dapat diselesaikan.
                  </p>
                )}
              </div>
            )}

            <p className="mt-3 text-xs text-muted-foreground">
              {paymentChoice === "qris"
                ? "Pilih QRIS untuk melanjutkan pembayaran melalui Midtrans."
                : "Pilih salah satu bank sebelum menyelesaikan pesanan."}
            </p>
          </div>

          {/* RINGKASAN PESANAN */}
          <aside className="jago-card h-fit p-7">
            <h2 className="text-lg text-ink">
              Ringkasan Pesanan
            </h2>

            <dl className="mt-4 space-y-2 text-sm">
              {items.map((item) => (
                <div
                  key={`${item.menu_id}-${item.size}`}
                  className="flex justify-between gap-3"
                >
                  <dt className="text-muted-foreground">
                    {item.name} ({SIZE_LABELS[item.size]}) x
                    {item.qty}
                  </dt>

                  <dd>
                    {formatRupiah(item.subtotal)}
                  </dd>
                </div>
              ))}

              <div className="flex justify-between border-t pt-3">
                <dt className="text-muted-foreground">
                  Subtotal
                </dt>

                <dd className="font-semibold">
                  {formatRupiah(subtotal)}
                </dd>
              </div>

              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  Ongkir
                </dt>

                <dd className="font-semibold text-success">
                  GRATIS
                </dd>
              </div>

              <div className="flex justify-between border-t pt-3 font-display text-lg font-black">
                <dt>Total</dt>

                <dd className="text-primary">
                  {formatRupiah(subtotal)}
                </dd>
              </div>
            </dl>

            <p className="mt-3 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground">
              ⚡ Dapatkan {energyForOrder(subtotal)} Energy saat pesanan selesai.
            </p>

            <Button
              asChild
              variant="jagoOutline"
              className="mt-5 h-12 w-full"
            >
              <Link to="/orders">
                Cek Detail Pesanan
              </Link>
            </Button>

            {/* TOMBOL CHECKOUT */}
            <Button
              variant="jago"
              className="mt-3 h-12 w-full"
              disabled={
                submitting ||
                (paymentChoice === "bank" &&
                  !selectedBank)
              }
              onClick={submit}
            >
              {submitting
                ? "Memproses..."
                : paymentChoice === "qris"
                  ? "Lanjut Bayar dengan QRIS"
                  : "Selesaikan Pesanan"}
            </Button>

            <p className="mt-3 text-center text-[11px] text-muted-foreground">
              {paymentChoice === "qris"
                ? "Pembayaran QRIS diproses melalui Midtrans."
                : selectedBank
                  ? `Bank dipilih: ${
                      BANKS.find(
                        (bank) =>
                          bank.code === selectedBank,
                      )?.name
                    }. Pembayaran mengikuti mekanisme bank yang sudah tersedia.`
                  : "Pilih bank terlebih dahulu untuk melanjutkan."}
            </p>
          </aside>
        </div>
      )}

      {/* DIALOG HASIL CHECKOUT */}
      <Dialog
        open={placed !== null}
        onOpenChange={(open) => {
          if (!open) {
            navigate({ to: "/orders" });
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {activePayment === "qris" &&
              placed?.payment_status !== "paid"
                ? "Pembayaran QRIS"
                : "Struk Digital"}
            </DialogTitle>
          </DialogHeader>

          {placed && (
            <div className="space-y-5">

              {/* TAMPILAN PEMBAYARAN QRIS */}
              {placed.payment_status === "pending" &&
                placed.status !== "cancelled" &&
                activePayment === "qris" && (
                  <>
                    {qrisPayment ? (
                      <div className="space-y-3 rounded-xl border p-4 text-center">
                        <h3 className="font-semibold">
                          Scan QRIS untuk Membayar
                        </h3>

                        <p className="text-sm text-muted-foreground">
                          Buka aplikasi pembayaran yang mendukung QRIS,
                          lalu pindai kode di bawah ini.
                        </p>

                        <div className="mx-auto flex max-w-[280px] items-center justify-center rounded-lg bg-white p-3">
                          <img
                            src={qrisPayment.qrUrl}
                            alt="QRIS pembayaran Midtrans"
                            className="h-auto w-full object-contain"
                          />
                        </div>

                        <p className="text-sm text-muted-foreground">
                          Nominal pembayaran
                        </p>

                        <p className="text-xl font-bold">
                          {formatRupiah(
                            Number(placed.total_amount),
                          )}
                        </p>

                        {qrisPayment.expiresAt && (
                          <p className="text-xs text-muted-foreground">
                            Kedaluwarsa:{" "}
                            {new Date(
                              qrisPayment.expiresAt,
                            ).toLocaleString("id-ID")}
                          </p>
                        )}

                        <p className="text-xs text-muted-foreground">
                          Status akan diperbarui otomatis setelah Midtrans
                          mengonfirmasi pembayaran.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-accent p-4 text-center text-sm">
                        QRIS belum berhasil ditampilkan. Silakan coba kembali.
                      </div>
                    )}

                    <Button
                      variant="jago"
                      className="h-11 w-full"
                      disabled={submitting}
                      onClick={retryQris}
                    >
                      {submitting
                        ? "Memproses..."
                        : qrisPayment
                          ? "Tampilkan QRIS"
                          : "Buat QRIS"}
                    </Button>
                  </>
                )}

              {/* STATUS PEMBAYARAN BERHASIL */}
              {placed.payment_status === "paid" && (
                <div className="rounded-lg bg-accent p-4 text-center text-sm font-semibold">
                  Pembayaran berhasil dan pesanan telah diselesaikan.
                </div>
              )}

              {/* STATUS DIBATALKAN */}
              {placed.status === "cancelled" && (
                <div className="rounded-lg bg-accent p-4 text-center text-sm">
                  Pesanan ini sudah dibatalkan.
                </div>
              )}

              {/* STRUK DIGITAL */}
              <Receipt
                order={placed}
                success={
                  placed.payment_status === "paid"
                    ? "Pembayaran berhasil"
                    : undefined
                }
              />

              <Button
                variant="jago"
                className="h-11 w-full"
                onClick={() =>
                  navigate({ to: "/orders" })
                }
              >
                Lihat Pesanan Saya
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </CustomerShell>
  );
}
