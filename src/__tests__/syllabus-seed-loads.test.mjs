/**
 * EVERY STARTER SYLLABUS LOADS, WHOLE, AND ONLY ONCE
 *
 * Run:  node src/__tests__/syllabus-seed-loads.test.mjs
 *
 * src/data/syllabusSeed/*.json are written by a separate workflow and loaded
 * by an admin with one click (admin_syllabus_seed). A file can look fine and
 * still lose entries on the way in: two names in one chapter that the
 * canonical key (syllabus_norm_key) folds into one ("Time and Work" / "Work
 * and Time"), a name whose key is empty (all punctuation, Devanagari), a name
 * over 120 characters. This test loads every file into the REAL migration in
 * PGlite and demands that
 *
 *   - `created` equals the number of nodes in the file (every subject,
 *     chapter and topic; the exam root is not counted by the RPC) — so nothing
 *     was folded or refused — and the root then holds exactly those nodes;
 *   - a second load creates nothing (the loader is idempotent).
 *
 * Zero seed files is not a failure (they may not have been generated yet): the
 * test says so loudly and passes. Needs PGlite; SKIPs and exits 0 without it.
 */

import { readdirSync, readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createHarness } from "./helpers/pgliteHarness.mjs";

const SEED_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../data/syllabusSeed");

let files = [];
try {
  files = readdirSync(SEED_DIR).filter((f) => f.endsWith(".json")).sort();
} catch {
  files = [];
}

console.log("\n  Starter syllabi load through admin_syllabus_seed\n");
if (!files.length) {
  console.log("  ⚠️  ═══════════════════════════════════════════════════════════════");
  console.log(`  ⚠️  NO SEED FILES in ${SEED_DIR} — nothing to load, nothing proven.`);
  console.log("  ⚠️  ═══════════════════════════════════════════════════════════════");
  console.log("\n  0 passed, 0 failed");
  process.exit(0);
}

const h = await createHarness();

let passed = 0;
let failed = 0;
const failures = [];

/**
 * Nodes in one seed file: its subjects, chapters and topics. The exam root is
 * not counted — admin_syllabus_seed counts the entries of p_tree only (its own
 * header comment says so), and the root is checked separately below.
 */
function countNodes(subjects) {
  let n = 0;
  for (const s of subjects) {
    n++;
    for (const c of s.chapters ?? []) n += 1 + (c.topics ?? []).length;
  }
  return n;
}

for (const file of files) {
  try {
    const seed = JSON.parse(readFileSync(resolve(SEED_DIR, file), "utf8").replace(/^﻿/, ""));
    if (!seed || typeof seed.exam !== "string" || !Array.isArray(seed.subjects)) {
      throw new Error("not a seed file: needs { exam: string, subjects: [...] }");
    }
    const expected = countNodes(seed.subjects);
    const first = await h.asAdmin(() => h.rpc("admin_syllabus_seed", { p_exam: seed.exam, p_tree: seed.subjects }));
    if (Number(first?.created) !== expected) {
      throw new Error(
        `first load created ${first?.created} (existing ${first?.existing}), the file has ${expected} nodes — ` +
          "two names fold to one key, or a name is invalid"
      );
    }
    const second = await h.asAdmin(() => h.rpc("admin_syllabus_seed", { p_exam: seed.exam, p_tree: seed.subjects }));
    if (Number(second?.created) !== 0) throw new Error(`second load created ${second?.created}, expected 0`);
    if (Number(second?.existing) !== expected) {
      throw new Error(`second load found ${second?.existing} existing, expected ${expected}`);
    }
    const stored = await h.asOwner(() =>
      h.one(
        `SELECT count(*)::int AS nodes, count(*) FILTER (WHERE review_status <> 'approved' OR origin <> 'seed')::int AS odd
         FROM public.syllabus_nodes n
         WHERE n.root_id = (SELECT id FROM public.syllabus_nodes WHERE parent_id IS NULL
                             AND norm_key = public.syllabus_norm_key($1))`,
        [seed.exam]
      )
    );
    if (stored?.nodes !== expected + 1) throw new Error(`the root holds ${stored?.nodes} nodes, expected ${expected} + the root`);
    if (stored.odd !== 0) throw new Error(`${stored.odd} node(s) are not approved seed entries`);
    console.log(`  ✅ ${file}: ${seed.exam} — ${expected} nodes, reload creates 0`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${file}: ${e?.message ?? e}`);
    failed++;
    failures.push(file);
  }
}

await h.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed) {
  console.log("  failed:\n   - " + failures.join("\n   - "));
  process.exit(1);
}
