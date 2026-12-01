/**
 * QUESTION TOPICS — THE SQL IS EXECUTED HERE, NOT READ
 *
 * Run with: node src/__tests__/question-topics-db.test.mjs
 *
 * WHY THIS FILE EXISTS
 * Every other migration test in this project reads SQL as text, because
 * migrations are pasted by hand and nothing here could run them. Text cannot
 * see a plpgsql body that raises the first time control reaches a statement —
 * two function bodies shipped that way for eight migrations. Question topics is
 * mostly logic that lives in the database (a queue, leases, a recursive merge),
 * so this file boots a real Postgres (PGlite, WebAssembly) with Supabase's
 * roles and default privileges, runs
 *
 *     supabase/migrations/20261129000000_question_topics.sql
 *     supabase/migrations/20261129010000_topic_tagger_cron.sql
 *
 * twice each, and then USES what they install.
 *
 * WHAT IT PINS
 *   [1] both files apply, twice, and their own self-checks run end to end
 *   [2] the canonical key agrees with its JavaScript reference, byte for byte
 *   [3] the tree's rules are enforced by the database
 *   [4] who may call what — every function, both directions
 *   [5] nothing here can break a creator's save (browser role, real RLS)
 *   [6] the worker: reconcile, begin, claim, apply, release, finish
 *   [7] the creator's two functions
 *   [8] every admin function, including the recursive merge
 *   [9] the scheduler tick, against stand-in cron and net schemas
 *
 * WHAT IT CANNOT PIN
 * PGlite is PostgreSQL 19 and production is 15: syntax newer than 15 passes
 * here silently (question-topics-sql.test.mjs carries those checks, and the
 * migration's closing self-check re-runs the same paths at paste time). And it
 * is one connection, so nothing below says what two transactions do to each
 * other — SKIP LOCKED is exercised, not raced.
 *
 * PGlite is optional (it is not in package.json). Without it this file prints
 * one SKIP line and exits 0:   npm i --no-save @electric-sql/pglite
 */

import {
  createHarness,
  normKeyReference,
  readMigration,
  NORM_KEY_IRREGULARS,
  NORM_KEY_STOP_WORDS,
  QUESTION_TOPICS_MIGRATION,
  TOPIC_TAGGER_CRON_MIGRATION,
} from "./helpers/pgliteHarness.mjs";

let passed = 0;
let failed = 0;
const failures = [];

// Async on purpose, and every call site awaits it: a runner that only calls
// fn() counts every rejected promise as a pass.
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

// jsonb stores object keys in its own order (shorter keys first), so objects
// are compared with their keys sorted; arrays keep their order.
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object" && !(v instanceof Date)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;

function eq(actual, expected, message) {
  const a = JSON.stringify(canonical(actual));
  const b = JSON.stringify(canonical(expected));
  if (a !== b) throw new Error(`${message || "Mismatch"}\n       got:  ${a}\n       want: ${b}`);
}

/** fn must reject with a message matching `pattern`; resolves to the error. */
async function rejects(fn, pattern, message) {
  let value;
  try {
    value = await fn();
  } catch (e) {
    if (!pattern.test(String(e?.message ?? e))) {
      throw new Error(`${message || "wrong error"} — got: ${e?.message ?? e}`);
    }
    return e;
  }
  throw new Error(`${message || "expected an error"} — but it succeeded with ${JSON.stringify(value)}`);
}

const sorted = (list) => [...list].sort();
const NOBODY = "00000000-0000-0000-0000-000000000000";

console.log("\nQUESTION TOPICS — THE SQL, EXECUTED\n");

const bootStarted = Date.now();
const h = await createHarness({ times: 2 }); // exits 0 with the SKIP line when PGlite is missing
console.log(`  (PGlite booted, base schema built, both migrations applied twice: ${Date.now() - bootStarted} ms)`);

// ─── shorthands ──────────────────────────────────────────────────────────────
const svc = (name, args) => h.asService(() => h.rpc(name, args));
const adm = (name, args) => h.asAdmin(() => h.rpc(name, args));
const own = (sql, params) => h.asOwner(() => h.query(sql, params));
const ownValue = (sql, params) => h.asOwner(() => h.value(sql, params));
const count = (table, where = "true", params = []) =>
  ownValue(`select count(*)::int from ${table} where ${where}`, params);
const find = (parent, name) => ownValue("select public.syllabus_find_child($1::uuid, $2)", [parent, name]);
const node = (id) => h.asOwner(() => h.one("select * from public.syllabus_nodes where id = $1", [id]));
const question = (id) =>
  h.asOwner(() => h.one("select topic_id, topic_source, text, q_no from public.parsed_questions where id = $1", [id]));
const queueRow = (id) =>
  h.asOwner(() =>
    h.one(
      `select reason, priority, attempts, last_error,
              extract(epoch from next_attempt_at - now())::float8 as due_in
       from public.question_topic_queue where question_id = $1`,
      [id]
    )
  );
const makeDue = (ids) =>
  own("update public.question_topic_queue set next_attempt_at = now() - interval '1 second' where question_id = any($1::uuid[])", [
    `{${ids.join(",")}}`,
  ]);
const uuid = () => ownValue("select gen_random_uuid()");

const creator = { email: "creator@example.com" };
const other = { email: "other@example.com" };
const unfinished = { email: "no-profile@example.com" };
creator.id = await h.createUser({ email: creator.email, grant: true });
other.id = await h.createUser({ email: other.email });
unfinished.id = await h.createUser({ email: unfinished.email, profile: false });
const asCreator = (fn) => h.asUser(creator.id, creator.email, fn);
const asOther = (fn) => h.asUser(other.id, other.email, fn);

/** Empty the feature's data between groups; accounts stay. */
async function reset() {
  await h.asOwner(() =>
    h.exec(`
      TRUNCATE public.exams CASCADE;
      DELETE FROM public.syllabus_aliases;
      DELETE FROM public.syllabus_nodes;
      TRUNCATE public.topic_tagger_runs;
      TRUNCATE public.topic_tagger_key_rest;
      TRUNCATE net.http_request_queue;
      TRUNCATE net._http_response;
      UPDATE public.topic_tagger_state
         SET enabled = true, running_until = NULL, paused_until = NULL, pause_reason = NULL,
             model_chain = NULL, model_notes = '{}'::jsonb, last_tick_at = NULL, last_request_id = NULL,
             reconciled_at = NULL;
    `)
  );
}

const JEE = [
  {
    name: "Physics",
    chapters: [
      { name: "Laws of Motion", topics: ["Friction", "Inertia"] },
      { name: "Kinematics", topics: ["Projectile Motion"] },
    ],
  },
  { name: "Mathematics", chapters: [{ name: "Matrices and Determinants", topics: ["Inverse of a Matrix"] }] },
];

/** Load JEE as "JEE Main" and resolve the ids the tests keep pointing at. */
async function seedJee(examName = "JEE Main") {
  await adm("admin_syllabus_seed", { p_exam: examName, p_tree: JEE });
  const root = await find(null, examName);
  const physics = await find(root, "Physics");
  const maths = await find(root, "Mathematics");
  const lom = await find(physics, "Laws of Motion");
  const kinematics = await find(physics, "Kinematics");
  return {
    root,
    physics,
    maths,
    lom,
    kinematics,
    friction: await find(lom, "Friction"),
    inertia: await find(lom, "Inertia"),
    projectile: await find(kinematics, "Projectile Motion"),
    matrices: await find(maths, "Matrices and Determinants"),
  };
}

/** Reconcile, start a run, claim everything due. */
async function claimAll(limit = 60) {
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  return svc("topic_tagger_claim", { p_run: NOBODY, p_limit: limit, p_lease_seconds: 300 });
}

const existing = (unit, topicId) => ({
  unit: unit.unit,
  question_ids: unit.question_ids,
  root_id: unit.root_id,
  topic_id: topicId,
});
const apply = (results) => svc("topic_tagger_apply", { p_run: NOBODY, p_results: results });

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[1] Both files apply — twice, and their self-checks run for real");

await test("each file's closing self-check ran its end-to-end half, both times", async () => {
  const schema = h.notices.filter((n) => n.startsWith("question topics installed"));
  eq(schema.length, 2, "the schema file must reach its closing notice on both pastes");
  assert(
    schema.every((n) => n.includes("run end to end")),
    `the self-check skipped its end-to-end probe, so nothing proved the worker path runs: ${schema.join(" | ")}`
  );
  const cron = h.notices.filter((n) => n.startsWith("topic tagger scheduler installed"));
  eq(cron.length, 2, "the scheduler file must reach its closing notice on both pastes");
  assert(cron.every((n) => n.includes("rolled back")), "the trial tick must be undone, not left to fire");
});

await test("the self-checks leave nothing behind", async () => {
  for (const table of [
    "public.syllabus_nodes",
    "public.syllabus_aliases",
    "public.question_topic_queue",
    "public.topic_tagger_runs",
    "public.topic_tagger_key_rest",
    "public.exams",
    "public.parsed_questions",
    "net.http_request_queue",
  ]) {
    eq(await count(table), 0, `${table} has rows the self-check should have rolled back`);
  }
  const state = await h.asOwner(() =>
    h.one("select enabled, running_until, paused_until, pause_reason, function_url from public.topic_tagger_state")
  );
  assert(state.enabled === true && state.running_until === null && state.paused_until === null, "the worker's state was changed by a self-check");
  // The creator below is the one account this file grants on purpose.
  eq(await count("public.profiles", "can_view_question_topics and id <> $1", [creator.id]), 0, "the probe's grant survived its rollback");
  eq(await ownValue("select coalesce(current_setting('request.jwt.claims', true), '')"), "", "the probe's borrowed JWT claims survived");
});

await test("re-pasting the schema file once the scheduler exists works, and never rotates the secret", async () => {
  const before = await ownValue("select secret from public.topic_tagger_state");
  assert(/^[0-9a-f]{64}$/.test(before), "the secret must be 64 hex characters");
  const seen = await h.applyMigration(QUESTION_TOPICS_MIGRATION);
  assert(seen.some((n) => n.includes("run end to end")), "third paste: the end-to-end probe did not run");
  eq(await ownValue("select secret from public.topic_tagger_state"), before, "a re-paste rotated the secret — the scheduler would be locked out until its next paste");
  eq(await count("public.topic_tagger_state"), 1, "the state table must hold exactly one row");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[2] The canonical key is the JavaScript reference, byte for byte");

const keysOf = async (names) => {
  const rows = await own(
    `select t.ord::int as ord, public.syllabus_norm_key(t.name) as key
     from jsonb_array_elements_text($1::jsonb) with ordinality as t(name, ord)
     order by t.ord`,
    [JSON.stringify(names)]
  );
  return rows.map((r) => r.key);
};

const KEY_TABLE = [
  ["Laws of Motion", "law motion"],
  ["Law of motion", "law motion"],
  ["laws of motion.", "law motion"],
  ["Time, Speed and Distance", "distanc speed tim"],
  ["Speed, Time & Distance", "distanc speed tim"],
  ["p-Block Elements", "block element p"],
  ["P Block Element", "block element p"],
  ["Vitamin A", "a vitamin"],
  ["Vitamin", "vitamin"],
  ["Newton's Laws of Motion", "law motion newton"],
  ["Newton’s Laws", "law newton"],
  ["Newton‘s `Laws`", "law newton"],
  ["A.C. Circuits", "ac circuit"],
  ["AC Circuit", "ac circuit"],
  ["Matrices & Determinants", "determinant matrix"],
  ["Maths", "mathematic"],
  ["Mathematics", "mathematic"],
  ["Physics", "physic"],
  ["Physical", "physical"],
  ["Statistics", "statistic"],
  ["Stats", "statistic"],
  ["JEE Main", "jee main"],
  ["JEE Mains", "jee main"],
  ["SSC MTS", "mts ssc"],
  ["The Solid State", "solid stat"],
  ["Classes", "class"],
  ["Bodies", "body"],
  ["Ties", "tie"],
  ["Use", "use"],
  ["Uses", "use"],
  ["Phase", "phas"],
  ["Phases", "phas"],
  ["Base", "base"],
  ["Bases", "base"],
  ["Basis", "basis"],
  ["Gas", "gas"],
  ["Gases", "gas"],
  ["Series", "series"],
  ["Analysis of Data", "analysis data"],
  ["An Apple a Day", "appl day"],
  ["a an", "an"],
  ["A", "a"],
  ["Time and Time", "tim tim"],
  ["3D Geometry", "3d geometry"],
  ["Others", "other"],
  ["The", ""],
  ["of the and", ""],
  ["", ""],
  ["   ", ""],
  ["?!", ""],
  ["गति के नियम", ""],
  ["İstanbul Kelvin", "i kelvin stanbul"],
  ["Café Éclair", "caf clair"],
];

await test(`the fixed table: ${KEY_TABLE.length} names, SQL = expected = reference`, async () => {
  const names = KEY_TABLE.map(([name]) => name);
  const sql = await keysOf(names);
  const wrong = [];
  KEY_TABLE.forEach(([name, expected], i) => {
    const ref = normKeyReference(name);
    if (ref !== expected) wrong.push(`reference("${name}") = "${ref}", table says "${expected}"`);
    if (sql[i] !== expected) wrong.push(`sql("${name}") = "${sql[i]}", expected "${expected}"`);
  });
  assert(wrong.length === 0, wrong.join("\n       "));
  eq(await ownValue("select public.syllabus_norm_key(NULL)"), "", "NULL has the empty key");
});

await test(`every irregular stem (${Object.keys(NORM_KEY_IRREGULARS).length}) and every stop-word is copied entry for entry`, async () => {
  const words = Object.keys(NORM_KEY_IRREGULARS);
  const sql = await keysOf(words);
  const wrong = words.filter((w, i) => sql[i] !== NORM_KEY_IRREGULARS[w]).map((w, i) => `${w} -> ${sql[words.indexOf(w)]}`);
  assert(wrong.length === 0, `the SQL map disagrees with the reference on: ${wrong.join(", ")}`);

  // A stop-word alone is the empty key; beside another word it disappears.
  const alone = await keysOf(NORM_KEY_STOP_WORDS);
  assert(alone.every((k) => k === ""), `a stop-word survived on its own: ${NORM_KEY_STOP_WORDS.filter((_, i) => alone[i] !== "").join(", ")}`);
  const beside = await keysOf(NORM_KEY_STOP_WORDS.map((w) => `Motion ${w} Force`));
  assert(beside.every((k) => k === "forc motion"), "a stop-word between two words must vanish");
});

/** Deterministic names built to hit every rule: irregulars, plurals, articles, punctuation, case, non-ASCII. */
function generatedNames(howMany) {
  let seed = 20261129;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const WORDS = [
    ...Object.keys(NORM_KEY_IRREGULARS),
    ...NORM_KEY_STOP_WORDS,
    "a", "an", "a", "an",
    "Motion", "Laws", "Newton's", "Newton’s", "p-Block", "d-Block", "Elements", "Time", "Speed", "Distance",
    "Work", "Energy", "Power", "Theories", "Bodies", "Glass", "Glasses", "Virus", "Viruses", "Thesis", "Ties",
    "Uses", "Use", "Phase", "Phases", "Vitamin", "A.C.", "D.C.", "3D", "2nd", "100", "H2O", "pH", "Ratios",
    "Percentages", "Profit", "Loss", "Mixtures", "Alligation", "Syllogism", "Relations", "Trees", "Tree", "Size",
    "Sizes", "Wave", "Waves", "Crisis", "Class", "Boss", "Bus", "Gas", "S", "E", "Es", "Ss", "Ies", "Flies", "Pies",
    "Q&A", "R&D", "İ", "K", "É", "ß", "Ａ", "गति", "😀", "naïve",
    "x²", "Σ", "ı",
  ];
  const JOINTS = [" ", " ", " ", " ", "  ", ", ", " - ", "-", " & ", "&", " / ", ". ", ".", "'", "’", "‘",
    "`", " (", ") ", ": ", "\t", "\n", " ", "_", " – ", " — ", "̇", "​"];
  const recase = (w) => {
    const r = rnd();
    if (r < 0.2) return w.toUpperCase();
    if (r < 0.4) return w.toLowerCase();
    return w;
  };
  const names = [];
  while (names.length < howMany) {
    const n = 1 + Math.floor(rnd() * 6);
    let name = rnd() < 0.1 ? pick(JOINTS) : "";
    for (let i = 0; i < n; i++) name += (i ? pick(JOINTS) : "") + recase(pick(WORDS));
    if (rnd() < 0.15) name += pick(JOINTS);
    names.push(name);
  }
  return names;
}

await test("600 generated names — every rule, every awkward character — agree with the reference", async () => {
  const names = generatedNames(600);
  const sql = await keysOf(names);
  const diffs = [];
  let nonEmpty = 0;
  names.forEach((name, i) => {
    const ref = normKeyReference(name);
    if (ref !== "") nonEmpty++;
    if (sql[i] !== ref) diffs.push(`${JSON.stringify(name)}: sql "${sql[i]}" vs reference "${ref}"`);
  });
  assert(diffs.length === 0, `${diffs.length} of ${names.length} differ:\n       ${diffs.slice(0, 8).join("\n       ")}`);
  assert(nonEmpty > 500, `the generator is too tame to prove anything (${nonEmpty} non-empty keys)`);
});

await test("every name in the starter-syllabus files gets the reference's key", async () => {
  const { readdirSync, readFileSync, existsSync } = await import("node:fs");
  const dir = new URL("../data/syllabusSeed/", import.meta.url);
  if (!existsSync(dir)) {
    console.log("     (no src/data/syllabusSeed yet — nothing to compare)");
    return;
  }
  const names = [];
  const walk = (v) => {
    if (typeof v === "string") names.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const k of ["name", "exam", "subjects", "chapters", "topics"]) if (k in v) walk(v[k]);
  };
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) walk(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
  const sql = await keysOf(names);
  const diffs = names.filter((n, i) => sql[i] !== normKeyReference(n));
  assert(diffs.length === 0, `${diffs.length} of ${names.length} seed names differ, e.g. ${diffs.slice(0, 5).map((d) => JSON.stringify(d)).join(", ")}`);
  console.log(`     (${names.length} seed names compared)`);
});

await test("the key does not depend on the locale: lower() here already disagrees with JavaScript", async () => {
  // The reason the function lower-cases with translate(): this database's own
  // lower() turns a dotted capital I into a plain "i", JavaScript into "i" + a
  // combining dot. Whichever a given server does, the key must not follow it.
  const viaLower = await ownValue("select lower(chr(304))");
  const viaJs = "İ".toLowerCase();
  eq(await ownValue("select public.syllabus_norm_key(chr(304) || 'x')"), normKeyReference("İx"), "dotted capital I");
  eq(normKeyReference("İx"), "i x", "the reference splits at the combining dot");
  assert(viaJs.length === 2, "JavaScript lower-cases U+0130 to two code units");
  console.log(`     (this database: lower(U+0130) has ${[...viaLower].length} character(s); JavaScript: ${[...viaJs].length})`);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[3] The tree's rules are the database's, not the caller's");
await reset();

await test("level and root are derived from the parent; names are trimmed and collapsed", async () => {
  const root = await ownValue("insert into public.syllabus_nodes (name) values ('  JEE   Main ') returning id");
  const r = await node(root);
  eq([r.level, r.root_id, r.parent_id, r.name, r.norm_key], [1, root, null, "JEE Main", "jee main"], "an exam root");
  eq([r.origin, r.review_status], ["admin", "approved"], "defaults");

  // The caller lies about level and root; the trigger does not listen.
  const subject = await ownValue(
    "insert into public.syllabus_nodes (parent_id, name, level, root_id) values ($1, E'Physics\\t ', 4, $2) returning id",
    [root, await uuid()]
  );
  const s = await node(subject);
  eq([s.level, s.root_id, s.name], [2, root, "Physics"], "a subject under it");

  const chapter = await ownValue("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Laws of Motion') returning id", [subject]);
  const topic = await ownValue("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Friction') returning id", [chapter]);
  eq([(await node(chapter)).level, (await node(topic)).level, (await node(topic)).root_id], [3, 4, root], "chapter and topic");

  await rejects(
    () => own("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Static Friction')", [topic]),
    /SYLLABUS_TOO_DEEP/,
    "a fifth level must be refused"
  );
  const ghost = await uuid();
  await rejects(
    () => own("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Orphan')", [ghost]),
    /SYLLABUS_NOT_FOUND/,
    "a parent that does not exist"
  );
  const before = (await node(topic)).updated_at;
  await own("update public.syllabus_nodes set review_status = 'pending' where id = $1", [topic]);
  assert((await node(topic)).updated_at >= before, "updated_at must move on update");
});

await test("one entry per key under a parent, one exam per key — spelling variants cannot both exist", async () => {
  const root = await find(null, "JEE Main");
  const physics = await find(root, "Physics");
  await rejects(() => own("insert into public.syllabus_nodes (name) values ('jee mains')"), /duplicate key|unique/i, "a second exam with the same key");
  await rejects(
    () => own("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Law of motion.')", [physics]),
    /duplicate key|unique/i,
    "a second chapter with the same key"
  );
  // The same name under a different parent is a different entry.
  const maths = await ownValue("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Mathematics') returning id", [root]);
  await own("insert into public.syllabus_nodes (parent_id, name) values ($1, 'Laws of Motion')", [maths]);
  eq(await count("public.syllabus_nodes", "norm_key = 'law motion'"), 2, "one per parent");
});

await test("a name with no key cannot be stored, however it arrives", async () => {
  await rejects(() => own("insert into public.syllabus_nodes (name) values ('गति')"), /check constraint|violates/i, "a Devanagari-only exam name");
  await rejects(() => own("insert into public.syllabus_nodes (name) values ('   ')"), /check constraint|violates/i, "a blank name");
  await rejects(() => own("insert into public.syllabus_nodes (name) values ($1)", ["x".repeat(121)]), /check constraint|violates/i, "121 characters");
  await rejects(() => h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: null, p_name: "The", p_origin: "ai" })), /^SYLLABUS_NAME_INVALID/, "resolve must refuse it by name");
});

