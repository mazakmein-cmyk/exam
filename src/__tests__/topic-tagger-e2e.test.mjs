/**
 * QUESTION TOPICS, END TO END — the real SQL and the real function, together
 *
 * Run:  node src/__tests__/topic-tagger-e2e.test.mjs
 *
 * The SQL has its own test (question-topics-db.test.mjs) and the edge function
 * has its own (topic-tagger-run.test.mjs, against a scripted fake database).
 * Each half can be perfect and the pair still broken: a renamed RPC argument,
 * a JSON key spelt one way in TypeScript and another in plpgsql, a timestamp
 * the function sends that the SQL cannot cast. Those only show up when the two
 * halves talk. Here they do:
 *
 *   - both migrations run in PGlite (helpers/pgliteHarness.mjs);
 *   - supabase/functions/topic-tagger/run.ts and db.ts are bundled as they are
 *     and the REAL createDb() is handed a client whose rpc(name, args) runs
 *     SELECT public.<name>(<arg> := …) as service_role — so a wrong function
 *     name, argument name or reply key fails here, as it would via PostgREST;
 *   - the cron tick (public.topic_tagger_tick) runs first in every round, the
 *     way pg_cron would, and the function run follows only when it fired;
 *   - Gemini is a fake that READS THE PROMPT it is sent (the numbered subjects,
 *     the C/topic syllabus lines, the [Q n] question lines) and answers by
 *     keyword overlap, proposing new entries for concepts it recognises that
 *     the syllabus lacks. It also misbehaves on cue: one 429 with a retry delay,
 *     a model that is 404 on every key, one blocked batch, one malformed reply.
 *
 * Exams, sections and questions are written by a creator THROUGH RLS (role
 * authenticated), because that is how they arrive in production.
 *
 * Needs PGlite (npm i --no-save @electric-sql/pglite) and esbuild; prints one
 * SKIP line and exits 0 without either.
 */

import { mkdtempSync, rmSync } from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { createHarness } from "./helpers/pgliteHarness.mjs";
import { normalizeTopicContext } from "../lib/questionTopicTree.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));
const FN_DIR = resolve(ROOT, "supabase/functions/topic-tagger");

let build;
try {
  ({ build } = require("esbuild"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (the tagger's modules need a bundle step)`);
  process.exit(0);
}

const h = await createHarness();

const TMP = mkdtempSync(join(tmpdir(), "topic-tagger-e2e-"));
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));
const OUT = join(TMP, "tagger.mjs");
await build({
  stdin: {
    contents: 'export { runOnce } from "./run.ts";\nexport { createDb } from "./db.ts";\n',
    resolveDir: FN_DIR,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: OUT,
  logLevel: "error",
});
const { runOnce, createDb } = await import(pathToFileURL(OUT).href);

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     ${e?.stack?.split("\n").slice(0, 3).join("\n     ") ?? e}`);
    failed++;
    failures.push(name);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}
function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message}\n       expected ${b}\n       got      ${a}`);
}

// ─── The fake Gemini ─────────────────────────────────────────────────────────

const LIST_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash"];
const MISSING_MODEL = "gemini-2.5-flash-lite"; // 404 on every key
const WORKING_MODEL = "gemini-2.5-flash";

const STOP = new Set(
  "the of and in on for to with by from into at as is are a an what find which who choose word this that using given".split(" ")
);
function tokens(text) {
  return new Set(
    String(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => w.replace(/ies$/, "y").replace(/s$/, ""))
  );
}
const overlap = (a, b) => [...tokens(a)].filter((t) => tokens(b).has(t)).length;

/** What the fake "knows" about subjects (stage A) when names alone do not overlap. */
const SUBJECT_HINTS = [
  [/speed|distance|percentage/i, "Numerical Ability"],
  [/synonym|antonym/i, "English Language"],
  [/telephone|invent/i, "General Science"],
];
/** Concepts it would file under a new chapter / topic when the syllabus has nothing close. */
const CONCEPTS = [
  [/photoelectric/i, "Modern Physics", "Photoelectric Effect"],
  [/telephone|invent/i, "Inventions and Discoveries", "Famous Inventors"],
  [/\bpower\b/i, "Work, Energy and Power", "Power"],
  [/theorem/i, "Work, Energy and Power", "Work-Energy Theorem"],
];

/** A question line without the bracketed hints the prompt adds. */
const questionText = (line) => line.replace(/\((section|currently|see image)[^)]*\)/g, " ");
/** The production examples of text that is not a question. The fake gives them the verdict — when the prompt offers it. */
const GIBBERISH = /\b(?:asdsa|dsfs)\b/i;
const offersVerdict = (prompt, key) => prompt.includes(`"${key}":-2}`);

function answerStageA(prompt, questions) {
  const subjects = [];
  const block = /\nSubjects:\n([\s\S]*?)\n\n/.exec(prompt);
  if (block) for (const m of block[1].matchAll(/^(\d+) (.+)$/gm)) subjects.push({ n: Number(m[1]), name: m[2] });
  return questions.map(({ q, line }) => {
    const text = questionText(line);
    if (GIBBERISH.test(text) && offersVerdict(prompt, "s")) return { q, s: -2 };
    let best = null;
    let score = 0;
    for (const s of subjects) {
      const o = overlap(text, s.name);
      if (o > score) [best, score] = [s, o];
    }
    if (!best) {
      const hint = SUBJECT_HINTS.find(([re]) => re.test(text))?.[1];
      const known = hint && subjects.find((s) => s.name.toLowerCase() === hint.toLowerCase());
      if (known) best = known;
      else if (hint || !subjects.length) return { q, s: 0, new: hint ?? "General Science" };
      else best = subjects[0];
    }
    return { q, s: best.n };
  });
}

