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

// ─── [9] ─────────────────────────────────────────────────────────────────────
console.log("\n[9] The ask file: settings, testers, tokens, the service role");

const ASK_FILE = "20261210000000_custom_tests_ask.sql";
const ASK_FUNCTIONS = [
  "ct_ask_status()",
  "ct_ask_begin()",
  "ct_ask_note(text[])",
  "ct_ask__finish(date, text[], text, integer, integer, integer)",
  "admin_ct_ask_settings_set(jsonb)",
  "admin_ct_ask_stats()",
  "admin_ct_ask_tester_set(text, boolean)",
];
const ASK_DEFAULT = { mode: "off", per_student: 20, per_day: 500 };
const askPartOf = async (w) => (await w.sql("select value -> 'ask' as ask from public.app_settings where key = 'custom_tests'"))[0].ask;
const presentAskFunctions = async (w) =>
  (await w.sql(`select f from unnest($1::text[]) as f where to_regprocedure('public.' || f) is not null`, [ASK_FUNCTIONS])).map((r) => r.f);
/** The claims inside a JWT-shaped token. */
const claimsIn = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));

await step("a default world has the ask file after had_before: all seven functions, and the ask part exactly as the file leaves it (off)", async () => {
  const { CUSTOM_TESTS_FOLLOW_UPS } = await import("./helpers/customTestsWorld.mjs");
  eq(CUSTOM_TESTS_FOLLOW_UPS, ["20261209000000_custom_tests_had_before.sql", ASK_FILE]);
  eq(await presentAskFunctions(world), ASK_FUNCTIONS);
  eq(await askPartOf(world), ASK_DEFAULT);
  eq(await world.call("studentA", "ct_ask_status"), { ok: true, mode: "off", on_for_me: false, left: 0, stop: null });
});

await step("a firstFileOnly world has none of the ask functions and no ask part; it refuses ask options", async () => {
  const { createWorld: make } = await import("./helpers/customTestsWorld.mjs");
  let refused = "";
  try {
    await make({ firstFileOnly: true, ask: { mode: "on" } });
  } catch (e) {
    refused = e.message;
  }
  assert(/firstFileOnly/.test(refused), `ask with firstFileOnly is refused before anything boots (got: ${refused || "no error"})`);
  const bare = await make({ firstFileOnly: true });
  try {
    eq(await presentAskFunctions(bare), []);
    eq(await askPartOf(bare), null, "no ask key in the settings row");
    eq((await bare.supabase("studentA").rpc("ct_ask_status")).error?.code, "PGRST202", "the app's 'not pasted'");
  } finally {
    await bare.close();
  }
});

await step("setAsk and setAskTester go through the admin functions; testers mode turns the window on for the tester alone", async () => {
  try {
    eq(await world.setAsk({ mode: "testers", per_student: 3 }), { mode: "testers", per_student: 3, per_day: 500 });
    eq(await askPartOf(world), { mode: "testers", per_student: 3, per_day: 500 }, "written to the row");
    eq((await world.call("studentA", "ct_ask_status")).on_for_me, false, "not on the list yet");
    eq(await world.setAskTester("studentA"), [{ email: world.users.studentA.email }]);
    eq(await world.call("studentA", "ct_ask_status"), { ok: true, mode: "testers", on_for_me: true, left: 3, stop: null });
    eq((await world.call("studentB", "ct_ask_status")).on_for_me, false, "studentB is not a tester");
    let refused = "";
    try {
      await world.setAskTester("creator");
    } catch (e) {
      refused = e.message;
    }
    assert(/not_student/.test(refused), `a creator cannot be a tester (got: ${refused || "no error"})`);
    eq(await world.setAskTester("studentA", false), [], "removed");
    eq((await world.call("studentA", "ct_ask_status")).on_for_me, false);
    let bad = "";
    try {
      await world.setAsk({ per_day: 5001 });
    } catch (e) {
      bad = e.message;
    }
    assert(/per_day/.test(bad), `a limit out of range is the setter's own error (got: ${bad || "no error"})`);
  } finally {
    await world.setAsk(ASK_DEFAULT);
  }
  eq(await askPartOf(world), ASK_DEFAULT, "put back");
  eq((await world.sql("select count(*)::int as n from public.ct_ask_testers"))[0].n, 0);
});

