/**
 * customTestsWorld.mjs — A SEEDED DATABASE AND A SUPABASE CLIENT PER USER, FOR
 * THE CUSTOM-TEST SCREEN TESTS
 *
 * Not a test file. Every custom-test screen test stands on it: the REAL
 * migrations run in PGlite (helpers/pgliteHarness.mjs boots Postgres with
 * Supabase's roles and default privileges), a small bank that looks like
 * production is seeded, and world.supabase(user) hands back an object shaped
 * like the supabase-js client whose rpc() runs the real SQL functions as that
 * user. Nothing is mocked between a screen and the database except the wire.
 *
 * HOW TO USE IT
 *
 *     import { createWorld } from "./helpers/customTestsWorld.mjs";
 *     const world = await createWorld();               // null = PGlite missing
 *     if (!world) { console.log("  ⏭  SKIP — npm i --no-save @electric-sql/pglite"); process.exit(0); }
 *     const A = world.supabase("studentA");            // supabase-js shaped
 *     const { data: bank } = await A.rpc("custom_test_bank");
 *     const t = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5 }) });
 *     const start = await world.call("studentA", "custom_test_start", { p_test_id: t.id });
 *     const q = start.sections[0].questions[0];
 *     await world.call("studentA", "custom_test_save", { p_attempt_id: start.attempt.id, p_patch: { [q.id]: { a: world.keyOf(q.id) } } });
 *     const rows = await world.sql("select answers from public.custom_test_attempts where id = $1", [start.attempt.id]);
 *     await world.close();
 *
 * THE ACCOUNTS (world.users, keys for world.supabase / world.call)
 *   studentA   asha@example.in    student, "Asha Verma"
 *   studentB   bilal@example.in   student, "Bilal Khan"
 *   creator    chitra@example.in  creator; owns every paper
 *   admin      the address the migrations' admin gate names (a creator account)
 *   guest      signed out: role anon, no session
 *
 * THE BANK (docs/custom-tests-plan.md section 2, scaled down)
 *   Group "SSC"
 *     SSC MTS   papers mts1 (paper_year 2024), mts2, mts3 (no year): previous-year,
 *               English, a 40-minute whole-paper clock (60 s a question). Each has
 *               the four real sections in the real order, 10 questions each:
 *                 maths      Numerical and Mathematical Ability
 *                 reasoning  Reasoning Ability and Problem Solving
 *                 ga         General Awareness
 *                 english    English Language and Comprehension
 *               = 120 questions. 6 untagged, 2 under the PENDING topic
 *               "Coding Decoding" (they count toward Verbal Reasoning only),
 *               "Time and Work" holds only 4 (the thin case).
 *               Never in the bank: paper "draft" (unpublished, 3 questions)
 *               and one excluded question (ids.questions.excluded).
 *     SSC CGL   paper cgl (2023): sections maths + reasoning, 10 each = 20. Its
 *               subjects carry the same two names as MTS's, so they merge by key;
 *               "Geometry" and "Puzzles" are CGL only.
 *   Group "Banking & Insurance"
 *     Bank PO   paper bank (2022): two sections of 10 = 20.
 *   Families: single choice, plus numeric (maths k=10, 20), multiple choice
 *   (reasoning k=8, english k=3); a passage (english k=17, Synonyms) and an
 *   image_url data: URI (reasoning k=14, Mirror Images) — ids.questions.passage
 *   and ids.questions.image.
 *
 * WHAT IT HANDS BACK
 *   world.supabase(user)          supabase-js shaped client (see makeClient below):
 *       rpc(name, args) -> { data, error }, as that user. A SQL error becomes
 *       { data: null, error: { code, message, details, hint } } with PostgREST's
 *       codes: no EXECUTE grant -> 42501, unknown function or argument -> PGRST202,
 *       missing table -> PGRST205, a RAISE -> its own SQLSTATE (28000, P0001…).
 *       from(table).select(cols).eq(col, v).not(col, op, v)…maybeSingle() / single() /
 *       await (a chain method it does not know is ignored, never a crash), as
 *       that user, under RLS. Writes resolve empty.
 *       auth.getSession / getUser / onAuthStateChange / signOut / refreshSession.
 *       Test controls (not supabase-js): client.calls (every rpc: {name, args,
 *       data, error}), client.failNext(name|"*", error?, times = 1) (default
 *       error: "TypeError: Failed to fetch", which api.ts reads as a network
 *       failure), client.hold(name) -> { release() } (the call waits until
 *       released: loading states, SlowHint), client.latency = ms. A from() read
 *       answers to failNext("from:<table>") and hold("from:<table>") (the gate's
 *       read of app_settings, say) and is logged in client.reads ({table, error}).
 *   world.call(user, name, args)  rpc's data, or throws (error.code set).
 *   world.sql(text, params)       rows, as the database owner (no RLS).
 *   world.ids                     { users, papers, categories, questions, nodes, nodePaths, bySubject }
 *       questions: label -> id. Labels: "mts1.maths.3" (paper.subject.position),
 *       "cgl.reasoning.10", "bank.quant.1", "draft.1", plus aliases passage,
 *       image, excluded, pending (array), untagged (array), thin (array).
 *       nodes: MTS node name -> id ("Reasoning Ability and Problem Solving",
 *       "Verbal Reasoning", "Analogy", …; roots by category name).
 *       nodePaths: "SSC CGL/Reasoning Ability and Problem Solving/Puzzles" -> id.
 *       bySubject: { maths: [30 MTS ids], reasoning, ga, english }.
 *   world.questions               every seeded question: { id, label, paper, subject,
 *                                 topic, family, key, published, excluded }.
 *   world.counts                  { total: 120, untagged: 6, tagged: 114, subjects:
 *                                 { name: n }, topics: { name: n }, categories:
 *                                 { sscmts: 120, ssccgl: 20, bankpo: 20 },
 *                                 groups: { SSC: 140, "Banking & Insurance": 20 } }
 *   world.keyOf(id)               the correct answer in the simulator's shape
 *                                 ("2", ["0","2"], "30"); world.wrongAnswerFor(id).
 *   world.scope(over)             a CtScope for SSC MTS in English, overridden.
 *   world.createInput(opts)       a CtCreateInput: { count = 10, scope, mode, timing,
 *                                 sections, start, ...any field }.
 *   world.backdate(attemptId, s)  moves a sitting's clocks s seconds into the past.
 *   world.unpublish(paperKey) / world.publish(paperKey)
 *   world.setSettings(patch)      through the real admin setter; resolves the merged
 *                                 settings. A mounted screen reads them on its next
 *                                 mount (customTestsScreen resets the client memo).
 *   world.resetCustomTests()      deletes every custom test, sitting and quota row.
 *   world.close()
 *
 * Every database call — rpc, from, sql, the helpers — runs through one queue:
 * PGlite is one connection, and a role switched for one user must not leak into
 * another user's call that React fired at the same moment.
 *
 * PGlite is optional (not in package.json); createWorld() resolves null without
 * it and the caller prints SKIP:   npm i --no-save @electric-sql/pglite
 */