function answerStageB(prompt, questions) {
  const chapters = [];
  const topics = [];
  for (const m of prompt.matchAll(/^(?:C(\d+) (.+)|  (\d+) (.+))$/gm)) {
    if (m[1]) chapters.push({ n: Number(m[1]), name: m[2] });
    else topics.push({ n: Number(m[3]), name: m[4], chapter: chapters[chapters.length - 1] });
  }
  return questions.map(({ q, line }) => {
    const text = questionText(line);
    if (GIBBERISH.test(text) && offersVerdict(prompt, "t")) return { q, t: -2 };
    let best = null;
    let score = 0;
    for (const t of topics) {
      const s = 2 * overlap(text, t.name) + overlap(text, t.chapter?.name ?? "");
      if (s > score) [best, score] = [t, s];
    }
    if (best) return { q, t: best.n };
    const concept = CONCEPTS.find(([re]) => re.test(text));
    if (concept) {
      const [, chapterName, topicName] = concept;
      const chapter = chapters.find((c) => c.name.toLowerCase() === chapterName.toLowerCase());
      return chapter ? { q, t: 0, c: chapter.n, nt: topicName } : { q, t: 0, nc: chapterName, nt: topicName };
    }
    if (topics.length) return { q, t: topics[0].n };
    return { q, t: 0, nc: "Core Principles", nt: "Basic Concepts" };
  });
}

function fakeGemini({ slots = ["primary", "fallback"] } = {}) {
  const faults = { rateLimited: 0, missing: 0, blocked: 0, malformed: 0 };
  const prompts = [];
  const lists = [];
  const ok = (slot, body) => ({ ok: true, res: new Response(JSON.stringify(body), { status: 200 }), slot, tried: 1 });
  const textReply = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] });
  const refuse = (slot, error) => ({ ok: false, slot, tried: 1, error });
  return {
    faults,
    prompts,
    lists,
    configuredSlots: () => slots.slice(),
    async call(path, init, slot) {
      if ((init?.method ?? "GET") === "GET") {
        lists.push({ path, slot });
        return ok(slot, {
          models: LIST_MODELS.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ["generateContent"] })),
        });
      }
      const model = /\/models\/([^:/?]+):/.exec(path)?.[1];
      if (model === MISSING_MODEL) {
        faults.missing++;
        return refuse(slot, { status: 404, message: `models/${model} is not found for API version v1beta`, reason: "NOT_FOUND" });
      }
      const prompt = init.body.contents[0].parts[0].text;
      const stage = prompt.startsWith("You sort") ? "A" : prompt.startsWith("You tag") ? "B" : "C";
      const questions = [...prompt.matchAll(/^\[Q(\d+)\]([^\n]*)$/gm)].map((m) => ({ q: Number(m[1]), line: m[2] }));
      prompts.push({ stage, model, slot, prompt, questions, parts: init.body.contents[0].parts, at: Date.now() });

      if (!faults.rateLimited && slot === "primary") {
        faults.rateLimited++;
        return refuse(slot, {
          status: 429,
          message: "Resource has been exhausted (e.g. check quota).",
          reason: "RESOURCE_EXHAUSTED",
          retryAfterMs: 90_000,
          // Project-wide, so the key itself rests (a PerModel quota would rest only the model on that key).
          quotaId: "GenerateRequestsPerMinutePerProject-FreeTier",
        });
      }
      if (!faults.blocked && stage === "B" && questions.length >= 2) {
        faults.blocked++;
        return ok(slot, { promptFeedback: { blockReason: "SAFETY" } });
      }
      if (!faults.malformed && faults.blocked && stage !== "C") {
        faults.malformed++;
        return ok(slot, textReply('Sure! Here are the items: {"items": [ {"q": 1, oops'));
      }
      let items;
      if (stage === "A") items = answerStageA(prompt, questions);
      else if (stage === "B") items = answerStageB(prompt, questions);
      else items = [...prompt.matchAll(/^([A-Z]+) new (?:chapter|topic)/gm)].map((m) => ({ p: m[1], same: 0 }));
      return ok(slot, textReply(JSON.stringify({ items })));
    },
  };
}

// ─── Wiring ──────────────────────────────────────────────────────────────────

const gemini = fakeGemini();
const db = createDb(h.client("service"));
const runLog = [];
const runs = [];

/** pg_cron's tick (as the owner), then — only when it fired — one function run. */
async function round() {
  const tick = await h.asOwner(() => h.value("SELECT public.topic_tagger_tick() AS t"));
  if (!tick?.fired) return { tick, summary: null };
  const summary = await runOnce(db, "cron", { gemini, env: () => undefined, log: (line) => runLog.push(line) });
  runs.push(summary);
  return { tick, summary };
}

/** Let time pass for the queue: whatever waits (backoff, debounce) is due now. Empty rows keep their 24 h. */
async function timePasses() {
  await h.asOwner(() =>
    h.exec(
      `UPDATE public.question_topic_queue SET next_attempt_at = now() - interval '1 second'
       WHERE next_attempt_at > now() - interval '1 second' AND coalesce(last_error, '') NOT LIKE 'empty:%'`
    )
  );
}

