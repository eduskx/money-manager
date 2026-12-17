// Web Push configuration, read from the environment. Server only.
//
// Env vars (Vercel; never in the repo). Without the two keys Web Push is
// off: the opt-in is hidden and the daily reminder only updates the badge.
//   VAPID_PUBLIC_KEY   from `npx web-push generate-vapid-keys` (base64url)
//   VAPID_PRIVATE_KEY  the matching private key
//   VAPID_SUBJECT      optional contact for push services, `mailto:` or https URL

export const DEFAULT_VAPID_SUBJECT = "https://monatsblick.vercel.app";

export type PushConfig = { publicKey: string; privateKey: string; subject: string };

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function pushConfig(env: Record<string, string | undefined> = process.env): PushConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  if (!BASE64URL.test(publicKey) || !BASE64URL.test(privateKey)) return null;
  return { publicKey, privateKey, subject: env.VAPID_SUBJECT?.trim() || DEFAULT_VAPID_SUBJECT };
}

/**
 * Push services of the browsers we support. The server sends a request to
 * whatever endpoint a browser hands over, so only these hosts are accepted:
 * the app never posts to an address someone made up.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}