await test("resolve finds before it creates; only what the AI creates waits for review", async () => {
  const root = await find(null, "JEE Main");
  const resolve = (parent, name, origin) =>
    h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: parent, p_name: name, p_origin: origin }));
  const a = await resolve(root, "Chemistry", "ai");
  const b = await resolve(root, "chemistry.", "ai");
  const c = await resolve(root, '  "CHEMISTRY"  ', "seed");
  eq([b, c], [a, a], "the same entry however it is spelled, and however often it is asked for");
  eq(await count("public.syllabus_nodes", "parent_id = $1 and norm_key = 'chemistry'", [root]), 1, "exactly one row");
  eq([(await node(a)).origin, (await node(a)).review_status, (await node(a)).name], ["ai", "pending", "Chemistry"], "the first caller's spelling and origin stand");
  const sys = await resolve(null, "NEET", "system");
  eq([(await node(sys)).review_status, (await node(sys)).level], ["approved", 1], "a system root is approved on arrival");
  // What a second worker's INSERT would meet: the unique index, which resolve turns into "look again".
  await rejects(() => own("insert into public.syllabus_nodes (parent_id, name, origin) values ($1, 'Chemistry', 'ai')", [root]), /duplicate key|unique/i);
  eq(await h.asService(() => h.rpc("syllabus_node_path", { p_node: a })), "JEE Main > Chemistry", "the path reads from the exam down");
});

await test("the helpers that tidy names and pick an exam's root", async () => {
  const clean = (v) => ownValue("select public.syllabus_clean_name($1)", [v]);
  eq(await clean('  "Laws   of Motion."  '), "Laws of Motion");
  eq(await clean("“Friction”;"), "Friction");
  eq(await clean("Newton's Laws:"), "Newton's Laws");
  eq((await clean("x".repeat(300))).length, 120, "cut to what the column holds");
  eq(await clean(null), "");
  const rootName = (v) => ownValue("select public.syllabus_exam_root_name($1)", [v]);
  eq([await rootName("  JEE Main "), await rootName(null), await rootName("  "), await rootName("हिंदी")], ["JEE Main", "Others", "Others", "Others"]);
  const has = (t, u, us) => ownValue("select public.question_has_topic_content($1, $2, $3::text[])", [t, u, us]);
  eq(
    [
      await has("<p>What is 2 + 2?</p>", null, null),
      await has("<p>&nbsp;</p><br/>", null, "{}"),
      await has("", null, null),
      await has("   ", null, null),
      await has("", "https://x/y.png", null),
      await has("", null, "{https://x/y.png}"),
      await has('<p><img src="x.png"></p>', null, null),
      await has(null, null, null),
    ],
    [true, false, false, false, true, true, true, false],
    "has-content must match the exam page's questionHasContent rule"
  );
});

await test("a browser may read the syllabus and nothing else, and may write none of it", async () => {
  for (const [who, run] of [["signed-in", asCreator], ["anonymous", h.asAnon]]) {
    const rows = await run(() => h.query("select name from public.syllabus_nodes where level = 1 order by name"));
    assert(rows.length >= 2, `${who}: the syllabus must be readable (the topic chip needs names)`);
    await rejects(() => run(() => h.query("insert into public.syllabus_nodes (name) values ('Hacked')")), /permission denied/, `${who} insert`);
    await rejects(() => run(() => h.query("update public.syllabus_nodes set name = 'Hacked'")), /permission denied/, `${who} update`);
    await rejects(() => run(() => h.query("delete from public.syllabus_nodes")), /permission denied/, `${who} delete`);
    await rejects(() => run(() => h.query("truncate public.syllabus_nodes cascade")), /permission denied/, `${who} truncate`);
    for (const table of ["syllabus_aliases", "question_topic_queue", "topic_tagger_state", "topic_tagger_key_rest", "topic_tagger_runs"]) {
      await rejects(() => run(() => h.query(`select * from public.${table}`)), /permission denied/, `${who} reading ${table}`);
    }
  }
  const secretVisible = await h.asService(() => h.value("select length(secret) from public.topic_tagger_state"));
  eq(secretVisible, 64, "the service role keeps its access");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[4] Who may call what — every function, both directions");

const SCHEMA_SQL = readMigration(QUESTION_TOPICS_MIGRATION);
const CRON_SQL = readMigration(TOPIC_TAGGER_CRON_MIGRATION);
const DEFINED = sorted(
  new Set([...`${SCHEMA_SQL}\n${CRON_SQL}`.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_0-9]+)\s*\(/g)].map((m) => m[1]))
);

// Written out from the build contract, NOT read from the migration: the
// migration's own lists are what is being checked.
const CREATOR_RPCS = ["get_question_topic_context", "set_question_topic"];
const ADMIN_RPCS = [
  "admin_topic_tagger_gate", "admin_set_question_topics_access", "admin_get_all_users", "admin_syllabus_roots",
  "admin_syllabus_tree", "admin_syllabus_pending", "admin_syllabus_add", "admin_syllabus_rename",
  "admin_syllabus_approve", "admin_syllabus_merge", "admin_syllabus_move", "admin_syllabus_delete",
  "admin_syllabus_reject", "admin_syllabus_seed", "admin_topic_tagger_health", "admin_topic_needs_attention",
  "admin_set_question_topic", "admin_topic_retry", "admin_topic_tagger_set_enabled",
];
const WORKER_RPCS = [
  "topic_tagger_secret_ok", "topic_tagger_backoff", "topic_tagger_reconcile", "topic_tagger_begin_run",
  "topic_tagger_claim", "topic_tagger_tree", "topic_tagger_apply", "topic_tagger_release",
  "topic_tagger_rest_key", "topic_tagger_clear_key", "topic_tagger_finish_run",
];
const HELPERS = ["syllabus_norm_key", "syllabus_find_child", "syllabus_clean_name", "syllabus_resolve_child", "syllabus_exam_root_name", "syllabus_node_path"];
// The insert guard runs AS the inserting browser and asks this one helper
// whether a carried topic belongs to the new paper's exam, so signed-in users
// must be able to execute it (it answers only for the caller's own paper).
const GUARD_HELPERS = ["question_topic_for_section"];
const BROWSER = new Set([...CREATOR_RPCS, ...ADMIN_RPCS, ...GUARD_HELPERS]);

await h.asOwner(() => h.exec("CREATE ROLE nobody_in_particular NOLOGIN"));
const PRIVILEGES = await own(
  `select p.proname as name,
          p.prosecdef as definer,
          coalesce(array_to_string(p.proconfig, ','), '') as config,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
          has_function_privilege('service_role', p.oid, 'EXECUTE') as service,
          has_function_privilege('nobody_in_particular', p.oid, 'EXECUTE') as public
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = any($1::text[])
   order by p.proname`,
  [`{${DEFINED.join(",")}}`]
);
const priv = Object.fromEntries(PRIVILEGES.map((r) => [r.name, r]));

await test(`all ${DEFINED.length} functions the two files define are installed, once each`, async () => {
  eq(PRIVILEGES.map((r) => r.name), DEFINED, "a function is missing or overloaded");
  const expected = [...CREATOR_RPCS, ...ADMIN_RPCS, ...GUARD_HELPERS, ...WORKER_RPCS, ...HELPERS, "topic_tagger_tick"];
  const missing = expected.filter((name) => !priv[name]);
  assert(missing.length === 0, `the build contract names these and the database does not have them: ${missing.join(", ")}`);
});

await test("worker functions, helpers, trigger functions and the tick: closed to PUBLIC, anon AND signed-in users", async () => {
  const open = [];
  for (const name of DEFINED.filter((n) => !BROWSER.has(n))) {
    const p = priv[name];
    if (p.anon) open.push(`${name}: anon`);
    if (p.authenticated) open.push(`${name}: authenticated`);
    if (p.public) open.push(`${name}: PUBLIC`);
    if (!p.service) open.push(`${name}: the service role CANNOT`);
  }
  assert(open.length === 0, `wrong privileges — ${open.join("; ")}`);
});

await test("creator and admin functions: closed to PUBLIC and anon, open to signed-in users", async () => {
  const wrong = [];
  for (const name of BROWSER) {
    const p = priv[name];
    if (p.anon) wrong.push(`${name}: anon can`);
    if (p.public) wrong.push(`${name}: PUBLIC can`);
    if (!p.authenticated) wrong.push(`${name}: signed-in users cannot — the page would 403`);
    if (!p.service) wrong.push(`${name}: the service role cannot`);
  }
  assert(wrong.length === 0, wrong.join("; "));
});

await test("every SECURITY DEFINER function pins search_path = public", async () => {
  const loose = PRIVILEGES.filter((r) => r.definer && !/(^|,)search_path=public(,|$)/.test(r.config)).map((r) => r.name);
  assert(loose.length === 0, `SECURITY DEFINER without a pinned search_path: ${loose.join(", ")}`);
  const definers = PRIVILEGES.filter((r) => r.definer).map((r) => r.name);
  for (const name of [...WORKER_RPCS.filter((n) => n !== "topic_tagger_backoff"), ...CREATOR_RPCS, ...ADMIN_RPCS, ...GUARD_HELPERS, "topic_tagger_tick"]) {
    assert(definers.includes(name), `${name} must be SECURITY DEFINER — the tables behind it have no policy and no grant`);
  }
});

await test("the privileges are real: actual calls from a browser are refused", async () => {
  const denied = /permission denied for function/;
  await rejects(() => h.asAnon(() => h.rpc("admin_topic_tagger_gate")), denied, "anon → the admin gate");
  await rejects(() => h.asAnon(() => h.rpc("get_question_topic_context", { p_exam_id: NOBODY })), denied, "anon → the creator context");
  await rejects(() => h.asAnon(() => h.rpcRows("admin_get_all_users")), denied, "anon → the user list");
  await rejects(() => asCreator(() => h.rpc("topic_tagger_claim", { p_run: NOBODY })), denied, "a creator → claim");
  await rejects(() => asCreator(() => h.rpc("topic_tagger_apply", { p_run: NOBODY, p_results: [] })), denied, "a creator → apply");
  await rejects(() => asCreator(() => h.rpc("topic_tagger_secret_ok", { p_secret: "x" })), denied, "a creator → the secret check");
  await rejects(() => asCreator(() => h.rpc("syllabus_resolve_child", { p_parent: null, p_name: "Mine", p_origin: "admin" })), denied, "a creator → resolve");
  await rejects(() => asCreator(() => h.rpc("question_topic_assign", { p_question_id: NOBODY, p_topic_id: null })), denied, "a creator → the unchecked assign");
  await rejects(() => asCreator(() => h.rpc("topic_tagger_tick")), denied, "a creator → the scheduler tick");
});

