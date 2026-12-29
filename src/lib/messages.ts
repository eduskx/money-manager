/** The one sentence for "that failed" without a more specific reason. */
export const FAILED = "Das hat nicht geklappt. Versuch es bitte noch einmal.";

/** Input the server refused without a message for one field. */
export const CHECK_INPUT = "Da stimmt etwas nicht. Prüf bitte deine Eingaben.";

/** The rate limit stopped a password check or a new account. */
export const TOO_MANY_ATTEMPTS = "Das waren zu viele Versuche. Warte kurz und probier es dann noch einmal.";
/** Accounts exist by invitation only, and this link is no longer open. */
export const INVITE_NEEDED = "Dieser Einladungslink gilt nicht mehr. Bitte um einen neuen.";
/** How the credentials provider tells the login action what is wrong. */
export const TOO_MANY_ATTEMPTS_CODE = "too_many_attempts";
export const SECOND_FACTOR_CODE = "second_factor";
export const WRONG_CODE_CODE = "wrong_code";

export const WRONG_PASSWORD = "Das Passwort ist falsch.";
/** Bank data needs more than a password (see saveCredential in bank/sync.ts). */
export const PASSKEY_NEEDED = "Richte zuerst einen Passkey ein.";
export const LAST_PASSKEY_WITH_BANK = "Deine Bank ist noch verbunden. Richte erst einen neuen Passkey ein oder trenn die Bank.";
export const PASSKEY_FAILED = "Das hat mit dem Passkey nicht geklappt. Versuch es bitte noch einmal.";
