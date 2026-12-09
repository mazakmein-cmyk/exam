/**
 * custom-tests-world.test.mjs — the two helpers every custom-test screen test
 * stands on, proved against the real SQL:
 *
 *   helpers/customTestsWorld.mjs   PGlite + the real migrations + a seeded bank,
 *                                  and a supabase-js shaped client per user
 *   helpers/customTestsScreen.mjs  the real sources bundled with esbuild and
 *                                  mounted in jsdom against that client
 *
 *   [1] the bank: SSC (MTS 120, CGL 20) and Banking & Insurance (Bank PO 20);
 *       the tree for MTS: 114 tagged + 6 untagged; nothing unpublished or
 *       excluded ever shows; unpublish / publish move the counts
 *   [2] who may call what: a guest reads the bank and gets an error object
 *       (42501) for the tree; a creator gets not_student; an unknown function
 *       is PGRST202; from("app_settings") reads the settings row under RLS
 *   [3] a round trip through world.supabase: create, start, submit with
 *       world.keyOf — every answer right; world.wrongAnswerFor — every one wrong
 *   [4] backdate expires a timed sitting: save is refused time_up, start says expired
 *   [5] the client's auth and test controls: sessions, INITIAL_SESSION,
 *       signOut, failNext, hold
 *   [6] mountScreen: an inline component calling useCtBank shows 140 for SSC;
 *       a click navigates to a route marker; a failed read reaches the screen;
 *       text() at 360 and 768 px; a stubbed module
 *
 * Prints SKIP and exits 0 without PGlite, esbuild or jsdom.
 * Run: node src/__tests__/custom-tests-world.test.mjs
 */

import { createWorld } from "./helpers/customTestsWorld.mjs";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";