await test("the admin gate refuses a caller with no e-mail claim, not only a wrong one", async () => {
  // The house idiom alone lets NULL through (NULL NOT IN (...) is NULL). This
  // function fronts an edge function that accepts unauthenticated requests.
  await rejects(() => h.asService(() => h.rpc("admin_topic_tagger_gate")), /^Access Denied/, "the service key, which carries no e-mail");
  await rejects(() => asCreator(() => h.rpc("admin_topic_tagger_gate")), /^Access Denied/, "a signed-in non-admin");
  eq(await adm("admin_topic_tagger_gate"), true, "the admin");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[5] Nothing here can break a creator's save (browser role, real row level security)");
await reset();
const P1 = await seedJee();
const p1Exam = await h.createExam(creator.id, { category: "JEE Main" });
const p1Section = p1Exam.sections.en;
const REORDER_COLUMNS =
  "id, section_id, q_no, text, options, answer_type, image_url, image_urls, correct_answer, requires_review, is_excluded, is_finalized, question_group_id";
/** What PostgREST sends for supabase.from('parsed_questions').upsert(rows): the 13 columns saveQuestionOrder names. */
const REORDER_UPSERT = `
  insert into public.parsed_questions (${REORDER_COLUMNS})
  select ${REORDER_COLUMNS.split(", ").map((c) => "r." + c).join(", ")}
  from jsonb_to_recordset($1::jsonb) as r(
    id uuid, section_id uuid, q_no int, text text, options jsonb, answer_type text, image_url text,
    image_urls text[], correct_answer jsonb, requires_review boolean, is_excluded boolean,
    is_finalized boolean, question_group_id uuid)
  on conflict (id) do update set ${REORDER_COLUMNS.split(", ").filter((c) => c !== "id").map((c) => `${c} = excluded.${c}`).join(", ")}`;
let p1Rows = [];

await test("a plain insert and a bulk insert work, arrive untagged, and queue nothing by themselves", async () => {
  const [one] = await asCreator(() =>
    h.query(
      `insert into public.parsed_questions
         (section_id, q_no, text, answer_type, options, correct_answer, requires_review, is_excluded, is_finalized, image_urls)
       values ($1, 1, '<p>A block slides down a rough incline.</p>', 'single', '["a","b"]'::jsonb, '0'::jsonb, false, false, true, '{}')
       returning id, topic_id, topic_source`,
      [p1Section]
    )
  );
  eq([one.topic_id, one.topic_source], [null, null], "a new question has no topic yet");
  const many = await asCreator(() =>
    h.query(
      `insert into public.parsed_questions (section_id, q_no, text, answer_type)
       select $1, g, '<p>Imported question ' || g || '</p>', 'single' from generate_series(2, 26) g
       returning id`,
      [p1Section]
    )
  );
  eq(many.length, 25, "a 25-row import");
  eq(await count("public.question_topic_queue"), 0, "an INSERT trigger would re-queue whole papers on every import and every duplicate — the reconcile queues, not the insert");
  await rejects(
    () => asOther(() => h.query("insert into public.parsed_questions (section_id, q_no, text, answer_type) values ($1, 99, 'x', 'single')", [p1Section])),
    /row-level security/,
    "row level security is really on in this harness: another creator's insert is refused"
  );
});

await test("drag-to-reorder (an upsert naming text and options, never the topic) keeps tags written meanwhile and re-queues nothing", async () => {
  // The tab read its rows while they were untagged ...
  p1Rows = await asCreator(() => h.query(`select ${REORDER_COLUMNS} from public.parsed_questions where section_id = $1 order by q_no`, [p1Section]));
  eq(p1Rows.length, 26);
  // ... then the worker tagged one and a person tagged another ...
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [P1.friction, p1Rows[0].id]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [P1.inertia, p1Rows[1].id]);
  // ... and now the creator drags: every row of the section, 13 columns, new numbers.
  const dragged = p1Rows.map((r, i) => ({ ...r, q_no: p1Rows.length - i }));
  await asCreator(() => h.query(REORDER_UPSERT, [JSON.stringify(dragged)]));

  eq((await question(p1Rows[0].id)).q_no, 26, "the reorder itself must land");
  eq(await question(p1Rows[0].id).then((q) => [q.topic_id, q.topic_source]), [P1.friction, "ai"], "the AI tag survives a reorder from a stale tab");
  eq(await question(p1Rows[1].id).then((q) => [q.topic_id, q.topic_source]), [P1.inertia, "manual"], "the manual tag survives too");
  eq(await count("public.question_topic_queue"), 0, "text is in the SET list with its value unchanged: comparing column lists instead of values would re-tag the whole section on every drag");
});

await test("a whole-row save carrying a stale topic succeeds — and changes nothing about the topic", async () => {
  const id = p1Rows[0].id; // friction / ai in the database
  const stale = [
    ["the tab still holds no topic", null, null],
    ["the tab holds an older topic", P1.inertia, "manual"],
    ["the tab holds a topic that no longer exists", await uuid(), "ai"],
    ["the tab holds a chapter where a topic belongs", P1.lom, "ai"],
    ["the tab holds a source that is not a source", P1.friction, "robot"],
  ];
  for (const [what, topicId, source] of stale) {
    const [saved] = await asCreator(() =>
      h.query(
        `update public.parsed_questions
            set q_no = q_no, answer_type = 'single', topic_id = $2, topic_source = $3
          where id = $1 returning topic_id, topic_source`,
        [id, topicId, source]
      )
    );
    eq([saved.topic_id, saved.topic_source], [P1.friction, "ai"], `${what}: the save must succeed and leave the tag alone`);
  }
  // And the direct attempt: a browser cannot tag by writing the column.
  await asCreator(() => h.query("update public.parsed_questions set topic_id = $2, topic_source = 'manual' where id = $1", [p1Rows[2].id, P1.friction]));
  eq(await question(p1Rows[2].id).then((q) => [q.topic_id, q.topic_source]), [null, null], "topics change through set_question_topic, which checks ownership, the grant and the exam's syllabus");
  eq(await count("public.question_topic_queue"), 0, "none of this is a content change");
});

await test("an upsert that DOES carry the topic columns (someone spreads ...q one day) still cannot wipe a tag", async () => {
  const id = p1Rows[1].id; // inertia / manual
  await asCreator(() =>
    h.query(
      `insert into public.parsed_questions (id, section_id, q_no, text, answer_type, topic_id, topic_source)
       values ($1, $2, 5, '<p>Imported question 2</p>', 'single', NULL, NULL)
       on conflict (id) do update set q_no = excluded.q_no, text = excluded.text,
                                      topic_id = excluded.topic_id, topic_source = excluded.topic_source`,
      [id, p1Section]
    )
  );
  eq(await question(id).then((q) => [q.q_no, q.topic_id, q.topic_source]), [5, P1.inertia, "manual"]);
});

await test('"Duplicate exam" inserts every column of the source row: a valid topic is kept, anything else is cleared, nothing fails', async () => {
  const copy = await h.createExam(creator.id, { name: "Copy of Test Paper", category: "JEE Main" });
  const ghost = await uuid();
  const rows = await asCreator(() =>
    h.query(
      `insert into public.parsed_questions (section_id, q_no, text, answer_type, topic_id, topic_source) values
         ($1, 1, '<p>tagged by the worker</p>',        'single', $2, 'ai'),
         ($1, 2, '<p>tagged by hand</p>',              'single', $2, 'manual'),
         ($1, 3, '<p>topic without a source</p>',      'single', $2, NULL),
         ($1, 4, '<p>topic with a garbage source</p>', 'single', $2, 'robot'),
         ($1, 5, '<p>a topic that does not exist</p>', 'single', $3, 'ai'),
         ($1, 6, '<p>a chapter, not a topic</p>',      'single', $4, 'ai'),
         ($1, 7, '<p>a subject, not a topic</p>',      'single', $5, 'manual'),
         ($1, 8, '<p>a source without a topic</p>',    'single', NULL, 'manual'),
         ($1, 9, '<p>garbage without a topic</p>',     'single', NULL, 'robot')
       returning q_no, topic_id, topic_source`,
      [copy.sections.en, P1.friction, ghost, P1.lom, P1.physics]
    )
  );
  eq(
    rows.sort((a, b) => a.q_no - b.q_no).map((r) => [r.topic_id, r.topic_source]),
    [
      [P1.friction, "ai"],
      [P1.friction, "manual"],
      [P1.friction, "ai"],
      [P1.friction, "ai"],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
    ],
    "the copy is born tagged where the tag is real, and untagged — not broken — where it is not"
  );
  eq(await count("public.question_topic_queue"), 0, "a duplicate must not queue a whole paper");
  eq(await svc("topic_tagger_reconcile", { p_limit: 500 }), 5 + 24, "the reconcile then picks up exactly the untagged rows");
  await own("delete from public.question_topic_queue");
});

await test("editing content: untagged starts over, AI-tagged is re-queued with a debounce, hand-tagged is left alone", async () => {
  const [aiRow, manualRow, plain] = [p1Rows[0].id, p1Rows[1].id, p1Rows[3].id];
  // An untagged question that had been failing gets a fresh start, soon.
  await own("insert into public.question_topic_queue (question_id, reason, attempts, next_attempt_at, last_error) values ($1, 'new', 4, now() + interval '6 hours', 'boom')", [plain]);
  for (const id of [aiRow, manualRow, plain]) {
    await asCreator(() => h.query("update public.parsed_questions set text = text || ' (reworded)' where id = $1", [id]));
  }
  const untagged = await queueRow(plain);
  assert(untagged.attempts === 0 && untagged.last_error === null && untagged.due_in > 60 && untagged.due_in <= 91, `an edited untagged question is due within 90 seconds with a clean slate: ${JSON.stringify(untagged)}`);
  const edited = await queueRow(aiRow);
  assert(edited.reason === "edited" && edited.priority === 0 && edited.due_in > 170 && edited.due_in <= 181, `an edited AI-tagged question is queued three minutes out: ${JSON.stringify(edited)}`);
  eq((await question(aiRow)).topic_id, P1.friction, "the old topic stays until the re-tag lands");
  eq(await queueRow(manualRow), undefined, "a person's choice survives an edit");

  // A second edit inside the window is still one row, pushed out again.
  await asCreator(() => h.query("update public.parsed_questions set image_url = 'https://x/fig.png' where id = $1", [aiRow]));
  eq(await count("public.question_topic_queue", "question_id = $1", [aiRow]), 1);
  // An edit that only moves an untagged question's image array counts as content.
  await own("update public.question_topic_queue set next_attempt_at = now() + interval '1 day' where question_id = $1", [plain]);
  await asCreator(() => h.query("update public.parsed_questions set image_urls = '{https://x/a.png}' where id = $1", [plain]));
  assert((await queueRow(plain)).due_in <= 91, "image_urls is content");
  // An untagged, never-queued question: nothing to update, nothing breaks.
  await asCreator(() => h.query("update public.parsed_questions set text = '<p>new text</p>' where id = $1", [p1Rows[4].id]));
  eq(await queueRow(p1Rows[4].id), undefined, "no row yet — the reconcile adds one");
  await own("delete from public.question_topic_queue");
});

await test("changing an exam's category succeeds and takes its TAGGED questions off the old exam at once; a re-spelling does nothing", async () => {
  const retag = async () => {
    await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [P1.friction, p1Rows[0].id]);
    await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [P1.inertia, p1Rows[1].id]);
  };
  await asCreator(() => h.query("update public.exams set exam_category = 'jee mains' where id = $1", [p1Exam.examId]));
  eq(await count("public.question_topic_queue"), 0, "same key, same exam: nothing to do");
  eq(await question(p1Rows[0].id).then((q) => [q.topic_id, q.topic_source]), [P1.friction, "ai"], "and the tag stays");
  await asCreator(() => h.query("update public.exams set name = 'Renamed', description = 'x' where id = $1", [p1Exam.examId]));
  eq(await count("public.question_topic_queue"), 0, "a save that does not touch the category");

  await asCreator(() => h.query("update public.exams set exam_category = 'NEET' where id = $1", [p1Exam.examId]));
  const queued = await own("select question_id, reason, priority, attempts from public.question_topic_queue order by question_id");
  eq(sorted(queued.map((r) => r.question_id)), sorted([p1Rows[0].id, p1Rows[1].id]), "exactly the tagged questions of that exam — the manual one included");
  assert(queued.every((r) => r.reason === "exam_changed" && r.priority === 0 && r.attempts === 0));
  const due = (await queueRow(p1Rows[0].id)).due_in;
  assert(due > 50 && due <= 61, `one minute out, so a creator trying categories does not burn a call each time: ${due}`);
  for (const id of [p1Rows[0].id, p1Rows[1].id]) {
    eq(await question(id).then((q) => [q.topic_id, q.topic_source]), [null, null],
      "NEET has no such topics: the JEE Main tag is gone in the same statement (the chip reads pending), not when the worker next runs");
  }

  await own("delete from public.question_topic_queue");
  await asCreator(() => h.query("update public.exams set exam_category = 'JEE Main' where id = $1", [p1Exam.examId]));
  eq(await count("public.question_topic_queue"), 0, "nothing was left tagged to move back");
  await retag();
  await asCreator(() => h.query("update public.exams set exam_category = NULL where id = $1", [p1Exam.examId]));
  eq(await count("public.question_topic_queue"), 2, "no category is the 'Others' exam — a different root");
  eq(await count("public.parsed_questions", "id = any($1::uuid[]) and topic_id is null", [`{${p1Rows[0].id},${p1Rows[1].id}}`]), 2, "and its syllabus does not exist yet: both cleared");
  await own("delete from public.question_topic_queue");
  await asCreator(() => h.query("update public.exams set exam_category = '   ' where id = $1", [p1Exam.examId]));
  eq(await count("public.question_topic_queue"), 0, "blank and NULL are the same exam");
  await asCreator(() => h.query("update public.exams set exam_category = 'JEE Main' where id = $1", [p1Exam.examId]));
  await own("delete from public.question_topic_queue");
  await retag(); // the tests below start from the two tags
});

await test("the bookkeeping triggers swallow their own failures: a broken queue never fails a save", async () => {
  await h.asOwner(() => h.exec("ALTER TABLE public.question_topic_queue RENAME TO question_topic_queue_gone"));
  try {
    const [saved] = await asCreator(() =>
      h.query("update public.parsed_questions set text = '<p>Saved while the queue was broken</p>' where id = $1 returning text", [p1Rows[0].id])
    );
    eq(saved.text, "<p>Saved while the queue was broken</p>", "the content save must land");
    const [moved] = await asCreator(() => h.query("update public.exams set exam_category = 'GATE' where id = $1 returning exam_category", [p1Exam.examId]));
    eq(moved.exam_category, "GATE", "the category save must land");
  } finally {
    await h.asOwner(() => h.exec("ALTER TABLE public.question_topic_queue_gone RENAME TO question_topic_queue"));
  }
  await asCreator(() => h.query("update public.exams set exam_category = 'JEE Main' where id = $1", [p1Exam.examId]));
  await own("delete from public.question_topic_queue");
});

await test("deleting a queued question, and a whole exam, still works; the queue follows", async () => {
  await svc("topic_tagger_reconcile", { p_limit: 500 });
  const victim = p1Rows[5].id;
  assert(await queueRow(victim), "the question is queued");
  await asCreator(() => h.query("delete from public.parsed_questions where id = $1", [victim]));
  eq(await queueRow(victim), undefined, "its queue row went with it");
  // A tagged question can be deleted too: the topic does not hold on to it.
  await asCreator(() => h.query("delete from public.parsed_questions where id = $1", [p1Rows[1].id]));
  await asCreator(() => h.query("delete from public.exams where id = $1", [p1Exam.examId]));
  eq(await count("public.parsed_questions", "section_id = $1", [p1Section]), 0);
  eq(await count("public.question_topic_queue q join public.parsed_questions p on p.id = q.question_id", "p.section_id = $1", [p1Section]), 0);
  assert(await node(P1.friction), "deleting questions never deletes a syllabus entry");
});

