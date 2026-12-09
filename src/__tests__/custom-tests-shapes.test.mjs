/**
 * custom-tests-shapes.test.mjs — DOES THE SQL HAND BACK WHAT types.ts SAYS?
 *
 * Every function the browser calls, called through the world as the user who
 * would call it, in every state that changes the shape of the reply (refusals
 * too), and each reply's keys and value types compared with the shapes in
 * src/lib/customTests/types.ts. The expected shapes are written out BY HAND
 * below from types.ts (the file is never parsed), so a key that one side
 * renames, drops or retypes shows up here as the lie it is: the TypeScript
 * promising a key the SQL never sends, or the SQL sending one nobody typed.
 *
 *   [1] reading the bank     bank as guest / student / creator / switched off;
 *                            tree; questions by page and by ids (with gone)
 *   [2] building             create (plain, started, short), the refusals
 *                            too_few / daily_limit / saved_limit / bad_request /
 *                            not_student / not_enabled, from an attempt, list,
 *                            get, update, delete, delete_many
 *   [3] taking               start (new, resumed, by id, expired, submitted,
 *                            sectional), save, time_up, next section, check
 *                            (and its repeat), submit (and again), result
 *                            (with a question whose paper went)
 *   [4] sharing and admin    share on / off / sharing_off, shared (alive, dead,
 *                            owner, guest), accept, settings, stats
 *   [5] api.ts and ids       a malformed id never reaches the server and comes
 *                            back as not_found; a 22P02 from the server does too
 *
 * Needs PGlite, esbuild and jsdom; prints SKIP and exits 0 without them.
 * Run: node src/__tests__/custom-tests-shapes.test.mjs
 */

import { randomUUID } from "crypto";
import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens } from "./helpers/customTestsScreen.mjs";

let passed = 0;
let failed = 0;
const failures = [];
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

// ─── The shape language ─────────────────────────────────────────────────────
//   "s" string · "n" finite number · "b" boolean · "null" · "json" anything defined
//   "e:a,b,c" one of those strings · "N:2,3,4" one of those numbers
//   alternatives joined with "|": "s|null"
//   ["arr", item] an array of item; ["arr", item, "null"] or null
//   { key: spec, "?key": spec } an object with exactly those keys ("?" = may be absent)
//   { $nullable: true, … } the object or null · { $map: spec } an object of any keys, each spec
const nul = (spec) => ({ ...spec, $nullable: true });
const arr = (item, nullable = false) => (nullable ? ["arr", item, "null"] : ["arr", item]);

function scalarOk(v, tag) {
  if (tag === "s") return typeof v === "string";
  if (tag === "n") return typeof v === "number" && Number.isFinite(v);
  if (tag === "b") return typeof v === "boolean";
  if (tag === "null") return v === null;
  if (tag === "json") return v !== undefined;
  if (tag.startsWith("e:")) return tag.slice(2).split(",").includes(v);
  if (tag.startsWith("N:")) return tag.slice(2).split(",").map(Number).includes(v);
  throw new Error(`bad tag ${tag}`);
}

function check(v, spec, path, out) {
  if (typeof spec === "string") {
    // An enum may end in "|null" ("e:exam,practice|null"); its own values have no "|".
    const tags = spec.startsWith("e:") ? (spec.endsWith("|null") ? [spec.slice(0, -5), "null"] : [spec]) : spec.split("|");
    if (!tags.some((t) => scalarOk(v, t))) out.push(`${path}: expected ${spec}, got ${JSON.stringify(v)?.slice(0, 80)}`);
    return;
  }
  if (Array.isArray(spec)) {
    const [, item, nullable] = spec;
    if (v === null && nullable) return;
    if (!Array.isArray(v)) {
      out.push(`${path}: expected an array, got ${JSON.stringify(v)?.slice(0, 80)}`);
      return;
    }
    v.forEach((x, i) => check(x, item, `${path}[${i}]`, out));
    return;
  }
  if (v === null && spec.$nullable) return;
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    out.push(`${path}: expected an object, got ${JSON.stringify(v)?.slice(0, 80)}`);
    return;
  }
  if (spec.$map) {
    for (const [k, x] of Object.entries(v)) check(x, spec.$map, `${path}.${k}`, out);
    return;
  }
  const keys = Object.keys(spec).filter((k) => !k.startsWith("$"));
  const required = keys.filter((k) => !k.startsWith("?"));
  const optional = keys.filter((k) => k.startsWith("?")).map((k) => k.slice(1));
  for (const k of required) {
    if (!(k in v)) out.push(`${path}.${k}: missing (types.ts declares it)`);
    else check(v[k], spec[k], `${path}.${k}`, out);
  }
  for (const k of optional) if (k in v) check(v[k], spec[`?${k}`], `${path}.${k}`, out);
  for (const k of Object.keys(v)) if (!required.includes(k) && !optional.includes(k)) out.push(`${path}.${k}: sent but not in types.ts`);
}

