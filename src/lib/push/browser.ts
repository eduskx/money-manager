// Browser side of Web Push: support check, service worker, subscription.
// Client only (touches navigator/window); no server imports.

export type PushSupport = "supported" | "needs-install" | "unsupported";

/**
 * iPhone and iPad offer Web Push only inside an app added to the Home
 * Screen (iOS 16.4+). In Safari itself the APIs are missing, so the hint
 * asks to install instead of calling the device unsupported.
 */
export function pushSupport(): PushSupport {
  const apis = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (apis) return "supported";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  return ios && !standalone ? "needs-install" : "unsupported";
}

/** The VAPID public key (base64url) as the bytes subscribe() expects. */
export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** This device's current subscription, without registering anything. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Registers the service worker and subscribes. Asks for permission first. */
export async function subscribe(publicKey: string): Promise<PushSubscription | "denied"> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(publicKey),
  });
}
