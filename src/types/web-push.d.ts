// web-push 4 ships no types and @types/web-push describes 3.x. This declares
// only the part the app uses (src/lib/push/send.ts), checked against the
// 4.0.0 sources.
declare module "web-push" {
  export type PushSubscription = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };

  export type VapidDetails = { subject: string; publicKey: string; privateKey: string };

  export type RequestOptions = {
    vapidDetails?: VapidDetails;
    /** Seconds the push service keeps the message for an offline device. */
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    topic?: string;
    timeout?: number;
  };

  export type SendResult = { statusCode: number; body: string; headers: Record<string, string> };

  export class WebPushError extends Error {
    statusCode: number;
    body: string;
    endpoint: string;
  }

  export function sendNotification(
    subscription: PushSubscription,
    payload?: string | Buffer | null,
    options?: RequestOptions,
  ): Promise<SendResult>;

  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