/** Every difference, or nothing. */
function shapeOf(value, spec, name) {
  const out = [];
  check(value, spec, name, out);
  if (out.length) throw new Error(`${name} does not match types.ts:\n       ${out.slice(0, 12).join("\n       ")}`);
}

// ─── types.ts, written out by hand ──────────────────────────────────────────
const MODE = "e:exam,practice";
const TIMING_KIND = "e:none,total,sections";
const FAMILY = "e:single,multi,numeric,text";
const PAPER_TYPE = "e:mock,pyq";
const REASON = "e:not_enabled,not_student,not_found,daily_limit,saved_limit,too_few,bad_request,time_up,submitted,sharing_off,not_practice,gone";

const LIMITS = { max_questions: "n", max_minutes: "n", max_tests_per_day: "n", max_saved: "n" };
const TODAY = { created: "n", left: "n" };
const BANK = {
  ok: "b",
  enabled: "b",
  sharing: "b",
  role: "e:guest,student,creator",
  limits: LIMITS,
  today: nul(TODAY),
  groups: arr({
    id: "s|null",
    name: "s",
    slug: "s",
    sort_order: "n",
    categories: arr({
      key: "s",
      name: "s",
      questions: "n",
      papers: "n",
      languages: arr({ code: "s", questions: "n", papers: "n" }),
      seconds_per_question: "n|null",
    }),
  }),
};
const TREE = {
  ok: "b",
  total: "n",
  untagged: "n",
  nodes: arr({ id: "s", parent: "s|null", level: "N:2,3,4", name: "s", key: "s", category: "s", n: "n" }),
  facets: {
    paper_types: arr({ v: PAPER_TYPE, n: "n" }),
    years: arr({ v: "n|null", n: "n" }),
    answer_types: arr({ v: FAMILY, n: "n" }),
    papers: arr({ id: "s", name: "s", year: "n|null", type: PAPER_TYPE, n: "n" }),
    history: { unseen: "n", wrong: "n" },
  },
};
const QUESTION = {
  id: "s",
  text: "s|null",
  options: "json",
  answer_type: "s|null",
  family: FAMILY,
  image_url: "s|null",
  image_urls: arr("s", true),
  option_image_urls: "json",
  node_id: "s|null",
  topic: nul({ subject: "s|null", chapter: "s|null", topic: "s|null" }),
  source: { exam_id: "s", name: "s", type: PAPER_TYPE, year: "n|null", number: "n|null" },
};
const QPAGE = { ok: "b", total: "n", page: "n", page_size: "n", pages: "n", capped: "b", questions: arr(QUESTION), gone: arr("s") };
const REFUSED = {
  ok: "b",
  reason: REASON,
  "?available": "n",
  "?per_section": arr({ name: "s", available: "n" }),
  "?candidates": arr({ id: "s", name: "s", attempts: "n", last_at: "s|null" }),
  "?limit": "n",
  "?attempt_id": "s",
};
const CLOCK = { server_now: "s", deadline_at: "s|null", section_index: "n", section_deadline_at: "s|null" };
const ANSWER = { "?a": "json", "?t": "n", "?m": "b", "?v": "b", "?k": "b|null", "?x": "b", "?c": "json" };
const START = {
  ok: "b",
  expired: "b",
  attempt: {
    ...CLOCK,
    id: "s",
    test_id: "s",
    attempt_no: "n",
    mode: MODE,
    timing: TIMING_KIND,
    total_seconds: "n|null",
    section_seconds: arr("n", true),
    started_at: "s",
    submitted_at: "s|null",
  },
  test: { id: "s", name: "s", question_count: "n" },
  sections: arr({ name: "s", seconds: "n|null", questions: arr(QUESTION) }),
  answers: { $map: ANSWER },
  missing: "n",
};
const CREATED = {
  ok: "b",
  id: "s",
  question_count: "n",
  sections: arr({ name: "s", count: "n" }),
  short: arr({ name: "s", wanted: "n", got: "n" }),
  "?attempt": START,
};
const SUMMARY = {
  id: "s",
  name: "s",
  name_auto: "b",
  mode: MODE,
  timing: TIMING_KIND,
  total_seconds: "n|null",
  question_count: "n",
  sections: arr({ name: "s", count: "n", seconds: "n|null" }),
  categories: arr("s"),
  group_name: "s|null",
  language: "s",
  created_at: "s",
  updated_at: "s",
  share_code: "s|null",
  shared_by: "s|null",
  from_attempt: "s|null",
  attempts: "n",
  missing: "n|null",
  last: nul({ attempt_id: "s", correct: "n", wrong: "n", skipped: "n", total: "n", unavailable: "n", submitted_at: "s" }),
  active: nul({ attempt_id: "s", answered: "n", total: "n", deadline_at: "s|null", section_index: "n", section_deadline_at: "s|null" }),
};
const LIST = { ok: "b", tests: arr(SUMMARY), count: "n", today: TODAY, limits: LIMITS, sharing: "b", server_now: "s" };
const SCOPE = {
  categories: arr("s"),
  language: "s",
  nodes: arr("s", true),
  paper_types: arr(PAPER_TYPE, true),
  years: arr("n", true),
  papers: arr("s", true),
  answer_types: arr(FAMILY, true),
  history: "e:any,unseen,wrong",
};
const DETAIL = {
  ...SUMMARY,
  ok: "b",
  recipe: {
    scope: SCOPE,
    sections: arr({ name: "s", nodes: arr("s", true), count: "n", seconds: "n|null" }),
    timing: { kind: TIMING_KIND, "?seconds": "n" },
    mode: MODE,
    removed: arr("s"),
    quick: "s|null",
    from_test: "s|null",
    from_attempt: "s|null",
  },
  available_by_section: arr("n"),
  section_question_ids: arr(arr("s")),
  contents: arr({ name: "s", n: "n" }),
  attempt_list: arr({
    id: "s",
    attempt_no: "n",
    mode: MODE,
    started_at: "s",
    submitted_at: "s|null",
    correct: "n|null",
    wrong: "n|null",
    skipped: "n|null",
    total: "n|null",
    time_spent_seconds: "n|null",
  }),
  sharing: "b",
  server_now: "s",
};
const UPDATED = { ok: "b", test: SUMMARY };
const DELETED = { ok: "b", deleted: "n" };
const SAVED = { ok: "b", ...CLOCK };
const CHECKED = { ok: "b", correct: "b", correct_answer: "json", answer: "json" };
const RESULT_SUMMARY = { correct: "n", wrong: "n", skipped: "n", total: "n", unavailable: "n", time_spent_seconds: "n" };
const SUBMITTED = { ok: "b", attempt_id: "s", result: RESULT_SUMMARY };
const COUNTS = { correct: "n", wrong: "n", skipped: "n", total: "n" };
const RESULT = {
  ok: "b",
  attempt: {
    id: "s",
    test_id: "s",
    attempt_no: "n",
    mode: MODE,
    timing: TIMING_KIND,
    total_seconds: "n|null",
    section_seconds: arr("n", true),
    started_at: "s",
    submitted_at: "s",
    filed_by: "e:student,clock",
  },
  test: nul(SUMMARY),
  result: RESULT_SUMMARY,
  sections: arr({ name: "s", ...COUNTS }),
  topics: arr({ subject: "s|null", chapter: "s|null", topic: "s|null", ...COUNTS }),
  questions: arr({
    id: "s",
    section_index: "n",
    number: "n",
    available: "b",
    question: nul(QUESTION),
    correct_answer: "json",
    answer: nul(ANSWER),
    verdict: "e:right,wrong,skipped",
  }),
  sharing: "b",
};
const SHARE = { ok: "b", share_code: "s|null" };
const SHARED = {
  ok: "b",
  alive: "b",
  enabled: "b",
  sharing: "b",
  is_owner: "b",
  mine: "s|null",
  name: "s|null",
  group_name: "s|null",
  categories: arr("s"),
  language: "s|null",
  question_count: "n",
  mode: "e:exam,practice|null",
  timing: "e:none,total,sections|null",
  total_seconds: "n|null",
  sections: arr({ name: "s", count: "n" }),
  shared_by: "s|null",
};
const ACCEPTED = { ok: "b", id: "s" };
const SETTINGS = { "?enabled": "b", "?sharing": "b", "?max_questions": "n", "?max_minutes": "n", "?max_tests_per_day": "n", "?max_saved": "n" };
const ADMIN_STATS = { ok: "b", tests: "n", attempts: "n", submitted: "n", students: "n", shared: "n", last7: { tests: "n", attempts: "n", students: "n" } };