/** Rounds until the tick reports idle. */
async function drain(max = 20) {
  for (let i = 0; i < max; i++) {
    await timePasses();
    const { tick, summary } = await round();
    if (!tick?.fired) {
      if (tick?.reason === "idle") return i;
      throw new Error(`the tick did not fire: ${JSON.stringify(tick)} (runs so far: ${JSON.stringify(runs.slice(-2))})`);
    }
    if (summary && summary.started === false) throw new Error(`the run did not start: ${JSON.stringify(summary)}`);
  }
  const left = await h.asOwner(() => h.query("SELECT question_id, reason, attempts, last_error FROM public.question_topic_queue"));
  throw new Error(`the queue did not drain in ${max} rounds: ${JSON.stringify(left)}`);
}

const asCreator = (fn) => h.asUser(creator, CREATOR_EMAIL, fn);

async function insertQuestion(sectionId, { qNo, text, group = null, imageUrl = null }) {
  return asCreator(() =>
    h.value(
      `INSERT INTO public.parsed_questions (section_id, q_no, text, answer_type, options, question_group_id, image_url)
       VALUES ($1, $2, $3, 'single', $4::jsonb, $5, $6) RETURNING id`,
      [sectionId, qNo, text, JSON.stringify(["A", "B", "C", "D"]), group, imageUrl]
    )
  );
}

async function topicOf(questionId) {
  return h.asOwner(() =>
    h.one(
      `SELECT q.topic_id, q.topic_source, t.level, t.root_id, t.name AS topic, t.review_status
       FROM public.parsed_questions q LEFT JOIN public.syllabus_nodes t ON t.id = q.topic_id
       WHERE q.id = $1`,
      [questionId]
    )
  );
}
const rootId = (name) =>
  h.asOwner(() => h.value("SELECT id FROM public.syllabus_nodes WHERE parent_id IS NULL AND name = $1", [name]));
const topicIdByName = (rootName, topicName) =>
  h.asOwner(() =>
    h.value(
      `SELECT t.id FROM public.syllabus_nodes t JOIN public.syllabus_nodes r ON r.id = t.root_id
       WHERE t.level = 4 AND r.name = $1 AND t.name = $2`,
      [rootName, topicName]
    )
  );
const queueRow = (questionId) =>
  h.asOwner(() => h.one("SELECT * FROM public.question_topic_queue WHERE question_id = $1", [questionId]));

// ─── Fixtures ────────────────────────────────────────────────────────────────

const SEEDS = {
  "SSC MTS": [
    { name: "English Language", chapters: [{ name: "Grammar", topics: ["Synonyms", "Antonyms"] }] },
    { name: "Numerical Ability", chapters: [{ name: "Arithmetic", topics: ["Speed Time and Distance", "Percentage"] }] },
    { name: "General Awareness", chapters: [{ name: "History", topics: ["Ancient India"] }] },
  ],
  "JEE Main": [
    {
      name: "Physics",
      chapters: [
        { name: "Laws of Motion", topics: ["Newton's Laws of Motion", "Friction"] },
        { name: "Work, Energy and Power", topics: ["Work-Energy Theorem", "Power"] },
      ],
    },
    { name: "Chemistry", chapters: [{ name: "Chemical Bonding", topics: ["Ionic Bond", "Covalent Bond"] }] },
  ],
  "JEE Advanced": [{ name: "Physics", chapters: [{ name: "Laws of Motion", topics: ["Newton's Laws of Motion", "Friction"] }] }],
};

const CREATOR_EMAIL = "creator@example.com";
const creator = await h.createUser({ email: CREATOR_EMAIL, grant: true });
const stranger = await h.createUser({ email: "stranger@example.com", grant: true });

const EN_TRAIN = "A train runs at a speed of 60 km per hour for 3 hours. Find the distance covered.";
const HI_TRAIN = "एक ट्रेन 60 किमी प्रति घंटा की चाल से 3 घंटे चलती है। तय की गई दूरी ज्ञात करें।";
const Q = {}; // name → question id
let bilingualExam;
let physicsExam;
let restRows = [];

console.log("\n  Question topics — real SQL + real function + fake Gemini\n");

await test("the syllabus seeds load through admin_syllabus_seed", async () => {
  for (const [exam, tree] of Object.entries(SEEDS)) {
    const r = await h.asAdmin(() => h.rpc("admin_syllabus_seed", { p_exam: exam, p_tree: tree }));
    assert(r && Number(r.created) > 0, `${exam}: ${JSON.stringify(r)}`);
  }
});

