import { describe, expect, it } from "vitest";

import { DEFAULT_VAPID_SUBJECT, isPushServiceEndpoint, pushConfig } from "./config";

describe("pushConfig", () => {
  it("is off without both keys", () => {
    expect(pushConfig({})).toBeNull();
    expect(pushConfig({ VAPID_PUBLIC_KEY: "abc" })).toBeNull();
  });

  it("rejects keys that are not base64url", () => {
    expect(pushConfig({ VAPID_PUBLIC_KEY: "a+b/", VAPID_PRIVATE_KEY: "c" })).toBeNull();
  });

  it("defaults the subject", () => {
    expect(pushConfig({ VAPID_PUBLIC_KEY: "Ab-_1", VAPID_PRIVATE_KEY: "x" })).toEqual({
      publicKey: "Ab-_1",
      privateKey: "x",
      subject: DEFAULT_VAPID_SUBJECT,
    });
  });
});

describe("isPushServiceEndpoint", () => {
  it("accepts the browsers' push services", () => {
    expect(isPushServiceEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushServiceEndpoint("https://web.push.apple.com/QGx")).toBe(true);
    expect(isPushServiceEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isPushServiceEndpoint("https://wns2-db5p.notify.windows.com/w/?token=x")).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isPushServiceEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isPushServiceEndpoint("https://example.com/push")).toBe(false);
    expect(isPushServiceEndpoint("https://fcm.googleapis.com.evil.example/x")).toBe(false);
    expect(isPushServiceEndpoint("not a url")).toBe(false);
  });
});