await test("server-side writers pass the guard untouched", async () => {
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const id = await h.addQuestion(exam.sections.en, { text: "<p>Server side</p>" });
  await h.asService(() => h.query("update public.parsed_questions set topic_id = $2, topic_source = 'ai' where id = $1", [id, P1.friction]));
  eq((await question(id)).topic_id, P1.friction, "the service role writes topics directly");
  const ghost = await uuid();
  await rejects(
    () => h.asService(() => h.query("update public.parsed_questions set topic_id = $2 where id = $1", [id, ghost])),
    /foreign key/,
    "and for a server-side writer the foreign key is a hard error, as it should be"
  );
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[6] The worker: reconcile, begin, claim, apply, release, finish");
await reset();

await test("reconcile queues every untagged question once: fresh ones first-class, older ones as backlog, newest first", async () => {
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const sec = exam.sections.en;
  const fresh = [];
  for (let i = 0; i < 3; i++) fresh.push(await h.addQuestion(sec, { qNo: i + 1, createdAt: new Date(Date.now() - i * 60000).toISOString() }));
  const old = [];
  for (let i = 0; i < 2; i++) old.push(await h.addQuestion(sec, { qNo: 10 + i, createdAt: new Date(Date.now() - (5 + i) * 86400000).toISOString() }));
  const tagged = await h.addQuestion(sec, { qNo: 20 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.friction, tagged]);

  eq(await svc("topic_tagger_reconcile", { p_limit: 2 }), 2, "the limit is respected");
  eq(sorted((await own("select question_id from public.question_topic_queue")).map((r) => r.question_id)), sorted(fresh.slice(0, 2)), "newest first");
  eq(await svc("topic_tagger_reconcile", { p_limit: 500 }), 3, "the rest");
  eq(await svc("topic_tagger_reconcile", { p_limit: 500 }), 0, "and nothing twice");
  eq(await svc("topic_tagger_reconcile", {}), 0, "the default limit");
  for (const id of fresh) eq(await queueRow(id).then((r) => [r.reason, r.priority]), ["new", 0]);
  for (const id of old) eq(await queueRow(id).then((r) => [r.reason, r.priority]), ["backfill", 1]);
  eq(await queueRow(tagged), undefined, "a tagged question is not queued");

  // Between full sweeps only the last minutes are looked at (a short index range, not every untagged row).
  const late = await h.addQuestion(sec, { qNo: 30, createdAt: new Date(Date.now() - 3 * 86400000).toISOString() });
  const recent = await h.addQuestion(sec, { qNo: 31 });
  eq(await svc("topic_tagger_reconcile", {}), 1, "a sweep reached the end a moment ago: only recent questions are looked at");
  assert(await queueRow(recent), "a new question is queued at once");
  eq(await queueRow(late), undefined, "an old one waits for the next full sweep");
  await own("update public.topic_tagger_state set reconciled_at = now() - interval '11 minutes'");
  eq(await svc("topic_tagger_reconcile", {}), 1, "ten minutes on, the full sweep finds it");
  eq(await queueRow(late).then((r) => r.reason), "backfill");
});

await test("begin_run: one run at a time, and a clear reason for every refusal", async () => {
  const begin = (trigger, budget) => svc("topic_tagger_begin_run", budget ? { p_trigger: trigger, p_budget_seconds: budget } : { p_trigger: trigger });
  const first = await begin("cron");
  eq(sorted(Object.keys(first)), sorted(["ok", "run_id", "model_chain", "model_notes", "key_rest", "calls_today", "import_active"]), "the shape the edge function plans from");
  eq([first.ok, first.model_chain, first.model_notes, first.key_rest, first.calls_today, first.import_active], [true, null, {}, [], 0, false]);
  eq(await ownValue("select trigger from public.topic_tagger_runs where id = $1", [first.run_id]), "cron", "the run row exists");

  const second = await begin("admin");
  eq([second.ok, second.reason], [false, "already_running"], "single-flight holds even for the admin");
  assert(Date.parse(second.until) > Date.now(), "and says until when");

  await svc("topic_tagger_finish_run", { p_run: first.run_id, p_stats: { gemini_calls: 7, claimed: 3 }, p_state: {} });
  eq(await ownValue("select running_until from public.topic_tagger_state"), null, "finish releases the lease");

  // Yesterday's calls do not count against today.
  await own("insert into public.topic_tagger_runs (trigger, started_at, gemini_calls) values ('cron', now() - interval '2 days', 100)");
  const third = await begin("cron", 20);
  eq([third.ok, third.calls_today], [true, 7], "calls_today sums today's runs only");
  const lease = await ownValue("select extract(epoch from running_until - now())::float8 from public.topic_tagger_state");
  assert(lease > 15 && lease <= 20, `the lease is the budget asked for: ${lease}`);

  // A run that died: its lease simply expires.
  await own("update public.topic_tagger_state set running_until = now() - interval '1 second'");
  const fourth = await begin("cron");
  eq(fourth.ok, true, "an expired lease does not block the next run");
  await svc("topic_tagger_finish_run", { p_run: fourth.run_id, p_stats: {}, p_state: { paused_until: new Date(Date.now() + 3600000).toISOString(), pause_reason: "daily call budget used" } });

  const paused = await begin("cron");
  eq([paused.ok, paused.reason], [false, "paused"]);
  assert(Date.parse(paused.until) > Date.now() + 3000000, "paused says until when");
  const byAdmin = await begin("admin");
  eq(byAdmin.ok, true, '"Run now" ignores the worker\'s own pause');
  await svc("topic_tagger_finish_run", { p_run: byAdmin.run_id, p_stats: {}, p_state: { paused_until: null, pause_reason: null } });
  eq(await h.asOwner(() => h.one("select paused_until, pause_reason from public.topic_tagger_state")), { paused_until: null, pause_reason: null }, "an explicit JSON null clears");

  await adm("admin_topic_tagger_set_enabled", { p_enabled: false });
  eq(await begin("admin").then((r) => [r.ok, r.reason]), [false, "disabled"], "off is off, for the admin too");
  await adm("admin_topic_tagger_set_enabled", { p_enabled: true });
});

await test("begin_run reports resting keys and a PDF import in flight", async () => {
  await svc("topic_tagger_rest_key", { p_slot: "primary", p_seconds: 600, p_reason: "429 per-minute" });
  await svc("topic_tagger_rest_key", { p_slot: "primary", p_seconds: 60, p_reason: "429 again" });
  const rest = await h.asOwner(() => h.one("select extract(epoch from until - now())::float8 as left, reason from public.topic_tagger_key_rest where slot = 'primary'"));
  assert(rest.left > 590 && rest.reason === "429 again", `a shorter rest never shortens a longer one: ${JSON.stringify(rest)}`);
  await svc("topic_tagger_rest_key", { p_slot: "fallback", p_seconds: 600, p_reason: "expired" });
  await own("update public.topic_tagger_key_rest set until = now() - interval '1 second' where slot = 'fallback'");
  await svc("topic_tagger_rest_key", { p_slot: "fallback2", p_seconds: 600, p_reason: "403" });
  await svc("topic_tagger_clear_key", { p_slot: "fallback2" });
  await rejects(() => svc("topic_tagger_rest_key", { p_slot: "fifth", p_seconds: 60, p_reason: "x" }), /check constraint|violates/, "only the four slots exist");

  const exam = await ownValue("select id from public.exams limit 1");
  await own(
    `insert into public.ai_import_jobs (user_id, exam_id, language, model, engine, status, storage_path)
     values ($1, $2, 'en', 'gemini', 'live', 'running', 'x/y.pdf')`,
    [creator.id, exam]
  );
  const run = await svc("topic_tagger_begin_run", { p_trigger: "cron" });
  eq(run.key_rest.map((k) => [k.slot, k.reason]), [["primary", "429 again"]], "only keys still resting");
  eq(run.import_active, true, "a running import is seen");
  await svc("topic_tagger_finish_run", { p_run: run.run_id, p_stats: {}, p_state: {} });
  await own("update public.ai_import_jobs set updated_at = now() - interval '10 minutes'");
  const later = await svc("topic_tagger_begin_run", { p_trigger: "cron" });
  eq(later.import_active, false, "an import that went quiet five minutes ago is not");
  await svc("topic_tagger_finish_run", { p_run: later.run_id, p_stats: {}, p_state: {} });
});

await test("finish_run writes what it is given, leaves the rest, and always releases the lease", async () => {
  const run = await svc("topic_tagger_begin_run", { p_trigger: "cron" });
  await own("update public.topic_tagger_state set model_chain = '{\"models\":[\"keep\"]}'::jsonb, model_notes = '{\"m\":{\"rung\":2}}'::jsonb, pause_reason = 'stays'");
  await svc("topic_tagger_finish_run", {
    p_run: run.run_id,
    p_stats: { claimed: 12, tagged: 9, inherited: 2, failed: 1, released: 3, new_nodes: 4, gemini_calls: 5, models: ["gemini-2.5-flash-lite"], note: "ok", error: null },
    p_state: { model_notes: { m: { rung: 3 } } },
  });
  const row = await h.asOwner(() => h.one("select claimed, tagged, inherited, failed, released, new_nodes, gemini_calls, models, note, error, finished_at is not null as done from public.topic_tagger_runs where id = $1", [run.run_id]));
  eq(row, { claimed: 12, tagged: 9, inherited: 2, failed: 1, released: 3, new_nodes: 4, gemini_calls: 5, models: ["gemini-2.5-flash-lite"], note: "ok", error: null, done: true });
  const state = await h.asOwner(() => h.one("select model_chain, model_notes, pause_reason, running_until from public.topic_tagger_state"));
  eq(state, { model_chain: { models: ["keep"] }, model_notes: { m: { rung: 3 } }, pause_reason: "stays", running_until: null }, "present keys applied, absent keys untouched");

  // Garbage must not leave tagging locked.
  const bad = await svc("topic_tagger_begin_run", { p_trigger: "cron" });
  await svc("topic_tagger_finish_run", { p_run: bad.run_id, p_stats: { claimed: "many", tagged: 2.6, note: 5 }, p_state: { paused_until: "not a time" } });
  eq(await ownValue("select running_until from public.topic_tagger_state"), null, "a bad state patch still releases the lease");
  eq(await h.asOwner(() => h.one("select claimed, tagged, finished_at is not null as done from public.topic_tagger_runs where id = $1", [bad.run_id])), { claimed: 0, tagged: 3, done: true }, "a bad number is skipped, a fractional one rounded");
  await svc("topic_tagger_finish_run", { p_run: NOBODY, p_stats: null, p_state: null });
  await own("update public.topic_tagger_state set pause_reason = NULL, model_chain = NULL, model_notes = '{}'::jsonb");
});

const UNIT_KEYS = [
  "unit", "question_ids", "exam_id", "exam_name", "exam_category", "root_id", "root_name", "section_name",
  "language", "section_subject_id", "text", "options", "answer_type", "image_urls", "reason", "attempts",
  "current_topic_id", "current_path",
];

await test("claim: one unit per question, in the shape the function reads, and the exam's root appears on first use", async () => {
  await reset();
  const exam = await h.createExam(creator.id, { name: "Mock 1", category: "  SSC MTS ", section: "General Awareness" });
  const a = await h.addQuestion(exam.sections.en, { text: "<p>Who wrote the national anthem?</p>", options: ["Tagore", "Bankim"], imageUrl: "https://x/q1.png", imageUrls: ["https://x/q1.png", "", "https://x/q1b.png", "https://x/q1b.png"] });
  const b = await h.addQuestion(exam.sections.en, { text: "", qNo: 2, imageUrls: ["https://x/only-image.png"], options: null });
  const claim = await claimAll();
  eq(sorted(Object.keys(claim)), sorted(["units", "inherited", "remapped", "skipped_empty"]));
  eq([claim.units.length, claim.inherited, claim.remapped, claim.skipped_empty], [2, 0, 0, 0]);
  const unit = claim.units.find((u) => u.unit === a);
  eq(sorted(Object.keys(unit)), sorted(UNIT_KEYS), "the Unit contract, key for key");
  const root = await find(null, "SSC MTS");
  eq(
    [unit.question_ids, unit.exam_id, unit.exam_name, unit.exam_category, unit.root_id, unit.root_name, unit.section_name, unit.language],
    [[a], exam.examId, "Mock 1", "  SSC MTS ", root, "SSC MTS", "General Awareness", "en"]
  );
  eq([unit.text, unit.options, unit.answer_type, unit.reason, unit.attempts, unit.current_topic_id, unit.current_path, unit.section_subject_id],
    ["<p>Who wrote the national anthem?</p>", ["Tagore", "Bankim"], "single", "new", 0, null, null, null]);
  eq(unit.image_urls, ["https://x/q1.png", "https://x/q1b.png"], "image_url first, then image_urls, each once, blanks dropped");
  const imageOnly = claim.units.find((u) => u.unit === b);
  eq([imageOnly.text, imageOnly.options, imageOnly.image_urls], ["", null, ["https://x/only-image.png"]], "an image with no text is content");
  eq(await node(root).then((n) => [n.origin, n.review_status, n.level]), ["system", "approved", 1], "the root is created by the system, approved");
  eq(await count("public.syllabus_nodes"), 1, "and nothing else is created by a claim");
});

await test("leases: a second claim returns nothing new; released or expired rows come back", async () => {
  const again = await claimAll();
  eq(again.units.length, 0, "a leased unit must not be handed out twice");
  const ids = (await own("select question_id from public.question_topic_queue")).map((r) => r.question_id);
  const lease = await queueRow(ids[0]);
  assert(lease.due_in > 290 && lease.due_in <= 300, `leased for the 300 seconds asked for: ${lease.due_in}`);
  eq(await svc("topic_tagger_release", { p_question_ids: [ids[0], NOBODY] }), 1, "release counts what it released");
  eq(await svc("topic_tagger_release", { p_question_ids: [ids[0]] }), 0, "releasing twice is a no-op");
  eq((await claimAll()).units.map((u) => u.unit), [ids[0]], "the released one is claimable at once");
  // A worker that died: its lease simply runs out.
  await makeDue(ids);
  eq((await claimAll()).units.length, 2, "expired leases are claimed again");
  eq((await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 0 })).units, [], "a limit of zero claims nothing");
});

await test("a section named after a subject saves the subject question", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", section: "physics" });
  const other = await h.createExam(creator.id, { category: "JEE Main", section: "Section B" });
  const hindi = await h.createExam(creator.id, { category: "JEE Main", languages: ["hi", "en"], primary: "hi", section: "भौतिकी" });
  await own("update public.sections set name = 'Maths' where id = $1", [hindi.sections.en]);
  const q1 = await h.addQuestion(exam.sections.en, {});
  const q2 = await h.addQuestion(other.sections.en, {});
  const group = await uuid();
  const q3 = await h.addQuestion(hindi.sections.hi, { text: "<p>हिंदी प्रश्न</p>", groupId: group });
  await h.addQuestion(hindi.sections.en, { text: "<p>English twin</p>", groupId: group });
  const units = (await claimAll()).units;
  const of = (id) => units.find((u) => u.unit === id);
  eq(of(q1).section_subject_id, S.physics, '"physics" is the Physics subject');
  eq(of(q2).section_subject_id, null, '"Section B" is nobody');
  eq([of(q3).language, of(q3).section_subject_id], ["hi", S.maths], "a Hindi-primary unit borrows its English twin's section name (\"Maths\" = Mathematics)");
});

await test("bilingual twins are ONE unit, read from the primary-language row", async () => {
  await reset();
  await seedJee();
  // Primary is Hindi, and the Hindi row is written LAST: age must not decide.
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"], primary: "hi" });
  const g1 = await uuid();
  const en1 = await h.addQuestion(exam.sections.en, { text: "<p>English first</p>", groupId: g1, createdAt: new Date(Date.now() - 60000).toISOString() });
  const hi1 = await h.addQuestion(exam.sections.hi, { text: "<p>Hindi, the primary</p>", groupId: g1 });
  // The primary twin is still an empty placeholder: the row with content speaks.
  const g2 = await uuid();
  const en2 = await h.addQuestion(exam.sections.en, { qNo: 2, text: "<p>Only the English exists yet</p>", groupId: g2 });
  const hi2 = await h.addQuestion(exam.sections.hi, { qNo: 2, text: "", groupId: g2 });
  // The same group id in ANOTHER exam is not a twin.
  const elsewhere = await h.createExam(creator.id, { category: "JEE Main" });
  const stray = await h.addQuestion(elsewhere.sections.en, { text: "<p>Not a twin</p>", groupId: g1 });

  const claim = await claimAll();
  eq(claim.units.length, 3, "two pairs and one stray");
  const u1 = claim.units.find((u) => u.unit === hi1);
  assert(u1, "the pair must be led by its primary-language row");
  eq([u1.language, u1.text, sorted(u1.question_ids)], ["hi", "<p>Hindi, the primary</p>", sorted([en1, hi1])]);
  eq(u1.question_ids[0], hi1, "the representative is listed first");
  const u2 = claim.units.find((u) => u.unit === en2);
  assert(u2, "a primary row with no content yields to the twin that has some");
  eq(sorted(u2.question_ids), sorted([en2, hi2]));
  eq(claim.units.find((u) => u.unit === stray).question_ids, [stray], "twins are per exam");
  eq(await count("public.question_topic_queue", "next_attempt_at > now() + interval '4 minutes'"), 5, "every row of every returned unit is leased, twins included");

  // One result is written to both twins.
  const friction = await find(await find(await find(await find(null, "JEE Main"), "Physics"), "Laws of Motion"), "Friction");
  const res = await apply([existing(u1, friction)]);
  eq([res.tagged, res.rows, res.failed], [1, 2, 0], "one unit, two rows");
  eq([(await question(en1)).topic_id, (await question(hi1)).topic_id, (await question(en1)).topic_source], [friction, friction, "ai"]);
  eq(await count("public.question_topic_queue", "question_id = any($1::uuid[])", [`{${en1},${hi1}}`]), 0, "and both leave the queue");
});

await test("a twin of an already-tagged question inherits the tag — topic AND source — without a call", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g1 = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g1 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.inertia, en]);
  const hi = await h.addQuestion(exam.sections.hi, { text: "<p>added later</p>", groupId: g1 });
  // A question tagged since it was queued: its row is stale and simply dropped.
  const solo = await h.addQuestion(exam.sections.en, { qNo: 2 });
  await svc("topic_tagger_reconcile", {});
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, solo]);

  const claim = await claimAll();
  eq([claim.units.length, claim.inherited], [0, 1], "one row written by inheritance, nothing left to classify");
  eq(await question(hi).then((q) => [q.topic_id, q.topic_source]), [S.inertia, "manual"], "the twin takes the tag and that it was chosen by a person");
  eq(await count("public.question_topic_queue"), 0, "the inherited row and the stale row are both gone");
});

await test("a question with nothing to classify is parked for a day, not attempted and not dropped", async () => {
  await reset();
  await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g1 = await uuid();
  const e1 = await h.addQuestion(exam.sections.en, { text: "", groupId: g1 });
  const e2 = await h.addQuestion(exam.sections.hi, { text: "<p>&nbsp;</p>", groupId: g1 });
  const e3 = await h.addQuestion(exam.sections.en, { qNo: 2, text: "<p><br></p>" });
  await svc("topic_tagger_reconcile", {});
  await own("update public.question_topic_queue set attempts = 2 where question_id = $1", [e3]);
  const claim = await claimAll();
  eq([claim.units.length, claim.skipped_empty], [0, 3], "three rows parked, none returned");
  for (const id of [e1, e2, e3]) {
    const row = await queueRow(id);
    assert(row.last_error === "empty: no text and no image" && row.due_in > 86000 && row.due_in <= 86400, `parked 24 hours with the reason: ${JSON.stringify(row)}`);
  }
  eq((await queueRow(e3)).attempts, 2, "attempts are for failures; an empty question has not failed");
  eq((await claimAll()).skipped_empty, 0, "and it is not looked at again until then");

  // The creator fills it in: due within 90 seconds, then claimed like any other.
  await asCreator(() => h.query("update public.parsed_questions set text = '<p>Now it says something</p>' where id = $1", [e3]));
  const woken = await queueRow(e3);
  assert(woken.due_in <= 91 && woken.last_error === null && woken.attempts === 0, `content arrived: ${JSON.stringify(woken)}`);
  await makeDue([e3]);
  eq((await claimAll()).units.map((u) => u.unit), [e3]);
});

await test("apply: an existing topic, a new path, and what counts as newly created", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await h.addQuestion(exam.sections.en, { qNo: i + 1, text: `<p>Question ${i + 1}</p>` }));
  const units = (await claimAll()).units;
  const of = (id) => units.find((u) => u.unit === id);
  const base = (id) => ({ unit: id, question_ids: [id], root_id: S.root });

  const res = await apply([
    existing(of(ids[0]), S.friction),
    // new topic in an existing chapter, by id
    { ...base(ids[1]), subject_id: S.physics, chapter_id: S.lom, topic_name: '"Static Friction."' },
    // new chapter + topic under an existing subject, the subject found BY NAME (a spelling variant)
    { ...base(ids[2]), subject_name: "physics", chapter_name: "Work, Energy and Power", topic_name: "Work-Energy Theorem" },
    // a whole new subject
    { ...base(ids[3]), subject_name: "Chemistry", chapter_name: "Mole Concept", topic_name: "Molar Mass" },
    // the same new names again in the same call: found, not created twice
    { ...base(ids[4]), subject_name: "chemistry", chapter_name: "Mole concepts", topic_name: "molar mass" },
  ]);
  eq(sorted(Object.keys(res)), sorted(["tagged", "rows", "created_nodes", "failed", "results"]));
  eq([res.tagged, res.rows, res.created_nodes, res.failed], [5, 5, 1 + 2 + 3 + 0, 0], "created_nodes counts genuinely new rows only");
  eq(res.results.map((r) => [r.unit, r.status, typeof r.topic_id, "error" in r]), ids.map((id) => [id, "tagged", "string", false]));

  const staticFriction = await find(S.lom, "Static Friction");
  eq(await node(staticFriction).then((n) => [n.name, n.origin, n.review_status, n.level, n.root_id]), ["Static Friction", "ai", "pending", 4, S.root], "cleaned, pending, live at once");
  eq((await question(ids[1])).topic_id, staticFriction);
  const chem = await find(S.root, "Chemistry");
  eq(await ownValue("select public.syllabus_node_path($1)", [(await question(ids[3])).topic_id]), "JEE Main > Chemistry > Mole Concept > Molar Mass");
  eq((await question(ids[4])).topic_id, (await question(ids[3])).topic_id, "two spellings, one topic");
  eq(await count("public.syllabus_nodes", "root_id = $1 and review_status = 'pending'", [S.root]), 6);
  eq(await node(chem).then((n) => n.review_status), "pending");
  eq(await node(S.physics).then((n) => n.review_status), "approved", "finding an approved entry by name does not un-approve it");
  eq(await count("public.question_topic_queue"), 0, "tagged units leave the queue");
  for (const id of ids) eq((await question(id)).topic_source, "ai");
});

await test("apply: each unit stands alone — a bad one is recorded, undone, and takes nothing else with it", async () => {
  await reset();
  const S = await seedJee();
  await adm("admin_syllabus_seed", { p_exam: "NEET", p_tree: [{ name: "Biology", chapters: [{ name: "Cell", topics: ["Mitosis"] }] }] });
  const neetTopic = await find(await find(await find(await find(null, "NEET"), "Biology"), "Cell"), "Mitosis");
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const ids = [];
  for (let i = 0; i < 9; i++) ids.push(await h.addQuestion(exam.sections.en, { qNo: i + 1 }));
  await claimAll();
  const base = (id) => ({ unit: id, question_ids: [id], root_id: S.root });
  const res = await apply([
    { ...base(ids[0]), topic_id: S.friction },
    { ...base(ids[1]), topic_id: neetTopic }, // another exam's topic
    { ...base(ids[2]), topic_id: S.lom }, // a chapter
    { ...base(ids[3]), topic_id: await uuid() }, // nothing
    { ...base(ids[4]), subject_name: "Biology", chapter_name: "Genetics", topic_name: "" }, // creates two, then fails
    { ...base(ids[5]), subject_id: S.maths, chapter_id: S.lom, topic_name: "Mismatch" }, // chapter is not under that subject
    { ...base(ids[6]), subject_id: S.lom, chapter_name: "X", topic_name: "Y" }, // subject_id is not a subject
    { ...base(ids[7]), topic_id: "not-a-uuid" },
    { unit: "no-ids", root_id: S.root, topic_id: S.friction },
    { ...base(ids[8]), topic_id: S.inertia },
  ]);
  eq(res.results.map((r) => r.status), ["tagged", "failed", "failed", "failed", "failed", "failed", "failed", "failed", "failed", "tagged"]);
  eq([res.tagged, res.rows, res.failed, res.created_nodes], [2, 2, 8, 0]);
  assert(res.results[4].error.startsWith("SYLLABUS_NAME_INVALID"), `the reason is kept: ${res.results[4].error}`);
  eq(await find(S.root, "Biology"), null, "what a failed unit created on the way is undone with it");
  eq([(await question(ids[0])).topic_id, (await question(ids[8])).topic_id], [S.friction, S.inertia], "the good units on either side landed");
  for (const i of [1, 2, 3, 4, 5, 6, 7]) {
    const row = await queueRow(ids[i]);
    assert(row.attempts === 1 && row.last_error && row.due_in > 290 && row.due_in <= 301, `unit ${i} is backed off five minutes with its reason: ${JSON.stringify(row)}`);
    eq((await question(ids[i])).topic_id, null);
  }
  eq(await apply("not an array"), { tagged: 0, rows: 0, created_nodes: 0, failed: 0, results: [] }, "nonsense in, nothing out");
  eq((await apply([])).results, []);
});

