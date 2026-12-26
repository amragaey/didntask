import { diffKey, general } from "./compare.ts";
import { editName, type Hunk } from "./git.ts";
import type { Difference } from "./types.ts";

export interface Group { differences: Difference[]; edits: string[]; strength: "proven" | "unknown" }
/** Replays the new version with these edits put back. */
export type Attempt = (hunks: Hunk[]) => Promise<Difference[] | "failed" | "no time">;

const what = (d: Difference) => `${general(d.at)} ${d.kind}`;
interface Cause { hunks: Hunk[]; gone: Set<string> }

/** Many edits that are all of a file's edits are shown as that file. */
const names = (hs: Hunk[], all: Hunk[]) => [...Map.groupBy(hs, h => h.file)].flatMap(([f, own]) => (own.length > 3 && own.length === all.filter(h => h.file === f).length ? [`${f} (all ${own.length} edits)`] : own.map(editName)));

/**
 * Puts edits back one at a time. Differences that disappear were caused by that edit.
 * Edits that break the app when put back alone are tried together with the ones that break it the same way.
 */
export async function findCauses(diffs: Difference[], hunks: Hunk[], attempt: Attempt, parallel: (jobs: (() => Promise<void>)[]) => Promise<unknown>): Promise<Group[]> {
  const all = new Map(diffs.map(d => [diffKey(d), d]));
  const causes: Cause[] = [];
  if (hunks.length === 1) causes.push({ hunks, gone: new Set(all.keys()) });
  else if (hunks.length > 1) {
    const linked: { hunks: Hunk[]; sign: string }[] = [];
    const test = async (hs: Hunk[], fail: (sign: string) => void, found = causes, seen = new Set<string>()) => {
      const after = await attempt(hs);
      if (after === "no time") return;
      if (after === "failed") return fail("does not run");
      const keys = new Set(after.map(diffKey)), gone = new Set([...all.keys()].filter(k => !keys.has(k)));
      // A request that answers like the old version again can reveal effects its old failure was hiding.
      // Anywhere else, a new difference means putting these edits back broke something.
      const restored = new Set([...gone].map(k => all.get(k)!).filter(d => d.at === "response.status" || d.at === "outcome").map(d => d.step));
      const added = after.filter(d => !all.has(diffKey(d)) && !restored.has(d.step) && !seen.has(what(d))).map(diffKey).sort();
      if (added.length) return fail(added.join("\n"));
      if (gone.size) found.push({ hunks: hs, gone });
    };
    await parallel(hunks.map(h => () => test([h], sign => linked.push({ hunks: [h], sign }))));
    const left: Hunk[] = [];
    await parallel([...Map.groupBy(linked, l => l.sign).values()].map(same => async () => {
      const hs = same.flatMap(s => s.hunks);
      if (hs.length < 2) left.push(...hs); else await test(hs, () => left.push(...hs));
    }));
    if (left.length > 1 && left.length < hunks.length) await test(left, () => {});
    // An edit can hide behind one already found: undoing it alone changes nothing, or breaks the request.
    const known = [...causes], base = [...new Set(known.flatMap(c => c.hunks))], explained = new Set(known.flatMap(c => [...c.gone]));
    const more = (c: Cause) => [...c.gone].some(k => !explained.has(k));
    if (known.length && explained.size < all.size) await parallel(hunks.filter(h => !base.includes(h)).map(h => async () => {
      const hit: Cause[] = [];
      await test([...base, h], () => {}, hit);
      if (hit.some(more)) for (const c of known) {
        const pair: Cause[] = [];
        // Undoing these may show what the other edits do in one more place. A request that breaks still counts.
        const seen = new Set(known.filter(k => k !== c).flatMap(k => [...k.gone].map(x => all.get(x)!)).filter(d => d.at !== "response.status" && d.at !== "outcome").map(what));
        await test([...c.hunks, h], () => {}, pair, seen);
        if (pair.some(more)) { causes.push(...pair); return; }
      }
    }));
    // The edits in one file often only work together, so undo the whole file. When it is the only file, it must be the cause.
    const open = () => new Set([...all.keys()].filter(k => !causes.some(c => c.gone.has(k)))), files = [...Map.groupBy(hunks, h => h.file).values()];
    if (open().size && files.length === 1) causes.push({ hunks, gone: open() });
    else if (open().size) {
      const unexplained = open(), whole: Cause[] = [];
      await parallel(files.filter(f => f.length > 1).map(f => () => test(f, () => {}, whole)));
      for (const c of whole) if ([...c.gone].some(k => unexplained.has(k))) causes.push({ hunks: c.hunks, gone: new Set([...c.gone].filter(k => unexplained.has(k))) });
    }
  }
  // Causes that explain the same difference belong together.
  const merged: Cause[] = [];
  for (const c of causes) {
    const touching = merged.filter(m => [...m.gone].some(k => c.gone.has(k)));
    const one: Cause = { hunks: [...new Set([...touching.flatMap(t => t.hunks), ...c.hunks])], gone: new Set([...touching.flatMap(t => [...t.gone]), ...c.gone]) };
    merged.splice(0, merged.length, ...merged.filter(m => !touching.includes(m)), one);
  }
  const order = (h: Hunk) => hunks.indexOf(h), first = (m: Cause) => Math.min(...m.hunks.map(order));
  const groups: Group[] = merged.toSorted((a, b) => first(a) - first(b)).map(m => ({ differences: diffs.filter(d => m.gone.has(diffKey(d))), edits: names(m.hunks.toSorted((a, b) => order(a) - order(b)), hunks), strength: "proven" }));
  // Anything unexplained stays separate: same effect on the same requests, cause unknown.
  const rest = diffs.filter(d => !merged.some(m => m.gone.has(diffKey(d))));
  const effects = [...Map.groupBy(rest, what).values()];
  for (const ds of Map.groupBy(effects, e => [...new Set(e.map(d => d.step))].join("|")).values()) groups.push({ differences: ds.flat(), edits: [], strength: "unknown" });
  return groups;
}
