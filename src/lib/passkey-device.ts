// Whether this device has a passkey, so the login page can lead with it
// (Edu's pick A, 2026-12-23). Only a hint in localStorage, never a secret.

const KEY = "passkeyDevice";
/** On <html>: the login page shows the passkey button instead of the form. */
const ATTRIBUTE = "data-passkey-device";
/** Link here to get the passkey button on a device that is not known yet. */
export const PASSKEY_LOGIN_HREF = "/login#passkey";

/** Before the first paint, or the form would flash up first. */
export const PASSKEY_DEVICE_JS = `(function(){try{if(localStorage.getItem("${KEY}")==="1"||location.hash==="#passkey")document.documentElement.setAttribute("${ATTRIBUTE}","")}catch(e){}})()`;

export function showPasskeyLogin(show: boolean): void {
  document.documentElement.toggleAttribute(ATTRIBUTE, show);
}

/** The same decision as the inline script, for navigation inside the app. */
export function syncPasskeyLogin(): void {
  let known = false;
  try {
    known = localStorage.getItem(KEY) === "1";
  } catch {
    // Storage blocked: the form it is.
  }
  showPasskeyLogin(known || window.location.hash === "#passkey");
}

/** `attachment` "cross-platform" = the passkey sits on another device. */
export function rememberPasskeyDevice(attachment: string | undefined | null): void {
  if (attachment === "cross-platform") return;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // Not remembered, the form still works.
  }
}

export function forgetPasskeyDevice(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing stored then either.
  }
}
