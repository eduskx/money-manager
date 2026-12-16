// A synthetic DKB giro export for the guest mode: recruiters see the real
// import path (parser, dedup, rules) without anyone's bank data.
// Client-safe. All names and IBANs are made up (check digits 00).

type DemoRow = { day: number; name: string; purpose: string; amount: number; iban?: string };

const ROWS: DemoRow[] = [
  { day: 1, name: "Muster Arbeitgeber GmbH", purpose: "Gehalt", amount: 2450, iban: "DE00 3704 0000 0000 0000 03" },
  { day: 1, name: "Muster Hausverwaltung", purpose: "Miete", amount: -890, iban: "DE00 1001 0000 0000 0000 04" },
  { day: 2, name: "Beispiel Stadtwerke", purpose: "Abschlag Strom", amount: -62, iban: "DE00 5005 0000 0000 0000 02" },
  { day: 3, name: "Netflix International B.V.", purpose: "Netflix Abo", amount: -13.99 },
  { day: 3, name: "Spotify AB", purpose: "Spotify Premium", amount: -10.99 },
  { day: 4, name: "REWE Markt GmbH", purpose: "Kartenzahlung", amount: -48.2 },
  { day: 6, name: "Bäckerei Beispiel", purpose: "Kartenzahlung", amount: -4.8 },
  { day: 8, name: "EDEKA Beispiel", purpose: "Kartenzahlung", amount: -31.4 },
  { day: 9, name: "Kino Beispiel", purpose: "Kartenzahlung", amount: -24 },
  { day: 11, name: "REWE SAGT DANKE 4711", purpose: "Kartenzahlung", amount: -23.75 },
  {
    day: 12,
    name: "PayPal Europe S.a.r.l. et Cie S.C.A",
    purpose: "1040000000 PP.0000.PP . Beispiel Shop, Ihr Einkauf bei Beispiel Shop",
    amount: -39.9,
    iban: "LU00 0000 0000 0000 0000",
  },
  { day: 14, name: "Drogerie Beispiel", purpose: "Kartenzahlung", amount: -12.35 },
];

const pad = (n: number) => String(n).padStart(2, "0");

function germanAmount(value: number): string {
  return value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * DKB giro CSV for one month. For the current month only rows up to
 * `today` are included (nothing booked in the future).
 */
export function buildDemoStatement(year: number, month: number, today: Date): string {
  const isCurrent = today.getFullYear() === year && today.getMonth() + 1 === month;
  const lastDay = new Date(year, month, 0).getDate();
  const rows = ROWS.filter((r) => !isCurrent || r.day <= today.getDate()).map((r) => ({
    ...r,
    day: Math.min(r.day, lastDay),
  }));

  const date = (day: number) => `${pad(day)}.${pad(month)}.${String(year).slice(2)}`;
  const q = (cells: string[]) => cells.map((c) => `"${c.replaceAll('"', '""')}"`).join(";");

  const lines = [
    q(["Girokonto", "DE00 1203 0000 0000 0000 99"]),
    q(["Zeitraum:", `01.${pad(month)}.${year} - ${pad(lastDay)}.${pad(month)}.${year}`]),
    q([""]),
    q([
      "Buchungsdatum",
      "Wertstellung",
      "Status",
      "Zahlungspflichtige*r",
      "Zahlungsempfänger*in",
      "Verwendungszweck",
      "Umsatztyp",
      "IBAN",
      "Betrag (€)",
      "Gläubiger-ID",
      "Mandatsreferenz",
      "Kundenreferenz",
    ]),
    // DKB lists the newest booking first.
    ...rows
      .slice()
      .reverse()
      .map((r) =>
        q([
          date(r.day),
          date(r.day),
          "Gebucht",
          r.amount > 0 ? r.name : "Gast Beispiel",
          r.amount > 0 ? "Gast Beispiel" : r.name,
          r.purpose,
          r.amount > 0 ? "Eingang" : "Ausgang",
          r.iban ?? "",
          germanAmount(r.amount),
          "",
          "",
          "",
        ]),
      ),
  ];
  return "﻿" + lines.join("\n") + "\n";
}

/** Rules the guest starts with, so the demo shows automatic assignment. */
export const DEMO_RULES = [
  { counterparty: "Muster Arbeitgeber GmbH", section: "INCOME" as const },
  { counterparty: "Muster Hausverwaltung", section: "EXPENSE" as const, columnName: "Fixkosten" },
  { counterparty: "Beispiel Stadtwerke", section: "EXPENSE" as const, columnName: "Fixkosten" },
  { counterparty: "Netflix International B.V.", section: "EXPENSE" as const, columnName: "Fixkosten" },
  { counterparty: "Spotify AB", section: "EXPENSE" as const, columnName: "Fixkosten" },
  { counterparty: "REWE Markt GmbH", section: "EXPENSE" as const, columnName: "Einkäufe / Essen / Leben" },
  { counterparty: "EDEKA Beispiel", section: "EXPENSE" as const, columnName: "Einkäufe / Essen / Leben" },
];
