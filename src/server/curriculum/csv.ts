/**
 * Strict RFC 4180 reader and writer for the accepted pedagogy CSV files (Phase 3C.1).
 * No dependency, no lenient recovery: a malformed file is refused, never "repaired".
 *
 * Accepted dialect (exactly what the accepted files use): UTF-8 without BOM, comma
 * separator, CRLF record terminator after EVERY record (including the last), fields
 * optionally enclosed in double quotes, a quote inside a quoted field doubled (""), CR
 * and LF allowed only inside a quoted field. Refused: a BOM, a bare CR or LF outside
 * quotes, a quote inside an unquoted field, text after a closing quote, an unterminated
 * quote, a missing final CRLF, an empty record, a record whose field count differs from
 * the header, a duplicate header column.
 *
 * formatCsv() is the inverse for this dialect with minimal quoting (a field is quoted iff
 * it contains a comma, a quote, CR or LF). The importer proves losslessness by
 * re-serialising every parsed file and comparing the bytes with the accepted file, and
 * proves the stored projection by rebuilding both files from the database.
 */
export class CsvFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvFormatError";
  }
}

export type CsvTable = { header: string[]; rows: string[][] };

export function parseCsv(text: string): CsvTable {
  if (text.length === 0) throw new CsvFormatError("empty file");
  if (text.charCodeAt(0) === 0xfeff) throw new CsvFormatError("byte order mark is not allowed");
  const records: string[][] = [];
  let record: string[] = [];
  let i = 0;
  const n = text.length;
  const fail = (why: string): never => {
    throw new CsvFormatError(`${why} (record ${records.length + 1})`);
  };
  for (;;) {
    let value = "";
    let quoted = false;
    if (text[i] === '"') {
      quoted = true;
      i++;
      for (;;) {
        if (i >= n) fail("unterminated quoted field");
        const c = text[i]!;
        if (c === '"') {
          if (text[i + 1] === '"') {
            value += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        value += c;
        i++;
      }
    } else {
      while (i < n) {
        const c = text[i]!;
        if (c === "," || c === "\r") break;
        if (c === "\n") fail("bare LF outside a quoted field");
        if (c === '"') fail("quote inside an unquoted field");
        value += c;
        i++;
      }
    }
    record.push(value);
    if (i >= n) fail("missing CRLF after the last record");
    const c = text[i]!;
    if (c === ",") {
      i++;
      continue;
    }
    if (c === "\r" && text[i + 1] === "\n") {
      i += 2;
      if (record.length === 1 && record[0] === "" && !quoted) fail("empty record");
      records.push(record);
      record = [];
      if (i === n) break;
      continue;
    }
    fail(quoted ? "unexpected character after a closing quote" : "bare CR outside a quoted field");
  }
  const [header, ...rows] = records;
  if (!header) throw new CsvFormatError("missing header");
  if (new Set(header).size !== header.length) throw new CsvFormatError("duplicate header column");
  rows.forEach((r, k) => {
    if (r.length !== header.length) throw new CsvFormatError(`record ${k + 2} has ${r.length} fields, the header has ${header.length}`);
  });
  return { header, rows };
}

/** Inverse of parseCsv for the accepted dialect (minimal quoting, CRLF after every record). */
export function formatCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const field = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return [header, ...rows].map((r) => `${r.map(field).join(",")}\r\n`).join("");
}

/** Rows as objects keyed by the header, after checking the header is EXACTLY `expected`. */
export function csvObjects<K extends string>(table: CsvTable, expected: readonly K[], what: string): Record<K, string>[] {
  if (table.header.length !== expected.length || table.header.some((h, k) => h !== expected[k])) {
    throw new CsvFormatError(`${what}: unexpected header (expected ${expected.join(",")})`);
  }
  return table.rows.map((r) => Object.fromEntries(expected.map((k, j) => [k, r[j]!])) as Record<K, string>);
}