await step("createWorld({ ask, askTesters }) sets both before the world is handed back, after settings", async () => {
  const { createWorld: make } = await import("./helpers/customTestsWorld.mjs");
  const w = await make({ settings: { max_tests_per_day: 7 }, ask: { mode: "testers", per_day: 9 }, askTesters: ["studentB"] });
  try {
    const row = (await w.sql("select value from public.app_settings where key = 'custom_tests'"))[0].value;
    eq([row.max_tests_per_day, row.ask], [7, { mode: "testers", per_student: 20, per_day: 9 }]);
    eq(await w.call("studentB", "ct_ask_status"), { ok: true, mode: "testers", on_for_me: true, left: 9, stop: null });
    eq((await w.call("studentA", "ct_ask_status")).on_for_me, false);
  } finally {
    await w.close();
  }
});

await step("tokens: JWT-shaped, a user's carries role authenticated and their sub; a guest's is the anon key; the session sends the same", async () => {
  const t = world.tokenOf("studentA");
  eq(t.split(".").length, 3, "three parts");
  assert(/^[A-Za-z0-9_-]+$/.test(t.split(".")[1]), "base64url claims, as the edge function reads them");
  const c = claimsIn(t);
  eq([c.role, c.sub, c.email, c.aud], ["authenticated", world.ids.users.studentA, world.users.studentA.email, "authenticated"]);
  eq((await world.supabase("studentA").auth.getSession()).data.session.access_token, t, "the session's access token");
  eq(world.tokenOf("studentA"), t, "stable");
  assert(world.tokenOf("studentB") !== t, "one token a user");
  eq(world.tokenOf("guest"), world.anonKey);
  eq([claimsIn(world.anonKey).role, claimsIn(world.serviceKey).role], ["anon", "service_role"]);
  assert(!("sub" in claimsIn(world.anonKey)), "the anon key names nobody");
});

await step("clientForToken: the token's user; the service key -> the service client; the anon key, an unknown or a forged token -> anon", async () => {
  const b = world.clientForToken(world.tokenOf("studentB"));
  eq((await b.auth.getUser()).data.user.id, world.ids.users.studentB);
  eq((await b.rpc("ct_ask_status")).data, { ok: true, mode: "off", on_for_me: false, left: 0, stop: null }, "runs as studentB");
  const t = world.tokenOf("studentB");
  const [head, body] = t.split(".");
  const forged = `${head}.${body}.${Buffer.from("someone else's signature").toString("base64url")}`;
  const claims = { ...claimsIn(t), sub: world.ids.users.studentA };
  const swapped = `${head}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${t.split(".")[2]}`;
  for (const [label, token] of [["the anon key", world.anonKey], ["a forged signature", forged], ["swapped claims", swapped], ["junk", "not-a-token"], ["nothing", null]]) {
    const anon = world.clientForToken(token);
    const r = await anon.rpc("ct_ask_status");
    eq([r.data, r.error?.code, r.status], [null, "42501", 401], `${label}: anon, so auth.uid() is null and ct_ask_status is not granted`);
    eq((await anon.auth.getUser()).data.user, null, `${label}: no user`);
  }
  const s = world.clientForToken(world.serviceKey);
  eq((await s.rpc("ct_ask__finish", { p_day: null, p_keys: [], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null })).data, { ok: true }, "the service key");
});