// ─── The world ──────────────────────────────────────────────────────────────
const bundle = await bundleScreens({ name: "shapes", entries: { Api: "src/lib/customTests/api.ts#*" } });
const world = bundle ? await createWorld({ settings: { max_tests_per_day: 200, max_saved: 500 } }) : null;
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}
const Api = bundle.entries.Api;
const call = (user, name, args) => world.call(user, name, args);
const MTS = world.ids.categories.mts;
const N = world.ids.nodes;

console.log("\ncustom-tests-shapes.test.mjs");

// ─── [1] ─────────────────────────────────────────────────────────────────────
console.log("\n[1] Reading the bank");

await step("custom_test_bank as a student, a guest and a creator: CtBank (today only for the student)", async () => {
  const student = await call("studentA", "custom_test_bank");
  shapeOf(student, BANK, "bank(student)");
  assert(student.today !== null, "a student has today");
  const guest = await call("guest", "custom_test_bank");
  shapeOf(guest, BANK, "bank(guest)");
  eq([guest.role, guest.today], ["guest", null]);
  const creator = await call("creator", "custom_test_bank");
  shapeOf(creator, BANK, "bank(creator)");
  eq([creator.role, creator.today], ["creator", null]);
});

await step("custom_test_bank switched off: CtBank with no groups; the student functions refuse not_enabled", async () => {
  await world.setSettings({ enabled: false });
  try {
    const off = await call("studentA", "custom_test_bank");
    shapeOf(off, BANK, "bank(off)");
    eq([off.enabled, off.groups.length], [false, 0]);
    const list = await call("studentA", "custom_test_list");
    shapeOf(list, REFUSED, "list(off)");
    eq(list.reason, "not_enabled");
  } finally {
    await world.setSettings({ enabled: true });
  }
});