import { randomUUID } from "crypto";
import { createHarness, readMigration } from "./pgliteHarness.mjs";

export const CUSTOM_TESTS_MIGRATION = "20261204000000_custom_tests.sql";
/**
 * Files pasted after it that add to it, in order. A world made with
 * { firstFileOnly: true } is the database before any of them was pasted (the
 * app must still work there: api.ts reads a missing function as "cannot say").
 */
export const CUSTOM_TESTS_FOLLOW_UPS = ["20261209000000_custom_tests_had_before.sql"];
/** The migrations custom_tests.sql stands on, in the order custom-tests-db.test.mjs applies them. */
export const CUSTOM_TESTS_PREDECESSORS = [
  "20260727000000_exam_categories.sql",
  "20261129000000_question_topics.sql",
  "20261202000000_exam_groups.sql",
  "20260918000000_app_settings_paper_year_max.sql",
];

export const NETWORK_ERROR = Object.freeze({ message: "TypeError: Failed to fetch", details: "", hint: "", code: "" });

const IDENT = /^[a-z_][a-z0-9_]*$/;

// ─── The seed, as data ───────────────────────────────────────────────────────

const rep = (name, n) => Array.from({ length: n }, () => name);

/**
 * MTS subjects. `plan` lists the topic of each of the subject's 30 questions
 * (null = untagged); question k goes to paper k % 3, position floor(k / 3) + 1,
 * so every topic is spread over the three papers.
 */
const MTS_SUBJECTS = [
  {
    code: "maths",
    name: "Numerical and Mathematical Ability",
    chapters: [
      ["Arithmetic", ["Percentage", "Profit and Loss", "Time and Work"]],
      ["Algebra", ["Linear Equations", "Simplification"]],
    ],
    plan: [...rep("Percentage", 7), ...rep("Profit and Loss", 6), ...rep("Time and Work", 4), ...rep("Linear Equations", 6), ...rep("Simplification", 5), null, null],
    numeric: [10, 20],
  },
  {
    code: "reasoning",
    name: "Reasoning Ability and Problem Solving",
    chapters: [
      ["Verbal Reasoning", ["Analogy", "Series"], ["Coding Decoding"]],
      ["Non Verbal Reasoning", ["Mirror Images", "Paper Folding"]],
    ],
    plan: [...rep("Analogy", 7), ...rep("Series", 7), ...rep("Mirror Images", 6), ...rep("Paper Folding", 6), ...rep("Coding Decoding", 2), null, null],
    multi: [8],
    image: 14,
  },
  {
    code: "ga",
    name: "General Awareness",
    chapters: [
      ["History", ["Ancient History", "Medieval History"]],
      ["Geography", ["Indian Geography", "World Geography"]],
    ],
    plan: [...rep("Ancient History", 7), ...rep("Medieval History", 7), ...rep("Indian Geography", 8), ...rep("World Geography", 7), null],
  },
  {
    code: "english",
    name: "English Language and Comprehension",
    chapters: [
      ["Grammar", ["Tenses", "Articles", "Prepositions"]],
      ["Vocabulary", ["Synonyms", "Antonyms"]],
    ],
    plan: [...rep("Tenses", 6), ...rep("Articles", 5), ...rep("Prepositions", 6), ...rep("Synonyms", 6), ...rep("Antonyms", 6), null],
    multi: [3],
    passage: 17,
  },
];

const CGL_SUBJECTS = [
  {
    code: "maths",
    name: "Numerical and Mathematical Ability",
    chapters: [
      ["Arithmetic", ["Percentage", "Profit and Loss"]],
      ["Geometry", ["Triangles", "Circles"]],
    ],
    plan: [...rep("Percentage", 3), ...rep("Profit and Loss", 2), ...rep("Triangles", 3), ...rep("Circles", 2)],
  },
  {
    code: "reasoning",
    name: "Reasoning Ability and Problem Solving",
    chapters: [
      ["Verbal Reasoning", ["Analogy", "Series"]],
      ["Puzzles", ["Seating Arrangement", "Blood Relations"]],
    ],
    plan: [...rep("Analogy", 3), ...rep("Series", 2), ...rep("Seating Arrangement", 3), ...rep("Blood Relations", 2)],
  },
];

const BANK_SUBJECTS = [
  {
    code: "quant",
    name: "Quantitative Aptitude",
    chapters: [
      ["Data Interpretation", ["Bar Graphs", "Pie Charts"]],
      ["Arithmetic", ["Simple Interest", "Percentage"]],
    ],
    plan: [...rep("Bar Graphs", 3), ...rep("Pie Charts", 2), ...rep("Simple Interest", 3), ...rep("Percentage", 2)],
  },
  {
    code: "reasoning",
    name: "Reasoning Ability",
    chapters: [
      ["Puzzles", ["Floor Puzzles", "Box Puzzles"]],
      ["Inequalities", ["Direct Inequality", "Coded Inequality"]],
    ],
    plan: [...rep("Floor Puzzles", 3), ...rep("Box Puzzles", 2), ...rep("Direct Inequality", 3), ...rep("Coded Inequality", 2)],
  },
];