await step("serviceClient runs as service_role: it may call ct_ask__finish, which a student and a guest are refused (PostgREST's 42501)", async () => {
  await world.sql("delete from public.ct_ask_tally");
  const svc = world.serviceClient();
  const args = { p_day: null, p_keys: ["ok", "slot:primary:good"], p_model: "gemini-test", p_ms: 1200, p_tokens_in: 10, p_tokens_out: 4 };
  const r = await svc.rpc("ct_ask__finish", args);
  eq([r.data, r.error, r.status], [{ ok: true }, null, 200]);
  const tally = Object.fromEntries((await world.sql("select key, n::int as n from public.ct_ask_tally")).map((x) => [x.key, x.n]));
  eq(tally, { ok: 1, "slot:primary:good": 1, "speed:1_to_2_5s": 1, tokens_in: 10, tokens_out: 4 });
  eq(svc.calls.map((c) => [c.name, c.error]), [["ct_ask__finish", null]], "logged");
  const student = await world.supabase("studentA").rpc("ct_ask__finish", args);
  eq([student.data, student.error?.code, student.status], [null, "42501", 403], "a student");
  assert(/permission denied for function ct_ask__finish/.test(student.error.message), student.error.message);
  const guest = await world.supabase("guest").rpc("ct_ask__finish", args);
  eq([guest.error?.code, guest.status], ["42501", 401], "a guest");
  eq((await svc.rpc("ct_ask__finish", { ...args, p_tokens: 3 })).error?.code, "PGRST202", "an argument it does not declare");
  const { p_ms: _drop, ...missing } = args;
  eq((await svc.rpc("ct_ask__finish", missing)).error?.code, "PGRST202", "a required argument missing");
  eq((await world.sql("select sum(n)::int as n from public.ct_ask_tally"))[0].n, 17, "the refused calls wrote nothing");
  await world.sql("delete from public.ct_ask_tally");
  await world.sql("delete from public.ct_ask_state");
});

// ─── [10] ────────────────────────────────────────────────────────────────────
console.log("\n[10] Edge functions: world.functions behind supabase-js's own FunctionsClient");

const { fnJson, fnNetworkFailure } = await import("./helpers/customTestsWorld.mjs");
const later = (ms) => new Promise((r) => setTimeout(r, ms));
/** Resolves fn(), or rejects when it has not settled in `ms` (a deadlock shows as this). */
const within = (ms, p, label) => {
  let timer;
  return Promise.race([p, new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`${label}: still waiting after ${ms} ms`)), ms)))]).finally(() => clearTimeout(timer));
};
const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(e));

await step("an unscripted function answers exactly as before, and every invoke is logged with its caller", async () => {
  world.functions.reset();
  const r = await world.supabase("studentA").functions.invoke("custom-test-ask", { body: { message: "10 questions", skip: undefined } });
  eq(r, { data: null, error: { message: "Edge functions are not part of the test world" } });
  eq(Object.keys(r).sort(), ["data", "error"], "no response key, as before");
  await world.supabase("guest").functions.invoke("exam-group-suggest");
  eq(world.functions.calls, [
    { name: "custom-test-ask", body: { message: "10 questions" }, userKey: "studentA" },
    { name: "exam-group-suggest", body: null, userKey: "guest" },
  ]);
});

await step("a 2xx JSON Response -> { data: parsed, error: null }; the handler gets the wire body, the caller, its token and a real Request", async () => {
  world.functions.reset();
  const seen = [];
  world.functions.handle("echo", async (ctx) => {
    seen.push({ ...ctx, read: await ctx.request.json() });
    return fnJson({ ok: true, got: ctx.body });
  });
  const ac = new AbortController();
  const r = await world.supabase("studentA").functions.invoke("echo", { body: { a: 1, gone: undefined, when: new Date(0) }, signal: ac.signal });
  eq([r.data, r.error], [{ ok: true, got: { a: 1, when: "1970-01-01T00:00:00.000Z" } }, null]);
  eq(r.response.status, 200, "and the response, as supabase-js gives it");
  const [ctx] = seen;
  eq([ctx.name, ctx.userKey, ctx.token], ["echo", "studentA", world.tokenOf("studentA")]);
  eq([ctx.headers.get("Authorization"), ctx.headers.get("apikey"), ctx.headers.get("Content-Type")], [`Bearer ${world.tokenOf("studentA")}`, world.anonKey, "application/json"]);
  eq([ctx.request.method, ctx.request.url, ctx.read], ["POST", `${world.functions.url}/echo`, { a: 1, when: "1970-01-01T00:00:00.000Z" }]);
  assert(ctx.signal === ac.signal, "the caller's own signal reaches the handler");
  eq(world.functions.calls.map((c) => [c.name, c.userKey, c.body]), [["echo", "studentA", { a: 1, when: "1970-01-01T00:00:00.000Z" }]]);
});

