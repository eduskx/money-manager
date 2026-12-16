import { describe, expect, it } from "vitest";

import {
  describeDatabaseUrl,
  encodeCsv,
  encodeCsvField,
  parseCsv,
  sortTablesByDependencies,
  toLibpqUrl,
} from "./backup";

describe("encodeCsvField", () => {
  it("keeps NULL and empty string apart", () => {
    expect(encodeCsvField(null)).toBe("");
    expect(encodeCsvField("")).toBe('""');
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(encodeCsvField("Miete, Strom")).toBe('"Miete, Strom"');
    expect(encodeCsvField('Sag "Hallo"')).toBe('"Sag ""Hallo"""');
    expect(encodeCsvField("a\nb")).toBe('"a\nb"');
  });

  it("leaves plain values alone", () => {
    expect(encodeCsvField("451.00")).toBe("451.00");
    expect(encodeCsvField("Lebensmittel äöü €")).toBe("Lebensmittel äöü €");
  });
});

describe("parseCsv", () => {
  it("round-trips tricky values", () => {
    const header = ["id", "label", "formula"];
    const rows = [
      ["1", 'Miete, "warm"\nmit Nebenkosten', null],
      ["2", "", "=60+30"],
      ["3", "  Leerzeichen  ", "\r\n"],
    ];
    expect(parseCsv(encodeCsv(header, rows))).toEqual([header, ...rows]);
  });

  it("reads CRLF line ends and a missing final newline", () => {
    expect(parseCsv("a,b\r\n1,\r\n2,x")).toEqual([
      ["a", "b"],
      ["1", null],
      ["2", "x"],
    ]);
  });

  it("rejects an unterminated quote", () => {
    expect(() => parseCsv('a\n"open')).toThrow();
  });
});

describe("encodeCsv", () => {
  it("rejects rows with the wrong width", () => {
    expect(() => encodeCsv(["a", "b"], [["1"]])).toThrow();
  });
});

describe("toLibpqUrl", () => {
  it("drops Prisma-only parameters and keeps libpq ones", () => {
    expect(
      toLibpqUrl("postgresql://u:p@host/db?sslmode=require&pgbouncer=true&schema=public"),
    ).toBe("postgresql://u:p@host/db?sslmode=require");
  });
});

describe("describeDatabaseUrl", () => {
  it("hides the password", () => {
    expect(describeDatabaseUrl("postgresql://user:secret@host.example:5432/db?x=1")).toBe(
      "user@host.example:5432/db",
    );
  });
});

describe("sortTablesByDependencies", () => {
  it("puts referenced tables first", () => {
    const order = sortTablesByDependencies(
      ["Entry", "ExpenseColumn", "Month", "User"],
      [
        { table: "Entry", references: "Month" },
        { table: "Entry", references: "ExpenseColumn" },
        { table: "ExpenseColumn", references: "Month" },
        { table: "Month", references: "User" },
      ],
    );
    expect(order).toEqual(["User", "Month", "ExpenseColumn", "Entry"]);
  });

  it("ignores self-references and unknown tables", () => {
    expect(
      sortTablesByDependencies(
        ["A", "B"],
        [
          { table: "A", references: "A" },
          { table: "B", references: "Elsewhere" },
        ],
      ),
    ).toEqual(["A", "B"]);
  });

  it("throws on a cycle", () => {
    expect(() =>
      sortTablesByDependencies(
        ["A", "B"],
        [
          { table: "A", references: "B" },
          { table: "B", references: "A" },
        ],
      ),
    ).toThrow(/cycle/);
  });
});