const CATEGORIES = [
  { code: "mts", name: "SSC MTS", subjects: MTS_SUBJECTS },
  { code: "cgl", name: "SSC CGL", subjects: CGL_SUBJECTS },
  { code: "bank", name: "Bank PO", subjects: BANK_SUBJECTS },
];

const PAPERS = [
  { key: "mts1", name: "SSC MTS Paper 1", category: "SSC MTS", year: 2024, minutes: 40 },
  { key: "mts2", name: "SSC MTS Paper 2", category: "SSC MTS", year: null, minutes: 40 },
  { key: "mts3", name: "SSC MTS Paper 3", category: "SSC MTS", year: null, minutes: 40 },
  { key: "cgl", name: "SSC CGL Paper 1", category: "SSC CGL", year: 2023, minutes: 12 },
  { key: "bank", name: "Bank PO Paper 1", category: "Bank PO", year: 2022, minutes: 20 },
  { key: "draft", name: "SSC MTS Draft Paper", category: "SSC MTS", year: null, minutes: 10, published: false },
];

const USERS = [
  { key: "studentA", email: "asha@example.in", type: "student", name: "Asha Verma" },
  { key: "studentB", email: "bilal@example.in", type: "student", name: "Bilal Khan" },
  { key: "creator", email: "chitra@example.in", type: "creator", name: "Chitra Rao" },
];

const PASSAGE_TEXT =
  '<div class="passage-section"><p>The monsoon reached the coast a week early this year. Farmers who had waited for the rain began sowing at once, ' +
  "and the markets filled with seed merchants from the nearby towns. By the end of the month the fields were green again.</p></div>" +
  '<div class="question-section"><p>Choose the word most similar in meaning to <b>early</b> as used in the passage.</p></div>';
