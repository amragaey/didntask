import type { Json, Obj, Write } from "./types.ts";

const NUMBER = /^(smallint|integer|real|double precision|bigint|oid)$/;

function value(type: string, raw: string | null): Json {
  if (raw === null) return null;
  if (NUMBER.test(type)) { const n = Number(raw); return Number.isFinite(n) && (Number.isSafeInteger(n) || !/^-?\d+$/.test(raw)) ? n : raw; }
  if (type === "boolean") return raw === "true" || raw === "t";
  if (type === "json" || type === "jsonb") { try { return JSON.parse(raw) as Json; } catch { return raw; } }
  return raw;
}

/** Parses one line from Postgres's test_decoding plugin. Returns null for BEGIN and COMMIT. */
export function parseChange(line: string): Write | null {
  const head = /^table ((?:"(?:[^"]|"")+"|[^.":]+)\.(?:"(?:[^"]|"")+"|[^":]+)): (INSERT|UPDATE|DELETE): /.exec(line);
  if (!head) return null;
  let i = head[0].length;
  const readRow = (): Obj | null => {
    if (line.startsWith("(no-tuple-data)", i)) { i += 15; return null; }
    const row: Obj = {};
    while (i < line.length && !line.startsWith("new-tuple: ", i)) {
      let name = "";
      if (line[i] === '"') { i++; for (;;) { if (line[i] === '"' && line[i + 1] === '"') { name += '"'; i += 2; } else if (line[i] === '"' || i >= line.length) { i++; break; } else name += line[i++]; } }
      else while (i < line.length && line[i] !== "[") name += line[i++];
      i++; // [
      let type = "", depth = 0;
      for (; i < line.length && !(line[i] === "]" && depth === 0); i++) { if (line[i] === "[") depth++; if (line[i] === "]") depth--; type += line[i]; }
      i += 2; // ]:
      let raw: string | null = "";
      if (line[i] === "'") { i++; for (;;) { if (line[i] === "'" && line[i + 1] === "'") { raw += "'"; i += 2; } else if (line[i] === "'" || i >= line.length) { i++; break; } else raw += line[i++]; } }
      else { while (i < line.length && line[i] !== " ") raw += line[i++]; if (raw === "null") raw = null; }
      i++; // space
      row[name] = value(type, raw);
    }
    return row;
  };
  const op = head[2]!.toLowerCase() as Write["op"], table = head[1]!.replace(/^public\./, "");
  if (op === "insert") return { table, op, before: null, after: readRow() };
  if (op === "delete") return { table, op, before: readRow(), after: null };
  let before: Obj | null = null;
  if (line.startsWith("old-key: ", i)) { i += 9; before = readRow(); }
  if (line.startsWith("new-tuple: ", i)) i += 11;
  return { table, op, before, after: readRow() };
}
