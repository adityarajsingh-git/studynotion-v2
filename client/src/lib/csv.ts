/**
 * One CSV cell. Values that start with = + - @ (or tab/CR) are prefixed with a
 * quote so Excel/Sheets show them as text instead of running them as a
 * formula — learner names are user-controlled. Everything is quoted.
 */
export function csvCell(v: string | number | null): string {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CRLF rows with a UTF-8 BOM so Excel reads non-ASCII names correctly. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
