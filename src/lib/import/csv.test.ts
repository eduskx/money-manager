import { describe, expect, it } from "vitest";

import { decodeCsvBytes, findHeaderRow, parseCsv } from "./csv";

describe("parseCsv", () => {
  it("splits quoted cells, unescapes quotes and keeps line breaks in quotes", () => {
    const rows = parseCsv('"a";"say ""hi""";"x\ny"\r\n"b";"";"z"\r\n', ";");
    expect(rows).toEqual([
      { line: 1, cells: ["a", 'say "hi"', "x\ny"] },
      { line: 3, cells: ["b", "", "z"] },
    ]);
  });

  it("drops blank lines and a missing trailing newline", () => {
    const rows = parseCsv('a,b\n\n"",""\nc,d', ",");
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("strips a byte order mark", () => {
    expect(parseCsv("﻿a;b", ";")[0].cells).toEqual(["a", "b"]);
  });
});

describe("findHeaderRow", () => {
  it("skips metadata lines and ignores case and spacing", () => {
    const rows = parseCsv('"Konto";"DE00"\n"Datum";" Betrag  (€)"\n', ";");
    expect(findHeaderRow(rows, ["datum", "Betrag (€)"])).toBe(1);
    expect(findHeaderRow(rows, ["Datum", "Fehlt"])).toBe(-1);
  });
});

describe("decodeCsvBytes", () => {
  it("reads UTF-8 with BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x47, 0xc3, 0xa4]);
    expect(decodeCsvBytes(bytes)).toBe("Gä");
  });

  it("falls back to Windows-1252 for legacy exports", () => {
    expect(decodeCsvBytes(new Uint8Array([0x47, 0xe4, 0x80]))).toBe("Gä€");
  });
});
