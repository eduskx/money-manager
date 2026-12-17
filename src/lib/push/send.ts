// Sends one Web Push message. Server only.

import { sendNotification, WebPushError } from "web-push";

import type { PushConfig } from "./config";

/** What the service worker (public/sw.js) shows. */
export type PushPayload = {
  title: string;
  body: string;
  /** Opened when the notification is tapped (an own path). */
  url: string;
  /** A newer notification with the same tag replaces the older one. */
  tag: string;
};

export type StoredSubscription = { endpoint: string; p256dh: string; auth: string };

/**
 * - sent: the push service accepted it.
 * - gone: the browser dropped the subscription (404/410); delete it.
 * - failed: anything else (network, 5xx, 429); try again tomorrow.
 */
export type SendOutcome = "sent" | "gone" | "failed";

export type PushSender = (sub: StoredSubscription, payload: PushPayload) => Promise<SendOutcome>;

/** One day: a reminder that arrives later than that is not worth showing. */
const TTL_SECONDS = 24 * 60 * 60;

export function webPushSender(config: PushConfig): PushSender {
  return async (sub, payload) => {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { vapidDetails: config, TTL: TTL_SECONDS, urgency: "normal", timeout: 10_000 },
      );
      return "sent";
    } catch (error) {
      const status = error instanceof WebPushError ? error.statusCode : null;
      if (status === 404 || status === 410) return "gone";
      // Status only: the endpoint is a per-device address, the body may echo it.
      console.error(`web push failed: ${status ?? "network"}`);
      return "failed";
    }
  };
}