await step("custom_test_tree: CtTree, plain and filtered; a creator's refusal is CtRefused", async () => {
  shapeOf(await call("studentA", "custom_test_tree", { p_scope: world.scope() }), TREE, "tree");
  shapeOf(await call("studentA", "custom_test_tree", { p_scope: world.scope({ years: [2024], answer_types: ["single"], history: "unseen" }) }), TREE, "tree(filtered)");
  const refused = await call("creator", "custom_test_tree", { p_scope: world.scope() });
  shapeOf(refused, REFUSED, "tree(creator)");
  eq(refused.reason, "not_student");
});

await step("custom_test_questions by page and by ids (one gone): CtQuestionPage", async () => {
  const page = await call("studentA", "custom_test_questions", { p_scope: world.scope(), p_page: 1, p_page_size: 30, p_ids: null });
  shapeOf(page, QPAGE, "questions(page)");
  const past = await call("studentA", "custom_test_questions", { p_scope: world.scope(), p_page: 50, p_page_size: 20, p_ids: null });
  shapeOf(past, QPAGE, "questions(past the end)");
  const ids = await call("studentA", "custom_test_questions", {
    p_scope: world.scope(),
    p_page: 1,
    p_page_size: 20,
    p_ids: [world.ids.questions["mts1.maths.3"], world.ids.questions["draft.1"]],
  });
  shapeOf(ids, QPAGE, "questions(ids)");
  eq(ids.gone, [world.ids.questions["draft.1"]], "the draft paper's question is gone");
});

// ─── [2] ─────────────────────────────────────────────────────────────────────
console.log("\n[2] Building");

let made; // a plain test of studentA
let started; // a created + started test of studentA
await step("custom_test_create: CtCreated, plain and with start (attempt = CtStartPayload)", async () => {
  made = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
  shapeOf(made, CREATED, "create");
  assert(!("attempt" in made), "no attempt without start");
  started = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, start: true, mode: "practice" }) });
  shapeOf(started, CREATED, "create(start)");
  assert(started.attempt, "the start payload");
});

await step("custom_test_create with allow_short: CtCreated.short names the section that came up short", async () => {
  const thin = world.scope({ nodes: [N["Time and Work"]] });
  const r = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 9, scope: thin, allow_short: true }) });
  shapeOf(r, CREATED, "create(short)");
  assert(r.short.length === 1 && r.short[0].got === 4, JSON.stringify(r.short));
});

await step("the create refusals: too_few (available, per_section), bad_request, not_student — each CtRefused", async () => {
  const thin = world.scope({ nodes: [N["Time and Work"]] });
  const few = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 9, scope: thin }) });
  shapeOf(few, REFUSED, "create(too_few)");
  eq([few.reason, few.available], ["too_few", 4]);
  assert(Array.isArray(few.per_section), "per_section");
  const bad = await call("studentA", "custom_test_create", { p_test: { ...world.createInput({ count: 5 }), sections: [] } });
  shapeOf(bad, REFUSED, "create(bad_request)");
  eq(bad.reason, "bad_request");
  const creator = await call("creator", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
  shapeOf(creator, REFUSED, "create(creator)");
});

await step("daily_limit (limit) and saved_limit (limit, candidates): CtRefused", async () => {
  await world.setSettings({ max_tests_per_day: 1 });
  try {
    const day = await call("studentB", "custom_test_create", { p_test: world.createInput({ count: 3 }) });
    shapeOf(day, CREATED, "create(first of the day)");
    const over = await call("studentB", "custom_test_create", { p_test: world.createInput({ count: 3 }) });
    shapeOf(over, REFUSED, "create(daily_limit)");
    eq(over.reason, "daily_limit");
  } finally {
    await world.setSettings({ max_tests_per_day: 200 });
  }
  await world.setSettings({ max_saved: 5 });
  try {
    for (let i = 0; i < 5; i++) await call("studentB", "custom_test_create", { p_test: world.createInput({ count: 2 }) });
    const full = await call("studentB", "custom_test_create", { p_test: world.createInput({ count: 2 }) });
    shapeOf(full, REFUSED, "create(saved_limit)");
    eq(full.reason, "saved_limit");
    assert(full.candidates?.length > 0, "candidates");
  } finally {
    await world.setSettings({ max_saved: 500 });
  }
});

await step("custom_test_list: CtList with an untaken, an open and a graded test", async () => {
  const graded = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, start: true }) });
  await call("studentA", "custom_test_submit", { p_attempt_id: graded.attempt.attempt.id, p_patch: {} });
  const list = await call("studentA", "custom_test_list");
  shapeOf(list, LIST, "list");
  assert(list.tests.some((t) => t.active) && list.tests.some((t) => t.last) && list.tests.some((t) => !t.active && !t.last), "all three states listed");
});

