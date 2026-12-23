import { loadUser } from "@/lib/load-user";

type Token = { id?: unknown; sessionVersion?: unknown };

/**
 * Auth.js' jwt callback. A JWT stays valid until it expires, whatever happens
 * to the account. So every token carries the user's sessionVersion, and each
 * read compares it: a password change or a deleted account ends the session
 * at once (null = signed out).
 */
export async function checkToken<T extends object>(token: T & Token, signedIn?: object): Promise<T | null> {
  if (signedIn) {
    const { id, sessionVersion } = signedIn as Token;
    return { ...token, id, sessionVersion };
  }
  if (typeof token.id !== "string") return null;
  const user = await loadUser(token.id);
  // Tokens from before this check have no version, which counts as 0.
  return user && user.sessionVersion === (token.sessionVersion ?? 0) ? token : null;
}