await step("another 2xx gives text; a non-2xx gives FunctionsHttpError with the Response unread as .context; x-relay-error gives FunctionsRelayError", async () => {
  world.functions.reset();
  world.functions.handle("text", () => new Response("plain words", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }));
  world.functions.handle("bare", () => new Response("no type"));
  world.functions.handle("refuse", () => fnJson({ ok: false, code: "off" }, 403));
  world.functions.handle("gateway", () => new Response(null, { status: 401 }));
  world.functions.handle("relay", () => new Response("relay", { status: 200, headers: { "x-relay-error": "true" } }));
  const A2 = world.supabase("studentA");
  eq((await A2.functions.invoke("text", { body: {} })).data, "plain words");
  eq((await A2.functions.invoke("bare", { body: {} })).data, "no type");
  const r = await A2.functions.invoke("refuse", { body: { x: 1 } });
  eq([r.data, r.error?.name, r.error?.message], [null, "FunctionsHttpError", "Edge Function returned a non-2xx status code"]);
  assert(r.error.context instanceof Response, "context is the Response");
  eq([r.error.context.status, r.error.context.bodyUsed], [403, false], "status kept, body unread");
  eq(await r.error.context.json(), { ok: false, code: "off" }, "the app reads the body itself");
  assert(r.response === r.error.context, "response is the same Response");
  const g = await A2.functions.invoke("gateway", { body: {} });
  eq([g.error?.name, g.error.context.status], ["FunctionsHttpError", 401]);
  const relay = await A2.functions.invoke("relay", { body: {} });
  eq([relay.data, relay.error?.name], [null, "FunctionsRelayError"]);
});

await step("fnNetworkFailure() and a throw are FunctionsFetchError with .context the error and no status; a wrong answer is loud", async () => {
  world.functions.reset();
  const boom = new Error("socket hang up");
  world.functions.handle("offline", () => fnNetworkFailure());
  world.functions.handle("throws", async () => {
    await later(5);
    throw boom;
  });
  world.functions.handle("wrong", () => ({ ok: true }));
  const A2 = world.supabase("studentA");
  const off = await A2.functions.invoke("offline", { body: {} });
  eq([off.data, off.error?.name, off.error?.message], [null, "FunctionsFetchError", "Failed to send a request to the Edge Function"]);
  assert(off.error.context instanceof TypeError && off.error.context.message === "Failed to fetch", String(off.error.context));
  eq(off.error.context.status, undefined, "no status: the app reads it as 'never answered'");
  const t = await A2.functions.invoke("throws", { body: {} });
  eq([t.error?.name, t.error?.context === boom], ["FunctionsFetchError", true]);
  const logged = [];
  const original = console.error;
  console.error = (m) => logged.push(String(m));
  let w;
  try {
    w = await A2.functions.invoke("wrong", { body: {} });
  } finally {
    console.error = original;
  }
  eq(w.error?.name, "FunctionsFetchError", "a plain object is not a reply");
  assert(/return a Response, fnJson/.test(w.error.context.message) && logged.some((m) => /handler for wrong/.test(m)), `said so: ${logged.join(" | ")}`);
});

