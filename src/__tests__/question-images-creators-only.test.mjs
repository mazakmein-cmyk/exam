/**
 * QUESTION IMAGES: CREATORS ONLY, ANY FILE TYPE AND SIZE
 * (20261209010000_question_images_creators_only.sql)
 *
 * Run with: node src/__tests__/question-images-creators-only.test.mjs
 *
 * Replays the whole migration chain in PGlite (helpers/fullChainDb.mjs) and pins:
 *
 *   [1] before the fix a student account can upload into question-images
 *   [2] the fix leaves the bucket with no file-type or size limit (owner:
 *       creators upload anything), keeps it public, and applies twice
 *   [3] a creator, and an older account with no type (who can also create
 *       exams), still upload and replace their own images
 *   [4] a student cannot upload or replace; nobody writes into someone
 *       else's folder; a signed-out visitor cannot write at all
 *   [5] viewing and deleting your own file are unchanged
 *   [6] the file refuses to finish while another storage rule would let
 *       people write to the bucket
 *   [7] the security check in docs/security-hardening.md stays all PASS
 *   [8] every screen that uploads question images is a creator screen
 *
 * PGlite is optional (not in package.json). Without it this file prints one
 * SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { buildFullChain } from "./helpers/fullChainDb.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIX = "20261209010000_question_images_creators_only.sql";

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message || "Assertion failed");
}
const show = (v) => JSON.stringify(v);

console.log("\n🖼  Question images: creators only, any file type and size\n");

const h = await buildFullChain({ stopBefore: FIX });
const q = async (sql, params = []) => (await h.db.query(sql, params)).rows;

await test("[0] every migration before the fix applies", () => {
  assert(h.failed.length === 0, "\n       " + h.failed.join("\n       "));
});

const creator = await h.mkUser("img-creator@example.in", { meta: { user_type: "creator" } });
const legacy = await h.mkUser("img-legacy@example.in", { meta: {} });
const student = await h.mkUser("img-student@example.in");

let n = 0;
const upload = (who, folder = who.uid) =>
  h.as(who, () =>
    h.tryq(
      "INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('question-images', $1, $2) RETURNING name",
      [`${folder}/pic-${++n}.png`, who === "anon" ? null : who.uid]
    )
  );
const replace = (who, name) =>
  h.as(who, () =>
    h.tryq(
      "UPDATE storage.objects SET updated_at = now() WHERE bucket_id = 'question-images' AND name = $1 RETURNING name",
      [name]
    )
  );

// ── [1] the hole ─────────────────────────────────────────────────────────────
console.log("[1] Before the fix");
let studentOld = null;
await test("[1] a student account can upload into the public bucket", async () => {
  const r = await upload(student);
  assert(r.ok && r.rows.length === 1, show(r));
  studentOld = r.rows[0].name;
});

// ── [2] the fix ──────────────────────────────────────────────────────────────
console.log("\n[2] The fix");
await test("[2] it applies, applies again, and its self-check runs to the end", async () => {
  const a = await h.applyFile(FIX);
  const b = await h.applyFile(FIX);
  const done = (x) => x.some((m) => m.startsWith("Question images locked down"));
  assert(done(a) && done(b), show({ a, b }));
});

await test("[2] no file-type or size limit, and still public", async () => {
  const [b] = await q("SELECT public, file_size_limit::int AS size, allowed_mime_types AS types FROM storage.buckets WHERE id = 'question-images'");
  assert(b.public === true && b.size === null, show(b));
  assert(b.types === null, "a file-type list is set: " + show(b.types));
});

// ── [3] who still uploads ────────────────────────────────────────────────────
console.log("\n[3] Who still uploads");
for (const [label, who] of [["a creator", creator], ["an older account with no type", legacy]]) {
  await test(`[3] ${label} uploads and replaces their own image`, async () => {
    const r = await upload(who);
    assert(r.ok && r.rows.length === 1, show(r));
    const u = await replace(who, r.rows[0].name);
    assert(u.ok && u.rows.length === 1, show(u));
  });
}

// ── [4] who cannot ───────────────────────────────────────────────────────────
console.log("\n[4] Who cannot");
await test("[4] a student cannot upload", async () => {
  const r = await upload(student);
  assert(!r.ok && r.code === "42501", show(r));
});
await test("[4] a student cannot replace even a file they uploaded before", async () => {
  const u = await replace(student, studentOld);
  assert(u.ok && u.rows.length === 0, show(u));
});
await test("[4] a creator cannot write into someone else's folder", async () => {
  const r = await upload(creator, legacy.uid);
  assert(!r.ok && r.code === "42501", show(r));
});
await test("[4] a signed-out visitor cannot write at all", async () => {
  const r = await upload("anon", "anything");
  assert(!r.ok, show(r));
});

// ── [5] unchanged ────────────────────────────────────────────────────────────
console.log("\n[5] Unchanged");
await test("[5] a creator still lists their own images", async () => {
  const r = await h.as(creator, () =>
    h.tryq("SELECT name FROM storage.objects WHERE bucket_id = 'question-images'")
  );
  assert(r.ok && r.rows.length >= 1 && r.rows.every((x) => x.name.startsWith(creator.uid + "/")), show(r));
});
await test("[5] anyone may still delete their own file", async () => {
  const r = await h.as(student, () =>
    h.tryq("DELETE FROM storage.objects WHERE bucket_id = 'question-images' AND name = $1 RETURNING name", [studentOld])
  );
  assert(r.ok && r.rows.length === 1, show(r));
});

// ── [6] the guard ────────────────────────────────────────────────────────────
console.log("\n[6] The file's guard");
for (const [label, policy] of [
  [
    "another rule naming the bucket",
    `CREATE POLICY "stray upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'question-images')`,
  ],
  [
    "a rule that names no bucket",
    `CREATE POLICY "stray upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL)`,
  ],
]) {
  await test(`[6] it stops, naming the rule, when ${label} lets people write`, async () => {
    await h.db.exec(policy);
    let msg = "";
    try {
      await h.applyFile(FIX);
    } catch (e) {
      msg = e.message;
    } finally {
      await h.db.exec("ROLLBACK").catch(() => {});
      await h.db.exec(`DROP POLICY IF EXISTS "stray upload" ON storage.objects`);
    }
    assert(/stray upload/.test(msg), "the file went ahead: " + show(msg));
  });
}

// ── [7] the security check ───────────────────────────────────────────────────
console.log("\n[7] The security check");
await test("[7] the read-only check in docs/security-hardening.md stays all PASS", async () => {
  const doc = readFileSync(resolve(ROOT, "docs/security-hardening.md"), "utf8").replace(/\r\n/g, "\n");
  const step2 = doc.slice(doc.indexOf("## Step 2"));
  const sql = /```sql\n([\s\S]*?)```/.exec(step2)?.[1];
  assert(sql, "Step 2 query not found");
  const rows = await q(sql);
  const bad = rows.filter((r) => r.result !== "PASS");
  assert(rows.length >= 11 && bad.length === 0, show(bad.length ? bad : rows.length));
});

await h.close();

// ── [8] the screens ──────────────────────────────────────────────────────────
console.log("\n[8] The screens that upload");
await test("[8] only creator screens upload question images", () => {
  const callers = [
    "src/components/AiPdfImportDialog.tsx",
    "src/components/JsonUploadDialog.tsx",
    "src/pages/ExamDetail.tsx",
    "src/pages/LiveExamDetail.tsx",
    "src/pages/ManualFixEditor.tsx",
  ];
  const app = readFileSync(resolve(ROOT, "src/App.tsx"), "utf8");
  for (const c of callers) {
    const src = readFileSync(resolve(ROOT, c), "utf8");
    assert(/uploadQuestionImage|from\("question-images"\)/.test(src), `${c} no longer uploads: update this list`);
  }
  assert(app.length > 0, "App.tsx unreadable");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  for (const f of failures) console.log(`  ✗ ${f.name}\n    ${f.error}`);
  process.exit(1);
}