let passed = 0;
let failed = 0;
const failures = [];
const mounted = [];
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 30 s")), 30000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
    failures.push({ name, error: e?.message ?? String(e) });
  } finally {
    clearTimeout(timer);
    while (mounted.length) mounted.pop().unmount();
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
// jsonb keeps object keys in its own order: objects compare with keys sorted, arrays in order.
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;
const eq = (a, b, m) => {
  const x = JSON.stringify(canonical(a));
  const y = JSON.stringify(canonical(b));
  if (x !== y) throw new Error(`${m || "mismatch"}: expected ${y}, got ${x}`);
};

console.log("\ncustom-tests-world.test.mjs");

// The inline screen: the real hook, the real api.ts, the real SQL behind it.
const PROBE = `
  import { useNavigate } from "react-router-dom";
  import { useCtBank } from "@/hooks/use-custom-tests";
  import { isRefused } from "@/lib/customTests/api";
  import { ctRoutes } from "@/lib/customTests/routes";
  export default function BankProbe() {
    const bank = useCtBank();
    const navigate = useNavigate();
    if (bank.isError) return <p role="alert">Could not load: {String(bank.error?.message ?? bank.error)}</p>;
    if (!bank.data) return <p>Loading…</p>;
    if (isRefused(bank.data)) return <p>Refused: {bank.data.reason}</p>;
    return (
      <div>
        <ul aria-label="Groups">
          {bank.data.groups.map((g) => (
            <li key={g.slug}>
              {g.name}: <span className="tabular-nums">{g.categories.reduce((n, c) => n + c.questions, 0)}</span>
            </li>
          ))}
        </ul>
        <p>Role {bank.data.role}</p>
        <button type="button" onClick={() => navigate(ctRoutes.result("00000000-0000-4000-8000-000000000001"))}>See a result</button>
      </div>
    );
  }
`;

// Responsive copy and a module that is not on disk (a neighbour's slice, say).
const WIDTHS = `
  import { word } from "@/components/customTests/zz/NotOnDiskYet";
  export default function Widths() {
    return (
      <p>
        <span className="sm:hidden">Custom</span>
        <span className="hidden sm:inline">Custom Tests</span>
        <span className="sr-only">for screen readers</span> {word}
      </p>
    );
  }
`;

// A screen in the middle of a test, behind the gate every /custom-tests* route has.
const RUNNING = `
  import { useCustomTestsGate } from "@/hooks/use-custom-tests";
  import { StudentOnly } from "@/components/customTests/kit";
  export default function Running() {
    const gate = useCustomTestsGate();
    return (
      <StudentOnly gate={gate} role="student" fallback={<p>Checking the gate</p>}>
        <p>Question 3 of 10 · gate {gate.state} · up to {gate.limits.max_questions}</p>
      </StudentOnly>
    );
  }
`;

// Whose cache is it: the bank's role and the list's names, as the hub reads them.
const MINE = `
  import { useCtBank, useCtList } from "@/hooks/use-custom-tests";
  import { isRefused } from "@/lib/customTests/api";
  export default function Mine() {
    const bank = useCtBank();
    const list = useCtList();
    const role = bank.data && !isRefused(bank.data) ? bank.data.role : "?";
    const names = list.data
      ? isRefused(list.data) ? "refused " + list.data.reason : list.data.tests.map((t) => t.name).join(" | ") || "none"
      : list.isError ? "list failed" : "?";
    return (<div><p>Role {role}</p><p>Tests: {names}</p></div>);
  }
`;

// The runner calls start and submit itself; the cached list must still move.
const SITTING = `
  import { useState } from "react";
  import { useCtList } from "@/hooks/use-custom-tests";
  import { ctStart, ctSubmit, isRefused } from "@/lib/customTests/api";
  export default function Sitting() {
    const list = useCtList();
    const [attempt, setAttempt] = useState(null);
    const t = list.data && !isRefused(list.data) ? list.data.tests[0] : null;
    if (!t) return <p>No test yet</p>;
    const state = t.active ? "open" : t.last ? "graded " + t.last.total : "untaken";
    return (
      <div>
        <p>State {state}</p>
        <button type="button" onClick={async () => { const r = await ctStart(t.id, null); setAttempt(r.attempt.id); }}>Start it</button>
        <button type="button" onClick={async () => { await ctSubmit(attempt, {}); }}>Submit it</button>
      </div>
    );
  }
`;

const LABELLED = `
  export default function Labelled() {
    return (<div><label htmlFor=":r7:">Your name</label><input id=":r7:" defaultValue="Asha" /></div>);
  }
`;

const DRAWER = `
  import { useState } from "react";
  import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
  export default function DrawerProbe() {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>Open drawer</button>
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerTitle>Pick an exam</DrawerTitle>
            <DrawerDescription>One of them</DrawerDescription>
            <button type="button" onClick={() => setOpen(false)}>Close it</button>
          </DrawerContent>
        </Drawer>
      </div>
    );
  }
`;

const bundle = await bundleScreens({
  name: "world",
  entries: {
    BankProbe: { code: PROBE },
    Widths: { code: WIDTHS },
    Running: { code: RUNNING },
    Mine: { code: MINE },
    Sitting: { code: SITTING },
    Labelled: { code: LABELLED },
    DrawerProbe: { code: DRAWER },
    Gate: { path: "src/lib/customTests/gate.ts", export: "*" },
  },
  stubs: { "@/components/customTests/zz/NotOnDiskYet": `export const word = "stubbed";` },
});
const world = bundle ? await createWorld() : null;
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP — this suite needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n`);
  process.exit(0);
}

const MTS = world.ids.categories.mts;
const CGL = world.ids.categories.cgl;
const BANK = world.ids.categories.bank;
const A = world.supabase("studentA");

// ─── [1] ─────────────────────────────────────────────────────────────────────
console.log("\n[1] The bank and the tree");

await step("studentA's bank: SSC holds MTS 120 and CGL 20, Banking & Insurance holds Bank PO 20", async () => {
  const { data, error } = await A.rpc("custom_test_bank");
  eq(error, null, "no error");
  eq([data.ok, data.role, data.enabled], [true, "student", true]);
  const shape = data.groups.map((g) => [g.name, g.categories.map((c) => [c.key, c.name, c.questions, c.papers])]);
  eq(shape, [
    ["Banking & Insurance", [[BANK, "Bank PO", 20, 1]]],
    ["SSC", [[MTS, "SSC MTS", 120, 3], [CGL, "SSC CGL", 20, 1]]],
  ]);
  eq(world.counts.categories, { [MTS]: 120, [CGL]: 20, [BANK]: 20 }, "world.counts agrees with the database");
  eq(world.counts.groups, { SSC: 140, "Banking & Insurance": 20 });
});

await step("the MTS tree: subjects sum to 114 tagged, plus 6 untagged = 120; the pending topic and the thin one", async () => {
  const tree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
  eq([tree.total, tree.untagged], [120, 6]);
  const subjects = tree.nodes.filter((n) => n.level === 2);
  eq(subjects.reduce((s, n) => s + n.n, 0), 114);
  eq(Object.fromEntries(subjects.map((n) => [n.name, n.n])), world.counts.subjects, "per subject, as world.counts says");
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  assert(!byId.has(world.ids.nodes["Coding Decoding"]), "a pending topic is never offered");
  eq(byId.get(world.ids.nodes["Verbal Reasoning"]).n, 16, "Analogy 7 + Series 7 + the 2 under the pending topic");
  eq(byId.get(world.ids.nodes["Time and Work"]).n, 4, "the thin topic");
  eq(world.ids.questions.thin.length, 4);
});

await step("SSC MTS + CGL merge by key: the two shared subjects carry one key each", async () => {
  const tree = await world.call("studentA", "custom_test_tree", { p_scope: world.scope({ categories: [MTS, CGL] }) });
  eq(tree.total, 140);
  const keysOf = (name) => [...new Set(tree.nodes.filter((n) => n.level === 2 && n.name === name).map((n) => n.key))];
  eq(keysOf("Reasoning Ability and Problem Solving").length, 1);
  eq(tree.nodes.filter((n) => n.level === 2 && n.name === "Reasoning Ability and Problem Solving").map((n) => n.category).sort(), [CGL, MTS].sort());
});

await step("never shown: the unpublished paper and the excluded question; the passage and image questions are", async () => {
  const ids = [];
  for (let page = 1; page <= 4; page++) {
    const r = await world.call("studentA", "custom_test_questions", { p_scope: world.scope(), p_page: page, p_page_size: 30 });
    ids.push(...r.questions.map((q) => q.id));
  }
  eq(ids.length, 120);
  const never = [world.ids.questions.excluded, ...world.questions.filter((q) => q.paper === "draft").map((q) => q.id)];
  assert(!never.some((id) => ids.includes(id)), "a question that must never show came back");
  const r = await world.call("studentA", "custom_test_questions", { p_scope: world.scope(), p_ids: [world.ids.questions.passage, world.ids.questions.image] });
  assert(r.questions[0].text.includes('class="passage-section"'), "the passage block is in the text");
  assert(r.questions[1].image_url.startsWith("data:image/png"), "the image is a data: URI");
  eq(r.questions.map((q) => q.family), ["single", "single"]);
  const fam = await world.call("studentA", "custom_test_tree", { p_scope: world.scope() });
  eq(fam.facets.answer_types, [{ v: "single", n: 116 }, { v: "multi", n: 2 }, { v: "numeric", n: 2 }]);
});

await step("unpublish takes a paper's 40 out of the bank; publish brings them back", async () => {
  await world.unpublish("mts3");
  try {
    const { data } = await A.rpc("custom_test_bank");
    eq(data.groups[1].categories[0].questions, 80);
  } finally {
    await world.publish("mts3");
  }
  eq((await A.rpc("custom_test_bank")).data.groups[1].categories[0].questions, 120);
});

// ─── [2] ─────────────────────────────────────────────────────────────────────
console.log("\n[2] Who may call what");

await step("a guest reads the bank, and is refused the tree with an error object (42501), not a throw", async () => {
  const guest = world.supabase("guest");
  const bank = await guest.rpc("custom_test_bank");
  eq([bank.error, bank.data.role, bank.data.today], [null, "guest", null]);
  const tree = await guest.rpc("custom_test_tree", { p_scope: world.scope() });
  eq(tree.data, null);
  eq(tree.error.code, "42501");
  assert(/permission denied for function custom_test_tree/.test(tree.error.message), tree.error.message);
});

await step("the creator gets the refusal not_student; an unknown function or argument is PGRST202", async () => {
  const r = await world.supabase("creator").rpc("custom_test_tree", { p_scope: world.scope() });
  eq(r, { ...r, data: { ok: false, reason: "not_student" }, error: null });
  eq((await A.rpc("custom_test_nothing")).error.code, "PGRST202");
  eq((await A.rpc("custom_test_tree", { p_scoop: world.scope() })).error.code, "PGRST202", "a wrong argument name");
  eq((await A.rpc("custom_test_tree", {})).error.code, "PGRST202", "a missing required argument");
});

await step("from('app_settings') reads the settings row as the user; a missing table is PGRST205; setSettings writes through the admin", async () => {
  const { data, error } = await A.from("app_settings").select("value").eq("key", "custom_tests").maybeSingle();
  eq(error, null);
  eq(data.value.max_questions, 100);
  const none = await world.supabase("guest").from("app_settings").select("value").eq("key", "no_such_key").maybeSingle();
  eq([none.data, none.error], [null, null]);
  eq((await A.from("no_such_table").select("id")).error.code, "PGRST205");
  const merged = await world.setSettings({ max_questions: 50 });
  eq(merged.max_questions, 50);
  try {
    eq((await A.from("app_settings").select("value").eq("key", "custom_tests").maybeSingle()).data.value.max_questions, 50);
  } finally {
    await world.setSettings({ max_questions: 100 });
  }
});

// ─── [3] ─────────────────────────────────────────────────────────────────────
console.log("\n[3] A round trip");

async function createAndStart(user, input) {
  const client = world.supabase(user);
  const created = await client.rpc("custom_test_create", { p_test: input });
  eq(created.error, null, "create");
  assert(created.data.ok === true, `create: ${JSON.stringify(created.data)}`);
  const started = await client.rpc("custom_test_start", { p_test_id: created.data.id });
  assert(started.data?.ok === true, `start: ${JSON.stringify(started)}`);
  return { client, test: created.data, start: started.data };
}

await step("create + start + submit with world.keyOf: every answer right, and the database agrees", async () => {
  const { client, test, start } = await createAndStart("studentA", world.createInput({ count: 12, scope: world.scope({ nodes: [world.ids.nodes["Numerical and Mathematical Ability"], world.ids.nodes["Reasoning Ability and Problem Solving"]] }) }));
  eq(test.question_count, 12);
  const qs = start.sections.flatMap((s) => s.questions);
  eq(qs.length, 12);
  const patch = Object.fromEntries(qs.map((q) => [q.id, { a: world.keyOf(q.id), t: 5, v: true }]));
  const done = await client.rpc("custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  assert(done.data?.ok, JSON.stringify(done));
  eq([done.data.result.correct, done.data.result.wrong, done.data.result.skipped, done.data.result.total], [12, 0, 0, 12]);
  const [row] = await world.sql("select correct, wrong, submitted_at from public.custom_test_attempts where id = $1", [start.attempt.id]);
  eq([row.correct, row.wrong, row.submitted_at !== null], [12, 0, true]);
  const result = await world.call("studentA", "custom_test_result", { p_attempt_id: start.attempt.id });
  assert(result.questions.every((r) => r.verdict === "right"), "every review row is right");
});

await step("world.wrongAnswerFor is wrong for every family (single, multi, numeric)", async () => {
  const pins = [world.questions.find((q) => q.family === "multi").id, world.questions.find((q) => q.family === "numeric").id];
  const { client, start } = await createAndStart("studentB", world.createInput({ count: 6, pinned: pins }));
  const qs = start.sections.flatMap((s) => s.questions);
  assert(pins.every((id) => qs.some((q) => q.id === id)), "the pins are in the test");
  const patch = Object.fromEntries(qs.map((q) => [q.id, { a: world.wrongAnswerFor(q.id) }]));
  const done = await client.rpc("custom_test_submit", { p_attempt_id: start.attempt.id, p_patch: patch });
  eq([done.data.result.correct, done.data.result.wrong], [0, 6]);
});

// ─── [4] ─────────────────────────────────────────────────────────────────────
console.log("\n[4] Backdating");

await step("backdate moves a timed sitting past its deadline: save is refused time_up, start reports expired", async () => {
  const { client, test, start } = await createAndStart("studentA", world.createInput({ count: 5, timing: { kind: "total", seconds: 300 } }));
  assert(start.attempt.deadline_at, "a timed sitting has a deadline");
  const q = start.sections[0].questions[0];
  const before = await client.rpc("custom_test_save", { p_attempt_id: start.attempt.id, p_patch: { [q.id]: { a: world.keyOf(q.id) } } });
  eq(before.data.ok, true, "a save in time is taken");
  await world.backdate(start.attempt.id, 400);
  const late = await client.rpc("custom_test_save", { p_attempt_id: start.attempt.id, p_patch: { [q.id]: { a: world.wrongAnswerFor(q.id) } } });
  eq([late.data.ok, late.data.reason, late.data.attempt_id], [false, "time_up", start.attempt.id]);
  const again = await client.rpc("custom_test_start", { p_test_id: test.id, p_attempt_id: start.attempt.id });
  eq([again.data.ok, again.data.expired], [true, true]);
  const [row] = await world.sql("select correct, filed_by, submitted_at from public.custom_test_attempts where id = $1", [start.attempt.id]);
  eq([row.correct, row.submitted_at !== null], [1, true], "graded with the answer saved in time");
});

// ─── [5] ─────────────────────────────────────────────────────────────────────
console.log("\n[5] The client's auth and controls");

await step("sessions: a student carries user_type, a guest has none, signOut tells the listeners and turns calls anon", async () => {
  const c = world.supabase("studentA");
  const { data } = await c.auth.getSession();
  eq([data.session.user.id, data.session.user.user_metadata.user_type], [world.ids.users.studentA, "student"]);
  eq((await world.supabase("guest").auth.getSession()).data.session, null);
  eq((await world.supabase("guest").auth.getUser()).data.user, null);
  const events = [];
  const { data: sub } = c.auth.onAuthStateChange((e, s) => events.push([e, s?.user?.id ?? null]));
  await new Promise((r) => setTimeout(r, 0));
  await c.auth.signOut();
  sub.subscription.unsubscribe();
  eq(events, [["INITIAL_SESSION", world.ids.users.studentA], ["SIGNED_OUT", null]]);
  eq((await c.rpc("custom_test_list")).error.code, "42501", "signed out = anon");
});

await step("failNext answers with a network error once; hold keeps a call waiting until released; calls are logged", async () => {
  const c = world.supabase("studentA");
  c.failNext("custom_test_bank");
  const first = await c.rpc("custom_test_bank");
  eq([first.data, first.error.message], [null, "TypeError: Failed to fetch"]);
  eq((await c.rpc("custom_test_bank")).data.ok, true, "only once");
  const gate = c.hold("custom_test_list");
  let settled = false;
  const pending = c.rpc("custom_test_list").then((r) => ((settled = true), r));
  await new Promise((r) => setTimeout(r, 50));
  eq(settled, false, "held");
  gate.release();
  eq((await pending).data.ok, true);
  eq(c.calls.map((x) => x.name), ["custom_test_bank", "custom_test_bank", "custom_test_list"]);
});

// ─── [6] ─────────────────────────────────────────────────────────────────────
console.log("\n[6] mountScreen");

await step("an inline component calling useCtBank shows 140 for SSC, through api.ts and the real SQL", async () => {
  const ui = mountScreen(bundle, { supabase: world.supabase("studentA"), url: "/probe", routes: { "/probe": "BankProbe" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("SSC: 140"), { label: "SSC: 140" });
  assert(ui.text().includes("Banking & Insurance: 20"), ui.text());
  assert(ui.text().includes("Role student"), ui.text());
  eq(ui.location(), "/probe");
  eq(ui.getAllByRole("listitem").length, 2);
});

await step("a click navigates; an unregistered route renders its marker with the path", async () => {
  const ui = mountScreen(bundle, { supabase: world.supabase("studentA"), url: "/probe", routes: { "/probe": "BankProbe" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.queryByRole("button", { name: "See a result" }), { label: "the button" });
  ui.click("See a result");
  await ui.waitFor(() => ui.route(), { label: "the marker" });
  eq(ui.route(), { pattern: "/custom-tests/result/:attemptId", path: "/custom-tests/result/00000000-0000-4000-8000-000000000001" });
  eq(ui.location(), "/custom-tests/result/00000000-0000-4000-8000-000000000001");
});

await step("a guest mount sees role guest; a failed read reaches the screen as an error", async () => {
  const guest = mountScreen(bundle, { supabase: world.supabase("guest"), url: "/probe", routes: { "/probe": "BankProbe" } });
  mounted.push(guest);
  await guest.waitFor(() => guest.text().includes("Role guest"), { label: "guest" });
  guest.unmount();
  const c = world.supabase("studentA");
  c.failNext("custom_test_bank", undefined, 2); // useCtBank retries a network failure once
  const ui = mountScreen(bundle, { supabase: c, url: "/probe", routes: { "/probe": "BankProbe" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.queryByRole("alert"), { label: "the error" });
  assert(/Failed to fetch/.test(ui.text()), ui.text());
  eq(c.calls.length, 2, "one call and its retry");
});

await step("text() reads Tailwind's responsive classes against the width; allText() keeps screen-reader text; stubs stand in", async () => {
  const ui = mountScreen(bundle, { supabase: world.supabase("guest"), url: "/w", routes: { "/w": "Widths" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("stubbed"), { label: "the stub" });
  eq(ui.text(), "Custom stubbed", "at 360 px");
  ui.setViewport(768);
  eq(ui.text(), "Custom Tests stubbed", "at 768 px");
  assert(ui.allText().includes("for screen readers"), ui.allText());
});

// ─── [7] ─────────────────────────────────────────────────────────────────────
console.log("\n[7] The helpers, as screens use them (found in review)");

await step("CSS.escape exists without a shim of the test's own, so a control with a useId id is found by its label", async () => {
  eq(typeof globalThis.CSS?.escape, "function", "CSS.escape on globalThis");
  eq(CSS.escape(":r7:"), "\\:r7\\:");
  eq(CSS.escape("1a"), "\\31 a", "a leading digit is escaped as the spec says");
  const ui = mountScreen(bundle, { supabase: world.supabase("guest"), url: "/l", routes: { "/l": "Labelled" } });
  mounted.push(ui);
  const input = await ui.waitFor(() => ui.getByLabel("Your name"), { label: "the labelled input" });
  eq(input.value, "Asha");
});

await step("from() takes .not() as supabase-js does, and a chain method it does not know is harmless", async () => {
  const c = world.supabase("studentA");
  const row = await c.from("app_settings").select("key, value").not("value", "is", null).eq("key", "custom_tests").maybeSingle();
  eq([row.error, row.data?.key], [null, "custom_tests"]);
  const none = await c.from("app_settings").select("key").not("key", "in", "(custom_tests)").eq("key", "custom_tests");
  eq([none.error, none.data], [null, []], "not in");
  const other = await c.from("app_settings").select("key").not("key", "eq", "custom_tests").eq("key", "custom_tests");
  eq(other.data, [], "not eq");
  // .ilike and .abortSignal are not modelled: ignored, the chain still resolves.
  const loose = await c.from("app_settings").select("key").ilike("key", "custom%").abortSignal(null).eq("key", "custom_tests").maybeSingle();
  eq([loose.error, loose.data?.key], [null, "custom_tests"]);
  eq(typeof c.from("app_settings").select("key").then, "function", "still a thenable");
});

await step("failNext and hold reach a from() read as 'from:<table>', and every read is logged", async () => {
  const c = world.supabase("studentA");
  c.failNext("from:app_settings");
  const failed = await c.from("app_settings").select("key, value").eq("key", "custom_tests").maybeSingle();
  eq([failed.data, failed.error?.message], [null, "TypeError: Failed to fetch"]);
  const ok = await c.from("app_settings").select("key, value").eq("key", "custom_tests").maybeSingle();
  eq(ok.data?.key, "custom_tests", "only once");
  const gate = c.hold("from:app_settings");
  let settled = false;
  const pending = c.from("app_settings").select("key").eq("key", "custom_tests").maybeSingle().then((r) => ((settled = true), r));
  await new Promise((r) => setTimeout(r, 40));
  eq(settled, false, "held");
  gate.release();
  eq((await pending).data.key, "custom_tests");
  eq(c.reads.map((r) => [r.table, !!r.error]), [["app_settings", true], ["app_settings", false], ["app_settings", false]]);
  eq(c.calls.length, 0, "rpc calls are logged apart");
});

await step("auth.signInAs: the same client becomes the next student, says SIGNED_IN, and calls run as them", async () => {
  const c = world.supabase("studentA");
  const events = [];
  c.auth.onAuthStateChange((e, s) => events.push([e, s?.user?.id ?? null]));
  await new Promise((r) => setTimeout(r, 0));
  await c.auth.signInAs("studentB");
  eq(events, [["INITIAL_SESSION", world.ids.users.studentA], ["SIGNED_IN", world.ids.users.studentB]]);
  eq((await c.auth.getUser()).data.user.id, world.ids.users.studentB);
  eq((await c.rpc("custom_test_bank")).data.role, "student");
  await c.auth.signInAs("guest");
  eq((await c.rpc("custom_test_bank")).data.role, "guest");
});

await step("a vaul drawer that closes leaves the DOM: waitFor ends the exit animation jsdom never runs", async () => {
  const ui = mountScreen(bundle, { supabase: world.supabase("guest"), url: "/d", routes: { "/d": "DrawerProbe" } });
  mounted.push(ui);
  ui.click(await ui.waitFor(() => ui.queryByRole("button", { name: "Open drawer" }), { label: "the opener" }));
  await ui.waitFor(() => ui.document.querySelector('[role="dialog"]'), { label: "the drawer open" });
  ui.click(ui.getByRole("button", { name: "Close it" }));
  await ui.waitFor(() => !ui.document.querySelector('[role="dialog"]'), { label: "the drawer gone", timeout: 2500 });
  eq(typeof ui.finishExitAnimations, "function", "also on demand");
});

// ─── [8] ─────────────────────────────────────────────────────────────────────
console.log("\n[8] The hooks under failure and change of account (found in review)");

const NET = { message: "TypeError: Failed to fetch", code: "" };
const gateKey = ["custom-tests", "gate"];
/** Watch the route for `ms`: the gate must never send the screen to the library. */
async function neverLeaves(ui, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (ui.route()?.pattern === "/marketplace") throw new Error(`thrown out to the library: ${ui.location()}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

await step("a failed re-read of the settings row never flips a running screen to 'absent'", async () => {
  const Gate = bundle.entries.Gate;
  Gate.__forgetGate();
  const c = world.supabase("studentA");
  const ui = mountScreen(bundle, { supabase: c, url: "/run", routes: { "/run": "Running" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("Question 3 of 10 · gate on · up to 100"), { label: "on" });
  c.failNext("from:app_settings", NET, 3);
  await ui.queryClient.invalidateQueries({ queryKey: gateKey });
  await neverLeaves(ui, 400);
  assert(ui.text().includes("Question 3 of 10 · gate on"), `still on: ${ui.text()}`);
  assert(c.reads.some((r) => r.error), "the failing read did happen");
});

await step("a first read that fails shows the fallback (not the library), then the screen once a retry answers", async () => {
  bundle.entries.Gate.__forgetGate();
  const c = world.supabase("studentA");
  c.failNext("from:app_settings", NET, 1);
  const ui = mountScreen(bundle, { supabase: c, url: "/run", routes: { "/run": "Running" } });
  mounted.push(ui);
  await ui.waitFor(() => c.reads.length >= 1 && c.reads[0].error, { label: "the failed read" });
  assert(ui.text().includes("Checking the gate"), `the fallback while it tries again: ${ui.text()}`);
  await neverLeaves(ui, 300);
  await ui.waitFor(() => ui.text().includes("gate on"), { label: "on after the retry", timeout: 4000 });
});

await step("an 'on' this phone saw today stands in for a first read that fails", async () => {
  bundle.entries.Gate.__forgetGate();
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const c = world.supabase("studentA");
  c.failNext("from:app_settings", NET, 3);
  const ui = mountScreen(bundle, {
    supabase: c,
    url: "/run",
    routes: { "/run": "Running" },
    storage: { "ct-gate-v1": { day, gate: { state: "on", sharing: true, limits: { max_questions: 60, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 } } } },
  });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("gate on · up to 60"), { label: "the remembered on" });
  await neverLeaves(ui, 200);
});

await step("a missing app_settings table is still 'absent': the screen goes to the library, silently", async () => {
  bundle.entries.Gate.__forgetGate();
  const c = world.supabase("studentA");
  c.failNext("from:app_settings", { code: "PGRST205", message: "Could not find the table 'public.app_settings' in the schema cache" }, 1);
  const ui = mountScreen(bundle, { supabase: c, url: "/run", routes: { "/run": "Running" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.route()?.pattern === "/marketplace", { label: "replaced to the library" });
});

await step("another student signing in on the same phone never sees the first one's list, role or draft", async () => {
  await world.resetCustomTests();
  await world.setSettings({ max_tests_per_day: 200, max_saved: 500 });
  await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, name: "Asha's secret drill", name_auto: false }) });
  const c = world.supabase("studentA");
  const ui = mountScreen(bundle, { supabase: c, url: "/mine", routes: { "/mine": "Mine" }, storage: { "ct-draft-v1": { day: "2099-01-01", draft: {} } } });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("Asha's secret drill"), { label: "A's list" });
  // A real draft for today, then the phone changes hands.
  ui.window.localStorage.setItem("ct-draft-v1", JSON.stringify({ day: "today", draft: { v: 1 } }));
  await c.auth.signInAs("studentB");
  await ui.waitFor(() => ui.text().includes("Tests: none"), { label: "B's own (empty) list" });
  assert(!ui.text().includes("Asha"), `A's list is gone: ${ui.text()}`);
  eq(ui.window.localStorage.getItem("ct-draft-v1"), null, "A's draft left with A");
  await c.auth.signOut();
  await ui.waitFor(() => ui.text().includes("Role guest"), { label: "signed out: guest" });
  assert(!ui.text().includes("Asha"), ui.text());
});

await step("a sitting the runner starts and submits by itself still moves the cached list", async () => {
  await world.resetCustomTests();
  await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3 }) });
  const ui = mountScreen(bundle, { supabase: world.supabase("studentA"), url: "/s", routes: { "/s": "Sitting" } });
  mounted.push(ui);
  await ui.waitFor(() => ui.text().includes("State untaken"), { label: "untaken" });
  ui.click("Start it");
  await ui.waitFor(() => ui.text().includes("State open"), { label: "open after start" });
  ui.click("Submit it");
  await ui.waitFor(() => ui.text().includes("State graded 3"), { label: "graded after submit" });
});

await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
}
// The house toast keeps a timer; exit rather than wait for it.
process.exit(failed ? 1 : 0);
