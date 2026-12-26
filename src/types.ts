export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };

/** One request to replay, and where it came from. */
export interface Step {
  id: string; // scenario name and position, e.g. "refunds/3"
  scenario: string;
  source: string; // e.g. "request file"
  method: string;
  path: string; // may contain {name} placeholders
  headers: Record<string, string>;
  body?: Json;
  expect?: number;
  save: Record<string, string>; // name -> path in the JSON response
}

export type Outcome = "completed" | "timeout" | "app_crashed" | "not_replayed";
export interface Write { table: string; op: "insert" | "update" | "delete"; before: Obj | null; after: Obj | null }
export interface Call { service: string; method: string; path: string; body: Json; answered: boolean }

/** Everything one request caused. */
export interface Observation {
  outcome: Outcome;
  sentAt: number;
  /** When the answer arrived. Missing if none did. */
  doneAt?: number;
  status: number | null;
  headers: Record<string, string>;
  body: Json;
  bodyKind: "json" | "text" | "empty";
  writes: Write[];
  calls: Call[];
  settled: boolean;
}

export interface Recording {
  startup: Observation; // writes and calls before the first request
  steps: Observation[];
  blockedHosts: string[];
  tablesCreatedWhileRunning: string[];
  counters: string[]; // the database's ID counters at the start of each scenario
  log: string;
}

export type DiffKind = "changed" | "added" | "removed" | "order" | "inconsistent";
export interface Difference { step: string; at: string; kind: DiffKind; old: Json; new: Json }

export interface Change {
  id: string;
  fingerprint: string;
  requests: string[];
  differences: Difference[];
  cause: { edits: string[]; strength: "proven" | "unknown" };
  label: "asked" | "unasked" | "unclear"; // the judgment milestone adds "as_asked" and "not_asked"
  /** The word of the request that ties it to every affected request. */
  about?: string;
  judgedBy: "names" | "none";
}

export interface Gap { rank: number; text: string }
export interface Result {
  version: 1;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
  task: string | null;
  /** Where the task text came from, shown on the card. */
  taskFrom?: string;
  requests: { id: string; method: string; path: string; result: "identical" | "partly" | "changed" | "same_error" | "failed"; why?: string }[];
  changes: Change[];
  gaps: Gap[];
  seconds: number;
}

/** Something that stops the whole check. Never reported as a pass. */
export class CouldNotCheck extends Error {
  detail: string;
  constructor(message: string, detail = "") { super(message); this.detail = detail; }
}