await test("failures: the backoff is 5 min, 30 min, 2 h, 6 h, then daily for ever; an infra failure costs no attempt", async () => {
  await reset();
  await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g });
  const hi = await h.addQuestion(exam.sections.hi, { groupId: g });
  const steps = [300, 1800, 7200, 21600, 86400, 86400, 86400];
  for (let n = 1; n <= steps.length; n++) {
    await makeDue([en, hi]);
    const claim = await claimAll();
    eq([claim.units.length, claim.units[0].attempts], [1, n - 1], `attempt ${n}: the unit carries how often it has failed`);
    const res = await apply([{ unit: claim.units[0].unit, question_ids: claim.units[0].question_ids, error: `gemini said no (${n})`, kind: "question" }]);
    eq([res.failed, res.results[0].status, res.results[0].error], [1, "failed", `gemini said no (${n})`]);
    for (const id of [en, hi]) {
      const row = await queueRow(id);
      assert(row.attempts === n && Math.abs(row.due_in - steps[n - 1]) < 5 && row.last_error === `gemini said no (${n})`,
        `failure ${n}: both twins wait ${steps[n - 1]} s — got ${JSON.stringify(row)}`);
    }
  }
  eq(await ownValue("select array_agg(extract(epoch from public.topic_tagger_backoff(n))::int order by n) from generate_series(0, 6) n"), [300, 300, 1800, 7200, 21600, 86400, 86400]);

  await makeDue([en, hi]);
  const claim = await claimAll();
  const res = await apply([{ unit: claim.units[0].unit, question_ids: claim.units[0].question_ids, error: "503 from Gemini", kind: "infra" }]);
  eq(res.failed, 1);
  const row = await queueRow(en);
  assert(row.attempts === steps.length && row.due_in > 25 && row.due_in <= 30 && row.last_error === "503 from Gemini", `infra: 30 seconds, attempts untouched — ${JSON.stringify(row)}`);
  eq(await count("public.question_topic_queue"), 2, "nothing is ever dropped on failure");
});

await test("a manual tag is never overwritten by the worker", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g });
  const hi = await h.addQuestion(exam.sections.hi, { groupId: g });
  const solo = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const claim = await claimAll();
  // While Gemini was thinking, the creator tagged both by hand ...
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = any($2::uuid[])", [S.inertia, `{${en},${solo}}`]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, hi]);
  const res = await apply(claim.units.map((u) => existing(u, S.projectile)));
  const byUnit = Object.fromEntries(res.results.map((r) => [r.unit, r]));
  eq(byUnit[solo].status, "kept_manual", "every row was a person's: nothing written");
  eq("topic_id" in byUnit[solo], false);
  eq(byUnit[claim.units.find((u) => u.question_ids.includes(en)).unit].status, "tagged", "a mixed pair: the AI row is written ...");
  eq([res.tagged, res.rows], [1, 1]);
  eq(await question(en).then((q) => [q.topic_id, q.topic_source]), [S.inertia, "manual"], "... and the manual row is not");
  eq(await question(hi).then((q) => [q.topic_id, q.topic_source]), [S.projectile, "ai"]);
  eq(await question(solo).then((q) => [q.topic_id, q.topic_source]), [S.inertia, "manual"]);
  eq(await count("public.question_topic_queue"), 0, "kept_manual leaves the queue too — otherwise it would loop for ever");
});

await test("an edited question comes back as an 'edited' unit carrying its present tag", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const id = await h.addQuestion(exam.sections.en, {});
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, id]);
  await asCreator(() => h.query("update public.parsed_questions set text = '<p>Now about projectiles</p>' where id = $1", [id]));
  eq((await claimAll()).units.length, 0, "not before the debounce runs out");
  await makeDue([id]);
  const [unit] = (await claimAll()).units;
  eq([unit.reason, unit.current_topic_id, unit.current_path, unit.text], ["edited", S.friction, "Physics > Laws of Motion > Friction", "<p>Now about projectiles</p>"]);
  await apply([existing(unit, S.projectile)]);
  eq((await question(id)).topic_id, S.projectile);
});

await test("a category change: the same path under the new exam is found by name in the save itself; otherwise the question is cleared and classified again", async () => {
  await reset();
  const S = await seedJee();
  // JEE Advanced has Physics > Laws of Motion > Friction too, spelled its own way — and no Inertia.
  await adm("admin_syllabus_seed", { p_exam: "JEE Advanced", p_tree: [{ name: "physics", chapters: [{ name: "Law of Motion", topics: ["friction"] }] }] });
  const adv = await find(null, "JEE Advanced");
  const advFriction = await find(await find(await find(adv, "Physics"), "Laws of Motion"), "Friction");
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g = await uuid();
  const en = await h.addQuestion(exam.sections.en, { groupId: g });
  const hi = await h.addQuestion(exam.sections.hi, { groupId: g });
  const manual = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const lost = await h.addQuestion(exam.sections.en, { qNo: 3 });
  const lostManual = await h.addQuestion(exam.sections.en, { qNo: 4 });
  const untagged = await h.addQuestion(exam.sections.en, { qNo: 5 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = any($2::uuid[])", [S.friction, `{${en},${hi}}`]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.friction, manual]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.inertia, lost]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.inertia, lostManual]);

  await asCreator(() => h.query("update public.exams set exam_category = 'JEE Advanced' where id = $1", [exam.examId]));
  // In the creator's own save — no worker run in between:
  eq(await question(en).then((q) => [q.topic_id, q.topic_source]), [advFriction, "ai"], "en is rewritten by name, with no call");
  eq(await question(hi).then((q) => [q.topic_id, q.topic_source]), [advFriction, "ai"]);
  eq(await question(manual).then((q) => [q.topic_id, q.topic_source]), [advFriction, "manual"], "a remap keeps who chose it");
  for (const id of [lost, lostManual]) {
    eq(await question(id).then((q) => [q.topic_id, q.topic_source]), [null, null], "no Inertia under the new exam: the JEE Main tag is cleared at once, never left in place");
  }
  eq(sorted((await own("select question_id from public.question_topic_queue where reason = 'exam_changed'")).map((r) => r.question_id)),
    sorted([lost, lostManual]), "only the cleared ones wait for the worker; a remapped question needs no queue row");
  await makeDue([lost, lostManual]);

  const claim = await claimAll();
  eq(claim.remapped, 0, "the save already did every remap there was");
  const byUnit = Object.fromEntries(claim.units.map((u) => [u.unit, u]));
  eq(sorted(Object.keys(byUnit)), sorted([lost, lostManual, untagged]), "the two cleared ones are units, beside the untagged one");
  eq([byUnit[lost].reason, byUnit[lost].root_id, byUnit[lost].current_topic_id, byUnit[lost].current_path], ["exam_changed", adv, null, null],
    "classified against JEE Advanced, never shown the JEE Main path");
  eq(byUnit[untagged].reason, "new");

  // An answer made for the OLD exam arrives late: rejected, queued again, due now.
  const stale = await apply([{ unit: lost, question_ids: [lost], root_id: S.root, topic_id: S.inertia }]);
  eq([stale.results[0].status, stale.tagged, stale.failed], ["rejected", 0, 0]);
  const requeued = await queueRow(lost);
  assert(requeued.reason === "exam_changed" && requeued.due_in <= 0.5 && requeued.attempts === 0, `rejected is not a failure: ${JSON.stringify(requeued)}`);
  eq((await question(lost)).topic_id, null, "and nothing was written");
  // Handed back, so the next claim leases it again (the others are still leased).
  const again = await claimAll();
  eq(again.units.map((u) => u.unit), [lost], "the rejected unit is claimed again at once");

  // The real answer lands as the worker's own.
  const res = await apply([existing(again.units[0], advFriction), existing(byUnit[lostManual], advFriction), existing(byUnit[untagged], advFriction)]);
  eq(res.results.map((r) => r.status), ["tagged", "tagged", "tagged"]);
  eq(await question(lostManual).then((q) => [q.topic_id, q.topic_source]), [advFriction, "ai"], "the old manual tag belonged to another exam's syllabus");
  eq(await count("public.question_topic_queue"), 0);
  eq(await count("public.parsed_questions q join public.syllabus_nodes n on n.id = q.topic_id", "n.root_id <> $1", [adv]), 0, "no question is left pointing into the old exam");
});

await test("an edit, or a 'back to automatic', that lands while the unit is in flight is not consumed by the stale answer", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const fresh = await h.addQuestion(exam.sections.en, { qNo: 1 });
  const tagged = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const failing = await h.addQuestion(exam.sections.en, { qNo: 3 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.inertia, tagged]);
  await own("update public.parsed_questions set text = '<p>Edited once</p>' where id = $1", [tagged]);
  await makeDue([tagged]);
  const claim = await claimAll();
  const byUnit = Object.fromEntries(claim.units.map((u) => [u.unit, u]));
  eq(sorted(Object.keys(byUnit)), sorted([fresh, tagged, failing]));

  // All three change while Gemini is reading the old text.
  await own("update public.parsed_questions set text = '<p>A totally new question</p>' where id = any($1::uuid[])", [`{${fresh},${tagged},${failing}}`]);
  const res = await apply([
    existing(byUnit[fresh], S.friction),
    existing(byUnit[tagged], S.friction),
    { unit: failing, question_ids: [failing], error: "unreadable", kind: "question" },
  ]);
  eq(res.results.map((r) => r.status), ["rejected", "rejected", "failed"]);
  eq(res.tagged, 0);
  eq((await question(fresh)).topic_id, null, "nothing written for content the question no longer has");
  eq((await question(tagged)).topic_id, S.inertia, "the old tag stays until the re-tag lands");
  const f = await queueRow(fresh);
  assert(f && f.reason === "new" && f.attempts === 0 && f.due_in <= 90, `the edit keeps its own queue row: ${JSON.stringify(f)}`);
  const t = await queueRow(tagged);
  assert(t && t.reason === "edited" && t.due_in > 60, `the 'edited' debounce is kept: ${JSON.stringify(t)}`);
  const x = await queueRow(failing);
  assert(x && x.attempts === 0 && x.last_error === null, `a failure on the old text is not held against the new one: ${JSON.stringify(x)}`);

  // "Back to automatic" during an in-flight 'edited' unit: the old topic is not written straight back.
  await makeDue([tagged]);
  const c2 = await claimAll();
  const unit = c2.units.find((u) => u.unit === tagged);
  assert(unit && unit.current_topic_id === S.inertia, "the edited unit carries its present tag");
  await asCreator(() => h.rpc("set_question_topic", { p_question_id: tagged, p_topic_id: null }));
  const back = await apply([existing(unit, S.inertia)]);
  eq(back.results[0].status, "rejected");
  eq((await question(tagged)).topic_id, null);
  eq((await queueRow(tagged)).reason, "retag");
});

await test("a category longer than 120 characters resolves to the same root in the claim and in apply", async () => {
  await reset();
  const category = "Combined Graduate Level Preliminary Examination for Assistant Section Officers and Inspectors of Income Tax Central Excise 2026";
  assert(category.length > 120, "the category must be longer than a node name may be");
  const exam = await h.createExam(creator.id, { category });
  const q = await h.addQuestion(exam.sections.en, {});
  const claim = await claimAll();
  eq(claim.units.length, 1);
  const unit = claim.units[0];
  eq(await ownValue("select public.syllabus_find_child(null, public.syllabus_exam_root_name($1))", [category]), unit.root_id,
    "every lookup finds the root the claim created");
  const res = await apply([{ unit: unit.unit, question_ids: unit.question_ids, root_id: unit.root_id,
    subject_name: "General Awareness", chapter_name: "Indian Polity", topic_name: "Fundamental Rights" }]);
  eq(res.results[0].status, "tagged");
  assert((await question(q)).topic_id, "the question is tagged");
});

await test("a rejection keeps an 'edited' unit's reason, so the edit is classified and not turned into a remap", async () => {
  await reset();
  const S = await seedJee();
  await adm("admin_syllabus_seed", { p_exam: "IIT JEE", p_tree: JEE });
  const old = await find(null, "IIT JEE");
  const oldFriction = await find(await find(await find(old, "Physics"), "Laws of Motion"), "Friction");
  const exam = await h.createExam(creator.id, { category: "IIT JEE" });
  const q = await h.addQuestion(exam.sections.en, {});
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [oldFriction, q]);
  await own("update public.parsed_questions set text = '<p>Edited</p>' where id = $1", [q]);
  await makeDue([q]);
  const claim = await claimAll();
  eq(claim.units.map((u) => [u.unit, u.reason]), [[q, "edited"]]);
  await adm("admin_syllabus_merge", { p_from: old, p_into: S.root });
  const res = await apply([existing(claim.units[0], oldFriction)]);
  eq(res.results[0].status, "rejected");
  const row = await queueRow(q);
  assert(row.reason === "edited" && row.due_in <= 0.5 && row.attempts === 0 && /^rejected: /.test(row.last_error || ""),
    `due now, still 'edited', and it says why: ${JSON.stringify(row)}`);
});

await test("a re-queue the trigger swallowed is recorded, and the reconcile's sweep takes tags left under the wrong root off them", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const q = await h.addQuestion(exam.sections.en, {});
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, q]);
  await h.asOwner(() => h.exec("ALTER TABLE public.question_topic_queue ADD CONSTRAINT no_exam_changed CHECK (reason <> 'exam_changed')"));
  try {
    await asCreator(() => h.query("update public.exams set exam_category = 'NEET' where id = $1", [exam.examId]));
  } finally {
    await h.asOwner(() => h.exec("ALTER TABLE public.question_topic_queue DROP CONSTRAINT no_exam_changed"));
  }
  eq(await count("public.question_topic_queue"), 0, "the save went through and nothing was queued");
  eq((await question(q)).topic_id, S.friction, "the failed trigger was undone whole: nothing half-moved");
  eq(await count("public.topic_tagger_runs", "trigger = 'requeue' and error like 'a category change was not re-queued:%'"), 1,
    "but the console is told");
  eq(await svc("topic_tagger_reconcile", {}), 0, "the sweep does not count the backstop as new work");
  eq((await question(q)).topic_id, null, "the tag under the old exam's root is taken off by the sweep itself, before any worker run");
  eq((await queueRow(q)).reason, "exam_changed", "and the question is queued to be tagged again");

  // An admin re-using a retired root spelling re-points that category; the next sweep catches it too.
  await own("delete from public.question_topic_queue");
  await asCreator(() => h.query("update public.exams set exam_category = 'IIT JEE' where id = $1", [exam.examId]));
  await adm("admin_syllabus_seed", { p_exam: "IIT JEE", p_tree: [{ name: "Chemistry", chapters: [{ name: "Mole Concept", topics: ["Molarity"] }] }] });
  await adm("admin_syllabus_merge", { p_from: await find(null, "IIT JEE"), p_into: S.root });
  // While "IIT JEE" is a spelling of JEE Main, a JEE Main topic is this paper's own.
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, q]);
  await own("delete from public.question_topic_queue");
  await adm("admin_syllabus_add", { p_parent: null, p_name: "IIT JEE" });
  await own("update public.topic_tagger_state set reconciled_at = now() - interval '11 minutes'");
  await svc("topic_tagger_reconcile", {});
  eq((await question(q)).topic_id, null, "the re-added root has no Friction: cleared");
  eq((await queueRow(q)).reason, "exam_changed");
});

await test("a unit that cannot be claimed is backed off with the reason — it does not poison every later claim", async () => {
  await reset();
  await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const good = await h.addQuestion(exam.sections.en, {});
  const bad = await h.createExam(creator.id, { category: "Poison Exam" });
  const poisoned = await h.addQuestion(bad.sections.en, {});
  await svc("topic_tagger_reconcile", {});
  // Make creating that exam's root impossible, the way a future constraint might.
  await h.asOwner(() => h.exec("ALTER TABLE public.syllabus_nodes ADD CONSTRAINT no_poison CHECK (name <> 'Poison Exam')"));
  try {
    const claim = await svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60 });
    eq(claim.units.map((u) => u.unit), [good], "the healthy unit is still returned");
    const row = await queueRow(poisoned);
    assert(row.attempts === 1 && /^claim: /.test(row.last_error) && row.due_in > 290, `the broken one waits its turn: ${JSON.stringify(row)}`);
  } finally {
    await h.asOwner(() => h.exec("ALTER TABLE public.syllabus_nodes DROP CONSTRAINT no_poison"));
  }
});

await test("the tree the prompt is built from: nested, every status, each list in name order", async () => {
  await reset();
  const S = await seedJee();
  await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.lom, p_name: "Banking of Roads", p_origin: "ai" }));
  const tree = await svc("topic_tagger_tree", { p_root: S.root });
  eq(tree.root, { id: S.root, name: "JEE Main" });
  eq(tree.subjects.map((s) => s.name), ["Mathematics", "Physics"]);
  const physics = tree.subjects[1];
  eq(physics.chapters.map((c) => c.name), ["Kinematics", "Laws of Motion"]);
  eq(physics.chapters[1].topics.map((t) => t.name), ["Banking of Roads", "Friction", "Inertia"], "a pending topic is listed: hiding it would make the AI propose it again");
  eq(sorted(Object.keys(physics.chapters[1].topics[0])), ["id", "name"]);
  eq(await svc("topic_tagger_tree", { p_root: NOBODY }), { root: null, subjects: [] });
  eq(await svc("topic_tagger_tree", { p_root: S.physics }), { root: null, subjects: [] }, "only an exam root has a tree");
  assert(await svc("topic_tagger_secret_ok", { p_secret: await ownValue("select secret from public.topic_tagger_state") }), "the stored secret is accepted");
  eq([await svc("topic_tagger_secret_ok", { p_secret: "x".repeat(64) }), await svc("topic_tagger_secret_ok", { p_secret: null }), await svc("topic_tagger_secret_ok", { p_secret: "" })], [false, false, false]);
});