await step("an abort before the handler answers resolves at once as supabase-js does (FunctionsFetchError, .context the AbortError); the late answer is dropped", async () => {
  world.functions.reset();
  const log = [];
  world.functions.handle("slow", async ({ signal }) => {
    await later(250);
    log.push(`answered, aborted=${signal?.aborted}`);
    return fnJson({ ok: true, late: true });
  });
  world.functions.handle("slow-throw", async () => {
    await later(120);
    throw new Error("after the abort");
  });
  const A2 = world.supabase("studentA");
  const ac = new AbortController();
  const t0 = Date.now();
  const pending = A2.functions.invoke("slow", { body: {}, signal: ac.signal });
  setTimeout(() => ac.abort(), 30);
  const r = await pending;
  assert(Date.now() - t0 < 200, `resolved at the abort, not at the answer (${Date.now() - t0} ms)`);
  eq([r.data, r.error?.name, r.error?.context?.name], [null, "FunctionsFetchError", "AbortError"]);
  eq(Object.keys(r).sort(), ["data", "error"], "an aborted invoke has no response key (FunctionsClient.js)");
  const ac2 = new AbortController();
  const p2 = A2.functions.invoke("slow-throw", { body: {}, signal: ac2.signal });
  ac2.abort();
  eq((await p2).error?.context?.name, "AbortError");
  // A reason of the caller's own is what fetch rejects with; supabase-js wraps it the same way.
  const ac3 = new AbortController();
  const reason = new Error("gave up");
  const p3 = A2.functions.invoke("slow", { body: {}, signal: ac3.signal });
  ac3.abort(reason);
  const r3 = await p3;
  eq([r3.error?.name, r3.error?.context === reason], ["FunctionsFetchError", true]);
  await later(300);
  eq(log, ["answered, aborted=true", "answered, aborted=true"], "the handler ran on and saw the abort");
  eq(unhandled.length, 0, `nothing unhandled: ${unhandled.map(String).join(" | ")}`);
});

await step("a signal aborted before invoke: the handler is never called, the invoke is still logged", async () => {
  world.functions.reset();
  let ran = false;
  world.functions.handle("never", () => {
    ran = true;
    return fnJson({});
  });
  const ac = new AbortController();
  ac.abort();
  const r = await world.supabase("studentA").functions.invoke("never", { body: { n: 1 }, signal: ac.signal });
  eq([r.error?.name, r.error?.context?.name, ran], ["FunctionsFetchError", "AbortError", false]);
  eq(world.functions.calls.map((c) => c.name), ["never"]);
});

await step("invoke never takes the database queue: a handler calls rpc as the caller (world.rpc and clientForToken) while the client waits", async () => {
  world.functions.reset();
  world.functions.handle("in-process", async ({ userKey, token }) => {
    const direct = await world.rpc(userKey, "ct_ask_status");
    const viaToken = await world.clientForToken(token).rpc("ct_ask_status");
    const finished = await world.serviceClient().rpc("ct_ask__finish", { p_day: null, p_keys: ["ok"], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null });
    return fnJson({ direct: direct.data, viaToken: viaToken.data, finished: finished.data });
  });
  const A2 = world.supabase("studentA");
  // An rpc of the client's own in flight at the same moment, too.
  const [r, own] = await within(8000, Promise.all([A2.functions.invoke("in-process", { body: {} }), A2.rpc("custom_test_bank")]), "invoke + rpc");
  const status = { ok: true, mode: "off", on_for_me: false, left: 0, stop: null };
  eq([r.error, r.data], [null, { direct: status, viaToken: status, finished: { ok: true } }]);
  eq(own.data.role, "student");
  const g = await within(8000, world.supabase("guest").functions.invoke("in-process", { body: {} }), "guest");
  eq(g.data.viaToken, null, "the guest's token is anon: ct_ask_status refused");
  await world.sql("delete from public.ct_ask_tally");
  await world.sql("delete from public.ct_ask_state");
});

