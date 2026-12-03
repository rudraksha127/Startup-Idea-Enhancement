/**
 * CSV import/export for leads. Deterministic, dependency-free (RFC 4180: quoted fields,
 * doubled quotes, CRLF/LF, embedded newlines). Header aliases ported from the lead-engine branch.
 */

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** Parses CSV text into rows of cells. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export type ImportField =
  | "businessName" | "contactName" | "firstName" | "lastName" | "email" | "phone" | "website"
  | "address" | "city" | "category" | "source";

const ALIASES: Record<ImportField, string[]> = {
  businessName: ["company", "company name", "business", "business name", "organization", "organisation", "account", "account name", "brand"],
  contactName: ["name", "contact", "contact name", "full name", "person", "owner", "owner name"],
  firstName: ["first name", "firstname", "first"],
  lastName: ["last name", "lastname", "last", "surname"],
  email: ["email", "email address", "e-mail", "work email", "mail"],
  phone: ["phone", "phone number", "mobile", "mobile number", "contact number", "whatsapp", "corporate phone", "work phone"],
  website: ["website", "web", "url", "site", "company website", "domain", "company domain"],
  address: ["address", "street", "full address"],
  city: ["city", "location", "company city", "town"],
  category: ["category", "segment", "type", "industry"],
  source: ["source", "source detail", "list", "campaign"],
};

function canonical(header: string): string {
  return header.trim().toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ");
}

export function mapHeaders(headers: string[]): { mapping: Map<number, ImportField>; unmapped: string[] } {
  const mapping = new Map<number, ImportField>();
  const used = new Set<ImportField>();
  const unmapped: string[] = [];
  headers.forEach((header, index) => {
    const c = canonical(header);
    const field = (Object.keys(ALIASES) as ImportField[]).find((f) => !used.has(f) && ALIASES[f].includes(c));
    if (field) {
      mapping.set(index, field);
      used.add(field);
    } else if (header.trim()) {
      unmapped.push(header.trim());
    }
  });
  return { mapping, unmapped };
}

export interface ImportRow {
  rowNumber: number; // 1-based data row (header excluded)
  values: Partial<Record<ImportField, string>>;
}

export interface ParsedImport {
  rows: ImportRow[];
  mappedHeaders: { header: string; field: ImportField }[];
  unmappedHeaders: string[];
  truncated: boolean;
  fatalError?: string;
}

export function parseLeadImport(text: string): ParsedImport {
  const all = parseCsv(text);
  const headers = (all[0] ?? []).map((h) => h.trim());
  const { mapping, unmapped } = mapHeaders(headers);
  const mappedHeaders = [...mapping.entries()].map(([i, field]) => ({ header: headers[i], field }));
  const hasIdentity = [...mapping.values()].some((f) => f === "businessName" || f === "contactName" || f === "firstName");
  if (headers.length === 0 || !hasIdentity) {
    return {
      rows: [],
      mappedHeaders,
      unmappedHeaders: unmapped,
      truncated: false,
      fatalError: "No recognisable name column. Include a header row with a Company (or Name) column.",
    };
  }
  const data = all.slice(1);
  const rows = data.slice(0, MAX_IMPORT_ROWS).map((cells, i) => {
    const values: Partial<Record<ImportField, string>> = {};
    for (const [index, field] of mapping) {
      const v = cells[index]?.trim();
      if (v) values[field] = v;
    }
    return { rowNumber: i + 1, values };
  });
  return { rows, mappedHeaders, unmappedHeaders: unmapped, truncated: data.length > MAX_IMPORT_ROWS };
}

/**
 * One CSV cell. Values starting with = + - @ (or tab/CR) are prefixed with a quote so a
 * spreadsheet never evaluates them as formulas (CSV injection).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