await test("progress lands on the run row as it happens", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const a = await h.addQuestion(exam.sections.en, {});
  const b = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const run = await svc("topic_tagger_begin_run", { p_trigger: "cron" });
  await svc("topic_tagger_reconcile", {});
  const claim = await svc("topic_tagger_claim", { p_run: run.run_id, p_limit: 60, p_lease_seconds: 300 });
  await svc("topic_tagger_apply", {
    p_run: run.run_id,
    p_results: [
      { unit: a, question_ids: [a], root_id: S.root, subject_id: S.physics, chapter_id: S.lom, topic_name: "Pseudo Force" },
      { unit: b, question_ids: [b], error: "blocked", kind: "question" },
    ],
  });
  eq(claim.units.length, 2);
  eq(await h.asOwner(() => h.one("select claimed, tagged, failed, new_nodes, finished_at from public.topic_tagger_runs where id = $1", [run.run_id])),
    { claimed: 2, tagged: 1, failed: 1, new_nodes: 1, finished_at: null }, "a run that dies now still shows what it did");
  await svc("topic_tagger_finish_run", { p_run: run.run_id, p_stats: { claimed: 2 }, p_state: {} });
});

await test("at 30,000 questions a reconcile and a claim of 60 are index work, not table scans per row", async () => {
  await reset();
  await h.asOwner(async () => {
    await h.query("insert into public.exams (user_id, name, exam_category) select $1, 'Bulk ' || g, 'Bulk Exam ' || (g % 5) from generate_series(1, 30) g", [creator.id]);
    await h.exec(`
      insert into public.sections (exam_id, name, time_minutes, language)
      select e.id, 'Section ' || s, 30, 'en' from public.exams e cross join generate_series(1, 5) s;
      insert into public.parsed_questions (section_id, q_no, text, answer_type, question_group_id, created_at)
      select s.id, g, '<p>Bulk question ' || g || ' about motion and force</p>', 'single',
             case when g % 4 = 0 then gen_random_uuid() end, now() - (g || ' minutes')::interval
      from public.sections s cross join generate_series(1, 200) g;
      analyze public.parsed_questions;
    `);
  });
  eq(await count("public.parsed_questions"), 30000);
  let queued = 0;
  for (let i = 0; i < 10 && queued < 30000; i++) queued += await svc("topic_tagger_reconcile", { p_limit: 5000 });
  eq(queued, 30000, "everything untagged is eventually queued");
  await h.asOwner(() => h.exec("analyze public.question_topic_queue"));

  const time = async (fn) => {
    const t0 = performance.now();
    const value = await fn();
    return [value, performance.now() - t0];
  };
  // The steady state while a backlog drains: everything is queued, so the
  // anti-join has to look at every untagged row to find nothing.
  const [none, reconcileMs] = await time(() => svc("topic_tagger_reconcile", { p_limit: 500 }));
  eq(none, 0);
  const [claim, claimMs] = await time(() => svc("topic_tagger_claim", { p_run: NOBODY, p_limit: 60, p_lease_seconds: 300 }));
  eq(claim.units.length, 60, "sixty units from sixty due rows");
  const [, tickMs] = await time(() => h.asOwner(() => h.rpc("topic_tagger_tick")));
  console.log(`     (PGlite, 30,000 questions all queued: reconcile(500) ${reconcileMs.toFixed(0)} ms, claim(60) ${claimMs.toFixed(0)} ms, a whole tick ${tickMs.toFixed(0)} ms)`);
  assert(reconcileMs < 1500, `reconcile took ${reconcileMs.toFixed(0)} ms`);
  assert(claimMs < 2500, `claim took ${claimMs.toFixed(0)} ms — a scan per unit would be far above this`);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[7] The creator's two functions");
await reset();
const C = await seedJee();
const cExam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
const cGroup = await uuid();
const cEn = await h.addQuestion(cExam.sections.en, { groupId: cGroup });
const cHi = await h.addQuestion(cExam.sections.hi, { groupId: cGroup });
const cSolo = await h.addQuestion(cExam.sections.en, { qNo: 2 });
const otherExam = await h.createExam(other.id, { category: "JEE Main" });
const otherQuestion = await h.addQuestion(otherExam.sections.en, {});
const EMPTY_CONTEXT = { granted: false, root: null, nodes: [], pending: 0, stuck: [] };
const context = (who, examId) => h.asUser(who.id, who.email, () => h.rpc("get_question_topic_context", { p_exam_id: examId }));
const setTopic = (who, questionId, topicId) =>
  h.asUser(who.id, who.email, () => h.rpc("set_question_topic", { p_question_id: questionId, p_topic_id: topicId }));

await test("get_question_topic_context: the owner with the grant gets the exam's syllabus, its pending count and what is stuck", async () => {
  await svc("topic_tagger_reconcile", {});
  await own("update public.question_topic_queue set attempts = 3 where question_id = $1", [cSolo]);
  await own("update public.question_topic_queue set attempts = 2 where question_id = $1", [cEn]);
  const ctx = await context(creator, cExam.examId);
  eq(sorted(Object.keys(ctx)), sorted(["granted", "root", "nodes", "pending", "stuck"]));
  eq([ctx.granted, ctx.root, ctx.pending, ctx.stuck], [true, { id: C.root, name: "JEE Main" }, 3, [cSolo]]);
  eq(ctx.nodes.length, 2 + 3 + 4, "levels 2 to 4, and not the root itself");
  eq(sorted(Object.keys(ctx.nodes[0])), ["id", "level", "name", "parent_id"]);
  eq(ctx.nodes.map((n) => n.level), [2, 2, 3, 3, 3, 4, 4, 4, 4], "ordered by level");
  eq(ctx.nodes.filter((n) => n.level === 2).map((n) => n.name), ["Mathematics", "Physics"], "then by name");
  assert(ctx.nodes.every((n) => !("origin" in n) && !("review_status" in n)), "a creator is not shown the review machinery");
});

await test("get_question_topic_context: anyone else gets the same empty shape — no error, no hint", async () => {
  eq(await context(other, cExam.examId), EMPTY_CONTEXT, "another creator's exam");
  eq(await context(other, otherExam.examId), EMPTY_CONTEXT, "their own exam, without the grant");
  eq(await context(unfinished, cExam.examId), EMPTY_CONTEXT, "an account with no profile");
  eq(await context(creator, NOBODY), EMPTY_CONTEXT, "an exam that does not exist");
  eq(await h.asAdmin(() => h.rpc("get_question_topic_context", { p_exam_id: cExam.examId })), EMPTY_CONTEXT, "the admin does not own it either; the admin has its own functions");
  eq(await h.asService(() => h.rpc("get_question_topic_context", { p_exam_id: cExam.examId })), EMPTY_CONTEXT, "no user at all");
});

await test("get_question_topic_context never creates anything: a category with no syllabus has root null", async () => {
  const bare = await h.createExam(creator.id, { category: "Brand New Exam" });
  await h.addQuestion(bare.sections.en, {});
  const nodesBefore = await count("public.syllabus_nodes");
  eq(await context(creator, bare.examId), { granted: true, root: null, nodes: [], pending: 1, stuck: [] });
  eq(await count("public.syllabus_nodes"), nodesBefore, "reading must not create the root");
});

await test("set_question_topic: a manual tag lands on the question and its twins and takes them out of the queue", async () => {
  const res = await setTopic(creator, cHi, C.friction);
  eq(sorted(Object.keys(res)), sorted(["question_ids", "topic_id", "topic_source"]));
  eq([sorted(res.question_ids), res.topic_id, res.topic_source], [sorted([cEn, cHi]), C.friction, "manual"]);
  for (const id of [cEn, cHi]) {
    eq(await question(id).then((q) => [q.topic_id, q.topic_source]), [C.friction, "manual"]);
    eq(await queueRow(id), undefined);
  }
  eq((await setTopic(creator, cSolo, C.inertia)).question_ids, [cSolo], "a question without twins is just itself");
  eq((await context(creator, cExam.examId)).pending, 0);
});

await test('set_question_topic(null) is "let MockSetu decide again": cleared on all twins and queued, due now', async () => {
  const res = await setTopic(creator, cEn, null);
  eq([sorted(res.question_ids), res.topic_id, res.topic_source], [sorted([cEn, cHi]), null, null]);
  for (const id of [cEn, cHi]) {
    eq(await question(id).then((q) => [q.topic_id, q.topic_source]), [null, null]);
    const row = await queueRow(id);
    assert(row.reason === "retag" && row.priority === 0 && row.attempts === 0 && row.due_in <= 0.5, JSON.stringify(row));
  }
  // The claim also picks up the untagged question of the previous test; the
  // order of units inside one claim is not part of the contract.
  const unit = (await claimAll()).units.find((u) => u.question_ids.includes(cEn));
  assert(unit, "the pair must be claimed");
  eq([unit.reason, unit.current_topic_id, sorted(unit.question_ids)], ["retag", null, sorted([cEn, cHi])], "and the worker picks it up as a retag");
  await apply([existing(unit, C.projectile)]);
  eq((await question(cHi)).topic_source, "ai");
});

await test("set_question_topic refuses, with a code the client turns into a sentence", async () => {
  await rejects(() => setTopic(other, cEn, C.friction), /^QUESTION_TOPIC_FORBIDDEN:/, "another creator's question");
  await rejects(() => setTopic(creator, NOBODY, C.friction), /^QUESTION_TOPIC_FORBIDDEN:/, "a question that does not exist");
  await rejects(() => h.asService(() => h.rpc("set_question_topic", { p_question_id: cEn, p_topic_id: C.friction })), /^QUESTION_TOPIC_FORBIDDEN:/, "nobody signed in");
  await rejects(() => setTopic(other, otherQuestion, C.friction), /^QUESTION_TOPICS_NOT_GRANTED:/, "their own question, without the grant");
  await rejects(() => setTopic(unfinished, cEn, C.friction), /^QUESTION_TOPIC_FORBIDDEN:/, "ownership is checked before the grant");
  const ghostTopic = await uuid();
  await rejects(() => setTopic(creator, cEn, ghostTopic),/^TOPIC_NOT_IN_EXAM_SYLLABUS:/, "a topic that does not exist");
  await rejects(() => setTopic(creator, cEn, C.lom), /^TOPIC_NOT_IN_EXAM_SYLLABUS:/, "a chapter");
  await adm("admin_syllabus_seed", { p_exam: "NEET", p_tree: [{ name: "Biology", chapters: [{ name: "Cell", topics: ["Mitosis"] }] }] });
  const neetTopic = await find(await find(await find(await find(null, "NEET"), "Biology"), "Cell"), "Mitosis");
  await rejects(() => setTopic(creator, cEn, neetTopic), /^TOPIC_NOT_IN_EXAM_SYLLABUS:/, "another exam's topic");
  const bare = await ownValue("select e.id from public.exams e where e.exam_category = 'Brand New Exam'");
  const bareQuestion = await ownValue("select q.id from public.parsed_questions q join public.sections s on s.id = q.section_id where s.exam_id = $1", [bare]);
  await rejects(() => setTopic(creator, bareQuestion, C.friction), /^TOPIC_NOT_IN_EXAM_SYLLABUS:/, "an exam with no syllabus at all");
  eq((await question(cEn)).topic_id, C.projectile, "and none of it changed anything");
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[8] The admin console's functions");

await test("every admin function refuses a signed-in user who is not the admin", async () => {
  const calls = {
    admin_topic_tagger_gate: {},
    admin_set_question_topics_access: { target_user_id: other.id, allow: true },
    admin_syllabus_roots: {},
    admin_syllabus_tree: { p_root: C.root },
    admin_syllabus_pending: {},
    admin_syllabus_add: { p_parent: null, p_name: "Mine" },
    admin_syllabus_rename: { p_node: C.physics, p_name: "Mine" },
    admin_syllabus_approve: { p_node_ids: [C.physics] },
    admin_syllabus_merge: { p_from: C.friction, p_into: C.inertia },
    admin_syllabus_move: { p_node: C.friction, p_new_parent: C.kinematics },
    admin_syllabus_delete: { p_node: C.friction },
    admin_syllabus_reject: { p_node: C.friction },
    admin_syllabus_seed: { p_exam: "Mine", p_tree: [] },
    admin_topic_tagger_health: {},
    admin_topic_needs_attention: {},
    admin_set_question_topic: { p_question_id: cEn, p_topic_id: C.friction },
    admin_topic_retry: {},
    admin_topic_tagger_set_enabled: { p_enabled: false },
  };
  eq(sorted([...Object.keys(calls), "admin_get_all_users"]), sorted(ADMIN_RPCS), "this test must cover every admin function");
  for (const [name, args] of Object.entries(calls)) {
    await rejects(() => asCreator(() => h.rpc(name, args)), /^Access Denied: Admin privileges required\./, `${name} let a creator in`);
  }
  await rejects(() => asCreator(() => h.rpcRows("admin_get_all_users")), /^Access Denied/, "admin_get_all_users let a creator in");
  eq(await count("public.syllabus_nodes", "name = 'Mine'"), 0);
  assert(await node(C.friction), "nothing was deleted");
  eq(await ownValue("select enabled from public.topic_tagger_state"), true);
});

await test("the grant: set explicitly, shown in the user list as the LAST column, refused for an account with no profile", async () => {
  eq(await adm("admin_set_question_topics_access", { target_user_id: other.id, allow: true }), true);
  eq(await adm("admin_set_question_topics_access", { target_user_id: other.id, allow: true }), true, "setting twice is not a toggle");
  const users = await h.asAdmin(() => h.rpcRows("admin_get_all_users"));
  eq(Object.keys(users[0]), ["id", "email", "phone", "user_type", "username", "created_at", "is_verified", "last_sign_in_at", "exams_created",
    "exams_attempted", "can_set_paper_type", "can_use_ai_import", "last_active_at", "can_view_question_topics"], "13 carried columns, the new one appended");
  const by = Object.fromEntries(users.map((u) => [u.email, u]));
  eq([by[other.email].can_view_question_topics, by[creator.email].can_view_question_topics, by[unfinished.email].can_view_question_topics], [true, true, false]);
  eq(by[creator.email].exams_created, 2, "the carried columns still compute");
  eq(await adm("admin_set_question_topics_access", { target_user_id: other.id, allow: false }), false);
  eq(await adm("admin_set_question_topics_access", { target_user_id: other.id, allow: null }), false);
  await rejects(() => adm("admin_set_question_topics_access", { target_user_id: unfinished.id, allow: true }), /no profile yet/, "it must not mint a profile row");
  eq(await count("public.profiles", "id = $1", [unfinished.id]), 0);
});

await test("add: an exam, a subject, and a clear refusal for a second spelling of what exists", async () => {
  await reset();
  const S = await seedJee();
  const exam = await adm("admin_syllabus_add", { p_parent: null, p_name: "  CAT  " });
  eq([exam.name, exam.level, exam.parent_id, exam.root_id, exam.origin, exam.review_status, exam.created_by], ["CAT", 1, null, exam.id, "admin", "approved", h.adminId], "the row comes back as json");
  const subject = await adm("admin_syllabus_add", { p_parent: S.root, p_name: "Chemistry" });
  eq([subject.level, subject.root_id, subject.norm_key], [2, S.root, "chemistry"]);
  const dup = await rejects(() => adm("admin_syllabus_add", { p_parent: S.root, p_name: "physic" }), /^SYLLABUS_DUPLICATE: "Physics" already exists here\.$/, "the message names the entry that exists");
  assert(dup, "duplicate refused");
  await rejects(() => adm("admin_syllabus_add", { p_parent: null, p_name: "jee mains" }), /^SYLLABUS_DUPLICATE: "JEE Main"/);
  await rejects(() => adm("admin_syllabus_add", { p_parent: S.root, p_name: "रसायन" }), /^SYLLABUS_NAME_INVALID:/);
  await rejects(() => adm("admin_syllabus_add", { p_parent: S.root, p_name: "y".repeat(121) }), /^SYLLABUS_NAME_INVALID:/);
  await rejects(() => adm("admin_syllabus_add", { p_parent: crypto.randomUUID(),p_name: "Orphan" }), /^SYLLABUS_NOT_FOUND:/);
  await rejects(() => adm("admin_syllabus_add", { p_parent: S.friction, p_name: "Too Deep" }), /^SYLLABUS_TOO_DEEP:/);
});

await test("rename: the old spelling keeps working, a collision is refused, and renaming approves", async () => {
  await reset();
  const S = await seedJee();
  const pending = await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.physics, p_name: "Kinematics 1D", p_origin: "ai" }));
  const renamed = await adm("admin_syllabus_rename", { p_node: pending, p_name: "Motion in a Straight Line" });
  eq([renamed.id, renamed.name, renamed.review_status, renamed.norm_key], [pending, "Motion in a Straight Line", "approved", "lin motion straight"]);
  eq(await find(S.physics, "kinematics 1d"), pending, "the worker proposing the old name finds the renamed entry");
  eq(await find(S.physics, "Motion in a straight line"), pending);

  await rejects(() => adm("admin_syllabus_rename", { p_node: pending, p_name: "kinematic" }), /^SYLLABUS_DUPLICATE: "Kinematics" already exists here — merge the two instead\.$/);
  await rejects(() => adm("admin_syllabus_rename", { p_node: pending, p_name: "!!" }), /^SYLLABUS_NAME_INVALID:/);
  await rejects(() => adm("admin_syllabus_rename", { p_node: crypto.randomUUID(),p_name: "X" }), /^SYLLABUS_NOT_FOUND:/);

  // A cosmetic rename (same key) leaves no alias; renaming BACK removes the one that would shadow.
  await adm("admin_syllabus_rename", { p_node: pending, p_name: "Motion In A Straight Line" });
  eq(await count("public.syllabus_aliases"), 1);
  await adm("admin_syllabus_rename", { p_node: pending, p_name: "Kinematics 1D" });
  const aliases = await own("select name, norm_key, node_id from public.syllabus_aliases");
  eq(aliases.map((a) => [a.norm_key, a.node_id]), [["lin motion straight", pending]], "an alias never shadows the live entry's own key");

  // An exam renamed: the old category text still leads to it.
  await adm("admin_syllabus_rename", { p_node: S.root, p_name: "JEE Main (Paper 1)" });
  eq(await find(null, "JEE Mains"), S.root);
});

await test("approve: only what was pending, counted", async () => {
  await reset();
  const S = await seedJee();
  const a = await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.lom, p_name: "Pseudo Force", p_origin: "ai" }));
  const b = await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.lom, p_name: "Circular Motion", p_origin: "ai" }));
  eq(await adm("admin_syllabus_approve", { p_node_ids: [a, S.friction, await uuid()] }), 1);
  eq([(await node(a)).review_status, (await node(b)).review_status], ["approved", "pending"]);
  eq(await adm("admin_syllabus_approve", { p_node_ids: [] }), 0);
  eq(await adm("admin_syllabus_approve", { p_node_ids: null }), 0);
});

