import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";

import { authConfig } from "@/auth.config";
import { checkSignIn } from "@/lib/credentials";
import { TOO_MANY_ATTEMPTS_CODE } from "@/lib/messages";
import { checkToken } from "@/lib/session-token";

/** Too many attempts: the login page says so instead of "wrong password". */
class TooManyAttempts extends CredentialsSignin {
  code = TOO_MANY_ATTEMPTS_CODE;
}

// Die vollständige Auth-Konfiguration: baut auf authConfig auf und ergänzt
// den Credentials-Provider (E-Mail + Passwort). Dieser läuft nur in der
// Node-Runtime (API-Route), nicht in der Middleware.
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    // Unlike the proxy's version (auth.config.ts) this one asks the database
    // whether the session still counts. The proxy only decides about the
    // redirect; every page and action reads the session through here.
    jwt: ({ token, user }) => checkToken(token, user),
  },
  providers: [
    Credentials({
      async authorize(credentials) {
        // Eingaben validieren.
        const parsed = z
          .object({ email: z.string().min(1).max(320), password: z.string().min(1).max(1000) })
          .safeParse(credentials);
        if (!parsed.success) return null;

        const result = await checkSignIn(parsed.data.email, parsed.data.password);
        if (result.ok) return result.user;
        if (result.reason === "limited") throw new TooManyAttempts();
        return null;
      },
    }),
  ],
});
