export const RECOVERY_CODE_COUNT = 8;

/** Typed from paper: case, spaces and dashes don't matter. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The text file people download. */
export function recoveryCodesText(codes: string[], email: string): string {
  return [
    "Monatsblick: Wiederherstellungscodes",
    `Konto: ${email}`,
    "",
    ...codes,
    "",
    "Jeder Code geht einmal. Zeig sie niemandem.",
    "",
  ].join("\n");
}
