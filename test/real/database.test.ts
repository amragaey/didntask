import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig } from "../../src/config.ts";
import { Sandbox } from "../../src/sandbox.ts";

test("many copies at once: each login owns only its own copy, and the template belongs to none", async () => {
  const box = new Sandbox(parseConfig("app: { port: 1 }\ndatabase: {}"));
  try {
    await box.open();
    // Copies can only collide the first time a template is used, so every round gets a new one.
    for (let round = 0; round < 15; round++) {
      const template = await box.createDatabase();
      await box.inside(template.name, c => c.query("CREATE TABLE t (id serial PRIMARY KEY); INSERT INTO t DEFAULT VALUES"), template);
      const copies = await Promise.all(Array.from({ length: 6 }, () => box.createDatabase(template)));
      await Promise.all(copies.map(c => box.inside(c.name, x => x.query("INSERT INTO t DEFAULT VALUES; ALTER TABLE t ADD COLUMN n int"), c)));
      await assert.rejects(box.inside(copies[0]!.name, x => x.query("SELECT 1"), copies[1]), /permission denied/);
      const { rows } = await box.inside(template.name, c => c.query("SELECT pg_get_userbyid(datdba) AS owner, (SELECT count(*)::int FROM t) AS rows FROM pg_database WHERE datname = current_database()"));
      assert.deepEqual(rows, [{ owner: "postgres", rows: 1 }]);
    }
  } finally { await box.close(); }
});
