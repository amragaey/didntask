import type { Json } from "./types.ts";

// IDs and dates that can sit inside a longer string, such as "/refunds/<uuid>".
const TOKEN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d(?::?\d\d)?)?/gi;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YEARS = 20 * 365 * 864e5;
export const TIME_TOLERANCE_MS = 2000;

/** Which random ID in one run stands for which in the other. Must stay one-to-one. */
export class Pairing {
  ab = new Map<string, string>();
  ba = new Map<string, string>();
  clone(): Pairing { const p = new Pairing(); p.ab = new Map(this.ab); p.ba = new Map(this.ba); return p; }
  match(a: string, b: string): boolean {
    const x = this.ab.get(a), y = this.ba.get(b);
    if (x === undefined && y === undefined) { this.ab.set(a, b); this.ba.set(b, a); return true; }
    return x === b && y === a;
  }
}

/** Request times so far in each run. Times are compared by their distance from these. */
export interface Clock { a: number[]; b: number[] }

export function parseTime(v: Json, near: number): number | null {
  if (typeof v === "string") {
    const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d(?:\.\d+)?)(Z|[+-]\d\d(?::?\d\d)?)?$/i.exec(v);
    if (!m) return null;
    let zone = m[3] ?? "Z";
    if (/^[+-]\d\d$/.test(zone)) zone += ":00";
    if (/^[+-]\d{4}$/.test(zone)) zone = zone.slice(0, 3) + ":" + zone.slice(3);
    const t = Date.parse(`${m[1]}T${m[2]!.replace(/(\.\d{3})\d+/, "$1")}${zone}`);
    return Number.isNaN(t) ? null : t;
  }
  if (typeof v === "number") for (const t of [v, v * 1000]) if (Math.abs(t - near) < YEARS && t > 1e11) return t;
  return null;
}

function sameMoment(ta: number, tb: number, clock: Clock): boolean {
  return clock.a.some((a, i) => clock.b[i] !== undefined && Math.abs((ta - a) - (tb - clock.b[i]!)) <= TIME_TOLERANCE_MS);
}

/** True when two different values are the same apart from random IDs and the passing of time. */
export function equivalent(a: Json, b: Json, pairing: Pairing, clock: Clock): boolean {
  const near = clock.a.at(-1) ?? Date.now();
  if (typeof a === "number" && typeof b === "number") {
    const ta = parseTime(a, near), tb = parseTime(b, near);
    return ta !== null && tb !== null && sameMoment(ta, tb, clock);
  }
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.replace(TOKEN, "\0") !== b.replace(TOKEN, "\0")) return false;
  const xs = a.match(TOKEN) ?? [], ys = b.match(TOKEN) ?? [];
  if (!xs.length) return false;
  return xs.every((x, i) => {
    const y = ys[i]!, tx = parseTime(x, near), ty = parseTime(y, near);
    if (tx !== null && ty !== null) return tx === ty || sameMoment(tx, ty, clock);
    return tx === null && ty === null && pairing.match(x.toLowerCase(), y.toLowerCase());
  });
}

// A measured amount, such as "00:00:00.0529" or "0.0529". Its length changes by chance, so it is never a code.
const MEASURED = /^-?(?:\d+:\d\d:\d\d(?:\.\d+)?|\d+\.\d+)$/;

/** A random-looking code that is not a UUID, such as "ref_9fK2mQ7x". */
export function opaque(a: Json, b: Json): boolean {
  return typeof a === "string" && typeof b === "string" && a.length >= 8 && a.length === b.length && !MEASURED.test(a) && !/\s/.test(a + b) && /\d/.test(a + b);
}