await step("custom_test_create_from_attempt: CtCreated (and its too_few)", async () => {
  const t = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 4, start: true }) });
  const qs = t.attempt.sections.flatMap((s) => s.questions);
  const patch = Object.fromEntries(qs.map((q) => [q.id, { a: world.wrongAnswerFor(q.id) }]));
  await call("studentA", "custom_test_submit", { p_attempt_id: t.attempt.attempt.id, p_patch: patch });
  const m = await call("studentA", "custom_test_create_from_attempt", { p_attempt_id: t.attempt.attempt.id, p_which: "wrong", p_name: "Mistakes", p_mode: "practice", p_client_token: randomUUID(), p_start: true });
  shapeOf(m, CREATED, "create_from_attempt");
  const right = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, start: true }) });
  const rq = right.attempt.sections.flatMap((s) => s.questions);
  await call("studentA", "custom_test_submit", { p_attempt_id: right.attempt.attempt.id, p_patch: Object.fromEntries(rq.map((q) => [q.id, { a: world.keyOf(q.id) }])) });
  const none = await call("studentA", "custom_test_create_from_attempt", { p_attempt_id: right.attempt.attempt.id, p_which: "wrong", p_name: "Mistakes", p_mode: "practice", p_client_token: randomUUID(), p_start: false });
  shapeOf(none, REFUSED, "create_from_attempt(too_few)");
  eq(none.reason, "too_few");
});

await step("custom_test_get: CtTestDetail (recipe, availability, contents, attempts); another's test is not_found", async () => {
  const detail = await call("studentA", "custom_test_get", { p_test_id: started.id });
  shapeOf(detail, DETAIL, "get");
  const theirs = await call("studentB", "custom_test_get", { p_test_id: started.id });
  shapeOf(theirs, REFUSED, "get(not mine)");
  eq(theirs.reason, "not_found");
});

await step("custom_test_update: {ok, test: CtTestSummary}", async () => {
  const r = await call("studentA", "custom_test_update", { p_test_id: made.id, p_patch: { name: "Renamed drill", mode: "practice", timing: { kind: "total", seconds: 600 } } });
  shapeOf(r, UPDATED, "update");
  eq([r.test.name, r.test.name_auto], ["Renamed drill", false]);
});

await step("custom_test_delete and custom_test_delete_many: {ok, deleted}", async () => {
  const a = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2 }) });
  const b = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2 }) });
  const c = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2 }) });
  const one = await call("studentA", "custom_test_delete", { p_test_id: a.id });
  shapeOf(one, DELETED, "delete");
  const many = await call("studentA", "custom_test_delete_many", { p_test_ids: [b.id, c.id] });
  shapeOf(many, DELETED, "delete_many");
  eq(many.deleted, 2);
});

// ─── [3] ─────────────────────────────────────────────────────────────────────
console.log("\n[3] Taking");

await step("custom_test_start: new, resumed and by attempt id — CtStartPayload each time", async () => {
  const t = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, timing: { kind: "total", seconds: 600 } }) });
  const first = await call("studentA", "custom_test_start", { p_test_id: t.id, p_attempt_id: null });
  shapeOf(first, START, "start(new)");
  const again = await call("studentA", "custom_test_start", { p_test_id: t.id, p_attempt_id: null });
  shapeOf(again, START, "start(resume)");
  eq(again.attempt.id, first.attempt.id, "resumed");
  shapeOf(await call("studentA", "custom_test_start", { p_test_id: t.id, p_attempt_id: first.attempt.id }), START, "start(by id)");
});

await step("custom_test_save: CtSaved (the clock); time_up and submitted are CtRefused", async () => {
  const t = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, timing: { kind: "total", seconds: 300 }, start: true }) });
  const att = t.attempt.attempt.id;
  const q = t.attempt.sections[0].questions[0];
  const saved = await call("studentA", "custom_test_save", { p_attempt_id: att, p_patch: { [q.id]: { a: world.keyOf(q.id), t: 4, m: true, v: true } } });
  shapeOf(saved, SAVED, "save");
  await world.backdate(att, 400);
  const late = await call("studentA", "custom_test_save", { p_attempt_id: att, p_patch: {} });
  shapeOf(late, REFUSED, "save(time_up)");
  eq(late.reason, "time_up");
  const expired = await call("studentA", "custom_test_start", { p_test_id: t.id, p_attempt_id: att });
  shapeOf(expired, START, "start(expired)");
  eq(expired.expired, true);
  const after = await call("studentA", "custom_test_save", { p_attempt_id: att, p_patch: {} });
  shapeOf(after, REFUSED, "save(after filing)");
});

await step("start of a submitted attempt by id is the refusal submitted (with attempt_id)", async () => {
  const t = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, start: true }) });
  await call("studentA", "custom_test_submit", { p_attempt_id: t.attempt.attempt.id, p_patch: {} });
  const r = await call("studentA", "custom_test_start", { p_test_id: t.id, p_attempt_id: t.attempt.attempt.id });
  shapeOf(r, REFUSED, "start(submitted)");
  eq(r.reason, "submitted");
});

