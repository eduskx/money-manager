/** Names a passkey after the device that made it. */
export function passkeyName(userAgent: string, onThisDevice: boolean, taken: string[]): string {
  const base = onThisDevice ? deviceOf(userAgent) : "Anderes Gerät";
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

function deviceOf(userAgent: string): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? "Android-Handy" : "Android-Tablet";
  if (/Windows/.test(userAgent)) return "Windows-PC";
  if (/Macintosh/.test(userAgent)) return "Mac";
  if (/Linux|CrOS/.test(userAgent)) return "Computer";
  return "Gerät";
}