await test("a creator writes two exams through RLS", async () => {
  await asCreator(async () => {
    bilingualExam = await h.value(
      `INSERT INTO public.exams (user_id, name, exam_category, primary_language, supported_languages)
       VALUES ($1, 'MTS Mock 1', 'SSC MTS', 'en', '{en,hi}') RETURNING id`,
      [creator]
    );
    physicsExam = await h.value(
      `INSERT INTO public.exams (user_id, name, exam_category, primary_language, supported_languages)
       VALUES ($1, 'Physics Drill', 'JEE Main', 'en', '{en}') RETURNING id`,
      [creator]
    );
  });
  const group = await h.value("SELECT gen_random_uuid()");
  const section = async (exam, name, lang, g) =>
    asCreator(() =>
      h.value(
        `INSERT INTO public.sections (exam_id, name, time_minutes, language, section_group_id)
         VALUES ($1, $2, 30, $3, $4) RETURNING id`,
        [exam, name, lang, g]
      )
    );
  const hi = await section(bilingualExam, "Section A", "hi", group);
  const en = await section(bilingualExam, "Section A", "en", group);
  const phy = await section(physicsExam, "Physics", "en", null);

  // The SECONDARY-language twin goes in first, so "oldest row" would pick Hindi.
  const trainGroup = await h.value("SELECT gen_random_uuid()");
  const pctGroup = await h.value("SELECT gen_random_uuid()");
  Q.trainHi = await insertQuestion(hi, { qNo: 1, text: `<p>${HI_TRAIN}</p>`, group: trainGroup });
  Q.pctHi = await insertQuestion(hi, { qNo: 2, text: "<p>150 का 20 प्रतिशत क्या है?</p>", group: pctGroup });
  Q.trainEn = await insertQuestion(en, { qNo: 1, text: `<p>${EN_TRAIN}</p>`, group: trainGroup });
  Q.pctEn = await insertQuestion(en, { qNo: 2, text: "<p>What is 20 percentage of 150?</p>", group: pctGroup });
  Q.synonym = await insertQuestion(en, { qNo: 3, text: "<p>Choose the synonym of the word HAPPY.</p>" });
  Q.phone = await insertQuestion(en, { qNo: 4, text: "<p>Who invented the telephone?</p>" });

  Q.friction = await insertQuestion(phy, { qNo: 1, text: "<p>A block rests on a rough incline; the friction coefficient is 0.3. Find the friction force.</p>" });
  Q.newton = await insertQuestion(phy, { qNo: 2, text: "<p>State Newton's second law of motion for a body of mass m.</p>" });
  Q.imageOnly = await insertQuestion(phy, { qNo: 3, text: "", imageUrl: "https://example.com/storage/q3.png" });
  Q.empty = await insertQuestion(phy, { qNo: 4, text: "<p>&nbsp;</p>" });
  Q.table = await insertQuestion(phy, {
    qNo: 5,
    text: "<table><tr><th>Force (N)</th><th>Displacement (m)</th></tr><tr><td>10</td><td>5</td></tr></table><p>Using the work-energy theorem, find the work done.</p>",
  });
  Q.photo = await insertQuestion(phy, {
    qNo: 6,
    text: "<p>Light of frequency above threshold causes photoelectric emission of electrons. Find the stopping potential.</p>",
  });
  const n = await h.asOwner(() => h.value("SELECT count(*)::int FROM public.parsed_questions WHERE topic_id IS NULL"));
  eq(n, 12, "every new question starts untagged");
});

await test("ticks run until the queue drains", async () => {
  const rounds = await drain();
  assert(rounds >= 1, "at least one run happened");
  assert(runs.every((r) => r.started), `every fired tick started a run: ${JSON.stringify(runs)}`);
  // Read now: the rest is real time (90 s) and a later success on that key clears it.
  restRows = await h.asOwner(() => h.query("SELECT slot, until, reason FROM public.topic_tagger_key_rest"));
});

await test("every question with content has a level-4 topic under ITS exam's root", async () => {
  const ssc = await rootId("SSC MTS");
  const jee = await rootId("JEE Main");
  for (const [name, id] of Object.entries(Q)) {
    if (name === "empty") continue;
    const t = await topicOf(id);
    assert(t.topic_id, `${name} is untagged (queue: ${JSON.stringify(await queueRow(id))})`);
    eq(t.level, 4, `${name} sits on a level-4 node`);
    eq(t.root_id, ["friction", "newton", "imageOnly", "table", "photo"].includes(name) ? jee : ssc, `${name} is under its exam's root`);
    eq(t.topic_source, "ai", `${name} was tagged by the worker`);
  }
  eq((await topicOf(Q.friction)).topic, "Friction", "the friction question went to Friction");
  eq((await topicOf(Q.table)).topic, "Work-Energy Theorem", "the HTML-table question was read through its tags");
  eq((await topicOf(Q.synonym)).topic, "Synonyms", "stage A + B picked Synonyms");
});

await test("twins share one topic and the model saw the primary-language row", async () => {
  const en = await topicOf(Q.trainEn);
  const hi = await topicOf(Q.trainHi);
  eq(hi.topic_id, en.topic_id, "the Hindi twin carries the English row's topic");
  eq(en.topic, "Speed Time and Distance", "the English text decided it");
  eq((await topicOf(Q.pctHi)).topic_id, (await topicOf(Q.pctEn)).topic_id, "the second pair shares too");
  const all = gemini.prompts.map((p) => p.prompt).join("\n");
  assert(all.includes("A train runs at a speed of 60 km"), "the English twin's text was sent");
  assert(!all.includes("ट्रेन") && !all.includes("प्रतिशत"), "no Hindi twin text reached Gemini");
  assert(!all.includes("<p>") && !all.includes("<td>"), "no HTML tag reached Gemini");
});

await test("the image-only question was sent with its picture", async () => {
  const withImage = gemini.prompts.filter((p) => p.parts.some((part) => part.file_data || part.inline_data));
  assert(withImage.length > 0, "some request carried an image part");
  const uri = withImage.flatMap((p) => p.parts).map((part) => part.file_data?.file_uri).filter(Boolean);
  assert(uri.includes("https://example.com/storage/q3.png"), `the question's URL was attached: ${JSON.stringify(uri)}`);
});

