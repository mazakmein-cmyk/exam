/**
 * custom-tests-admin.test.mjs — the admin console's "Custom tests" card and
 * the feature's documents, against the REAL SQL.
 *
 *   [1]  as the admin: the card shows the seeded settings (both switches on,
 *        100 / 300 / 20 / 100) and the usage line from admin_custom_test_stats;
 *        Save is off until something changes
 *   [2]  a limit changed and saved: the row holds it, a student's
 *        custom_test_bank reports it, Save is off again
 *   [3]  the feature switched off: the row says so, a student's
 *        custom_test_bank answers enabled false, the card reads "Paused"
 *   [4]  a value out of range: the function's own sentence on the card, the
 *        typing kept, nothing written
 *   [5]  not an admin: the usage line and the save both say Access Denied,
 *        nothing written
 *   [6]  the settings row deleted, or the functions missing: only the
 *        apply-the-migration sentence, no controls
 *   [7]  the usage could not be read: the controls stay, the line says so
 *   [8]  static: docs/custom-tests.md names the .env project and the file,
 *        not the config.toml one; docs/open-issues.md lists the migration;
 *        the card mounts in the console's Settings tab
 *   [9]  (review) another admin's change survives a save and shows; the usage
 *        line at zero and in the thousands (en-IN); the card's ranges and the
 *        guide's table are the SQL's; the guide's outside checks run against
 *        the database; every file, function and heading the guide names is real
 *   [10] (review) every range bound of every limit through the card; the
 *        feature switched off reaches every custom-test page (hub, builder,
 *        test page, runner, result, share landing) with the paused words, and
 *        nothing saved is lost
 *
 * [6] was corrected in review: a settings row deleted by hand while the
 * functions are in now gets "the row is missing" and a Save that restores it,
 * not the advice to paste the migration again.
 *
 * Harness: helpers/customTestsWorld.mjs (the real migrations in PGlite, a
 * seeded bank, a supabase-js shaped client per user) and
 * helpers/customTestsScreen.mjs (the real sources bundled with esbuild,
 * mounted in jsdom). Prints SKIP and exits 0 without PGlite, jsdom or esbuild.
 * Run: node src/__tests__/custom-tests-admin.test.mjs
 */

import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { bundleScreens, mountScreen } from "./helpers/customTestsScreen.mjs";
import { createWorld } from "./helpers/customTestsWorld.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// Files are CRLF on disk in places: compare text with the line endings normalised.
const read = (path) => readFileSync(resolve(ROOT, path), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
let failed = 0;
let ui = null;
async function step(name, fn) {
  let timer;
  try {
    await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("step still running after 30 s")), 30000); })]);
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  } finally {
    clearTimeout(timer);
    ui?.unmount();
    ui = null;
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "mismatch"}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

// ─── Static: the documents (no database needed) ─────────────────────────────

console.log("\n[8] the documents and the mount");

await step("docs/custom-tests.md names the .env project and the migration, never config.toml's project", async () => {
  const doc = read("docs/custom-tests.md");
  const env = read(".env");
  const envProject = /VITE_SUPABASE_PROJECT_ID\s*=\s*"?([a-z0-9]+)"?/.exec(env)?.[1];
  assert(envProject, "the .env project id");
  eq(envProject, "dwqlxyvrlrwzjwmjiost", "the .env project is the one the brief names");
  assert(doc.includes(envProject), "the doc names the .env project");
  assert(doc.includes("supabase/migrations/20261204000000_custom_tests.sql"), "the doc names the migration file");
  const tomlProject = /project_id\s*=\s*"([^"]+)"/.exec(read("supabase/config.toml"))?.[1];
  assert(tomlProject && !doc.includes(tomlProject), "the doc never names config.toml's project");
  for (const pre of [
    "20260828000000_exam_analytics_summary.sql",
    "20260843000000_marks_scored_in_db.sql",
    "20260918000000_app_settings_paper_year_max.sql",
    "20261129000000_question_topics.sql",
    "20261202000000_exam_groups.sql",
  ]) {
    assert(doc.includes(pre), `the doc names the prerequisite ${pre}`);
  }
  // The prerequisites the doc lists are the ones the migration's opening block demands.
  const sql = read("supabase/migrations/20261204000000_custom_tests.sql");
  for (const m of sql.matchAll(/apply (\d{14}_[a-z0-9_]+\.sql) first/g)) assert(doc.includes(m[1]), `the doc lists ${m[1]}, which the SQL requires`);
  assert(doc.includes("/rest/v1/rpc/custom_test_bank") && doc.includes("PGRST202"), "the outside check and what 404 means");
  assert(doc.includes("/rest/v1/app_settings?key=eq.custom_tests"), "the settings-row check");
  // The NOTICE the doc quotes is the one the self-check raises.
  const notice = /custom tests: (\d+) functions, 3 tables, settings row in place/.exec(doc);
  assert(notice, "the doc quotes the self-check's NOTICE");
  // It counts v_internal || v_authed || v_public, as the check block declares them.
  const check = sql.slice(sql.indexOf("DO $check$"));
  const arrays = ["v_internal", "v_authed", "v_public"].map((name) => {
    const m = new RegExp(`${name} TEXT\\[\\] := ARRAY\\[([^\\]]*)\\]`).exec(check);
    assert(m, `the self-check declares ${name}`);
    return m[1].match(/'[a-z_]+'/g) ?? [];
  });
  eq(Number(notice[1]), arrays.flat().length, "the function count in the quoted NOTICE");
});

