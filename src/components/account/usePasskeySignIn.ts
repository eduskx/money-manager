"use client";

import { useState, useTransition } from "react";

import { FAILED } from "@/lib/messages";
import { askForPasskey } from "@/lib/passkey-client";
import { forgetPasskeyDevice, rememberPasskeyDevice, showPasskeyLogin } from "@/lib/passkey-device";
import { finishPasskeySignIn, startPasskeySignIn } from "@/lib/sign-in-actions";

export type PasskeySignIn = ReturnType<typeof usePasskeySignIn>;

/** Signs in with a passkey; on success the server redirects. */
export function usePasskeySignIn() {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  async function run(): Promise<string | undefined> {
    const request = await startPasskeySignIn();
    if ("error" in request) return request.error;
    const device = await askForPasskey(request.options);
    if ("error" in device) return device.error;

    // Before the call: a successful one leaves this page.
    rememberPasskeyDevice(device.answer.authenticatorAttachment);
    const next = new URLSearchParams(window.location.search).get("next");
    const result = await finishPasskeySignIn(device.answer, next);
    // No result = the redirect is on its way.
    if (!result) return undefined;
    if (result.unknown) {
      forgetPasskeyDevice();
      showPasskeyLogin(false);
    }
    return result.error;
  }

  function signIn() {
    setError(undefined);
    start(async () => {
      const failed = await run().catch((e: unknown) => {
        // Next navigates by throwing; only a real failure is ours.
        if (e instanceof Error && "digest" in e) throw e;
        return FAILED;
      });
      setError(failed);
    });
  }

  return { signIn, pending, error };
}
