// Loader Snap.js (browser). Client key datang dari server function.
type SnapCallbacks = {
  onSuccess?: (r: unknown) => void;
  onPending?: (r: unknown) => void;
  onError?: (r: unknown) => void;
  onClose?: () => void;
};
declare global {
  interface Window {
    snap?: { pay: (token: string, cb?: SnapCallbacks) => void };
  }
}

let loading: Promise<void> | null = null;

export function loadSnap(clientKey: string, isProduction: boolean): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser only"));
  if (window.snap) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = isProduction
      ? "https://app.midtrans.com/snap/snap.js"
      : "https://app.sandbox.midtrans.com/snap/snap.js";
    s.setAttribute("data-client-key", clientKey);
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Gagal memuat Midtrans Snap")); };
    document.head.appendChild(s);
  });
  return loading;
}

export async function paySnap(
  p: { token: string; clientKey: string; isProduction: boolean },
  cb: SnapCallbacks,
) {
  await loadSnap(p.clientKey, p.isProduction);
  window.snap!.pay(p.token, cb);
}