await step("sectional timing: start carries section_seconds; next_section is CtSaved; on the last section bad_request", async () => {
  const scope = world.scope({ nodes: [N["Numerical and Mathematical Ability"], N["Reasoning Ability and Problem Solving"]] });
  const t = await call("studentA", "custom_test_create", {
    p_test: world.createInput({
      count: 4,
      scope,
      timing: { kind: "sections" },
      sections: [
        { name: "Maths", nodes: [N["Numerical and Mathematical Ability"]], count: 2, seconds: 120 },
        { name: "Reasoning", nodes: [N["Reasoning Ability and Problem Solving"]], count: 2, seconds: 120 },
      ],
      start: true,
    }),
  });
  shapeOf(t, CREATED, "create(sectional)");
  shapeOf(t.attempt, START, "start(sectional)");
  assert(Array.isArray(t.attempt.attempt.section_seconds), "section_seconds");
  const next = await call("studentA", "custom_test_next_section", { p_attempt_id: t.attempt.attempt.id, p_patch: {} });
  shapeOf(next, SAVED, "next_section");
  eq(next.section_index, 1);
  const last = await call("studentA", "custom_test_next_section", { p_attempt_id: t.attempt.attempt.id, p_patch: {} });
  shapeOf(last, REFUSED, "next_section(last)");
});

await step("custom_test_check: CtChecked, again on a repeat; not_practice and bad_request are CtRefused", async () => {
  const att = started.attempt.attempt.id;
  const q = started.attempt.sections[0].questions[0];
  const first = await call("studentA", "custom_test_check", { p_attempt_id: att, p_question_id: q.id, p_answer: world.wrongAnswerFor(q.id), p_seconds: 7 });
  shapeOf(first, CHECKED, "check");
  const repeat = await call("studentA", "custom_test_check", { p_attempt_id: att, p_question_id: q.id, p_answer: world.keyOf(q.id), p_seconds: 9 });
  shapeOf(repeat, CHECKED, "check(repeat)");
  eq(repeat.correct, first.correct, "the first verdict stands");
  if ("answer" in repeat) eq(repeat.answer, world.wrongAnswerFor(q.id), "the reply's answer is the one graded");
  const blank = await call("studentA", "custom_test_check", { p_attempt_id: att, p_question_id: started.attempt.sections[0].questions[1].id, p_answer: "", p_seconds: 1 });
  shapeOf(blank, REFUSED, "check(blank)");
  const exam = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 2, start: true }) });
  const ex = await call("studentA", "custom_test_check", { p_attempt_id: exam.attempt.attempt.id, p_question_id: exam.attempt.sections[0].questions[0].id, p_answer: "0", p_seconds: 1 });
  shapeOf(ex, REFUSED, "check(exam mode)");
  eq(ex.reason, "not_practice");
  // A resumed practice sitting hands back the checked answer with its key (c).
  const resumed = await call("studentA", "custom_test_start", { p_test_id: started.id, p_attempt_id: att });
  shapeOf(resumed, START, "start(practice, a checked answer)");
  assert(resumed.answers[q.id]?.x === true && "c" in resumed.answers[q.id], JSON.stringify(resumed.answers[q.id]));
});

let graded;
await step("custom_test_submit: CtSubmitted, and the same again for an attempt already filed", async () => {
  graded = await call("studentA", "custom_test_create", { p_test: world.createInput({ count: 4, start: true }) });
  const qs = graded.attempt.sections.flatMap((s) => s.questions);
  const patch = { [qs[0].id]: { a: world.keyOf(qs[0].id), t: 5 }, [qs[1].id]: { a: world.wrongAnswerFor(qs[1].id), t: 5 } };
  const done = await call("studentA", "custom_test_submit", { p_attempt_id: graded.attempt.attempt.id, p_patch: patch });
  shapeOf(done, SUBMITTED, "submit");
  const again = await call("studentA", "custom_test_submit", { p_attempt_id: graded.attempt.attempt.id, p_patch: {} });
  shapeOf(again, SUBMITTED, "submit(again)");
});

await step("custom_test_result: CtResult; a question whose paper went has no content and no key; another's is not_found", async () => {
  const r = await call("studentA", "custom_test_result", { p_attempt_id: graded.attempt.attempt.id });
  shapeOf(r, RESULT, "result");
  // A sectioned, multi-paper test whose paper is then unpublished.
  const scope = world.scope({ nodes: [N["Numerical and Mathematical Ability"], N["Reasoning Ability and Problem Solving"]] });
  const t = await call("studentA", "custom_test_create", {
    p_test: world.createInput({
      count: 12,
      scope,
      sections: [
        { name: "Maths", nodes: [N["Numerical and Mathematical Ability"]], count: 6, seconds: null },
        { name: "Reasoning", nodes: [N["Reasoning Ability and Problem Solving"]], count: 6, seconds: null },
      ],
      start: true,
    }),
  });
  await call("studentA", "custom_test_submit", { p_attempt_id: t.attempt.attempt.id, p_patch: {} });
  await world.unpublish("mts1");
  try {
    const gone = await call("studentA", "custom_test_result", { p_attempt_id: t.attempt.attempt.id });
    shapeOf(gone, RESULT, "result(a paper gone)");
    const missing = gone.questions.filter((q) => !q.available);
    assert(missing.every((q) => q.question === null && q.correct_answer === null), "no content, no key for a gone question");
    assert(gone.sections.length === 2, "by section");
    shapeOf(await call("studentA", "custom_test_get", { p_test_id: t.id }), DETAIL, "get(a paper gone)");
    shapeOf(await call("studentA", "custom_test_list"), LIST, "list(a paper gone)");
  } finally {
    await world.publish("mts1");
  }
  const theirs = await call("studentB", "custom_test_result", { p_attempt_id: graded.attempt.attempt.id });
  shapeOf(theirs, REFUSED, "result(not mine)");
});

