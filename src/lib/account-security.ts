import { prisma } from "@/lib/prisma";
import { countUnusedCodes } from "@/lib/recovery-codes";

const DAY = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric" });

export type PasskeyView = { id: string; name: string; note: string };
export type AccountSecurity = {
  passkeys: PasskeyView[];
  /** A bank connection keeps the last passkey from being deleted. */
  bankConnected: boolean;
  codesLeft: number;
  /** "23. Dezember 2026", null = never recorded. */
  passwordChanged: string | null;
};

/** What the settings show about passkeys, codes and the password. */
export async function loadAccountSecurity(userId: string): Promise<AccountSecurity> {
  const [passkeys, codesLeft, user, connection] = await Promise.all([
    prisma.passkey.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
    }),
    countUnusedCodes(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { passwordChangedAt: true } }),
    prisma.bankConnection.findFirst({ where: { userId }, select: { id: true } }),
  ]);
  const today = DAY.format(new Date());
  const day = (date: Date) => (DAY.format(date) === today ? "heute" : `am ${DAY.format(date)}`);
  return {
    passkeys: passkeys.map((p) => ({
      id: p.id,
      name: p.name,
      note: p.lastUsedAt ? `zuletzt ${day(p.lastUsedAt)} benutzt` : `${day(p.createdAt)} eingerichtet`,
    })),
    bankConnected: connection !== null,
    codesLeft,
    passwordChanged: user?.passwordChangedAt ? DAY.format(user.passwordChangedAt) : null,
  };
}
