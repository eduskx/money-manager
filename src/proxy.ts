import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

// Diese Datei (Next.js 16 "proxy"-Konvention, früher "middleware") läuft vor
// jedem Request und schützt via authorized-Callback z. B. das /dashboard.
// Nicht eingeloggte Nutzer werden auf /login umgeleitet.
export default NextAuth(authConfig).auth;

export const config = {
  // Only the dashboard is protected (see `authorized` in auth.config.ts), so
  // the proxy only runs there. Running it on every path cost a function
  // invocation (and its cold start) even for public pages like /login, where
  // `authorized` always answers "yes".
  matcher: ["/dashboard/:path*"],
};