await test("the empty draft is untagged with an 'empty:' error, then tagged once it has text", async () => {
  const t = await topicOf(Q.empty);
  eq(t.topic_id, null, "the empty draft has no topic");
  const row = await queueRow(Q.empty);
  assert(row && /^empty:/.test(row.last_error ?? ""), `queue row says empty: ${JSON.stringify(row)}`);
  assert(new Date(row.next_attempt_at) > new Date(Date.now() + 23 * 3600e3), "and waits a day");

  await asCreator(() =>
    h.query("UPDATE public.parsed_questions SET text = $2 WHERE id = $1", [
      Q.empty,
      "<p>A ball is thrown against a wall; Newton's third law of motion gives the reaction force.</p>",
    ])
  );
  const after = await queueRow(Q.empty);
  eq(after.last_error, null, "filling the text clears the error");
  eq(after.attempts, 0, "and resets attempts");
  assert(new Date(after.next_attempt_at) <= new Date(Date.now() + 91_000), "and makes it due within 90 s");
  await drain();
  const tagged = await topicOf(Q.empty);
  eq(tagged.topic, "Newton's Laws of Motion", "the filled-in draft is tagged");
});

await test("nodes Gemini invented are pending and listed by admin_syllabus_pending", async () => {
  const photo = await topicOf(Q.photo);
  eq(photo.topic, "Photoelectric Effect", "the new topic was created");
  eq(photo.review_status, "pending", "and is pending");
  const phone = await topicOf(Q.phone);
  eq(phone.review_status, "pending", "the cold-start topic under a new subject is pending");
  const pending = await h.asAdmin(() => h.rpc("admin_syllabus_pending", { p_limit: 200 }));
  const names = pending.map((p) => p.name);
  for (const n of ["Modern Physics", "Photoelectric Effect", "General Science", "Inventions and Discoveries", "Famous Inventors"]) {
    assert(names.includes(n), `${n} is in the review queue: ${JSON.stringify(names)}`);
  }
  const item = pending.find((p) => p.name === "Photoelectric Effect");
  eq(item.path.map((p) => p.name), ["JEE Main", "Physics", "Modern Physics", "Photoelectric Effect"], "its path");
  assert(item.questions >= 1 && /photoelectric/i.test(item.sample ?? ""), `count + sample: ${JSON.stringify(item)}`);
  const seeded = await h.asOwner(() =>
    h.value("SELECT count(*)::int FROM public.syllabus_nodes WHERE origin = 'seed' AND review_status = 'pending'")
  );
  eq(seeded, 0, "seeded nodes stay approved");
});

await test("a manual set_question_topic survives ticks and a text edit", async () => {
  const newtons = await topicIdByName("JEE Main", "Newton's Laws of Motion");
  const r = await asCreator(() => h.rpc("set_question_topic", { p_question_id: Q.friction, p_topic_id: newtons }));
  eq(r.topic_id, newtons, "set_question_topic echoes the topic");
  eq(r.topic_source, "manual", "as manual");
  eq(r.question_ids, [Q.friction], "for the question");
  await asCreator(() =>
    h.query("UPDATE public.parsed_questions SET text = text || $2 WHERE id = $1", [Q.friction, "<p>Take g = 10.</p>"])
  );
  eq(await queueRow(Q.friction), undefined, "a manual question is not requeued by an edit");
  await asOwner(() =>
    h.exec(
      `INSERT INTO public.question_topic_queue (question_id, reason) SELECT id, 'retag' FROM public.parsed_questions
       WHERE id = '${Q.friction}' ON CONFLICT DO NOTHING`
    )
  );
  await drain();
  const t = await topicOf(Q.friction);
  eq([t.topic_id, t.topic_source], [newtons, "manual"], "still the hand-picked topic (even after a stray retag row)");
});

