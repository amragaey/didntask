import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig } from "../../src/config.ts";
import { Sandbox } from "../../src/sandbox.ts";

test("many copies at once: each login owns its own copy and can't reach another", async () => {
  const box = new Sandbox(parseConfig("app: { port: 1 }\ndatabase: {}"));
  try {
    await box.open();
    const template = await box.createDatabase();
    await box.inside(template.name, c => c.query("CREATE TABLE t (id serial PRIMARY KEY); INSERT INTO t DEFAULT VALUES"), template);
    for (let round = 0; round < 3; round++) {
      const copies = await Promise.all(Array.from({ length: 12 }, () => box.createDatabase(template)));
      await Promise.all(copies.map(c => box.inside(c.name, x => x.query("INSERT INTO t DEFAULT VALUES; ALTER TABLE t ADD COLUMN n int"), c)));
      await assert.rejects(box.inside(copies[0]!.name, x => x.query("SELECT 1"), copies[1]), /permission denied/);
      await assert.rejects(box.inside(template.name, x => x.query("SELECT 1"), copies[1]), /permission denied/);
    }
    const rows = await box.inside(template.name, c => c.query("SELECT * FROM t"));
    assert.deepEqual(rows.rows, [{ id: 1 }]);
  } finally { await box.close(); }
});
