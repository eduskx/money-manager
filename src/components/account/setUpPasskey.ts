import { makePasskey } from "@/lib/passkey-client";
import { rememberPasskeyDevice } from "@/lib/passkey-device";
import { finishNewPasskey, startNewPasskey } from "@/lib/security-actions";

/** Password, then the device's own dialog. `codes` come with the first passkey. */
export async function setUpPasskey(
  password: string,
): Promise<{ codes: string[] | null; email: string } | { error: string }> {
  const request = await startNewPasskey(password);
  if ("error" in request) return request;
  const device = await makePasskey(request.options);
  if ("error" in device) return device;
  const result = await finishNewPasskey(device.answer);
  if (!("error" in result)) rememberPasskeyDevice(device.answer.authenticatorAttachment);
  return result;
}