await step("the caller follows the client: a guest sends the anon key, signOut turns a student into a guest, signInAs into the next student; invoke headers win", async () => {
  world.functions.reset();
  const seen = [];
  world.functions.handle("who", ({ userKey, token }) => {
    seen.push([userKey, token]);
    return fnJson({});
  });
  await world.supabase("guest").functions.invoke("who", { body: {} });
  const c = world.supabase("studentA");
  await c.functions.invoke("who", { body: {} });
  await c.auth.signInAs("studentB");
  await c.functions.invoke("who", { body: {} });
  await c.auth.signOut();
  await c.functions.invoke("who", { body: {} });
  await world.supabase("studentA").functions.invoke("who", { body: {}, headers: { Authorization: "Bearer handmade" } });
  eq(seen, [
    ["guest", world.anonKey],
    ["studentA", world.tokenOf("studentA")],
    ["studentB", world.tokenOf("studentB")],
    ["guest", world.anonKey],
    ["studentA", "handmade"],
  ]);
});

await step("handle() returns an unhandle; reset() forgets every handler and empties calls (the same array)", async () => {
  world.functions.reset();
  const calls = world.functions.calls;
  const off = world.functions.handle("tmp", () => fnJson({ n: 1 }));
  eq((await A.functions.invoke("tmp", { body: {} })).data, { n: 1 });
  off();
  eq((await A.functions.invoke("tmp", { body: {} })).error?.message, "Edge functions are not part of the test world");
  world.functions.handle("tmp", () => fnJson({ n: 2 }));
  world.functions.reset();
  eq((await A.functions.invoke("tmp", { body: {} })).error?.message, "Edge functions are not part of the test world");
  assert(world.functions.calls === calls, "the same array");
  eq(calls.length, 1, "only the call after reset");
});

// ─── [11] (review) ───────────────────────────────────────────────────────────
console.log("\n[11] (review) A hostile second pass: identities under load, the wire, aborts after the answer");

/** Who the database thinks is calling: current_user, auth.uid(), auth.role(). */
await world.sql(`
  create or replace function public.zz_world_whoami() returns jsonb language sql stable as $$
    select jsonb_build_object('user', current_user, 'uid', auth.uid(), 'role', auth.role(),
                              'claims', nullif(current_setting('request.jwt.claims', true), ''))
  $$
`);
await world.sql("grant execute on function public.zz_world_whoami() to anon, authenticated, service_role");
const whoIs = (who) => (who.user === "service_role" ? "service" : who.user === "anon" && who.uid === null ? "anon" : `${who.user}:${who.uid}`);
const asUser = (key) => `authenticated:${world.ids.users[key]}`;

await step("(review) no role or claim leaks: a function's service-role and token calls interleave with three pages' own calls on the one queue", async () => {
  world.functions.reset();
  world.functions.handle("whoami", async ({ token }) => {
    const seen = [];
    for (let i = 0; i < 6; i++) {
      const [svc, mine] = await Promise.all([world.serviceClient().rpc("zz_world_whoami"), world.clientForToken(token).rpc("zz_world_whoami")]);
      seen.push(whoIs(svc.data), whoIs(mine.data));
      await later(1);
    }
    return fnJson(seen);
  });
  const B = world.supabase("studentB");
  const G = world.supabase("guest");
  const Adm = world.supabase("admin");
  const page = [];
  for (let i = 0; i < 12; i++) page.push(A.rpc("zz_world_whoami"), G.rpc("zz_world_whoami"), Adm.rpc("zz_world_whoami"));
  const [fromB, fromGuest, ...mine] = await within(20000, Promise.all([B.functions.invoke("whoami", { body: {} }), G.functions.invoke("whoami", { body: {} }), ...page]), "interleaved");
  eq(fromB.data, Array.from({ length: 6 }, () => ["service", asUser("studentB")]).flat(), "the function for studentB");
  eq(fromGuest.data, Array.from({ length: 6 }, () => ["service", "anon"]).flat(), "the function for a guest");
  eq(mine.map((r) => whoIs(r.data)), Array.from({ length: 12 }, () => [asUser("studentA"), "anon", asUser("admin")]).flat(), "the pages");
  const svc = (await world.serviceClient().rpc("zz_world_whoami")).data;
  eq([svc.uid, svc.role, JSON.parse(svc.claims).role], [null, "service_role", "service_role"], "the service role names nobody");
  eq(await world.sql("select current_user::text as u, coalesce(current_setting('request.jwt.claims', true), '') as c"), [{ u: (await world.sql("select session_user::text as s"))[0].s, c: "" }], "nothing left behind");
});