await test("editing an AI-tagged question requeues it and it is re-tagged", async () => {
  await asCreator(() =>
    h.query("UPDATE public.parsed_questions SET text = $2 WHERE id = $1", [Q.newton, "<p>Define power in watts.</p>"])
  );
  const row = await queueRow(Q.newton);
  eq(row?.reason, "edited", "the edit queued it");
  assert(new Date(row.next_attempt_at) > new Date(), "debounced, not due at once");
  eq((await topicOf(Q.newton)).topic, "Newton's Laws of Motion", "the old topic stays until the re-tag lands");
  await drain();
  const t = await topicOf(Q.newton);
  eq([t.topic, t.topic_source], ["Power", "ai"], "re-tagged from the new text");
  const sawCurrent = gemini.prompts.some((p) => /\(currently: Physics > Laws of Motion > Newton's Laws of Motion\)/.test(p.prompt));
  assert(sawCurrent, "the prompt showed the current topic");
});

await test("changing the exam's category remaps what exists AT ONCE and requeues the rest", async () => {
  const examTopics = () =>
    h.asOwner(() =>
      h.query(
        `SELECT q.id, q.topic_id, n.root_id FROM public.parsed_questions q
         JOIN public.sections s ON s.id = q.section_id
         LEFT JOIN public.syllabus_nodes n ON n.id = q.topic_id
         WHERE s.exam_id = $1`,
        [physicsExam]
      )
    );
  const before = (await examTopics()).filter((r) => r.topic_id).length;
  const promptsBefore = gemini.prompts.length;
  await asCreator(() => h.query("UPDATE public.exams SET exam_category = 'JEE Advanced' WHERE id = $1", [physicsExam]));
  // The save itself moved the paper: no run in between.
  const adv = await rootId("JEE Advanced");
  const now = await examTopics();
  eq(now.filter((r) => r.topic_id && r.root_id !== adv).length, 0, "not one question is left under JEE Main, even before any run");
  const queued = await h.asOwner(() =>
    h.value("SELECT count(*)::int FROM public.question_topic_queue WHERE reason = 'exam_changed'")
  );
  const cleared = now.filter((r) => !r.topic_id).length;
  eq(queued, cleared, "every question that lost its topic is queued as exam_changed — and only those");
  assert(queued > 0 && queued < before, `some were remapped by name at once, the rest wait for the worker: ${queued} of ${before}`);
  const f0 = await topicOf(Q.friction);
  eq([f0.topic, f0.topic_source, f0.root_id], ["Newton's Laws of Motion", "manual", adv], "the manual tag was remapped by name in the save, still manual");
  await drain();
  for (const name of ["friction", "newton", "imageOnly", "empty", "table", "photo"]) {
    const t = await topicOf(Q[name]);
    eq([t.level, t.root_id], [4, adv], `${name} now sits under JEE Advanced`);
  }
  const f = await topicOf(Q.friction);
  eq([f.topic, f.topic_source], ["Newton's Laws of Motion", "manual"], "and the worker left it alone");
  eq((await topicOf(Q.newton)).topic, "Power", "a path that did not exist went back through Gemini");
  const shown = gemini.prompts.slice(promptsBefore).filter((p) => /\(currently: /.test(p.prompt));
  eq(shown.length, 0, "no prompt after the move showed a present tag: the old exam's path is never shown to the tagger");
  const ssc = await rootId("SSC MTS");
  eq((await topicOf(Q.trainEn)).root_id, ssc, "the other exam was not touched");
});

await test("the rested key is in topic_tagger_key_rest; the 404 model is remembered", async () => {
  eq(gemini.faults, { rateLimited: 1, missing: gemini.faults.missing, blocked: 1, malformed: 1 }, "every scripted fault fired");
  assert(gemini.faults.missing >= 2, "the missing model was tried on both keys");
  const rest = restRows;
  eq(rest.map((r) => r.slot), ["primary"], "the 429'd key rested (read right after the first drain)");
  assert(/429/.test(rest[0].reason ?? ""), `with the refusal as its reason: ${JSON.stringify(rest)}`);
  const limited = gemini.prompts.find((p) => p.slot === "primary");
  const until = new Date(rest[0].until).getTime();
  assert(Math.abs(until - limited.at - 90_000) < 15_000, `for the retry delay (~90 s after the 429): ${JSON.stringify(rest)}`);
  const state = await h.asOwner(() => h.one("SELECT model_chain, model_notes, paused_until, running_until FROM public.topic_tagger_state"));
  eq(state.model_chain?.models, LIST_MODELS, "the discovered chain was persisted");
  assert(state.model_notes?.[MISSING_MODEL]?.dead_until, `the 404 model is marked dead: ${JSON.stringify(state.model_notes)}`);
  eq([state.paused_until, state.running_until], [null, null], "not paused, not running");
  eq(gemini.lists.length, 1, "models were discovered once, then read back from the database");
  // Calls run in parallel, so a request can already be on its way to this key
  // when the 429 comes back — that is not a breach. A breach is a request that
  // LEFT after the rest was recorded (until − 90 s on the database's clock).
  const restBegan = until - 90_000;
  const early = gemini.prompts.filter((p) => p.slot === "primary" && p !== limited && p.at > restBegan && p.at < until);
  eq(
    early.map((p) => `${p.stage}@+${p.at - restBegan}ms`),
    [],
    "no request left for the resting key after its rest began"
  );
  const stillResting = await h.asOwner(() => h.query("SELECT slot FROM public.topic_tagger_key_rest WHERE until > now()"));
  eq(stillResting.map((r) => r.slot), ["primary"], "and the rest is still on record: a reply to an earlier request did not clear it");
});

await test("run rows carry sensible stats", async () => {
  const rows = await h.asOwner(() => h.query("SELECT * FROM public.topic_tagger_runs ORDER BY started_at"));
  eq(rows.length, runs.length, "one row per run");
  for (const r of rows) {
    assert(r.finished_at, `run ${r.id} finished`);
    eq(r.error, null, `run ${r.id} has no error (note: ${r.note})`);
    eq(r.trigger, "cron", "trigger");
    assert(r.claimed >= r.tagged, `claimed ≥ tagged in ${r.id}`);
  }
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  assert(sum("tagged") >= 10, `units tagged: ${sum("tagged")}`);
  assert(sum("new_nodes") >= 5, `new nodes: ${sum("new_nodes")}`);
  assert(sum("failed") >= 1, `the malformed reply cost a question failure or a retry: failed=${sum("failed")}`);
  eq(sum("gemini_calls"), gemini.prompts.length + gemini.faults.missing, "every request was counted");
  assert(rows.some((r) => Array.isArray(r.models) && r.models.includes(WORKING_MODEL)), "models recorded");
  const totals = runs.reduce((n, r) => n + (r.stats?.gemini_calls ?? 0), 0);
  eq(sum("gemini_calls"), totals, "the rows hold what the function counted");
});

await test("get_question_topic_context: the client's shape for the owner, the empty shape for a stranger", async () => {
  const raw = await asCreator(() => h.rpc("get_question_topic_context", { p_exam_id: physicsExam }));
  eq(Object.keys(raw).sort(), ["granted", "nodes", "pending", "root", "stuck"], "keys");
  const ctx = normalizeTopicContext(raw);
  assert(ctx && ctx.granted, "the client reads it as granted");
  eq(ctx.root.id, await rootId("JEE Advanced"), "root follows the CURRENT category");
  const ids = new Set(ctx.nodes.map((n) => n.id));
  for (const name of ["friction", "newton", "table", "photo"]) {
    assert(ids.has((await topicOf(Q[name])).topic_id), `${name}'s topic is in the picker list`);
  }
  assert(ctx.nodes.every((n) => n.level >= 2 && n.level <= 4), "levels 2–4 only");
  eq([ctx.pending, ctx.stuck], [0, []], "nothing pending or stuck");
  const strangers = await h.asUser(stranger, "stranger@example.com", () =>
    h.rpc("get_question_topic_context", { p_exam_id: physicsExam })
  );
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  eq(sorted(strangers), sorted({ granted: false, root: null, nodes: [], pending: 0, stuck: [] }), "a stranger gets the empty shape");
});

await test("admin_topic_tagger_health returns every key of SPEC 3.9", async () => {
  const health = await h.asAdmin(() => h.rpc("admin_topic_tagger_health"));
  const keys = (o) => Object.keys(o ?? {}).sort();
  for (const k of ["questions", "queue", "review_pending", "roots", "state", "keys", "calls_today", "runs", "cron", "last_http"]) {
    assert(k in health, `health.${k} is present (got ${keys(health).join(", ")})`);
  }
  eq(keys(health.questions), ["ai", "manual", "tagged", "total", "untagged"], "questions keys");
  eq(keys(health.queue), ["due", "empty", "needs_attention", "total"], "queue keys");
  eq(
    keys(health.state),
    ["enabled", "function_url", "last_tick_at", "model_chain", "pause_reason", "paused_until", "running_until"],
    "state keys"
  );
  eq(keys(health.cron), ["installed", "schedule"], "cron keys");
  eq(health.cron.installed, true, "the stub cron job is seen");
  eq(health.questions.total, 12, "12 questions");
  eq(health.questions.manual, 1, "one manual");
  eq(health.questions.untagged, 0, "none untagged");
  assert(health.review_pending >= 5, `review_pending ${health.review_pending}`);
  assert(health.runs.length >= 1 && health.runs.length <= 10, "recent runs");
  assert(Array.isArray(health.keys), "keys is a list");
  for (const k of health.keys) eq(Object.keys(k).sort(), ["reason", "slot", "until"], "a key-rest entry's keys");
  assert(health.calls_today >= gemini.prompts.length, `calls_today ${health.calls_today}`);
  assert(health.last_http === null || typeof health.last_http === "object", "last_http shape");
});

await test("the cron tick fires net.http_post only when there is due work", async () => {
  const count = () => h.asOwner(() => h.value("SELECT count(*)::int FROM net.http_request_queue"));
  const fired = await count();
  eq(fired, runs.length, "one HTTP request per run so far");
  const idle = await h.asOwner(() => h.value("SELECT public.topic_tagger_tick() AS t"));
  eq([idle.fired, idle.reason], [false, "idle"], "nothing due → idle");
  eq(await count(), fired, "and no request");

  const phy = await h.asOwner(() => h.value("SELECT id FROM public.sections WHERE exam_id = $1", [physicsExam]));
  const late = await insertQuestion(phy, { qNo: 7, text: "<p>The coefficient of friction between two surfaces is 0.5.</p>" });
  const tick = await h.asOwner(() => h.value("SELECT public.topic_tagger_tick() AS t"));
  eq(tick.fired, true, `a new question makes the tick fire: ${JSON.stringify(tick)}`);
  const req = await h.asOwner(() => h.one("SELECT url, headers, body FROM net.http_request_queue ORDER BY id DESC LIMIT 1"));
  const state = await h.asOwner(() => h.one("SELECT secret, function_url, last_request_id FROM public.topic_tagger_state"));
  eq(req.url, state.function_url, "posted to the stored URL");
  eq(req.headers["x-tagger-secret"], state.secret, "with the secret");
  eq(req.body, { action: "tick" }, "asking for a tick");
  assert(await db.secretOk(state.secret), "the function accepts that secret");
  assert(!(await db.secretOk("x".repeat(64))), "and no other");
  const summary = await runOnce(db, "cron", { gemini, env: () => undefined });
  assert(summary.started, "the run the tick asked for");
  const t = await topicOf(late);
  eq([t.topic, t.root_id], ["Friction", await rootId("JEE Advanced")], "the late question is tagged");
});

// ─── "Not a real question" ───────────────────────────────────────────────────
// The two production examples ("dsfs"; "asdsa" beside a bus ticket) in an exam
// of their own, so nothing above is disturbed. The fake answers -2 only where
// the prompt offers it, so this also proves the prompt does.

const J = {};
const pathOf = (questionId) =>
  h.asOwner(() =>
    h.one(
      `SELECT sj.name AS subject, ch.name AS chapter, tp.name AS topic, tp.id AS topic_id, tp.root_id,
              tp.origin, tp.review_status, q.topic_source
       FROM public.parsed_questions q
       JOIN public.syllabus_nodes tp ON tp.id = q.topic_id
       JOIN public.syllabus_nodes ch ON ch.id = tp.parent_id
       JOIN public.syllabus_nodes sj ON sj.id = ch.parent_id
       WHERE q.id = $1`,
      [questionId]
    )
  );
const reservedNodes = (rootName) =>
  h.asOwner(() =>
    h.query(
      `SELECT n.level, n.name, n.origin, n.review_status FROM public.syllabus_nodes n
       JOIN public.syllabus_nodes r ON r.id = n.root_id
       WHERE r.name = $1 AND n.name IN ('Unclassified', 'Not a Real Question') ORDER BY n.level`,
      [rootName]
    )
  );
const nodeCount = (rootName) =>
  h.asOwner(() =>
    h.value(
      "SELECT count(*)::int FROM public.syllabus_nodes n JOIN public.syllabus_nodes r ON r.id = n.root_id WHERE r.name = $1",
      [rootName]
    )
  );
const RESERVED_ROWS = [
  { level: 2, name: "Unclassified", origin: "ai", review_status: "pending" },
  { level: 3, name: "Unclassified", origin: "ai", review_status: "pending" },
  { level: 4, name: "Not a Real Question", origin: "ai", review_status: "pending" },
];

await test("gibberish is filed under Unclassified > Unclassified > Not a Real Question; the real question in its batch is tagged normally", async () => {
  const exam = await asCreator(() =>
    h.value(
      `INSERT INTO public.exams (user_id, name, exam_category, primary_language, supported_languages)
       VALUES ($1, 'CGL Draft', 'SSC CGL', 'en', '{en}') RETURNING id`,
      [creator]
    )
  );
  J.section = await asCreator(() =>
    h.value(
      `INSERT INTO public.sections (exam_id, name, time_minutes, language) VALUES ($1, 'Paper I', 30, 'en') RETURNING id`,
      [exam]
    )
  );
  J.dsfs = await insertQuestion(J.section, { qNo: 1, text: "<p>dsfs</p>" });
  J.cyclist = await insertQuestion(J.section, { qNo: 2, text: "<p>A cyclist rides at a speed of 12 km per hour for 2 hours. Find the distance.</p>" });
  const sentBefore = gemini.prompts.length;
  const runsBefore = runs.length;
  await drain();

  const junk = await pathOf(J.dsfs);
  assert(junk, `the gibberish question has a topic (queue: ${JSON.stringify(await queueRow(J.dsfs))})`);
  eq([junk.subject, junk.chapter, junk.topic], ["Unclassified", "Unclassified", "Not a Real Question"], "the reserved path");
  eq([junk.root_id, junk.topic_source], [await rootId("SSC CGL"), "ai"], "under its exam's root, tagged by the worker");
  J.junkTopic = junk.topic_id;
  const real = await pathOf(J.cyclist);
  eq([real.subject, real.chapter, real.topic], ["Numerical Ability", "Core Principles", "Basic Concepts"], "the real question went where the fake put it");
  eq(await reservedNodes("SSC CGL"), RESERVED_ROWS, "each reserved entry exists once, as an AI entry awaiting review");

  // Question lines, not the whole prompt: the verdict's own wording quotes "dsfs" as an example.
  const sent = gemini.prompts.slice(sentBefore);
  const asks = (p, re) => p.questions.some(({ line }) => re.test(line));
  assert(
    sent.some((p) => p.stage === "A" && asks(p, /\bdsfs\b/) && asks(p, /cyclist/)),
    "the two questions were in ONE Stage A batch"
  );
  assert(!sent.some((p) => p.stage === "B" && asks(p, /\bdsfs\b/)), "no Stage B request was spent on the verdict");
  const notes = runs.slice(runsBefore).map((r) => r.stats?.note ?? "").join(" | ");
  assert(notes.includes("1 not a real question"), `the run note counts it: ${notes}`);
});

await test("a second gibberish question (beside an unrelated picture) reuses the three entries and creates nothing", async () => {
  const before = await nodeCount("SSC CGL");
  J.asdsa = await insertQuestion(J.section, { qNo: 3, text: "<p>asdsa</p>", imageUrl: "https://example.com/storage/bus-ticket.jpg" });
  const sentBefore = gemini.prompts.length;
  await drain();
  eq((await pathOf(J.asdsa))?.topic_id, J.junkTopic, "the same Not a Real Question");
  eq(await reservedNodes("SSC CGL"), RESERVED_ROWS, "still one of each");
  eq(await nodeCount("SSC CGL"), before, "no node was created");
  const sent = gemini.prompts.slice(sentBefore);
  const asked = sent.find((p) => p.questions.some(({ line }) => /\basdsa\b/.test(line)));
  eq(asked?.stage, "B", "Numerical Ability is the exam's one real subject, so Stage B gave the verdict");
  assert(asked.parts.some((part) => part.file_data || part.inline_data), "the picture was sent with it");
  assert(sent.every((p) => !p.prompt.includes("Unclassified") && !p.prompt.includes("Not a Real Question")), "the reserved entries were never listed");
});

await test("once the gibberish is edited into a real question it is queued again and filed under a real topic", async () => {
  await asCreator(() =>
    h.query("UPDATE public.parsed_questions SET text = $2 WHERE id = $1", [
      J.dsfs,
      "<p>A car covers 120 km at a speed of 40 km per hour. Find the time taken.</p>",
    ])
  );
  eq((await queueRow(J.dsfs))?.reason, "edited", "the edit queued it");
  const sentBefore = gemini.prompts.length;
  await drain();
  const t = await pathOf(J.dsfs);
  eq([t.subject, t.chapter, t.topic, t.topic_source], ["Numerical Ability", "Core Principles", "Basic Concepts", "ai"], "re-tagged from the new text");
  const asked = gemini.prompts.slice(sentBefore).filter((p) => p.questions.some(({ line }) => line.includes("A car covers 120 km")));
  assert(asked.length > 0, "the new text was sent");
  assert(asked.every((p) => !p.prompt.includes("(currently:") && !p.prompt.includes("keep the current topic")), "the verdict was not offered as a tag to keep");
});

function asOwner(fn) {
  return h.asOwner(fn);
}

await h.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed) {
  console.log("  failed:\n   - " + failures.join("\n   - "));
  if (runLog.length) console.log("  function log (last 15):\n   " + runLog.slice(-15).join("\n   "));
  process.exit(1);
}