// ─── [4] ─────────────────────────────────────────────────────────────────────
console.log("\n[4] Sharing and admin");

let code;
await step("custom_test_share on and off: {ok, share_code}; sharing_off is CtRefused", async () => {
  const on = await call("studentA", "custom_test_share", { p_test_id: made.id, p_enable: true });
  shapeOf(on, SHARE, "share(on)");
  code = on.share_code;
  assert(typeof code === "string" && code.length === 10, code);
  await world.setSettings({ sharing: false });
  try {
    const off = await call("studentA", "custom_test_share", { p_test_id: made.id, p_enable: true });
    shapeOf(off, REFUSED, "share(sharing_off)");
    eq(off.reason, "sharing_off");
    const landing = await call("guest", "custom_test_shared", { p_code: code });
    shapeOf(landing, SHARED, "shared(sharing off)");
    eq(landing.alive, false);
  } finally {
    await world.setSettings({ sharing: true });
  }
});

await step("custom_test_shared as a guest, the owner and another student: CtShared; never a question", async () => {
  const guest = await call("guest", "custom_test_shared", { p_code: code });
  shapeOf(guest, SHARED, "shared(guest)");
  const owner = await call("studentA", "custom_test_shared", { p_code: code });
  shapeOf(owner, SHARED, "shared(owner)");
  eq(owner.is_owner, true);
  const friend = await call("studentB", "custom_test_shared", { p_code: code });
  shapeOf(friend, SHARED, "shared(friend)");
  const dead = await call("guest", "custom_test_shared", { p_code: "ZZZZZZZZZZ" });
  shapeOf(dead, SHARED, "shared(dead)");
  eq(dead.alive, false);
});

await step("custom_test_accept: {ok, id}, the same id again; the landing then names the copy as mine", async () => {
  const first = await call("studentB", "custom_test_accept", { p_code: code });
  shapeOf(first, ACCEPTED, "accept");
  const second = await call("studentB", "custom_test_accept", { p_code: code });
  eq(second.id, first.id, "the same copy");
  const landing = await call("studentB", "custom_test_shared", { p_code: code });
  eq(landing.mine, first.id);
  const off = await call("studentA", "custom_test_share", { p_test_id: made.id, p_enable: false });
  shapeOf(off, SHARE, "share(off)");
  eq(off.share_code, null);
  const deadAccept = await call("studentB", "custom_test_accept", { p_code: code });
  shapeOf(deadAccept, REFUSED, "accept(dead link)");
});

await step("admin_custom_test_settings_set answers the merged settings; admin_custom_test_stats is CtAdminStats", async () => {
  const merged = await call("admin", "admin_custom_test_settings_set", { p_settings: { max_saved: 500 } });
  shapeOf(merged, SETTINGS, "settings_set");
  eq(Object.keys(merged).sort(), ["enabled", "max_minutes", "max_questions", "max_saved", "max_tests_per_day", "sharing"], "every key filled in");
  shapeOf(await call("admin", "admin_custom_test_stats"), ADMIN_STATS, "stats");
});

// ─── [5] ─────────────────────────────────────────────────────────────────────
console.log("\n[5] api.ts and malformed ids");

const BAD = "not-a-uuid";
const GOOD = "00000000-0000-4000-8000-000000000001";
const ID_WRAPPERS = [
  ["ctGet", () => Api.ctGet(BAD)],
  ["ctUpdate", () => Api.ctUpdate(BAD, { name: "x" })],
  ["ctDelete", () => Api.ctDelete(BAD)],
  ["ctDeleteMany", () => Api.ctDeleteMany([GOOD, BAD])],
  ["ctStart(test)", () => Api.ctStart(BAD, null)],
  ["ctStart(attempt)", () => Api.ctStart(GOOD, BAD)],
  ["ctSave", () => Api.ctSave(BAD, {})],
  ["ctNextSection", () => Api.ctNextSection(BAD, {})],
  ["ctCheck(attempt)", () => Api.ctCheck(BAD, GOOD, "0", 1)],
  ["ctCheck(question)", () => Api.ctCheck(GOOD, BAD, "0", 1)],
  ["ctSubmit", () => Api.ctSubmit(BAD, {})],
  ["ctResult", () => Api.ctResult(BAD)],
  ["ctShare", () => Api.ctShare(BAD, true)],
  ["ctCreateFromAttempt", () => Api.ctCreateFromAttempt({ attemptId: BAD, which: "wrong", name: "x", mode: "exam", clientToken: GOOD, start: false })],
];