await step("(review) only the service key is the service role: forged service claims, a user token re-signed as service_role and every page client run as anon or their user", async () => {
  const [head, , sig] = world.tokenOf("studentA").split(".");
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const otherSig = Buffer.from("someone else's signature").toString("base64url");
  const forgedService = `${head}.${part(claimsIn(world.serviceKey))}.${otherSig}`;
  assert(sig !== otherSig && forgedService !== world.serviceKey, "really another token");
  const promoted = `${head}.${part({ ...claimsIn(world.tokenOf("studentA")), role: "service_role" })}.${sig}`;
  for (const [label, token] of [["service claims, another signature", forgedService], ["a user token claiming service_role", promoted], ["the service key with a space", ` ${world.serviceKey}`]]) {
    eq(whoIs((await world.clientForToken(token).rpc("zz_world_whoami")).data), "anon", label);
  }
  for (const key of ["studentA", "studentB", "creator", "admin", "guest"]) {
    const who = whoIs((await world.supabase(key).rpc("zz_world_whoami")).data);
    eq(who, key === "guest" ? "anon" : asUser(key), key);
    eq(whoIs((await world.clientForToken(world.tokenOf(key)).rpc("zz_world_whoami")).data), who, `${key} by token`);
  }
  const refused = await world.clientForToken(promoted).rpc("ct_ask__finish", { p_day: null, p_keys: ["ok"], p_model: null, p_ms: null, p_tokens_in: null, p_tokens_out: null });
  eq([refused.error?.code, refused.status], ["42501", 401], "a forged token cannot finish");
});

await step("(review) the wire: a caller's own Content-Type makes supabase-js send no body — the handler and functions.calls both see null", async () => {
  world.functions.reset();
  world.functions.handle("wire", async (ctx) => fnJson({ body: ctx.body, text: await ctx.request.text() }));
  const r = await A.functions.invoke("wire", { body: { a: 1 }, headers: { "Content-Type": "application/json" } });
  eq(r.data, { body: null, text: "" }, "FunctionsClient 2.75.0 drops it");
  const lower = await A.functions.invoke("wire", { body: { a: 1 }, headers: { "content-type": "application/json" } });
  eq(lower.data.body, { a: 1 }, "a lower-case header is not 'Content-Type' to supabase-js: the body goes");
  await A.functions.invoke("unscripted-wire", { body: { a: 1 }, headers: { "Content-Type": "application/json" } });
  eq(world.functions.calls.map((c) => c.body), [null, { a: 1 }, null], "calls agree with the wire, handled or not");
});