await step("docs/open-issues.md lists the migration in its pending table", async () => {
  const text = read("docs/open-issues.md");
  const start = text.indexOf("## Migrations pending");
  const end = text.indexOf("\n## ", start + 5);
  const table = text.slice(start, end);
  assert(/^\| `20261204000000_custom_tests\.sql` \| .+ \|$/m.test(table), "a row in the pending table, in its format");
});

await step("the console mounts the card in the Settings tab", async () => {
  const page = read("src/pages/AdminDashboard.tsx");
  assert(page.includes('import CustomTestsSettings from "@/components/admin/CustomTestsSettings";'), "the import");
  const settings = page.slice(page.indexOf('<TabsContent value="settings"'));
  const tabEnd = settings.indexOf("</TabsContent>");
  assert(settings.indexOf("<CustomTestsSettings />") > 0 && settings.indexOf("<CustomTestsSettings />") < tabEnd, "inside the Settings tab");
  eq(page.split("<CustomTestsSettings").length - 1, 1, "mounted once");
});

await step("the card and admin.ts never call a custom_test function themselves", async () => {
  for (const f of ["src/components/admin/CustomTestsSettings.tsx", "src/lib/customTests/admin.ts"]) {
    assert(!/\.rpc\s*\(/.test(read(f)) && !/supabase\b/.test(read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), `${f} goes through api.ts`);
  }
});

// ─── The card, against the real SQL ─────────────────────────────────────────

let bundle;
try {
  bundle = await bundleScreens({
    name: "admin",
    entries: {
      // The console mounts sonner's toaster itself; the card's toasts need one here too.
      Card: {
        code: `import CustomTestsSettings from "@/components/admin/CustomTestsSettings";
import { Toaster } from "@/components/ui/sonner";
import { useCustomTestsGate } from "@/hooks/use-custom-tests";
// The gate every custom-test screen reads, shown beside the card: a save must refresh it.
function GateProbe() { return <p data-gate>{"gate:" + useCustomTestsGate().state}</p>; }
export default function AdminCard() { return (<><CustomTestsSettings /><GateProbe /><Toaster /></>); }`,
      },
      Admin: "src/lib/customTests/admin.ts#*",
      // Every custom-test page, for the switch's reach (review).
      Hub: "src/pages/CustomTests.tsx",
      Builder: "src/pages/CustomTestBuilder.tsx",
      TestPage: "src/pages/CustomTestPage.tsx",
      Runner: "src/pages/CustomTestRunner.tsx",
      Result: "src/pages/CustomTestResult.tsx",
      Share: "src/pages/CustomTestShare.tsx",
    },
  });
} catch (e) {
  console.log(`\n  ❌ the admin card did not bundle: ${e?.message ?? e}`);
  process.exit(1);
}
const world = bundle && (await createWorld());
if (!bundle || !world) {
  console.log(`\n  ⏭  SKIP (the card) — needs esbuild, jsdom and PGlite (npm i --no-save @electric-sql/pglite)\n\n  ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

// customTestsScreen.mjs names a control by its <label for> through CSS.escape,
// which jsdom does not provide. The card's ids come from React's useId
// (":r1:-…"), which are fine inside the quoted selector as they are.
globalThis.CSS ??= { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };
if (!globalThis.window.CSS) globalThis.window.CSS = globalThis.CSS;

const SEEDED = { enabled: true, sharing: true, max_questions: 100, max_minutes: 300, max_tests_per_day: 20, max_saved: 100 };
// jsonb keeps its keys in its own order: compare settings key by key.
const byKey = (o) => (o ? Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y))) : o);
const settingsRow = async () => (await world.sql("select value from public.app_settings where key = 'custom_tests'"))[0]?.value ?? null;
const restore = async () => {
  await world.sql(
    "insert into public.app_settings (key, value) values ('custom_tests', $1::jsonb) on conflict (key) do update set value = excluded.value",
    [JSON.stringify(SEEDED)],
  );
};

function mountCard(user, client) {
  ui = mountScreen(bundle, { supabase: client ?? world.supabase(user), url: "/admin", routes: { "/admin": "Card" }, width: 360 });
  return ui;
}
const field = (label) => ui.getByLabel(label);
const switchNamed = (name) => ui.getByRole("switch", { name });
const saveButton = () => ui.getByRole("button", { name: /^Save$|^Saving/ });
const ready = () => ui.waitFor(() => ui.queryByRole("button", { name: /^Save$/ }), { label: "the card's form", timeout: 8000 });

console.log("\n[1–3] the admin changes the settings");

// One test, one sitting, one student: the usage line has something to count.
await world.resetCustomTests();
await restore();
await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 5, start: true }) });

await step("the card shows the seeded settings and the usage; Save is off until something changes", async () => {
  mountCard("admin");
  await ready();
  // The switch says what it does; the card's title already says "Custom tests" (no echo, no On pill beside it).
  eq(switchNamed("Students can build tests").getAttribute("aria-checked"), "true", "Custom tests is on");
  assert(![...ui.document.querySelectorAll("span")].some((el) => el.textContent.trim() === "On"), "no On pill repeating the switch");
  eq(switchNamed("Sharing links").getAttribute("aria-checked"), "true", "Sharing links is on");
  eq(field("Questions per test").value, "100", "questions per test");
  eq(field("Minutes per test").value, "300", "minutes per test");
  eq(field("New tests per student per day").value, "20", "new tests per day");
  eq(field("Saved tests per student").value, "100", "saved tests");
  const text = ui.text();
  // Said as what Off does: beside a switch that is on, a bare "Students see
  // 'paused'" read as if they did now (corrected in review).
  assert(text.includes("Off: students see 'Custom tests are paused'. Saved tests and results are kept."), "what off does");
  assert(text.includes("5–300") && text.includes("5–600") && text.includes("1–200") && text.includes("5–500"), "the four ranges");
  await ui.waitFor(() => ui.text().includes("1 test · 1 sitting · 1 student · 0 shared — last 7 days: 1 test, 1 sitting, 1 student"), { label: "the usage line" });
  assert(saveButton().disabled, "Save is off with nothing changed");
  ui.type(field("Saved tests per student"), "101");
  await ui.waitFor(() => !saveButton().disabled, { label: "Save turns on after a change" });
  ui.type(field("Saved tests per student"), "100");
  await ui.waitFor(() => saveButton().disabled, { label: "and off again when the change is undone" });
});

await step("a limit saved: the row holds it and a student's bank reports it", async () => {
  const client = world.supabase("admin");
  mountCard("admin", client);
  await ready();
  ui.type(field("Questions per test"), "150");
  await ui.waitFor(() => !saveButton().disabled, { label: "Save on" });
  ui.click(saveButton());
  await ui.waitFor(() => ui.text().includes("Custom test settings saved"), { label: "the saved toast" });
  await ui.waitFor(() => saveButton().disabled, { label: "Save off again: the saved value is the new baseline" });
  eq(field("Questions per test").value, "150", "the field keeps the saved value");
  const row = await settingsRow();
  eq(row.max_questions, 150, "the row holds the new limit");
  eq(row.max_minutes, 300, "the untouched limits stay");
  const bank = await world.call("studentA", "custom_test_bank", {});
  eq(bank.limits.max_questions, 150, "a student's bank reports the new limit");
  // Only what changed was sent: the setter merges, so another admin's change
  // to a different field is not overwritten.
  const saves = client.calls.filter((c) => c.name === "admin_custom_test_settings_set");
  eq(saves.map((c) => c.args.p_settings), [{ max_questions: 150 }], "the one save sent only the changed limit");
});

await step("switched off: the row says so, a student's bank answers enabled false, the card reads Paused", async () => {
  mountCard("admin");
  await ready();
  await ui.waitFor(() => ui.text().includes("gate:on"), { label: "the gate reads on before the save" });
  ui.click(switchNamed("Students can build tests"));
  await ui.waitFor(() => switchNamed("Students can build tests").getAttribute("aria-checked") === "false", { label: "the switch flips" });
  ui.click(saveButton());
  await ui.waitFor(() => ui.text().includes("Custom tests are paused"), { label: "the paused toast" });
  await ui.waitFor(() => ui.getByText(/^Paused$/), { label: "the header's Paused" });
  await ui.waitFor(() => ui.text().includes("gate:off"), { label: "the gate query is refreshed by the save" });
  const row = await settingsRow();
  eq(row.enabled, false, "the row is off");
  eq(row.max_questions, 150, "the earlier save is kept");
  const bank = await world.call("studentA", "custom_test_bank", {});
  eq(bank.enabled, false, "a student's bank answers enabled false");
  eq(bank.groups, [], "and offers no groups");
  const refused = await world.call("studentA", "custom_test_list", {});
  eq(refused.reason, "not_enabled", "a student's list is refused not_enabled");
});

await restore();

console.log("\n[4–5] refusals");

await step("a value out of range: the function's own sentence, the typing kept, nothing written", async () => {
  mountCard("admin");
  await ready();
  ui.type(field("Minutes per test"), "999");
  ui.click(saveButton());
  await ui.waitFor(() => ui.text().includes("max_minutes must be a whole number from 5 to 600."), { label: "the database's sentence" });
  eq(field("Minutes per test").value, "999", "the admin's typing is kept");
  assert(!saveButton().disabled, "Save stays on to try again");
  eq((await settingsRow()).max_minutes, 300, "nothing was written");
  // The next edit clears the sentence.
  ui.type(field("Minutes per test"), "240");
  await ui.waitFor(() => !ui.text().includes("max_minutes must be"), { label: "the sentence goes on the next edit" });
});

await step("not an admin: the usage line and the save both say Access Denied; nothing written", async () => {
  mountCard("creator");
  await ready();
  await ui.waitFor(() => ui.text().includes("Access Denied: Admin privileges required."), { label: "the usage line says why" });
  ui.type(field("New tests per student per day"), "5");
  ui.click(saveButton());
  await ui.waitFor(() => ui.getAllByText(/Access Denied: Admin privileges required\./).length >= 2, { label: "the save is refused and says so" });
  eq((await settingsRow()).max_tests_per_day, 20, "nothing was written");
  eq(field("New tests per student per day").value, "5", "the typing is kept");
});

console.log("\n[6–7] not installed, and a failed read");

// Corrected in review: this step used to expect "Custom tests need
// 20261204000000_custom_tests.sql" with no controls. But the functions answer
// here — only the row was deleted by hand — and the setter writes the row, so
// sending the admin to paste the whole migration again was the wrong advice
// (the very trap admin.ts's header names). The card now says what is missing
// and one Save puts it back.
await step("the settings row deleted by hand, the functions in: the card says so, and one Save puts the row back", async () => {
  await world.sql("delete from public.app_settings where key = 'custom_tests'");
  try {
    const client = world.supabase("admin");
    mountCard("admin", client);
    await ui.waitFor(() => ui.text().includes("row is missing from app_settings, so students see no Custom tab"), { label: "the missing-row line", timeout: 8000 });
    assert(!ui.text().includes("Custom tests need 20261204000000_custom_tests.sql"), "no advice to paste the migration again");
    assert(!ui.queryByText(/^(On|Off)$/), "no On or Off claimed for a feature students cannot see");
    await ui.waitFor(() => ui.text().includes("gate:absent"), { label: "students see nothing yet" });
    eq(field("Questions per test").value, "100", "the defaults are offered");
    assert(!saveButton().disabled, "Save is ready to put the row back");
    ui.click(saveButton());
    await ui.waitFor(() => ui.text().includes("Custom test settings saved"), { label: "saved" });
    eq(byKey(await settingsRow()), byKey(SEEDED), "the row is back, whole");
    await ui.waitFor(() => ui.text().includes("gate:on"), { label: "the custom-test screens open again" });
    await ui.waitFor(() => saveButton().disabled && !ui.text().includes("row is missing"), { label: "the card is back to normal" });
    const saves = client.calls.filter((c) => c.name === "admin_custom_test_settings_set");
    eq(saves.length, 1, "one save");
  } finally {
    await restore();
  }
});

await step("the functions missing (PGRST202): the same sentence", async () => {
  const client = world.supabase("admin");
  client.failNext("admin_custom_test_stats", {
    code: "PGRST202",
    message: "Could not find the function public.admin_custom_test_stats without parameters in the schema cache",
    details: "",
    hint: "",
  });
  mountCard("admin", client);
  await ui.waitFor(() => ui.text().includes("Custom tests need 20261204000000_custom_tests.sql"), { label: "the house sentence", timeout: 8000 });
  assert(ui.document.querySelectorAll("input").length === 0, "no inputs");
});

await step("the usage could not be read: the controls stay and the line says so", async () => {
  const client = world.supabase("admin");
  client.failNext("admin_custom_test_stats");
  mountCard("admin", client);
  await ready();
  await ui.waitFor(() => ui.text().includes("Usage could not be loaded."), { label: "the usage line" });
  eq(field("Questions per test").value, "100", "the settings still show");
});

console.log("\n[9] review: another admin, the usage line, the ranges, the guide's checks");

await step("another admin changed the row while this card was open: Save keeps their change and shows it", async () => {
  mountCard("admin");
  await ready();
  // The other admin, in another tab, raises the saved-tests limit.
  await world.setSettings({ max_saved: 250 });
  ui.type(field("Questions per test"), "120");
  ui.click(saveButton());
  await ui.waitFor(() => ui.text().includes("Custom test settings saved"), { label: "saved" });
  const row = await settingsRow();
  eq([row.max_questions, row.max_saved], [120, 250], "both changes are in the row");
  await ui.waitFor(() => field("Saved tests per student").value === "250", { label: "the card shows the other admin's change" });
  assert(saveButton().disabled, "and holds nothing unsaved");
  await restore();
});

await step("the usage line: zeros, one, and thousands in Indian grouping", async () => {
  const { formatCustomTestsUsage } = bundle.entries.Admin;
  eq(
    formatCustomTestsUsage({ ok: true, tests: 0, attempts: 0, submitted: 0, students: 0, shared: 0, last7: { tests: 0, attempts: 0, students: 0 } }),
    "0 tests · 0 sittings · 0 students · 0 shared — last 7 days: 0 tests, 0 sittings, 0 students",
    "zeros",
  );
  eq(
    formatCustomTestsUsage({ ok: true, tests: 123456, attempts: 1203, submitted: 1100, students: 1, shared: 10000, last7: { tests: 1, attempts: 99999, students: 1000 } }),
    "1,23,456 tests · 1,203 sittings · 1 student · 10,000 shared — last 7 days: 1 test, 99,999 sittings, 1,000 students",
    "thousands, en-IN",
  );
});

await step("the card's ranges and defaults are the database's, and the guide's table says the same", async () => {
  const { CT_LIMIT_RANGES } = bundle.entries.Admin;
  const sql = read("supabase/migrations/20261204000000_custom_tests.sql");
  const setter = sql.slice(sql.indexOf("FUNCTION public.admin_custom_test_settings_set"));
  const doc = read("docs/custom-tests.md");
  const LABEL = { max_questions: "Questions per test", max_minutes: "Minutes per test", max_tests_per_day: "New tests per student per day", max_saved: "Saved tests per student" };
  for (const [key, { min, max }] of Object.entries(CT_LIMIT_RANGES)) {
    assert(new RegExp(`\\('${key}', ${min}, ${max}\\)`).test(setter), `the setter accepts ${key} ${min}–${max}`);
    const reader = new RegExp(`custom_test__int_in\\(cfg\\.v -> '${key}', ${min}, ${max}, (\\d+)\\)`).exec(sql);
    assert(reader, `custom_test__settings reads ${key} within ${min}–${max}`);
    const row = new RegExp(`\\| ${LABEL[key]} \\| (\\d+) \\| (\\d+)–(\\d+) \\|`).exec(doc);
    assert(row, `the guide's table has ${LABEL[key]}`);
    eq([Number(row[1]), Number(row[2]), Number(row[3])], [Number(reader[1]), min, max], `the guide's default and range for ${key}`);
  }
});