await test("merge: colliding children fold together, the rest move across, questions and retired spellings follow", async () => {
  await reset();
  const S = await seedJee();
  const resolve = (parent, name, origin = "ai") => h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: parent, p_name: name, p_origin: origin }));
  // The AI invented a second chapter for what "Laws of Motion" already is.
  const dupChapter = await resolve(S.physics, "Newtonian Mechanics");
  const dupFriction = await resolve(dupChapter, "friction"); // collides with Laws of Motion > Friction
  const pseudo = await resolve(dupChapter, "Pseudo Force"); // does not collide
  // ... which had itself been renamed once, so a retired spelling points at it.
  await adm("admin_syllabus_rename", { p_node: dupChapter, p_name: "Newton's Mechanics" });
  eq(await find(S.physics, "Newtonian Mechanics"), dupChapter);
  // And a spelling retired UNDER it.
  await adm("admin_syllabus_rename", { p_node: pseudo, p_name: "Fictitious Force" });

  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const q1 = await h.addQuestion(exam.sections.en, {});
  const q2 = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const q3 = await h.addQuestion(exam.sections.en, { qNo: 3 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [dupFriction, q1]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [pseudo, q2]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [S.friction, q3]);

  const res = await adm("admin_syllabus_merge", { p_from: dupChapter, p_into: S.lom });
  eq(res, { moved_questions: 1, merged_children: 1, moved_children: 1 });
  eq([await node(dupChapter), await node(dupFriction)], [undefined, undefined], "the folded chapter and its colliding topic are gone");
  eq(await node(pseudo).then((n) => [n.parent_id, n.level, n.root_id, n.name]), [S.lom, 4, S.root, "Fictitious Force"], "the other topic moved across");
  eq(await question(q1).then((q) => [q.topic_id, q.topic_source]), [S.friction, "ai"], "its question moved to the survivor");
  eq(await question(q2).then((q) => [q.topic_id, q.topic_source]), [pseudo, "manual"], "a moved topic keeps its questions and who tagged them");
  eq((await question(q3)).topic_id, S.friction);

  eq(await find(S.physics, "Newton's Mechanics"), S.lom, "the folded entry's own name now means the survivor");
  eq(await find(S.physics, "Newtonian Mechanics"), S.lom, "and so does the spelling that had been retired into it");
  eq(await find(S.lom, "Pseudo Force"), pseudo, "a spelling retired under the folded chapter moved under the survivor");
  eq(await count("public.syllabus_aliases a", "not exists (select 1 from public.syllabus_nodes n where n.id = a.node_id)"), 0, "no alias points at nothing");
  eq(await count("public.syllabus_aliases a join public.syllabus_nodes n on n.norm_key = a.norm_key and n.parent_id is not distinct from a.parent_id"), 0, "no alias shadows a live sibling");
});

await test("merge refuses what cannot be one entry", async () => {
  const S = { root: await find(null, "JEE Main") };
  S.physics = await find(S.root, "Physics");
  S.lom = await find(S.physics, "Laws of Motion");
  S.friction = await find(S.lom, "Friction");
  await adm("admin_syllabus_seed", { p_exam: "NEET", p_tree: [{ name: "Physics", chapters: [{ name: "Laws of Motion", topics: ["Friction"] }] }] });
  const neet = await find(null, "NEET");
  const neetPhysics = await find(neet, "Physics");
  await rejects(() => adm("admin_syllabus_merge", { p_from: S.friction, p_into: S.lom }), /^SYLLABUS_LEVEL_MISMATCH:/, "a topic into a chapter");
  await rejects(() => adm("admin_syllabus_merge", { p_from: neetPhysics, p_into: S.physics }), /^SYLLABUS_ROOT_MISMATCH:/, "a subject into another exam's subject");
  await rejects(() => adm("admin_syllabus_merge", { p_from: S.friction, p_into: S.friction }), /^SYLLABUS_MERGE_INVALID:/, "an entry into itself");
  await rejects(() => adm("admin_syllabus_merge", { p_from: crypto.randomUUID(),p_into: S.friction }), /^SYLLABUS_NOT_FOUND:/);
  await rejects(() => adm("admin_syllabus_merge", { p_from: S.friction, p_into: null }), /^SYLLABUS_MERGE_INVALID:/);
  assert(await node(neetPhysics), "nothing was merged");
});

await test("merging two EXAMS: one syllabus, every level re-rooted, and the old category name still finds it", async () => {
  await reset();
  const S = await seedJee();
  // A second root that is the same exam under another name, with overlap and with things of its own.
  await adm("admin_syllabus_seed", {
    p_exam: "Joint Entrance Main",
    p_tree: [
      { name: "physics", chapters: [{ name: "Law of Motion", topics: ["Friction", "Pseudo Force"] }, { name: "Optics", topics: ["Lenses"] }] },
      { name: "Chemistry", chapters: [{ name: "Mole Concept", topics: ["Molar Mass"] }] },
    ],
  });
  const old = await find(null, "Joint Entrance Main");
  const oldPhysics = await find(old, "Physics");
  const oldLom = await find(oldPhysics, "Laws of Motion");
  const oldFriction = await find(oldLom, "Friction");
  const oldPseudo = await find(oldLom, "Pseudo Force");
  const oldOptics = await find(oldPhysics, "Optics");
  const oldLenses = await find(oldOptics, "Lens");
  const oldChem = await find(old, "Chemistry");
  const oldMolar = await find(await find(oldChem, "Mole Concept"), "Molar Mass");
  // A subject that had been renamed under the old root: its retired spelling must survive the merge.
  await adm("admin_syllabus_rename", { p_node: oldChem, p_name: "Chemical Science" });

  const exam = await h.createExam(creator.id, { category: "Joint Entrance Main" });
  const qa = await h.addQuestion(exam.sections.en, {});
  const qb = await h.addQuestion(exam.sections.en, { qNo: 2 });
  const qc = await h.addQuestion(exam.sections.en, { qNo: 3 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [oldFriction, qa]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = $2", [oldLenses, qb]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [oldMolar, qc]);

  const res = await adm("admin_syllabus_merge", { p_from: old, p_into: S.root });
  // merged: Physics, Laws of Motion, Friction. moved: Pseudo Force, Optics, Chemical Science.
  eq(res, { moved_questions: 1, merged_children: 3, moved_children: 3 });
  eq(await node(old), undefined, "the folded exam is gone");
  eq(await count("public.syllabus_nodes", "parent_id is null"), 1, "one exam left");
  eq(await count("public.syllabus_nodes n join public.syllabus_nodes p on p.id = n.parent_id", "n.root_id <> p.root_id or n.level <> p.level + 1"), 0, "every moved subtree was re-rooted, level by level");
  eq(await count("public.syllabus_nodes", "root_id <> $1", [S.root]), 0);

  eq((await question(qa)).topic_id, S.friction, "a question under a folded topic moved to the survivor");
  eq(await node(oldPseudo).then((n) => [n.parent_id, n.root_id]), [S.lom, S.root], "a topic with no counterpart moved under the surviving chapter");
  eq(await node(oldLenses).then((n) => [n.root_id, n.level]), [S.root, 4], "a whole chapter moved, its topics with it");
  eq(await node(oldOptics).then((n) => n.parent_id), S.physics);
  eq(await question(qb).then((q) => q.topic_id), oldLenses, "and their questions never noticed");
  eq(await node(oldChem).then((n) => [n.parent_id, n.root_id, n.name]), [S.root, S.root, "Chemical Science"]);
  eq(await find(S.root, "Chemistry"), oldChem, "a spelling retired under the folded exam moved with it");
  eq(await question(qc).then((q) => [q.topic_id, q.topic_source]), [oldMolar, "manual"]);

  // The exam row still says "Joint Entrance Main". Everything keyed on its category follows the alias.
  eq(await find(null, "Joint Entrance Main"), S.root);
  const ctx = await context(creator, exam.examId);
  eq([ctx.granted, ctx.root], [true, { id: S.root, name: "JEE Main" }], "the creator's page finds the merged syllabus");
  assert(ctx.nodes.some((n) => n.id === oldLenses) && ctx.nodes.some((n) => n.id === S.friction), "with both exams' entries in it");
  eq((await setTopic(creator, qa, oldLenses)).topic_id, oldLenses, "and a topic that came from the folded exam can be chosen");
  const fresh = await h.addQuestion(exam.sections.en, { qNo: 4 });
  const claim = await claimAll();
  eq(claim.units.map((u) => [u.unit, u.root_id, u.root_name]), [[fresh, S.root, "JEE Main"]], "the worker classifies against the merged syllabus, and creates no second root");
  eq(await count("public.syllabus_nodes", "parent_id is null"), 1);
  // Changing the category text to the survivor's own name is not a change of exam.
  await asCreator(() => h.query("update public.exams set exam_category = 'JEE Main' where id = $1", [exam.examId]));
  eq(await count("public.question_topic_queue", "reason = 'exam_changed'"), 0, "an alias and its target are the same exam");
});

await test("move: one level up, same exam, no collision — and the entry's retired spellings go with it", async () => {
  await reset();
  const S = await seedJee();
  await adm("admin_syllabus_rename", { p_node: S.projectile, p_name: "Projectiles" }); // leaves alias "Projectile Motion" under Kinematics
  const moved = await adm("admin_syllabus_move", { p_node: S.projectile, p_new_parent: S.lom });
  eq([moved.id, moved.parent_id, moved.level, moved.root_id], [S.projectile, S.lom, 4, S.root]);
  eq(await find(S.lom, "Projectile Motion"), S.projectile, "its old name is findable where it now lives");
  eq(await find(S.kinematics, "Projectile Motion"), null, "and no longer where it used to");
  eq((await adm("admin_syllabus_move", { p_node: S.projectile, p_new_parent: S.lom })).parent_id, S.lom, "moving to where it already is changes nothing");

  await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.kinematics, p_name: "friction", p_origin: "ai" }));
  const kFriction = await find(S.kinematics, "Friction");
  await rejects(() => adm("admin_syllabus_move", { p_node: kFriction, p_new_parent: S.lom }), /^SYLLABUS_DUPLICATE: "Friction" already exists there — merge the two instead\.$/);
  await rejects(() => adm("admin_syllabus_move", { p_node: S.projectile, p_new_parent: S.physics }), /^SYLLABUS_LEVEL_MISMATCH:/, "a topic directly under a subject");
  await rejects(() => adm("admin_syllabus_move", { p_node: S.root, p_new_parent: S.physics }), /^SYLLABUS_LEVEL_MISMATCH:/, "an exam cannot move");
  await adm("admin_syllabus_seed", { p_exam: "NEET", p_tree: [{ name: "Physics", chapters: [{ name: "Optics", topics: ["Lenses"] }] }] });
  const neetOptics = await find(await find(await find(null, "NEET"), "Physics"), "Optics");
  await rejects(() => adm("admin_syllabus_move", { p_node: S.projectile, p_new_parent: neetOptics }), /^SYLLABUS_ROOT_MISMATCH:/, "into another exam");
  await rejects(() => adm("admin_syllabus_move", { p_node: crypto.randomUUID(),p_new_parent: S.lom }), /^SYLLABUS_NOT_FOUND:/);

  // A whole chapter moves between subjects; its topics stay under it.
  const chapter = await adm("admin_syllabus_move", { p_node: S.kinematics, p_new_parent: S.maths });
  eq([chapter.parent_id, chapter.level], [S.maths, 3]);
  eq(await node(kFriction).then((n) => [n.parent_id, n.level, n.root_id]), [S.kinematics, 4, S.root]);
});

await test("delete refuses an entry that questions use, and says how many; reject sends them back to the worker", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main", languages: ["en", "hi"] });
  const g = await uuid();
  const a = await h.addQuestion(exam.sections.en, { groupId: g });
  const b = await h.addQuestion(exam.sections.hi, { groupId: g });
  const c = await h.addQuestion(exam.sections.en, { qNo: 2 });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = any($2::uuid[])", [S.friction, `{${a},${b}}`]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.inertia, c]);

  await rejects(() => adm("admin_syllabus_delete", { p_node: S.friction }), /^SYLLABUS_IN_USE: 2 questions use this entry — merge it into another one instead\.$/);
  await rejects(() => adm("admin_syllabus_delete", { p_node: S.physics }), /^SYLLABUS_IN_USE: 3 questions use this entry/, "counted through everything under it");
  await rejects(() => adm("admin_syllabus_delete", { p_node: S.root }), /^SYLLABUS_IN_USE: 3 /);
  await rejects(() => adm("admin_syllabus_delete", { p_node: crypto.randomUUID() }), /^SYLLABUS_NOT_FOUND:/);
  eq(await adm("admin_syllabus_delete", { p_node: S.maths }), { deleted: 3 }, "an unused subject goes, with its chapter and topic");
  eq(await node(S.matrices), undefined);
  // The database itself holds the line too: no path deletes a topic in use.
  await rejects(() => own("delete from public.syllabus_nodes where id = $1", [S.friction]), /foreign key/, "the foreign key is NO ACTION");

  eq(await adm("admin_syllabus_reject", { p_node: S.lom }), { requeued: 3 }, "everything under the rejected chapter, manual included");
  for (const id of [a, b, c]) {
    eq(await question(id).then((q) => [q.topic_id, q.topic_source]), [null, null]);
    const row = await queueRow(id);
    assert(row.reason === "retag" && row.attempts === 0 && row.due_in <= 0.5, JSON.stringify(row));
  }
  eq([await node(S.lom), await node(S.friction), await node(S.inertia)], [undefined, undefined, undefined], "the entry and what was under it are gone");
  assert(await node(S.kinematics), "its siblings are not");
  await rejects(() => adm("admin_syllabus_reject", { p_node: S.lom }), /^SYLLABUS_NOT_FOUND:/);
  eq(await adm("admin_syllabus_reject", { p_node: S.projectile }), { requeued: 0 });
});

await test("the starter-syllabus loader: counts what it creates, creates nothing twice, and approves what was waiting", async () => {
  await reset();
  const total = JEE.length + JEE.reduce((n, s) => n + s.chapters.length + s.chapters.reduce((m, c) => m + c.topics.length, 0), 0);
  eq(await adm("admin_syllabus_seed", { p_exam: "JEE Main", p_tree: JEE }), { created: total, existing: 0 }, "the exam itself is not counted — created is the number of entries in the file");
  eq(await count("public.syllabus_nodes"), total + 1);
  eq(await count("public.syllabus_nodes", "origin = 'seed' and review_status = 'approved'"), total + 1);
  eq(await adm("admin_syllabus_seed", { p_exam: "JEE Main", p_tree: JEE }), { created: 0, existing: total }, "idempotent");
  eq(await adm("admin_syllabus_seed", { p_exam: "jee mains", p_tree: JEE }), { created: 0, existing: total }, "the exam is found by key, not by spelling");
  eq(await count("public.syllabus_nodes"), total + 1);

  // The AI got there first with one entry; the starter syllabus vouches for it.
  const root = await find(null, "JEE Main");
  const physics = await find(root, "Physics");
  const pending = await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: physics, p_name: "Rotational Motion", p_origin: "ai" }));
  const more = [{ name: "Physics", chapters: [{ name: "rotational motions", topics: ["Torque", "torque", "Angular Momentum"] }] }];
  eq(await adm("admin_syllabus_seed", { p_exam: "JEE Main", p_tree: more }), { created: 2, existing: 3 }, "a name repeated inside the file is found the second time");
  eq(await node(pending).then((n) => [n.review_status, n.origin, n.name]), ["approved", "ai", "Rotational Motion"], "approved, and otherwise left as it was");

  // A root the system created while classifying is simply reused.
  const exam = await h.createExam(creator.id, { category: "GATE" });
  await h.addQuestion(exam.sections.en, {});
  await claimAll();
  eq(await adm("admin_syllabus_seed", { p_exam: "GATE", p_tree: [{ name: "Aptitude", chapters: [] }] }), { created: 1, existing: 0 });
  eq(await count("public.syllabus_nodes", "parent_id is null and norm_key = 'gat'"), 1);

  await rejects(() => adm("admin_syllabus_seed", { p_exam: "JEE Main", p_tree: [{ name: "भौतिकी", chapters: [] }] }), /^SYLLABUS_NAME_INVALID:/, "an invalid name fails the load and says so");
  await rejects(() => adm("admin_syllabus_seed", { p_exam: "  ", p_tree: JEE }), /^SYLLABUS_NAME_INVALID:/);
  await rejects(() => adm("admin_syllabus_seed", { p_exam: "X Exam", p_tree: { name: "not a list" } }), /^SYLLABUS_SEED_INVALID:/);
  eq(await find(null, "X Exam"), null, "a refused load leaves nothing half-made");
});

await test("the review queue and the tree views: paths, counts, a sample to judge by", async () => {
  await reset();
  const S = await seedJee();
  const resolve = (parent, name) => h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: parent, p_name: name, p_origin: "ai" }));
  const newChapter = await resolve(S.physics, "Rotational Motion");
  const newTopic = await resolve(newChapter, "Torque");
  await own("update public.syllabus_nodes set created_at = now() - interval '2 hours' where id = $1", [newChapter]);
  await own("update public.syllabus_nodes set created_at = now() - interval '1 hour' where id = $1", [newTopic]);
  const lonely = await resolve(S.lom, "Banking of Roads");
  await adm("admin_syllabus_rename", { p_node: S.inertia, p_name: "Law of Inertia" });

  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const q1 = await h.addQuestion(exam.sections.en, { text: "<p>A <b>wrench</b> turns a&nbsp;bolt. " + "Why does a longer handle help? ".repeat(20) + "</p>" });
  const q2 = await h.addQuestion(exam.sections.en, { qNo: 2, text: '<p><img src="x.png"></p>', createdAt: new Date(Date.now() + 1000).toISOString() });
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = any($2::uuid[])", [newTopic, `{${q1},${q2}}`]);

  const pending = await adm("admin_syllabus_pending", {});
  eq(pending.map((p) => p.id), [newChapter, newTopic, lonely], "oldest first");
  eq(sorted(Object.keys(pending[0])), sorted(["id", "level", "name", "root_id", "path", "questions", "sample", "created_at"]));
  eq(pending[1].path, [{ id: S.root, level: 1, name: "JEE Main" }, { id: S.physics, level: 2, name: "Physics" }, { id: newChapter, level: 3, name: "Rotational Motion" }, { id: newTopic, level: 4, name: "Torque" }], "from the exam down to the entry itself");
  eq([pending[0].level, pending[0].questions, pending[1].questions, pending[2].questions], [3, 2, 2, 0], "a chapter counts what is under its topics");
  assert(pending[0].sample.startsWith("A wrench turns a bolt. Why does a longer handle help?") && pending[0].sample.length === 240, `tags stripped, 240 characters, and a question with words preferred over an image-only one: ${pending[0].sample}`);
  eq(pending[2].sample, null);
  eq((await adm("admin_syllabus_pending", { p_limit: 1 })).length, 1);

  const roots = await adm("admin_syllabus_roots", {});
  eq(roots, [{ id: S.root, name: "JEE Main", origin: "seed", review_status: "approved", subjects: 2, chapters: 4, topics: 6, pending: 3, questions: 2 }]);

  const tree = await adm("admin_syllabus_tree", { p_root: S.root });
  eq(sorted(Object.keys(tree)), ["aliases", "nodes"]);
  eq(tree.nodes.length, 1 + 2 + 4 + 6, "the root itself is included");
  eq(sorted(Object.keys(tree.nodes[0])), sorted(["id", "parent_id", "level", "name", "origin", "review_status", "questions"]));
  eq(tree.nodes[0], { id: S.root, parent_id: null, level: 1, name: "JEE Main", origin: "seed", review_status: "approved", questions: 0 });
  const byId = Object.fromEntries(tree.nodes.map((n) => [n.id, n]));
  eq([byId[newTopic].questions, byId[newChapter].questions, byId[S.friction].questions, byId[newTopic].review_status], [2, 0, 0, "pending"], "questions counts direct tags only: 0 above topic level");
  eq(tree.aliases.map((a) => [a.parent_id, a.name, a.node_id, typeof a.id]), [[S.lom, "Inertia", S.inertia, "string"]]);
  eq((await adm("admin_syllabus_tree", { p_root: newTopic })).nodes.length, 13, "any entry's id returns its exam's tree");
  eq(await adm("admin_syllabus_tree", { p_root: NOBODY }), { nodes: [], aliases: [] });
});

