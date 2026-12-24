import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

describe("csv", () => {
  it("quotes cells and doubles embedded quotes", () => {
    expect(csvCell('Ada "The" Countess, Jr')).toBe('"Ada ""The"" Countess, Jr"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(0)).toBe('"0"');
  });

  it.each(["=SUM(A1)", "+1", "-1", "@cmd", "\tx"])("neutralises formula starter %j", (v) => {
    expect(csvCell(v)).toBe(`"'${v}"`);
  });

  it("writes a BOM, CRLF rows and a trailing newline", () => {
    expect(toCsv(["a", "b"], [["x", 1]])).toBe('\uFEFF"a","b"\r\n"x","1"\r\n');
  });
});