await step("the guide's outside checks, run against the database: the bank as a guest, the row, a missing function", async () => {
  const guest = world.supabase("guest");
  const { data: bank, error } = await guest.rpc("custom_test_bank", {});
  assert(!error, `the bank answers a guest: ${JSON.stringify(error)}`);
  for (const k of ["ok", "enabled", "sharing", "role", "limits", "today", "groups"]) assert(k in bank, `the bank carries ${k}`);
  eq([bank.ok, bank.enabled, bank.role, bank.today], [true, true, "guest", null], "what the guide says a working bank looks like");
  assert(bank.groups.some((g) => g.name === "SSC" && g.categories.some((c) => c.name === "SSC MTS" && c.questions > 0)), "with its groups and categories");
  const { data: rows } = await guest.from("app_settings").select("value").eq("key", "custom_tests");
  eq(byKey(rows?.[0]?.value), byKey(SEEDED), "a guest can read the settings row, every key in it");
  const { error: missing } = await guest.rpc("custom_test_bank_not_there", {});
  eq(missing?.code, "PGRST202", "a function that is not there answers PGRST202");
  // The NOTICE and the SQL-editor checks the guide quotes are the migration's own.
  const doc = read("docs/custom-tests.md");
  const sql = read("supabase/migrations/20261204000000_custom_tests.sql");
  for (const q of ["SELECT value FROM public.app_settings WHERE key = 'custom_tests';", "SELECT jsonb_pretty(public.custom_test_bank());"]) {
    assert(doc.includes(q) && sql.includes(q), `the guide and the migration both give ${q}`);
  }
});