await step("(review) other 2xx types as supabase-js reads them: octet-stream -> Blob, event-stream -> the Response itself", async () => {
  world.functions.reset();
  world.functions.handle("bin", () => new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/octet-stream" } }));
  world.functions.handle("sse", () => new Response("data: hi\n\n", { headers: { "Content-Type": "text/event-stream" } }));
  const bin = await A.functions.invoke("bin", { body: {} });
  assert(bin.data instanceof Blob, "a Blob");
  eq([...new Uint8Array(await bin.data.arrayBuffer())], [1, 2, 3]);
  const sse = await A.functions.invoke("sse", { body: {}, signal: new AbortController().signal });
  assert(sse.data instanceof Response && sse.data === sse.response, "the Response");
  eq(await sse.data.text(), "data: hi\n\n");
});

await step("(review) an abort AFTER the answer: an unread error body then rejects with the reason; a body already read, or data already parsed, stays", async () => {
  world.functions.reset();
  world.functions.handle("refuse", () => fnJson({ ok: false, code: "off" }, 403));
  world.functions.handle("fine", () => fnJson({ ok: true }));
  const readError = async (r) => {
    try {
      await r.error.context.json();
      return "read";
    } catch (e) {
      return e;
    }
  };
  const ac = new AbortController();
  const r = await A.functions.invoke("refuse", { body: {}, signal: ac.signal });
  eq([r.error?.name, r.error.context.status, r.error.context.bodyUsed], ["FunctionsHttpError", 403, false], "answered, body unread");
  ac.abort();
  eq((await readError(r))?.name, "AbortError", "the abort errors the unread body, as a real fetch's");
  const ac2 = new AbortController();
  const r2 = await A.functions.invoke("refuse", { body: {}, signal: ac2.signal });
  const reason = new Error("phone gave up");
  ac2.abort(reason);
  eq((await readError(r2)) === reason, true, "the caller's own reason");
  const ac3 = new AbortController();
  const r3 = await A.functions.invoke("refuse", { body: {}, signal: ac3.signal });
  eq(await r3.error.context.json(), { ok: false, code: "off" }, "read before the abort");
  ac3.abort();
  const again = await readError(r3);
  assert(again instanceof TypeError && r3.error.context.bodyUsed, `readable exactly once (got ${again})`);
  const ac4 = new AbortController();
  const r4 = await A.functions.invoke("fine", { body: {}, signal: ac4.signal });
  ac4.abort();
  eq([r4.data, r4.error], [{ ok: true }, null], "parsed data is kept");
  const r5 = await A.functions.invoke("refuse", { body: {} });
  eq(await r5.error.context.json(), { ok: false, code: "off" }, "no signal: nothing tied");
  await later(20);
  eq(unhandled.length, 0, `nothing unhandled: ${unhandled.map(String).join(" | ")}`);
});

await step("(review) an abort with a reason that is not an Error: fetch rejects with it and supabase-js wraps it (no AbortError special case)", async () => {
  world.functions.reset();
  world.functions.handle("slow2", async () => {
    await later(200);
    return fnJson({ late: true });
  });
  const ac = new AbortController();
  const p = A.functions.invoke("slow2", { body: {}, signal: ac.signal });
  ac.abort("stop");
  const r = await p;
  eq([r.data, r.error?.name, r.error?.context], [null, "FunctionsFetchError", "stop"]);
  assert("response" in r && r.response === undefined, "the catch-all branch of FunctionsClient.js");
  await later(250);
});

await step("(review) the ask part survives the first file's setter, and setAsk keeps the first file's settings", async () => {
  const before = (await world.sql("select value from public.app_settings where key = 'custom_tests'"))[0].value;
  const day = before.max_tests_per_day;
  const other = day === 7 ? 8 : 7;
  try {
    await world.setAsk({ mode: "testers", per_student: 4 });
    await world.setSettings({ max_tests_per_day: other });
    eq(await askPartOf(world), { mode: "testers", per_student: 4, per_day: 500 }, "setSettings left the ask part alone");
    await world.setAsk({ per_day: 30 });
    const row = (await world.sql("select value from public.app_settings where key = 'custom_tests'"))[0].value;
    eq([row.max_tests_per_day, row.ask], [other, { mode: "testers", per_student: 4, per_day: 30 }], "setAsk left the rest alone");
  } finally {
    await world.setSettings({ max_tests_per_day: day });
    await world.setAsk(ASK_DEFAULT);
  }
  eq((await world.sql("select value from public.app_settings where key = 'custom_tests'"))[0].value, before, "put back");
});

await world.sql("drop function public.zz_world_whoami()");
world.functions.reset();

await world.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`  - ${f.name}: ${f.error}`);
}
// The house toast keeps a timer; exit rather than wait for it.
process.exit(failed ? 1 : 0);
