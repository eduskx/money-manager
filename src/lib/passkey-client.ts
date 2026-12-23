import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/browser";

const UNSUPPORTED = "Dieser Browser kann keine Passkeys.";
const CANCELLED = "Abgebrochen. Versuch es noch einmal, wenn du so weit bist.";

type Answer<T> = { answer: T } | { error: string };

/** Asks the device for the passkey (fingerprint, face or PIN). */
export async function askForPasskey(
  optionsJSON: PublicKeyCredentialRequestOptionsJSON,
): Promise<Answer<AuthenticationResponseJSON>> {
  if (!browserSupportsWebAuthn()) return { error: UNSUPPORTED };
  try {
    return { answer: await startAuthentication({ optionsJSON }) };
  } catch {
    // Browsers don't say why on purpose: cancelled, timed out or no passkey.
    return { error: CANCELLED };
  }
}

export async function makePasskey(
  optionsJSON: PublicKeyCredentialCreationOptionsJSON,
): Promise<Answer<RegistrationResponseJSON>> {
  if (!browserSupportsWebAuthn()) return { error: UNSUPPORTED };
  try {
    return { answer: await startRegistration({ optionsJSON }) };
  } catch (error) {
    if (error instanceof Error && error.name === "InvalidStateError") {
      return { error: "Dieses Gerät hat schon einen Passkey für dein Konto." };
    }
    return { error: CANCELLED };
  }
}