await test("needs attention, retry, and the admin's own tagging", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { name: "Paper X", category: "JEE Main", languages: ["en", "hi"], section: "Physics" });
  const g = await uuid();
  const stuck = await h.addQuestion(exam.sections.en, { qNo: 7, text: "<p>A <i>hard</i> one</p>", groupId: g, imageUrl: "https://x/i.png" });
  const twin = await h.addQuestion(exam.sections.hi, { qNo: 7, text: "<p>twin</p>", groupId: g });
  const empty = await h.addQuestion(exam.sections.en, { qNo: 8, text: "" });
  const fine = await h.addQuestion(exam.sections.en, { qNo: 9 });
  const orphanExam = await h.createExam(creator.id, { category: "No Syllabus Yet" });
  const orphan = await h.addQuestion(orphanExam.sections.en, {});
  await svc("topic_tagger_reconcile", {});
  await own("update public.question_topic_queue set attempts = 6, last_error = 'blocked: SAFETY', next_attempt_at = now() + interval '1 day' where question_id = $1", [stuck]);
  await own("update public.question_topic_queue set attempts = 5, last_error = 'no JSON in reply', next_attempt_at = now() + interval '1 day' where question_id = $1", [orphan]);
  await own("update public.question_topic_queue set attempts = 4 where question_id = $1", [fine]);
  await own("update public.question_topic_queue set last_error = 'empty: no text and no image', next_attempt_at = now() + interval '1 day' where question_id = $1", [empty]);

  const list = await adm("admin_topic_needs_attention", {});
  eq(list.map((r) => r.question_id), [stuck, orphan, empty], "five failures or more, or empty — worst first; four failures is not yet attention");
  eq(sorted(Object.keys(list[0])), sorted(["question_id", "exam_id", "exam_name", "exam_category", "root_id", "section_name", "q_no", "snippet", "has_image", "attempts", "last_error", "next_attempt_at"]));
  eq([list[0].exam_id, list[0].exam_name, list[0].exam_category, list[0].root_id, list[0].section_name, list[0].q_no, list[0].snippet, list[0].has_image, list[0].attempts, list[0].last_error],
    [exam.examId, "Paper X", "JEE Main", S.root, "Physics", 7, "A hard one", true, 6, "blocked: SAFETY"]);
  eq([list[1].root_id, list[2].has_image, list[2].snippet], [null, false, ""], "an exam with no syllabus yet has no root to pick from");
  eq((await adm("admin_topic_needs_attention", { p_limit: 1 })).length, 1);

  // The admin tags it by hand: the question and its twin, manual, out of the queue.
  const set = await adm("admin_set_question_topic", { p_question_id: stuck, p_topic_id: S.friction });
  eq([sorted(set.question_ids), set.topic_source], [sorted([stuck, twin]), "manual"]);
  eq(await count("public.question_topic_queue", "question_id = any($1::uuid[])", [`{${stuck},${twin}}`]), 0);
  await rejects(() => adm("admin_set_question_topic", { p_question_id: stuck, p_topic_id: S.lom }), /^TOPIC_NOT_IN_EXAM_SYLLABUS:/, "the same rule about the exam's own syllabus");
  await rejects(() => adm("admin_set_question_topic", { p_question_id: orphan, p_topic_id: S.friction }), /^TOPIC_NOT_IN_EXAM_SYLLABUS:/);
  await rejects(() => adm("admin_set_question_topic", { p_question_id: NOBODY, p_topic_id: S.friction }), /^QUESTION_NOT_FOUND:/);
  eq((await adm("admin_set_question_topic", { p_question_id: twin, p_topic_id: null })).topic_id, null, "and back to automatic");

  eq(await adm("admin_topic_retry", { p_question_ids: [fine, NOBODY] }), 1, "retry the given questions");
  const retried = await queueRow(fine);
  assert(retried.attempts === 0 && retried.last_error === null && retried.due_in <= 0.5, JSON.stringify(retried));
  eq(await adm("admin_topic_retry", {}), 2, '"Retry all" is everything the list shows');
  eq(await queueRow(orphan).then((r) => [r.attempts, r.last_error]), [0, null]);
  eq(await adm("admin_topic_needs_attention", {}), []);
});

await test("the health panel names every link of the chain and never the secret", async () => {
  await reset();
  const S = await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const ids = [];
  for (let i = 0; i < 6; i++) ids.push(await h.addQuestion(exam.sections.en, { qNo: i + 1, text: i === 5 ? "" : "<p>q</p>" }));
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'ai' where id = any($2::uuid[])", [S.friction, `{${ids[0]},${ids[1]}}`]);
  await own("update public.parsed_questions set topic_id = $1, topic_source = 'manual' where id = $2", [S.inertia, ids[2]]);
  await svc("topic_tagger_reconcile", {});
  await own("update public.question_topic_queue set attempts = 5, next_attempt_at = now() + interval '1 day' where question_id = $1", [ids[3]]);
  await own("update public.question_topic_queue set last_error = 'empty: no text and no image', next_attempt_at = now() + interval '1 day' where question_id = $1", [ids[5]]);
  await h.asService(() => h.rpc("syllabus_resolve_child", { p_parent: S.lom, p_name: "Pseudo Force", p_origin: "ai" }));
  await svc("topic_tagger_rest_key", { p_slot: "fallback", p_seconds: 900, p_reason: "429" });
  for (let i = 0; i < 12; i++) {
    await own("insert into public.topic_tagger_runs (trigger, started_at, finished_at, gemini_calls, note) values ('cron', now() - ($1 || ' minutes')::interval, now(), 2, $2)", [String(i), "run " + i]);
  }
  await own("update public.topic_tagger_state set paused_until = now() + interval '1 hour', pause_reason = 'all Gemini keys resting', model_chain = '{\"models\":[\"gemini-2.5-flash-lite\"]}'::jsonb");

  const health = await adm("admin_topic_tagger_health", {});
  eq(sorted(Object.keys(health)), sorted(["questions", "queue", "review_pending", "roots", "state", "keys", "calls_today", "runs", "cron", "last_http"]));
  eq(health.questions, { total: 6, tagged: 3, ai: 2, manual: 1, untagged: 3 });
  eq(health.queue, { total: 3, due: 1, needs_attention: 1, empty: 1 });
  eq(health.queue.needs_attention + health.queue.empty, (await adm("admin_topic_needs_attention", {})).length, "the badge adds the two: together they are the list");
  // A picture-only question the worker could not send fails as 'empty:' and
  // still counts tries: one row in the list, so one in the counts — as empty.
  await own("update public.question_topic_queue set attempts = 5, last_error = 'empty: no readable text and no image that can be sent' where question_id = $1", [ids[4]]);
  const both = (await adm("admin_topic_tagger_health", {})).queue;
  eq([both.needs_attention, both.empty], [1, 2], "empty AND five tries is counted once, as empty");
  eq(both.needs_attention + both.empty, (await adm("admin_topic_needs_attention", {})).length, "still the length of the list");
  eq([health.review_pending, health.roots, health.calls_today], [1, 1, 24]);
  eq(sorted(Object.keys(health.state)), sorted(["enabled", "running_until", "paused_until", "pause_reason", "function_url", "last_tick_at", "model_chain"]));
  eq([health.state.enabled, health.state.pause_reason, health.state.model_chain, health.state.running_until, health.state.last_tick_at],
    [true, "all Gemini keys resting", { models: ["gemini-2.5-flash-lite"] }, null, null]);
  assert(/\/functions\/v1\/topic-tagger$/.test(health.state.function_url));
  eq(health.keys.map((k) => [k.slot, k.reason, Date.parse(k.until) > Date.now()]), [["fallback", "429", true]]);
  eq([health.runs.length, health.runs[0].note, health.runs[9].note], [10, "run 0", "run 9"], "the last ten runs, newest first");
  eq(health.cron, { installed: true, schedule: "* * * * *" });
  eq(health.last_http, null, "nothing has been posted yet");
  const secret = await ownValue("select secret from public.topic_tagger_state");
  assert(!JSON.stringify(health).includes(secret) && !("secret" in health.state), "the secret must never reach the browser");

  // What the scheduler's last call came back with.
  await own("update public.topic_tagger_state set last_request_id = 41, last_tick_at = now() - interval '30 seconds'");
  const inFlight = (await adm("admin_topic_tagger_health", {})).last_http;
  eq([inFlight.status_code, inFlight.error, typeof inFlight.at], [null, null, "string"], "sent, no answer recorded yet");
  await own("insert into net._http_response (id, status_code, error_msg, timed_out) values (41, 404, NULL, false), (40, 202, NULL, false)");
  eq((await adm("admin_topic_tagger_health", {})).last_http.status_code, 404, "a wrong function URL shows up here as a non-2xx");
  await own("update net._http_response set status_code = NULL, timed_out = true where id = 41");
  eq((await adm("admin_topic_tagger_health", {})).last_http.error, "timed out");
  await own("update net._http_response set error_msg = 'Could not resolve host' where id = 41");
  eq((await adm("admin_topic_tagger_health", {})).last_http.error, "Could not resolve host");

  // A database where pg_cron was never installed still has a health panel.
  await h.asOwner(() => h.exec("ALTER TABLE cron.job RENAME TO job_hidden; ALTER TABLE net._http_response RENAME TO response_hidden;"));
  try {
    const bare = await adm("admin_topic_tagger_health", {});
    eq([bare.cron, bare.last_http], [{ installed: null, schedule: null }, null], "null means pg_cron is not there at all");
  } finally {
    await h.asOwner(() => h.exec("ALTER TABLE cron.job_hidden RENAME TO job; ALTER TABLE net.response_hidden RENAME TO _http_response;"));
  }
  await own("delete from cron.job where jobname = 'topic-tagger-tick'");
  eq((await adm("admin_topic_tagger_health", {})).cron, { installed: false, schedule: null }, "pg_cron is there but the job is not");
  await h.applyMigration(TOPIC_TAGGER_CRON_MIGRATION);
  eq((await adm("admin_topic_tagger_health", {})).cron.installed, true, "re-pasting the scheduler file puts it back");

  eq(await adm("admin_topic_tagger_set_enabled", { p_enabled: false }), false);
  eq((await adm("admin_topic_tagger_health", {})).state.enabled, false);
  eq(await adm("admin_topic_tagger_set_enabled", { p_enabled: true }), true);
});

// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[9] The scheduler");
const tick = () => h.runCronJob("topic-tagger-tick").then((rows) => Object.values(rows[0])[0]);

await test("both jobs exist exactly once, however often the file is pasted", async () => {
  const jobs = await own("select jobname, schedule, command from cron.job order by jobname");
  eq(jobs, [
    { jobname: "topic-tagger-housekeeping", schedule: "17 3 * * *", command: "DELETE FROM cron.job_run_details WHERE end_time < now() - interval '3 days'" },
    { jobname: "topic-tagger-tick", schedule: "* * * * *", command: "SELECT public.topic_tagger_tick()" },
  ]);
  eq(await ownValue("select function_url from public.topic_tagger_state"), "https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger", "the .env project, not the one config.toml names");
});

await test("a tick with nothing due sends nothing; with something due it posts the secret and the action", async () => {
  await reset();
  eq(await tick(), { fired: false, reason: "idle" });
  eq(await count("net.http_request_queue"), 0);

  await seedJee();
  const exam = await h.createExam(creator.id, { category: "JEE Main" });
  const id = await h.addQuestion(exam.sections.en, {});
  const fired = await tick();
  eq([fired.fired, typeof fired.request_id], [true, "number"], "the tick queued the question itself and then fired");
  assert(await queueRow(id), "reconcile ran inside the tick");
  const [request] = await own("select id, url, headers, body, timeout_milliseconds from net.http_request_queue");
  const secret = await ownValue("select secret from public.topic_tagger_state");
  eq([request.id, request.url, request.body, request.timeout_milliseconds], [fired.request_id, "https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger", { action: "tick" }, 10000]);
  eq(request.headers, { "Content-Type": "application/json", "x-tagger-secret": secret });
  const state = await h.asOwner(() => h.one("select last_request_id, last_tick_at is not null as ticked from public.topic_tagger_state"));
  eq(state, { last_request_id: fired.request_id, ticked: true });
});

await test("the tick says why it did not fire: disabled, running, paused, no url", async () => {
  const set = (sql) => own(`update public.topic_tagger_state set ${sql}`);
  const sent = () => count("net.http_request_queue");
  const before = await sent();
  await set("enabled = false");
  eq(await tick(), { fired: false, reason: "disabled" });
  await set("enabled = true, running_until = now() + interval '1 minute'");
  eq(await tick(), { fired: false, reason: "running" });
  await set("running_until = now() - interval '1 second', paused_until = now() + interval '1 hour'");
  eq(await tick(), { fired: false, reason: "paused" });
  await set("paused_until = NULL, function_url = NULL");
  eq(await tick(), { fired: false, reason: "no_url" });
  await set("function_url = '  '");
  eq(await tick(), { fired: false, reason: "no_url" });
  eq(await sent(), before, "none of those sent anything");
  await set("function_url = 'https://dwqlxyvrlrwzjwmjiost.supabase.co/functions/v1/topic-tagger'");
  eq((await tick()).fired, true, "an expired lease does not hold the scheduler back");
});

await test("a tick that fails never raises: it returns the reason and writes it where the console shows it, once", async () => {
  await h.asOwner(() => h.exec("ALTER FUNCTION net.http_post(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post_gone"));
  try {
    const first = await tick();
    eq([first.fired, first.reason], [false, "error"]);
    assert(/http_post/.test(first.error), `the reason is the real error: ${first.error}`);
    await tick();
    await tick();
    const logged = await own("select trigger, error, finished_at is not null as done from public.topic_tagger_runs where trigger = 'scheduler'");
    eq(logged.length, 1, "a broken link is logged once per half hour, not once per minute");
    assert(logged[0].done && logged[0].error.startsWith("the scheduler tick failed: "), JSON.stringify(logged[0]));
    const health = await adm("admin_topic_tagger_health", {});
    assert(health.runs.some((r) => r.trigger === "scheduler" && /http_post/.test(r.error)), "the health panel shows it");
  } finally {
    await h.asOwner(() => h.exec("ALTER FUNCTION net.http_post_gone(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post"));
  }
  eq((await tick()).fired, true, "and it recovers by itself");
});

await test("the scheduler file proves pg_net at paste time even when its trial tick has nothing to send", async () => {
  // Paused: the trial tick answers before it reaches its own http_post — the
  // state the owner is likely in when pasting right after "Run now".
  const setPause = (sql) => own(`update public.topic_tagger_state set paused_until = ${sql}`);
  await setPause("now() + interval '1 hour'");
  try {
    await h.asOwner(() => h.exec("ALTER FUNCTION net.http_post(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post_gone"));
    let refused = null;
    try {
      await h.applyMigration(TOPIC_TAGGER_CRON_MIGRATION);
    } catch (e) {
      refused = e;
    } finally {
      await h.asOwner(() => h.exec("ALTER FUNCTION net.http_post_gone(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post"));
    }
    assert(refused, "a paste on a database whose pg_net cannot be called reported success: the trial tick was paused and never tried it");
    assert(/http_post/.test(String(refused.message)), `the paste fails with pg_net's own reason: ${refused.message}`);

    const before = await count("net.http_request_queue");
    const seen = await h.applyMigration(TOPIC_TAGGER_CRON_MIGRATION);
    const notice = seen.find((n) => n.startsWith("topic tagger scheduler installed"));
    assert(notice && /"reason": "paused"/.test(notice), `the paste succeeds and reports what the trial tick said: ${notice}`);
    eq(await count("net.http_request_queue"), before, "the trial pg_net call was rolled back: nothing is sent at paste time");
    eq(await count("cron.job", "jobname in ('topic-tagger-tick', 'topic-tagger-housekeeping')"), 2, "and the jobs are still exactly two");
  } finally {
    await setPause("NULL");
  }
});

await test("old run rows and old cron history are trimmed", async () => {
  await own("insert into public.topic_tagger_runs (trigger, started_at) values ('cron', now() - interval '15 days'), ('cron', now() - interval '13 days')");
  await tick();
  eq(await count("public.topic_tagger_runs", "started_at < now() - interval '14 days'"), 0, "a fortnight of runs is kept");
  eq(await count("public.topic_tagger_runs", "started_at < now() - interval '12 days'"), 1);

  await own("insert into cron.job_run_details (jobid, status, end_time) values (1, 'succeeded', now() - interval '4 days'), (1, 'succeeded', now() - interval '2 days')");
  await h.runCronJob("topic-tagger-housekeeping");
  eq(await count("cron.job_run_details"), 1, "1,440 rows a day would otherwise pile up for ever");
});

// ─── Results ────────────────────────────────────────────────────────────────
await h.close();
console.log("\n" + "─".repeat(60));
console.log(`  ${passed} passed, ${failed} failed`);
if (failures.length > 0) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  • ${f.name}\n    ${f.error}`);
}
console.log("─".repeat(60) + "\n");
process.exit(failed > 0 ? 1 : 0);
