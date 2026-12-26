import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const isPythonCode = (f: string) => f.endsWith(".py");
export const PYTHON_DIR = "didntask-py";

/**
 * Python imports a file called sitecustomize before the app starts. This one notes which lines of the changed files run.
 * Each line costs one call, once. Files are found by content, so it does not matter where the image puts them.
 * shortcut: needs Python 3.12 or newer, and counts a one-line function as run when it is only defined.
 */
const PROBE = String.raw`
import sys, os
def _didntask():
    import hashlib, json
    mon, files = sys.monitoring, json.loads(FILES)
    names = {os.path.basename(f) for f in files.values()}
    os.makedirs(OUT, exist_ok=True)
    fd = os.open(OUT + "/python.txt", os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o666)
    note = lambda *what: os.write(fd, (json.dumps(what) + "\n").encode())
    note("python")
    owners = {}
    def owner(path):
        if path not in owners:
            owners[path] = None
            if os.path.basename(path) in names:
                try:
                    with open(path, "rb") as f: owners[path] = files.get(hashlib.sha256(f.read()).hexdigest())
                except OSError: pass
        return owners[path]
    def lines(code, inner=False):
        found = {l for _, _, l in code.co_lines() if l and not (inner and l == code.co_firstlineno)}
        for c in code.co_consts:
            if hasattr(c, "co_lines"): found |= lines(c, True)
        return found
    def started(code, offset):
        f = owner(code.co_filename)
        if f:
            if code.co_name == "<module>": note("has", f, sorted(lines(code)))
            mon.set_local_events(4, code, mon.events.LINE)
        return mon.DISABLE
    def line(code, n):
        note("ran", owner(code.co_filename), n)
        return mon.DISABLE
    mon.use_tool_id(4, "didntask")
    mon.register_callback(4, mon.events.PY_START, started)
    mon.register_callback(4, mon.events.LINE, line)
    mon.set_events(4, mon.events.PY_START)
if hasattr(sys, "monitoring"):
    try: _didntask()
    except Exception: pass
# Let the image's own sitecustomize run too.
sys.path[:] = [p for p in sys.path if os.path.basename(p) != "didntask-py"]
_ours = sys.modules.pop("sitecustomize", None)
try: import sitecustomize
except ImportError: pass
if _ours: sys.modules.setdefault("sitecustomize", _ours)
`;

/** Writes the folder that goes into the app's container. Null when no Python file changed. */
export async function pythonProbe(files: string[], dirs: string[], to: string, out: string): Promise<string | null> {
  const known: Record<string, string> = {};
  for (const f of files.filter(isPythonCode)) for (const d of dirs) {
    const text = await readFile(join(d, f)).catch(() => null);
    if (text?.length) known[createHash("sha256").update(text).digest("hex")] = f;
  }
  if (!Object.keys(known).length) return null;
  const dir = join(to, PYTHON_DIR);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "sitecustomize.py"), `FILES = ${JSON.stringify(JSON.stringify(known))}\nOUT = ${JSON.stringify(out)}\n${PROBE}`);
  return dir;
}

/** Reads the notes back: changed file -> its lines that never ran. Null when no Python 3.12+ wrote any. */
export function readNotes(text: string): Map<string, number[]> | null {
  const has = new Map<string, number[]>(), ran = new Set<string>();
  let python = false;
  for (const l of text.split("\n")) {
    let n: [string, string, unknown];
    try { n = JSON.parse(l) as typeof n; } catch { continue; }
    if (n[0] === "python") python = true;
    if (n[0] === "has") has.set(n[1], n[2] as number[]);
    if (n[0] === "ran") ran.add(`${n[1]}:${n[2] as number}`);
  }
  return python ? new Map([...has].map(([f, lines]) => [f, lines.filter(x => !ran.has(`${f}:${x}`))])) : null;
}
