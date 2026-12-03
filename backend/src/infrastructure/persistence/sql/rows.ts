/** Mapping between snake_case rows and the camelCase record types the services already use. */

const toCamel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const toSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Row → record: camelCase keys, timestamps as ISO strings, SQL NULL as `undefined` (absent). */
export function fromRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null) continue;
    out[toCamel(k)] = v instanceof Date ? v.toISOString() : v;
  }
  return out as T;
}

/**
 * Picks the allowed fields from a record and returns snake_case columns and values.
 * Unknown keys are dropped, so callers can never write columns they did not intend to.
 * `undefined` values are skipped; `null` is written as SQL NULL.
 */
export function toColumns(data: Record<string, unknown>, allowed: readonly string[]): { cols: string[]; vals: unknown[] } {
  const cols: string[] = [];
  const vals: unknown[] = [];
  for (const key of allowed) {
    if (!(key in data) || data[key] === undefined) continue;
    cols.push(toSnake(key));
    vals.push(data[key]);
  }
  return { cols, vals };
}

export function insertSql(table: string, cols: string[]): string {
  const ph = cols.map((_, i) => `$${i + 1}`).join(", ");
  return `insert into public.${table} (${cols.join(", ")}) values (${ph}) returning *`;
}

/** `set a = $n, b = $n+1 …` starting at parameter index `start`. */
export function setClause(cols: string[], start: number): string {
  return cols.map((c, i) => `${c} = $${start + i}`).join(", ");
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}