await step("a malformed id in any id-taking wrapper is the refusal not_found, and never reaches the server", async () => {
  const c = world.supabase("studentA");
  globalThis.__ctSupabase = c;
  for (const [name, run] of ID_WRAPPERS) {
    let r;
    try {
      r = await run();
    } catch (e) {
      throw new Error(`${name} threw ${e?.kind ?? ""} ${e?.message ?? e} instead of refusing`);
    }
    eq(r, { ok: false, reason: "not_found" }, name);
  }
  eq(c.calls.length, 0, "no request was made");
});

await step("a 22P02 the server raises for an id is not_found too; the same code from a non-id call still throws", async () => {
  const c = world.supabase("studentA");
  globalThis.__ctSupabase = c;
  const cast = { code: "22P02", message: 'invalid input syntax for type uuid: "x"' };
  c.failNext("custom_test_get", cast);
  eq(await Api.ctGet(GOOD), { ok: false, reason: "not_found" }, "get");
  c.failNext("custom_test_result", cast);
  eq(await Api.ctResult(GOOD), { ok: false, reason: "not_found" }, "result");
  c.failNext("custom_test_tree", cast);
  let threw = null;
  try {
    await Api.ctTree(world.scope());
  } catch (e) {
    threw = e;
  }
  assert(threw && threw.kind === "unknown", `a scope with no id argument is not a missing test: ${threw?.kind}`);
  // Real ids, well formed: through as before.
  const real = await Api.ctGet(made.id);
  eq(real.ok, true);
  const braced = await Api.ctGet(`{${made.id.toUpperCase()}}`);
  eq(braced.ok, true, "Postgres reads a braced, upper-case uuid; so must the guard");
});

await step("the errors api.ts throws: offline is 'network', 401/28000 'auth', a missing function 'missing' — and a refusal is data", async () => {
  const c = world.supabase("studentA");
  globalThis.__ctSupabase = c;
  c.failNext("custom_test_list");
  await Api.ctList().then(
    () => assert(false, "offline must throw"),
    (e) => eq([e.name, e.kind], ["CtApiError", "network"]),
  );
  // PostgREST answers anon's missing grant with HTTP 401: sign in, not "something went wrong".
  globalThis.__ctSupabase = world.supabase("guest");
  await Api.ctList().then(
    () => assert(false, "a guest's list must throw"),
    (e) => eq([e.kind, e.code], ["auth", "42501"], "a guest calling a student function"),
  );
  // An expired session: PostgREST's 401 with a body that names no known code.
  globalThis.__ctSupabase = c;
  c.failNext("custom_test_list", { code: "PGRST303", message: "JWT expired", status: 401 });
  await Api.ctList().then(
    () => assert(false, "a 401 must throw"),
    (e) => eq(e.kind, "auth", "401"),
  );
  c.failNext("custom_test_list", { message: "Invalid API key", status: 401 });
  await Api.ctList().then(
    () => assert(false, "a 401 must throw"),
    (e) => eq(e.kind, "auth", "a 401 whose body says nothing about auth is still auth"),
  );
  // A fetch the browser aborted: no known words, but status 0 is "never answered".
  c.failNext("custom_test_list", { message: "AbortError: signal is aborted without reason", details: "", hint: "", code: "20", status: 0 });
  await Api.ctList().then(
    () => assert(false, "an aborted fetch must throw"),
    (e) => eq(e.kind, "network", "status 0"),
  );
  globalThis.__ctSupabase = c;
  c.failNext("custom_test_list", { code: "PGRST202", message: "Could not find the function public.custom_test_list in the schema cache" });
  await Api.ctList().then(
    () => assert(false, "missing must throw"),
    (e) => eq(e.kind, "missing"),
  );
  globalThis.__ctSupabase = world.supabase("creator");
  const refused = await Api.ctList();
  eq([refused.ok, refused.reason], [false, "not_student"], "a refusal is a value");
});

await step("the saved-tests list is fresh for 30 s (hub → test page → hub refetched it on every mount); every change invalidates it", async () => {
  const { readFileSync } = await import("fs");
  const { fileURLToPath } = await import("url");
  const src = readFileSync(fileURLToPath(new URL("../hooks/use-custom-tests.ts", import.meta.url)), "utf8");
  const list = src.slice(src.indexOf("export function useCtList"), src.indexOf("export function useCtTest"));
  assert(/staleTime:\s*LIST_STALE/.test(list) && /const LIST_STALE = 30_000;/.test(src), list);
  assert((src.match(/invalidateQueries\(\{ queryKey: ctKeys\.list\(\) \}\)/g) ?? []).length >= 3, "the mutations still invalidate the list");
});

await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
process.exit(failed ? 1 : 0);