const PASSAGE_OPTIONS = ["Premature", "Ahead of time", "Late", "Sudden"];
// A 1×1 PNG: an image the browser never has to fetch.
const IMAGE_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function pgArray(values) {
  return "{" + values.map((v) => (v === null ? "NULL" : `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)).join(",") + "}";
}

/** A JS value as the text Postgres casts to the argument's declared type. */
function serialise(value, type) {
  if (value === null || value === undefined) return null;
  if (type === "jsonb" || type === "json") return JSON.stringify(value);
  if (type.endsWith("[]")) return Array.isArray(value) ? pgArray(value) : String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** What PostgREST would have sent over the wire: JSON, so dates become strings. */
const wire = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

/** A Postgres error as supabase-js resolves it, with PostgREST's own codes where it has them. */
/**
 * The HTTP status PostgREST answers an error with, so client code that reads
 * the response's status (a 401 is "sign in again") meets what the browser
 * would: 0 for a request that never got an answer (supabase-js's own shape for
 * a fetch that threw), 404 for an unknown function or table, 401 for a
 * missing grant as anon and 403 as a signed-in user, 403 for 28xxx, else 400.
 * An injected error may carry its own `status`.
 */
function httpStatus(error, anon) {
  if (!error) return 200;
  if (typeof error.status === "number") return error.status;
  const code = String(error.code ?? "");
  if (!code && /failed to fetch|networkerror|load failed|abort/i.test(String(error.message ?? ""))) return 0;
  if (code === "PGRST202" || code === "PGRST205") return 404;
  if (code === "42501") return anon ? 401 : 403;
  if (code.startsWith("28")) return 403;
  return 400;
}

function pgrstError(e, context = {}) {
  const code = e?.code ?? null;
  const message = e?.message ?? String(e);
  if (code === "42883") {
    return { code: "PGRST202", message: `Could not find the function public.${context.fn ?? "?"} in the schema cache`, details: message, hint: null };
  }
  if (code === "42P01") {
    return { code: "PGRST205", message: `Could not find the table 'public.${context.table ?? "?"}' in the schema cache`, details: message, hint: null };
  }
  return { code, message, details: e?.detail ?? null, hint: e?.hint ?? null };
}

/**
 * A seeded world, or null when PGlite cannot be loaded.
 * options.settings: a patch for the custom_tests settings row, applied through
 * the admin setter before the world is handed back.
 * options.firstFileOnly: leave out CUSTOM_TESTS_FOLLOW_UPS.
 */
export async function createWorld(options = {}) {
  const h = await createHarness({ migrations: CUSTOM_TESTS_PREDECESSORS, exitIfMissing: false });
  if (!h) return null;
  const db = h.db;

  // ── one queue for the one connection ─────────────────────────────────────
  let chain = Promise.resolve();
  function locked(fn) {
    const run = chain.then(() => fn());
    chain = run.catch(() => {});
    return run;
  }

  /** Run fn with the role and JWT claims of `claims` (null = the owner). Call only inside locked(). */
  async function as(claims, fn) {
    await db.exec("RESET ROLE");
    await db.query("select set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : ""]);
    if (claims?.role === "anon") await db.exec("SET ROLE anon");
    else if (claims) await db.exec("SET ROLE authenticated");
    try {
      return await fn();
    } finally {
      await db.exec("RESET ROLE");
      await db.query("select set_config('request.jwt.claims', '', false)");
    }
  }

  const ownerRows = async (text, params = []) => (await db.query(text, params)).rows;
  const sql = (text, params = []) => locked(() => as(null, () => ownerRows(text, params)));
  const value = async (text, params) => {
    const rows = await sql(text, params);
    return rows[0] === undefined ? undefined : Object.values(rows[0])[0];
  };

  // ── what the harness lacks: the graders and the two tables history reads ──
  // (the same set custom-tests-db.test.mjs builds, for the same reasons)
  function lift(file, name) {
    const text = readMigration(file);
    const start = text.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) throw new Error(`${file} no longer defines ${name}`);
    const open = text.indexOf("AS $$", start);
    const end = text.indexOf("$$;", open + 5);
    return text.slice(start, end + 3);
  }
  await h.asOwner(() =>
    h.exec(`
      CREATE TABLE public.attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        section_id uuid NOT NULL REFERENCES public.sections(id) ON DELETE CASCADE,
        language text NOT NULL DEFAULT 'en',
        started_at timestamptz NOT NULL DEFAULT now(),
        submitted_at timestamptz,
        score integer,
        total_questions integer,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.responses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        attempt_id uuid NOT NULL REFERENCES public.attempts(id) ON DELETE CASCADE,
        question_id uuid NOT NULL REFERENCES public.parsed_questions(id) ON DELETE CASCADE,
        selected_answer jsonb,
        is_correct boolean,
        is_marked_for_review boolean DEFAULT false,
        time_spent_seconds integer,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (attempt_id, question_id)
      );
      ${lift("20260839000000_unicode_numeric_answer_match.sql", "mock_answer_norm")}
      ${lift("20260828000000_exam_analytics_summary.sql", "grade_mock_answer")}
      ${lift("20260843000000_marks_scored_in_db.sql", "mock_has_answer")}
      REVOKE EXECUTE ON FUNCTION public.mock_answer_norm(jsonb) FROM PUBLIC, anon, authenticated;
      REVOKE EXECUTE ON FUNCTION public.grade_mock_answer(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
      REVOKE EXECUTE ON FUNCTION public.mock_has_answer(jsonb) FROM PUBLIC, anon, authenticated;
    `)
  );
  await h.applyMigration(CUSTOM_TESTS_MIGRATION);
  if (!options.firstFileOnly) for (const file of CUSTOM_TESTS_FOLLOW_UPS) await h.applyMigration(file);

  // ── accounts ──────────────────────────────────────────────────────────────
  const users = {};
  for (const u of USERS) {
    const id = await h.createUser({ email: u.email });
    users[u.key] = { id, email: u.email, type: u.type, name: u.name };
  }
  users.admin = { id: h.adminId, email: h.adminEmail, type: "creator", name: "Admin" };
  users.guest = null;
  for (const u of Object.values(users)) {
    if (!u) continue;
    await sql("update auth.users set raw_user_meta_data = $2::jsonb where id = $1", [u.id, JSON.stringify({ user_type: u.type, full_name: u.name })]);
    await sql("update public.profiles set full_name = $2 where id = $1", [u.id, u.name]);
  }

  // ── the syllabus: one root per category, inserted a level at a time ───────
  const nodes = {};
  const nodePaths = {};
  const nodeRows = [[], [], [], []];
  const addNode = (level, path, name, parent, status = "approved") => {
    const id = randomUUID();
    nodeRows[level - 1].push([id, parent, name, status === "pending" ? "ai" : "admin", status]);
    nodePaths[path] = id;
    return id;
  };
  for (const cat of CATEGORIES) {
    const root = addNode(1, cat.name, cat.name, null);
    if (cat.code === "mts") nodes[cat.name] = root;
    else nodes[cat.name] ??= root;
    for (const s of cat.subjects) {
      const sp = `${cat.name}/${s.name}`;
      const sid = addNode(2, sp, s.name, root);
      for (const [chapter, approved, pending = []] of s.chapters) {
        const cp = `${sp}/${chapter}`;
        const cid = addNode(3, cp, chapter, sid);
        for (const t of approved) addNode(4, `${cp}/${t}`, t, cid);
        for (const t of pending) addNode(4, `${cp}/${t}`, t, cid, "pending");
      }
    }
  }
  for (const [path, id] of Object.entries(nodePaths)) {
    if (!path.startsWith("SSC MTS/")) continue;
    nodes[path.split("/").pop()] = id;
  }
  for (const rows of nodeRows) {
    const params = [];
    const tuples = rows.map((r) => {
      const at = params.length;
      params.push(...r);
      return `($${at + 1}::uuid, $${at + 2}::uuid, $${at + 3}, $${at + 4}, $${at + 5})`;
    });
    await sql(`insert into public.syllabus_nodes (id, parent_id, name, origin, review_status) values ${tuples.join(", ")}`, params);
  }
  const topicPath = (catName, subject, topic) => {
    for (const [chapter, approved, pending = []] of subject.chapters) {
      if (approved.includes(topic) || pending.includes(topic)) return `${catName}/${subject.name}/${chapter}/${topic}`;
    }
    throw new Error(`no topic ${topic} under ${subject.name}`);
  };

  // ── categories and papers ─────────────────────────────────────────────────
  await sql(
    `insert into public.exam_categories (name) values ${CATEGORIES.map((_, i) => `($${i + 1})`).join(", ")} on conflict do nothing`,
    CATEGORIES.map((c) => c.name)
  );
  const categories = {};
  for (const c of CATEGORIES) categories[c.code] = await value("select public.exam_group_key($1)", [c.name]);

  const papers = {};
  for (const p of PAPERS) {
    papers[p.key] = await value(
      `insert into public.exams (user_id, name, exam_category, paper_type, paper_year, is_published,
                                 primary_language, supported_languages, published_languages, total_time_minutes)
       values ($1, $2, $3, 'pyq', $4, $5, 'en', '{en}', '{en}', $6) returning id`,
      [users.creator.id, p.name, p.category, p.year, p.published !== false, p.minutes]
    );
  }

  // ── questions ─────────────────────────────────────────────────────────────
  const questions = [];
  const labels = {};
  const bySubject = {};
  const sectionRows = [];
  const questionRows = [];
  const keys = new Map();

  function addSection(paperKey, name, order, minutes) {
    const id = randomUUID();
    sectionRows.push([id, papers[paperKey], name, minutes, order]);
    return id;
  }
  function addQuestion(meta, row) {
    const id = randomUUID();
    questionRows.push([id, ...row]);
    const entry = { id, ...meta };
    questions.push(entry);
    labels[meta.label] = id;
    keys.set(id, meta.key);
    return entry;
  }
  /** One question's row: text, options, answer_type, key, topic and extras by its place. */
  function build(cat, subject, paperKey, pos, k) {
    const topic = subject.plan[k] ?? null;
    const family = subject.numeric?.includes(k) ? "numeric" : subject.multi?.includes(k) ? "multi" : "single";
    const label = `${paperKey}.${subject.code}.${pos}`;
    let text = `<p>${cat.name} · ${subject.name} · ${topic ?? "Mixed"}: question ${pos} of ${paperKey}. Which option is right?</p>`;
    let options = ["Option A " + label, "Option B " + label, "Option C " + label, "Option D " + label];
    let imageUrl = null;
    let key = String(k % 4);
    if (family === "numeric") {
      text = `<p>${subject.name} · ${topic}: ${label}. Find the value of ${k} + 20.</p>`;
      options = [];
      key = String(k + 20);
    } else if (family === "multi") {
      text = `<p>${subject.name} · ${topic}: ${label}. Select every correct statement.</p>`;
      key = ["0", "2"];
    }
    if (k === subject.passage) {
      text = PASSAGE_TEXT;
      options = PASSAGE_OPTIONS;
      key = "1";
    }
    if (k === subject.image) {
      text = `<p>${subject.name} · ${topic}: ${label}. Choose the mirror image of the figure.</p>`;
      imageUrl = IMAGE_URI;
    }
    const topicId = topic ? nodePaths[topicPath(cat.name, subject, topic)] : null;
    return {
      meta: { label, paper: paperKey, category: cat.code, subject: subject.code, subjectName: subject.name, topic, family, key, published: true, excluded: false },
      row: [pos, text, JSON.stringify(options), family, JSON.stringify(key), topicId, false, imageUrl],
      special: k === subject.passage ? "passage" : k === subject.image ? "image" : null,
    };
  }

  const aliases = { pending: [], untagged: [], thin: [] };
  const mts = CATEGORIES[0];
  const mtsSections = {};
  for (const paperKey of ["mts1", "mts2", "mts3"]) {
    mtsSections[paperKey] = mts.subjects.map((s, i) => addSection(paperKey, s.name, i, 10));
  }
  for (const [si, subject] of mts.subjects.entries()) {
    bySubject[subject.code] = [];
    for (let k = 0; k < subject.plan.length; k++) {
      const paperKey = `mts${(k % 3) + 1}`;
      const pos = Math.floor(k / 3) + 1;
      const { meta, row, special } = build(mts, subject, paperKey, pos, k);
      const q = addQuestion(meta, [mtsSections[paperKey][si], ...row]);
      bySubject[subject.code].push(q.id);
      if (special) labels[special] = q.id;
      if (meta.topic === null) aliases.untagged.push(q.id);
      if (meta.topic === "Coding Decoding") aliases.pending.push(q.id);
      if (meta.topic === "Time and Work") aliases.thin.push(q.id);
    }
  }
  // Never in the bank: an excluded question in a published paper, and a draft paper.
  {
    const reasoning = mts.subjects[1];
    const q = addQuestion(
      { label: "excluded", paper: "mts1", category: "mts", subject: "reasoning", subjectName: reasoning.name, topic: "Analogy", family: "single", key: "0", published: true, excluded: true },
      [mtsSections.mts1[1], 11, "<p>An excluded question that must never be shown.</p>", JSON.stringify(["W", "X", "Y", "Z"]), "single", JSON.stringify("0"), nodePaths[topicPath("SSC MTS", reasoning, "Analogy")], true, null]
    );
    labels.excluded = q.id;
    const draftSection = addSection("draft", reasoning.name, 0, 10);
    for (let i = 1; i <= 3; i++) {
      addQuestion(
        { label: `draft.${i}`, paper: "draft", category: "mts", subject: "reasoning", subjectName: reasoning.name, topic: "Analogy", family: "single", key: "1", published: false, excluded: false },
        [draftSection, i, `<p>Draft question ${i}, in a paper that is not published.</p>`, JSON.stringify(["P", "Q", "R", "S"]), "single", JSON.stringify("1"), nodePaths[topicPath("SSC MTS", reasoning, "Analogy")], false, null]
      );
    }
  }
  for (const [cat, paperKey] of [[CATEGORIES[1], "cgl"], [CATEGORIES[2], "bank"]]) {
    for (const [si, subject] of cat.subjects.entries()) {
      const section = addSection(paperKey, subject.name, si, cat.code === "cgl" ? 6 : 10);
      for (let k = 0; k < subject.plan.length; k++) {
        const { meta, row } = build(cat, subject, paperKey, k + 1, k);
        addQuestion(meta, [section, ...row]);
      }
    }
  }
  labels.pending = aliases.pending;
  labels.untagged = aliases.untagged;
  labels.thin = aliases.thin;

  {
    const params = [];
    const tuples = sectionRows.map((r) => {
      const at = params.length;
      params.push(...r);
      return `($${at + 1}::uuid, $${at + 2}::uuid, $${at + 3}, $${at + 4}, $${at + 5}, 'en')`;
    });
    await sql(`insert into public.sections (id, exam_id, name, time_minutes, sort_order, language) values ${tuples.join(", ")}`, params);
  }
  for (let i = 0; i < questionRows.length; i += 60) {
    const params = [];
    const tuples = questionRows.slice(i, i + 60).map((r) => {
      const at = params.length;
      params.push(...r);
      const p = (n) => `$${at + n}`;
      return `(${p(1)}::uuid, ${p(2)}::uuid, ${p(3)}, ${p(3)}, ${p(4)}, ${p(5)}::jsonb, ${p(6)}, ${p(7)}::jsonb, ${p(8)}::uuid, ${p(9)}, ${p(10)})`;
    });
    await sql(
      `insert into public.parsed_questions
         (id, section_id, q_no, final_order, text, options, answer_type, correct_answer, topic_id, is_excluded, image_url)
       values ${tuples.join(", ")}`,
      params
    );
  }

  // ── what a test checks against ────────────────────────────────────────────
  const inBank = questions.filter((q) => q.published && !q.excluded);
  const counts = {
    total: inBank.filter((q) => q.category === "mts").length,
    untagged: aliases.untagged.length,
    tagged: 0,
    subjects: {},
    topics: {},
    categories: {},
    groups: {},
  };
  counts.tagged = counts.total - counts.untagged;
  for (const q of inBank) {
    if (q.category !== "mts") continue;
    if (q.topic) counts.subjects[q.subjectName] = (counts.subjects[q.subjectName] ?? 0) + 1;
    if (q.topic) counts.topics[q.topic] = (counts.topics[q.topic] ?? 0) + 1;
  }
  for (const c of CATEGORIES) counts.categories[categories[c.code]] = inBank.filter((q) => q.category === c.code).length;
  counts.groups.SSC = counts.categories[categories.mts] + counts.categories[categories.cgl];
  counts.groups["Banking & Insurance"] = counts.categories[categories.bank];

  // ── calling functions as a user ───────────────────────────────────────────
  const claimsOf = (userKey) => {
    if (!(userKey in users)) throw new Error(`no user called ${userKey} (have: ${Object.keys(users).join(", ")})`);
    const u = users[userKey];
    if (!u) return { role: "anon" };
    return { sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", user_metadata: { user_type: u.type, full_name: u.name } };
  };

  const signatures = new Map();
  async function signatureOf(name) {
    if (signatures.has(name)) return signatures.get(name);
    const rows = await ownerRows(
      `select p.pronargs as nargs, p.pronargdefaults as ndefaults, p.proretset as retset,
              coalesce(p.proargnames, array[]::text[]) as names,
              array(select format_type(t, null) from unnest(p.proargtypes::oid[]) as t) as types
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = $1`,
      [name]
    );
    if (rows.length > 1) throw new Error(`public.${name} is overloaded — the world cannot pick one`);
    const sig = rows.length ? rows[0] : null;
    if (sig) signatures.set(name, sig);
    return sig;
  }

  /** PostgREST's rpc: resolves { data, error }, never throws for a database error. */
  async function runRpc(userKey, name, args) {
    const given = Object.entries(args ?? {}).filter(([, v]) => v !== undefined);
    return locked(async () => {
      const notFound = {
        data: null,
        error: {
          code: "PGRST202",
          message: `Could not find the function public.${name}(${given.map(([k]) => k).join(", ")}) in the schema cache`,
          details: null,
          hint: null,
        },
      };
      if (!IDENT.test(name)) return notFound;
      const sig = await signatureOf(name);
      if (!sig) return notFound;
      const declared = sig.names.slice(0, sig.nargs);
      const required = declared.slice(0, sig.nargs - sig.ndefaults);
      if (given.some(([k]) => !declared.includes(k)) || required.some((k) => !given.some(([g]) => g === k))) return notFound;
      const params = [];
      const list = given.map(([k, v]) => {
        const type = sig.types[declared.indexOf(k)];
        params.push(serialise(v, type));
        return `${k} := $${params.length}::${type}`;
      });
      const invocation = `public.${name}(${list.join(", ")})`;
      try {
        const rows = await as(claimsOf(userKey), () =>
          ownerRows(sig.retset ? `select * from ${invocation}` : `select ${invocation} as result`, params)
        );
        return { data: wire(sig.retset ? rows : rows[0]?.result ?? null), error: null };
      } catch (e) {
        return { data: null, error: pgrstError(e, { fn: name }) };
      }
    });
  }

  async function call(userKey, name, args) {
    const { data, error } = await runRpc(userKey, name, args);
    if (error) {
      const err = new Error(`${name} as ${userKey}: ${error.message}`);
      err.code = error.code;
      err.error = error;
      throw err;
    }
    return data;
  }

  /**
   * from(table): the read chains the client code uses, run under RLS as the
   * user. `before` runs first (the client's failNext / hold for "from:<table>")
   * and may answer instead of the database.
   */
  function fromBuilder(userKey, table, before = async () => null) {
    const q = { columns: "*", filters: [], order: [], limit: null, offset: null, single: null, count: null, head: false, write: false, unknown: [] };
    // supabase-js's .not(column, operator, value): "is" null/true/false, "eq",
    // "in" with its "(a,b)" list; anything else is kept as an unknown method.
    const negate = (c, op, v) => {
      if (op === "is") q.filters.push(["is not", c, v]);
      else if (op === "eq") q.filters.push(["<>", c, v]);
      else if (op === "neq") q.filters.push(["=", c, v]);
      else if (op === "in") {
        const list = Array.isArray(v) ? v : String(v ?? "").replace(/^\(|\)$/g, "").split(",").map((x) => x.trim().replace(/^"|"$/g, "")).filter(Boolean);
        q.filters.push(["not in", c, list]);
      } else q.unknown.push(`not.${op}`);
      return proxy;
    };
    const builder = {
      not: negate,
      select(columns = "*", opts = {}) {
        q.columns = columns;
        q.count = opts.count ?? null;
        q.head = !!opts.head;
        return builder;
      },
      eq: (c, v) => (q.filters.push(["=", c, v]), builder),
      neq: (c, v) => (q.filters.push(["<>", c, v]), builder),
      gt: (c, v) => (q.filters.push([">", c, v]), builder),
      gte: (c, v) => (q.filters.push([">=", c, v]), builder),
      lt: (c, v) => (q.filters.push(["<", c, v]), builder),
      lte: (c, v) => (q.filters.push(["<=", c, v]), builder),
      in: (c, v) => (q.filters.push(["in", c, v]), builder),
      is: (c, v) => (q.filters.push(["is", c, v]), builder),
      order(c, opts = {}) {
        q.order.push([c, opts.ascending !== false]);
        return builder;
      },
      limit(n) {
        q.limit = n;
        return builder;
      },
      range(from, to) {
        q.offset = from;
        q.limit = to - from + 1;
        return builder;
      },
      maybeSingle() {
        q.single = "maybe";
        return builder;
      },
      single() {
        q.single = "one";
        return builder;
      },
      insert: () => ((q.write = true), builder),
      update: () => ((q.write = true), builder),
      upsert: () => ((q.write = true), builder),
      delete: () => ((q.write = true), builder),
      then(resolve, reject) {
        return run().then(resolve, reject);
      },
    };
    // Any chain method the builder does not know (ilike, or, filter, abortSignal…)
    // is noted and ignored, never a TypeError that takes the whole test process
    // down from inside a component.
    const proxy = new Proxy(builder, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key === "symbol" || key === "catch" || key === "finally") {
          if (key === "catch") return (reject) => run().catch(reject);
          if (key === "finally") return (fn) => run().finally(fn);
          return undefined;
        }
        return () => {
          q.unknown.push(String(key));
          return proxy;
        };
      },
    });
    for (const k of Object.keys(builder)) {
      const fn = builder[k];
      if (typeof fn === "function" && k !== "then") builder[k] = (...args) => (fn(...args), proxy);
    }
    async function run() {
      const early = await before();
      if (early) return early;
      const empty = { data: q.single ? null : [], error: null, count: null, status: 200 };
      if (q.write) return { data: null, error: null, count: null, status: 204 };
      const cols = q.columns.split(",").map((c) => c.trim()).filter(Boolean);
      const plain = (c) => c === "*" || IDENT.test(c);
      if (!IDENT.test(table) || !cols.every(plain) || !q.filters.every(([, c]) => IDENT.test(c)) || !q.order.every(([c]) => IDENT.test(c))) {
        return empty;
      }
      const params = [];
      const where = q.filters.map(([op, c, v]) => {
        if (op === "is" || op === "is not") return `"${c}" ${op} ${v === null || v === "null" ? "null" : v === true || v === "true" ? "true" : "false"}`;
        if (op === "in" || op === "not in") {
          const list = (v ?? []).map((x) => (params.push(x), `$${params.length}`));
          if (!list.length) return op === "in" ? "false" : "true";
          return `"${c}" ${op} (${list.join(", ")})`;
        }
        params.push(v);
        return `"${c}" ${op} $${params.length}`;
      });
      const whereSql = where.length ? ` where ${where.join(" and ")}` : "";
      const select = cols.map((c) => (c === "*" ? "*" : `"${c}"`)).join(", ");
      let text = `select ${select} from public."${table}"${whereSql}`;
      if (q.order.length) text += ` order by ${q.order.map(([c, asc]) => `"${c}" ${asc ? "asc" : "desc"}`).join(", ")}`;
      if (q.limit !== null) text += ` limit ${Number(q.limit)}`;
      if (q.offset !== null) text += ` offset ${Number(q.offset)}`;
      return locked(async () => {
        try {
          return await as(claimsOf(userKey), async () => {
            let count = null;
            if (q.count) count = Number((await ownerRows(`select count(*)::int as n from public."${table}"${whereSql}`, params))[0].n);
            if (q.head) return { data: null, error: null, count, status: 200 };
            const rows = wire(await ownerRows(text, params));
            if (q.single === "maybe") {
              if (rows.length > 1) return { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, count, status: 406 };
              return { data: rows[0] ?? null, error: null, count, status: 200 };
            }
            if (q.single === "one") {
              if (rows.length !== 1) return { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }, count, status: 406 };
              return { data: rows[0], error: null, count, status: 200 };
            }
            return { data: rows, error: null, count, status: 200 };
          });
        } catch (e) {
          return { data: null, error: pgrstError(e, { table }), count: null, status: 400 };
        }
      });
    }
    return proxy;
  }

  /**
   * A supabase-js shaped client for one user. Each call to world.supabase()
   * makes a fresh one (its own session state, call log and controls).
   */
  function makeClient(userKey) {
    claimsOf(userKey);
    // `let`: auth.signInAs moves this same client to another seeded user.
    let u = users[userKey];
    let signedIn = !!u;
    const listeners = new Set();
    const failures = [];
    const holds = new Map();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const authUser = () =>
      signedIn
        ? {
            id: u.id,
            aud: "authenticated",
            role: "authenticated",
            email: u.email,
            user_metadata: { user_type: u.type, full_name: u.name },
            app_metadata: { provider: "email", providers: ["email"] },
            created_at: "2026-01-01T00:00:00.000Z",
          }
        : null;
    const session = () =>
      signedIn
        ? {
            access_token: `test-token-${u.id}`,
            refresh_token: `test-refresh-${u.id}`,
            token_type: "bearer",
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: authUser(),
          }
        : null;
    const emit = (event) => {
      for (const cb of [...listeners]) {
        try {
          cb(event, session());
        } catch (e) {
          console.error(e);
        }
      }
    };

    const client = {
      calls: [],
      reads: [],
      latency: 0,
      /** The next `times` calls of `name` ("*" = any rpc) resolve with `error` instead of running. */
      failNext(name, error = NETWORK_ERROR, times = 1) {
        failures.push({ name, error, left: times });
      },
      /** Calls of `name` wait until release(); the database runs them after. */
      hold(name) {
        let release;
        const gate = new Promise((r) => (release = r));
        holds.set(name, gate);
        return {
          release() {
            holds.delete(name);
            release();
          },
        };
      },
      async rpc(name, args) {
        const entry = { name, args: args ?? {}, data: undefined, error: undefined };
        client.calls.push(entry);
        if (client.latency) await sleep(client.latency);
        const gate = holds.get(name) ?? holds.get("*");
        if (gate) await gate;
        const failure = failures.find((f) => f.left > 0 && (f.name === name || f.name === "*"));
        let result;
        if (failure) {
          failure.left--;
          result = { data: null, error: failure.error };
        } else if (!signedIn && u) {
          // Signed out after the fact: the request goes out as anon.
          result = await runRpc("guest", name, args);
        } else {
          result = await runRpc(userKey, name, args);
        }
        entry.data = result.data;
        entry.error = result.error;
        const status = httpStatus(result.error, !signedIn || !u);
        // supabase-js puts the status on the response; the error keeps only what the body said.
        const error = result.error && "status" in result.error ? (({ status: _s, ...rest }) => rest)(result.error) : result.error;
        return { data: result.data, error, count: null, status, statusText: status === 200 ? "OK" : status === 0 ? "" : "Error" };
      },
      /** Every from() read lands in client.reads: { table, error }. failNext / hold take "from:<table>". */
      from(table) {
        const name = `from:${table}`;
        const entry = { table, error: undefined };
        return fromBuilder(signedIn ? userKey : "guest", table, async () => {
          client.reads.push(entry);
          if (client.latency) await sleep(client.latency);
          const gate = holds.get(name);
          if (gate) await gate;
          const failure = failures.find((f) => f.left > 0 && f.name === name);
          if (!failure) return null;
          failure.left--;
          entry.error = failure.error;
          return { data: null, error: failure.error, count: null, status: httpStatus(failure.error, !signedIn) };
        });
      },
      auth: {
        async getSession() {
          return { data: { session: session() }, error: null };
        },
        async getUser() {
          const user = authUser();
          return user
            ? { data: { user }, error: null }
            : { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } };
        },
        async refreshSession() {
          return { data: { session: session(), user: authUser() }, error: null };
        },
        onAuthStateChange(callback) {
          listeners.add(callback);
          // supabase-js announces the current session right after a subscribe.
          queueMicrotask(() => {
            if (listeners.has(callback)) callback("INITIAL_SESSION", session());
          });
          const subscription = { id: randomUUID(), callback, unsubscribe: () => listeners.delete(callback) };
          return { data: { subscription } };
        },
        async signOut() {
          signedIn = false;
          emit("SIGNED_OUT");
          return { error: null };
        },
        /**
         * Test control (not supabase-js): this same client, now signed in as
         * another seeded user — the next student on a shared phone. Fires
         * SIGNED_IN (SIGNED_OUT for "guest").
         */
        async signInAs(otherKey) {
          claimsOf(otherKey);
          userKey = otherKey;
          u = users[otherKey];
          signedIn = !!u;
          emit(u ? "SIGNED_IN" : "SIGNED_OUT");
          return { error: null };
        },
      },
      channel() {
        const ch = { on: () => ch, subscribe: () => ch, unsubscribe: async () => "ok", send: async () => "ok" };
        return ch;
      },
      removeChannel: async () => "ok",
      removeAllChannels: async () => [],
      functions: { invoke: async () => ({ data: null, error: { message: "Edge functions are not part of the test world" } }) },
    };
    return client;
  }

  // ── conveniences ──────────────────────────────────────────────────────────
  const scope = (over = {}) => ({
    categories: [categories.mts],
    language: "en",
    nodes: null,
    paper_types: null,
    years: null,
    papers: null,
    answer_types: null,
    history: "any",
    ...over,
  });

  function createInput({ count = 10, scope: s, mode = "exam", timing = { kind: "none" }, sections, start = false, ...rest } = {}) {
    return {
      name: "SSC MTS · Practice",
      name_auto: true,
      scope: s ?? scope(),
      mode,
      timing,
      sections: sections ?? [{ name: "SSC MTS", nodes: null, count, seconds: null }],
      pinned: [],
      removed: [],
      prefer_not: [],
      client_token: randomUUID(),
      allow_short: false,
      start,
      ...rest,
    };
  }

  function keyOf(questionId) {
    if (!keys.has(questionId)) throw new Error(`keyOf: ${questionId} is not a seeded question`);
    return structuredClone(keys.get(questionId));
  }
  function wrongAnswerFor(questionId) {
    const key = keyOf(questionId);
    if (Array.isArray(key)) return ["1"];
    const q = questions.find((x) => x.id === questionId);
    if (q.family === "numeric") return String(Number(key) + 1);
    return String((Number(key) + 1) % 4);
  }

  const paperId = (paperKey) => {
    if (!papers[paperKey]) throw new Error(`no paper called ${paperKey} (have: ${Object.keys(papers).join(", ")})`);
    return papers[paperKey];
  };

  const world = {
    db,
    harness: h,
    users,
    ids: {
      users: Object.fromEntries(Object.entries(users).filter(([, u]) => u).map(([k, u]) => [k, u.id])),
      papers,
      categories,
      questions: labels,
      nodes,
      nodePaths,
      bySubject,
    },
    questions,
    counts,
    supabase: makeClient,
    rpc: runRpc,
    call,
    sql,
    scope,
    createInput,
    keyOf,
    wrongAnswerFor,
    backdate: (attemptId, seconds) =>
      sql(
        `update public.custom_test_attempts
            set started_at = started_at - make_interval(secs => $2),
                deadline_at = deadline_at - make_interval(secs => $2),
                section_started_at = section_started_at - make_interval(secs => $2),
                late_until = late_until - make_interval(secs => $2)
          where id = $1`,
        [attemptId, seconds]
      ),
    unpublish: (paperKey) => sql("update public.exams set is_published = false where id = $1", [paperId(paperKey)]),
    publish: (paperKey) => sql("update public.exams set is_published = true where id = $1", [paperId(paperKey)]),
    setSettings: (patch) => call("admin", "admin_custom_test_settings_set", { p_settings: patch }),
    // Sittings go with their tests (ON DELETE CASCADE).
    resetCustomTests: async () => {
      await sql("delete from public.custom_tests");
      await sql("delete from public.custom_test_quota");
    },
    close: () => locked(() => h.close()),
  };

  if (options.settings) await world.setSettings(options.settings);
  return world;
}