await step("every file, function and heading the guide names is real", async () => {
  const doc = read("docs/custom-tests.md");
  const sql = read("supabase/migrations/20261204000000_custom_tests.sql");
  const paths = [...doc.matchAll(/`((?:src|docs|supabase|public)\/[^`*\s]+)`/g)].map((m) => m[1]);
  assert(paths.length >= 10, `the guide names its files (${paths.length})`);
  for (const p of paths) {
    const path = p.replace(/\/$/, "");
    let ok = true;
    try { readFileSync(resolve(ROOT, path)); } catch (e) { ok = e.code === "EISDIR"; }
    assert(ok, `${p} exists`);
  }
  for (const m of doc.matchAll(/`node (src\/__tests__\/[^`\s]+)`|^node (src\/__tests__\/\S+)/gm)) {
    const p = m[1] ?? m[2];
    readFileSync(resolve(ROOT, p));
  }
  for (const m of doc.matchAll(/`((?:custom_test|admin_custom_test)[a-z_]*)`/g)) {
    const name = m[1];
    if (["custom_tests", "custom_test_attempts", "custom_test_quota"].includes(name)) continue;
    assert(new RegExp(`FUNCTION public\\.${name}\\(`).test(sql), `${name} is a function the SQL defines`);
  }
  assert(/FUNCTION public\.exam_groups_admin_gate\(/.test(read("supabase/migrations/20261202000000_exam_groups.sql")), "the admin gate the guide names");
  assert(/^## What has been measured\n/m.test(doc), "a section headed What has been measured");
  // Filled in by the integrator: the engine, the seed, the numbers, and that the real project is not yet measured.
  const measured = doc.slice(doc.indexOf("## What has been measured"), doc.indexOf("\n---", doc.indexOf("## What has been measured")));
  assert(!/integrator fills/i.test(measured), "the placeholder is gone");
  assert(/PGlite/.test(measured) && /57,600 questions/.test(measured) && /\| Call \| Before \| After \|/.test(measured), "it names the engine, the seed and the numbers");
  assert(/Nothing has been timed on the real project/.test(measured), "and says the real project is not measured yet");
});

await step("every range bound: one under and one over are refused with the database's sentence, the bounds themselves are saved", async () => {
  const { CT_LIMIT_RANGES } = bundle.entries.Admin;
  const LABEL = { max_questions: "Questions per test", max_minutes: "Minutes per test", max_tests_per_day: "New tests per student per day", max_saved: "Saved tests per student" };
  const settled = () => saveButton().textContent.trim() === "Save" && saveButton().disabled && !field(LABEL.max_questions).disabled;
  try {
    mountCard("admin");
    await ready();
    for (const [key, { min, max }] of Object.entries(CT_LIMIT_RANGES)) {
      const sentence = `${key} must be a whole number from ${min} to ${max}.`;
      for (const bad of [String(min - 1), String(max + 1), `${min}.5`, ""]) {
        ui.type(field(LABEL[key]), bad);
        await ui.waitFor(() => !saveButton().disabled, { label: `Save on for ${key} = "${bad}"` });
        ui.click(saveButton());
        await ui.waitFor(() => ui.text().includes(sentence), { label: `${key} = "${bad}" refused` });
        eq((await settingsRow())[key], SEEDED[key], `${key} = "${bad}": nothing written`);
      }
      for (const good of [min, max]) {
        ui.type(field(LABEL[key]), String(good));
        await ui.waitFor(() => !saveButton().disabled, { label: `Save on for ${key} = ${good}` });
        ui.click(saveButton());
        await ui.waitFor(async () => (await settingsRow())[key] === good, { label: `${key} = ${good} saved` });
        // Settled, not merely busy: Save is off while a save is on its way too.
        await ui.waitFor(settled, { label: `${key} = ${good} is the new baseline` });
      }
      ui.type(field(LABEL[key]), String(SEEDED[key]));
      ui.click(saveButton());
      await ui.waitFor(async () => (await settingsRow())[key] === SEEDED[key], { label: `${key} back to ${SEEDED[key]}` });
      await ui.waitFor(settled, { label: `${key} settled` });
    }
  } finally {
    await restore();
  }
});

await step("switched off: every custom-test page says paused, for a student and a guest, and every saved test and result stays", async () => {
  await world.resetCustomTests();
  const P = bundle.CT_ROUTE_PATTERNS;
  const done = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, start: true }) });
  const sub = await world.call("studentA", "custom_test_submit", { p_attempt_id: done.attempt.attempt.id, p_patch: {} });
  assert(sub.ok, `submitted: ${JSON.stringify(sub)}`);
  const open = await world.call("studentA", "custom_test_create", { p_test: world.createInput({ count: 3, start: true }) });
  const shared = await world.call("studentA", "custom_test_share", { p_test_id: done.id, p_enable: true });
  const counts = async () => (await world.sql(
    "select (select count(*)::int from public.custom_tests) as tests, (select count(*)::int from public.custom_test_attempts) as sittings, (select count(*)::int from public.custom_tests where share_code is not null) as links",
  ))[0];
  const before = await counts();
  const ROUTES = { [P.hub]: "Hub", [P.builder]: "Builder", [P.test]: "TestPage", [P.attempt]: "Runner", [P.result]: "Result", [P.share]: "Share" };
  const pages = [
    ["the hub", ctPath(P.hub, {})],
    ["the builder", ctPath(P.builder, {})],
    ["the test page", ctPath(P.test, { testId: done.id })],
    ["the runner", ctPath(P.attempt, { testId: open.id, attemptId: open.attempt.attempt.id })],
    ["the result", ctPath(P.result, { attemptId: done.attempt.attempt.id })],
    ["the share landing", ctPath(P.share, { code: shared.share_code })],
  ];
  const PAUSED = "Custom tests are paused right now. Your saved tests and results are safe and will be back.";
  await world.setSettings({ enabled: false });
  try {
    for (const [what, url] of pages) {
      for (const who of what === "the share landing" ? ["studentA", "studentB", "guest"] : ["studentA"]) {
        ui = mountScreen(bundle, { supabase: world.supabase(who), url, routes: ROUTES, width: 360 });
        await ui.waitFor(() => ui.text().includes(PAUSED), { label: `${what} paused for ${who}`, timeout: 8000 });
        ui.unmount();
        ui = null;
      }
    }
  } finally {
    await world.setSettings({ enabled: true });
  }
  eq(await counts(), before, "every saved test, sitting and live link is still there");
});

/** A route pattern filled in: "/custom-tests/:testId" + { testId } → "/custom-tests/…". */
function ctPath(pattern, params) {
  return pattern.replace(/:(\w+)/g, (_, k) => params[k]);
}

await world.resetCustomTests();
await restore();
await world.close();
console.log(`\n  ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
