/**
 * admin-topics-static.test.mjs — static pins for the admin half of "question
 * topics" (SPEC §7):
 *
 *   · src/lib/adminTopics.ts calls exactly the admin RPCs of SPEC §3.9 with
 *     exactly their argument names — checked against the SPEC's list AND, when
 *     the migration is present, against the CREATE FUNCTION signatures in it;
 *   · the surgical AdminDashboard.tsx edits (third grant, Topics area, lazy
 *     panel) are there, in that file's own style, and nothing else moved;
 *   · the panel and the seed files stay out of the console's main chunk.
 *
 * Plain node, no dependencies. Run: node src/__tests__/admin-topics-static.test.mjs
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const raw = (p) => readFileSync(resolve(ROOT, p), "utf8");

let passed = 0;
let failed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e.message}`);
    failed++;
    failures.push(name);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const has = (src, needle, where) => assert(src.includes(needle), `${where}: missing ${JSON.stringify(needle)}`);
const lacks = (src, needle, where) => assert(!src.includes(needle), `${where}: must not contain ${JSON.stringify(needle)}`);
const sameSet = (a, b, m) => {
  const x = [...a].sort().join(",");
  const y = [...b].sort().join(",");
  assert(x === y, `${m}: expected [${y}], got [${x}]`);
};

const LIB = read("src/lib/adminTopics.ts");
const PAGE = read("src/pages/AdminDashboard.tsx");
const SEED = read("src/data/syllabusSeed/index.ts");
const PANEL_DIR = "src/components/admin/topics";
const PANEL_FILES = readdirSync(resolve(ROOT, PANEL_DIR)).filter((f) => f.endsWith(".tsx"));
const PANEL = Object.fromEntries(PANEL_FILES.map((f) => [f, read(`${PANEL_DIR}/${f}`)]));
const MIGRATION = "supabase/migrations/20261129000000_question_topics.sql";
// The eye buttons' one function, in a file of its own (the schema file was already applied).
const PREVIEW_MIGRATION = "supabase/migrations/20261129020000_topic_question_preview.sql";

// SPEC §3.9, literally: every admin RPC the console calls through adminTopics.ts.
// (admin_topic_tagger_gate is the edge function's; admin_set_question_topics_access
// lives in AdminDashboard.tsx next to its two sibling grants; admin_get_all_users
// is the page's existing user list.) admin_topic_questions came later, with
// PREVIEW_MIGRATION.
const SPEC_RPCS = {
  admin_topic_questions: ["p_node", "p_question_ids", "p_limit"],
  admin_syllabus_roots: [],
  admin_syllabus_tree: ["p_root"],
  admin_syllabus_pending: ["p_limit"],
  admin_syllabus_add: ["p_parent", "p_name"],
  admin_syllabus_rename: ["p_node", "p_name"],
  admin_syllabus_approve: ["p_node_ids"],
  admin_syllabus_merge: ["p_from", "p_into"],
  admin_syllabus_move: ["p_node", "p_new_parent"],
  admin_syllabus_delete: ["p_node"],
  admin_syllabus_reject: ["p_node"],
  admin_syllabus_seed: ["p_exam", "p_tree"],
  admin_topic_tagger_health: [],
  admin_topic_needs_attention: ["p_limit"],
  admin_set_question_topic: ["p_question_id", "p_topic_id"],
  admin_topic_retry: ["p_question_ids"],
  admin_topic_tagger_set_enabled: ["p_enabled"],
};

/** name → argument keys, from every `rpc("name", { k: … })` call in the lib. */
function libCalls() {
  const calls = new Map();
  const re = /\brpc(?:<[^>]*>)?\(\s*"([a-z_]+)"\s*(?:,\s*\{([^}]*)\})?\s*\)/g;
  let m;
  while ((m = re.exec(LIB))) {
    const keys = (m[2] || "")
      .split(",")
      .map((s) => s.trim().split(":")[0].trim())
      .filter(Boolean);
    assert(!calls.has(m[1]), `${m[1]} is called twice — one wrapper per RPC`);
    calls.set(m[1], keys);
  }
  return calls;
}

console.log("\nadmin-topics-static.test.mjs");

// ─── adminTopics.ts ─────────────────────────────────────────────────────────
test("adminTopics.ts: one wrapper per admin RPC of SPEC §3.9, no other RPC", () => {
  sameSet(libCalls().keys(), Object.keys(SPEC_RPCS), "RPC names");
});

test("adminTopics.ts: argument names match SPEC §3.9 literally", () => {
  const calls = libCalls();
  for (const [name, args] of Object.entries(SPEC_RPCS)) sameSet(calls.get(name) ?? [], args, name);
});

test("adminTopics.ts: names and arguments match the migration's CREATE FUNCTION signatures", () => {
  if (!existsSync(resolve(ROOT, MIGRATION))) {
    console.log("     (migration not in the tree — SPEC check only)");
    return;
  }
  const sql = read(MIGRATION) + "\n" + (existsSync(resolve(ROOT, PREVIEW_MIGRATION)) ? read(PREVIEW_MIGRATION) : "");
  const calls = libCalls();
  for (const [name, args] of calls) {
    const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*)\\)`).exec(sql);
    assert(m, `${name} is not defined in ${MIGRATION} or ${PREVIEW_MIGRATION}`);
    const params = m[1].split(",").map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
    sameSet(args, params, `${name} parameters`);
  }
  assert(/CREATE OR REPLACE FUNCTION public\.admin_set_question_topics_access\(\s*target_user_id uuid,\s*allow boolean\s*\)/.test(sql),
    "admin_set_question_topics_access(target_user_id, allow) in the migration");
});

test("adminTopics.ts: untyped RPC form, function invoke, missing-backend regex, no toasts", () => {
  has(LIB, "(supabase.rpc as any)(name", "adminTopics.ts");
  has(LIB, 'TOPIC_TAGGER_FUNCTION = "topic-tagger"', "adminTopics.ts");
  has(LIB, "supabase.functions.invoke(TOPIC_TAGGER_FUNCTION, { body: { action } })", "adminTopics.ts");
  has(LIB, 'action: "run" | "health"', "adminTopics.ts");
  has(LIB, "export function isTopicsBackendMissing(", "adminTopics.ts");
  has(LIB, "does not exist|schema cache|PGRST202|PGRST205", "adminTopics.ts");
  has(LIB, 'typeof envelope === "object"', "adminTopics.ts (error envelope like aiImportService)");
  has(LIB, '"20261129000000_question_topics.sql"', "adminTopics.ts");
  for (const banned of ["sonner", "use-toast", "react"]) lacks(LIB.replace(/^\s*\*.*$/gm, ""), `from "${banned}`, "adminTopics.ts");
});

// ─── syllabusSeed/index.ts ──────────────────────────────────────────────────
test("syllabusSeed/index.ts: lazy glob of ./*.json wrapped by listSyllabusSeeds", () => {
  has(SEED, 'export const SYLLABUS_SEED_LOADERS = import.meta.glob("./*.json")', "syllabusSeed/index.ts");
  assert(!/import\.meta\.glob\([^)]*eager/.test(SEED), "syllabusSeed/index.ts: the glob must stay lazy (no eager option)");
  has(SEED, "export async function listSyllabusSeeds(): Promise<SeedFile[]>", "syllabusSeed/index.ts");
  has(SEED, "counts: { subjects: number; chapters: number; topics: number }", "syllabusSeed/index.ts");
});

// ─── AdminDashboard.tsx ─────────────────────────────────────────────────────
test("AdminDashboard.tsx stays LF", () => {
  assert(!raw("src/pages/AdminDashboard.tsx").includes("\r"), "AdminDashboard.tsx has CR bytes");
});

test("AdminDashboard.tsx: the third grant mirrors the AI-import one", () => {
  has(PAGE, "const handleSetQuestionTopicsAccess = async (user: any, allow: boolean) => {", "grant handler");
  has(PAGE, "(supabase.rpc as any)('admin_set_question_topics_access', {\n                target_user_id: user.id,\n                allow,\n            });", "grant RPC call");
  has(PAGE, "can_view_question_topics: data } : u));", "row patched with the server's boolean");
  has(PAGE, '? "Apply 20261129000000_question_topics.sql first"', "missing-migration message");
  has(PAGE, "/does not exist|schema cache/i.test(error?.message", "missing-migration regex");
  has(PAGE, "{user.can_view_question_topics && (", "badge in RoleBadges");
  has(PAGE, "handleSetQuestionTopicsAccess(user, !user.can_view_question_topics)", "menu item");
  has(PAGE, "'Allow Topic Tags'", "menu label");
  // Order: the new item sits with the creator permissions, before the separator.
  const menu = PAGE.indexOf("'Allow AI PDF Import'");
  const item = PAGE.indexOf("'Allow Topic Tags'");
  const sep = PAGE.indexOf("<DropdownMenuSeparator />", menu);
  assert(menu > 0 && item > menu && item < sep, "Topic tags item after AI import, before the separator");
});

test("AdminDashboard.tsx: the Topics area — union, SECTIONS, icon, six columns, lazy panel", () => {
  has(PAGE, "type Section = 'overview' | 'users' | 'exams' | 'attempts' | 'topics' | 'settings';", "Section union");
  has(PAGE, "{ value: 'topics', label: 'Topics', icon: ListTree },", "SECTIONS entry");
  assert(/import \{[^}]*\bListTree\b[^}]*\} from "lucide-react";/.test(PAGE), "ListTree imported from lucide-react");
  has(PAGE, 'TabsList className="grid h-auto w-full grid-cols-6 ', "six-column tab strip (Attempts added)");
  lacks(PAGE, "grid-cols-4 gap-1 rounded-xl", "tab strip");
  has(PAGE, 'const AdminTopicsPanel = lazy(() => import("@/components/admin/topics/AdminTopicsPanel"));', "lazy panel");
  assert(!/^import [^\n]*AdminTopicsPanel/m.test(PAGE), "the panel must not be imported statically");
  lacks(PAGE, "syllabusSeed", "AdminDashboard.tsx (seed files load with the panel only)");
  has(PAGE, '<TabsContent value="topics" className="mt-0 space-y-6 focus-visible:ring-0 focus-visible:ring-offset-0">', "Topics TabsContent");
  const tab = PAGE.slice(PAGE.indexOf('<TabsContent value="topics"'));
  assert(/<Suspense fallback=\{[\s\S]*?<AdminTopicsPanel \/>\s*<\/Suspense>/.test(tab.slice(0, 800)), "panel rendered inside Suspense");
  // A rejected chunk import must blank this tab only, not unmount the console.
  assert(/<TopicsPanelBoundary>\s*<Suspense[\s\S]*?<\/Suspense>\s*<\/TopicsPanelBoundary>/.test(tab.slice(0, 900)), "Suspense wrapped in an error boundary");
  has(PAGE, "static getDerivedStateFromError()", "the boundary catches render errors");
});

test("AdminDashboard.tsx: module-level additions stay out of the executed RPC_PAGE_SIZE…formatCount slice", () => {
  const a = PAGE.indexOf("const RPC_PAGE_SIZE");
  const b = PAGE.indexOf("const formatCount");
  assert(a > 0 && b > a, "anchors present");
  const slice = PAGE.slice(a, b);
  for (const needle of ["AdminTopicsPanel", "lazy(", "topics"]) lacks(slice, needle, "RPC_PAGE_SIZE…formatCount slice");
  assert(PAGE.indexOf("const AdminTopicsPanel = lazy(") < PAGE.indexOf("const AdminDashboard"), "lazy const at module level");
});

// ─── The panel ──────────────────────────────────────────────────────────────
test("panel: the five parts exist and the panel is a default export", () => {
  for (const f of ["AdminTopicsPanel.tsx", "HealthPart.tsx", "ReviewQueue.tsx", "SyllabusManager.tsx", "NeedsAttention.tsx", "StarterSyllabus.tsx", "NodePicker.tsx", "ui.tsx"]) {
    assert(PANEL[f], `${PANEL_DIR}/${f} missing`);
  }
  has(PANEL["AdminTopicsPanel.tsx"], "export default function AdminTopicsPanel()", "AdminTopicsPanel.tsx");
  has(PANEL["AdminTopicsPanel.tsx"], "isTopicsBackendMissing(e)", "AdminTopicsPanel.tsx (one calm card)");
  has(PANEL["NeedsAttention.tsx"], 'from "@/components/topics/SyllabusTopicPicker"', "NeedsAttention.tsx reuses the shared picker");
  has(PANEL["NeedsAttention.tsx"], 'from "@/lib/questionTopicTree.js"', "NeedsAttention.tsx builds the index with the shared helper");
});

test("panel: talks to the database only through adminTopics.ts, toasts only through sonner", () => {
  for (const [f, src] of Object.entries(PANEL)) {
    lacks(src, "@/integrations/supabase", `${f}`);
    lacks(src, "supabase.rpc", `${f}`);
    lacks(src, "use-toast", `${f}`);
    lacks(src, "ui/sonner", `${f} (the page mounts the toaster)`);
    if (/\btoast\./.test(src)) has(src, 'import { toast } from "sonner";', f);
  }
});

test("panel: destructive actions confirm first", () => {
  has(PANEL["ReviewQueue.tsx"], "<ConfirmDialog", "ReviewQueue.tsx (reject)");
  assert(/go"\} back\s+to the AI/.test(PANEL["ReviewQueue.tsx"]), "ReviewQueue.tsx: the reject dialog says the questions go back to the AI");
  has(PANEL["SyllabusManager.tsx"], "<ConfirmDialog", "SyllabusManager.tsx (delete)");
  has(PANEL["SyllabusManager.tsx"], "disabled={used > 0}", "SyllabusManager.tsx (delete refused while in use)");
  has(PANEL["HealthPart.tsx"], "<ConfirmDialog", "HealthPart.tsx (pause)");
});

// ─── The eye buttons ────────────────────────────────────────────────────────
test("eye buttons: questions render through the creator preview's own body, not a copy", () => {
  const src = PANEL["QuestionsPreview.tsx"];
  assert(src, `${PANEL_DIR}/QuestionsPreview.tsx missing`);
  has(src, 'import { QuestionPreviewBody } from "@/components/QuestionPreviewDialog";', "QuestionsPreview.tsx");
  has(src, "<QuestionPreviewBody question={q}", "QuestionsPreview.tsx");
  for (const helper of ["renderQuestionHtml", "renderMathInRichText", "splitPassageContent", "dangerouslySetInnerHTML"]) {
    lacks(src, helper, "QuestionsPreview.tsx (a second rendering path would drift)");
  }
  const dialog = read("src/components/QuestionPreviewDialog.tsx");
  has(dialog, "export function QuestionPreviewBody(", "QuestionPreviewDialog.tsx");
  has(dialog, "<QuestionPreviewBody question={question} label={label} />", "the dialog renders through the same body");
});

test("eye buttons: one in each list that shows questions, all through the shared sheet", () => {
  for (const f of ["ReviewQueue.tsx", "SyllabusManager.tsx", "NeedsAttention.tsx"]) {
    has(PANEL[f], "<Eye", `${f} (the eye)`);
    has(PANEL[f], "<PreviewSheet", `${f} (the sheet)`);
    has(PANEL[f], "<TopicQuestionList", `${f} (the questions, whole)`);
  }
  has(PANEL["ReviewQueue.tsx"], "target={{ node: active.id }}", "ReviewQueue.tsx previews the entry's subtree");
  has(PANEL["NeedsAttention.tsx"], "target={{ questionIds: [active.question_id] }}", "NeedsAttention.tsx previews the stuck question itself");
});

test("eye buttons: a missing preview function names ITS file, not the schema file", () => {
  has(LIB, 'TOPIC_PREVIEW_MIGRATION = "20261129020000_topic_question_preview.sql"', "adminTopics.ts");
  has(PANEL["QuestionsPreview.tsx"], "isTopicsBackendMissing(e)", "QuestionsPreview.tsx");
  has(PANEL["QuestionsPreview.tsx"], "{TOPIC_PREVIEW_MIGRATION}", "QuestionsPreview.tsx");
});

test("preview migration: admin gate, read-only, closed to anon, cache reloaded, self-checked", () => {
  if (!existsSync(resolve(ROOT, PREVIEW_MIGRATION))) {
    console.log("     (preview migration not in the tree)");
    return;
  }
  const sql = read(PREVIEW_MIGRATION);
  has(sql, "auth.jwt() ->> 'email' NOT IN (", "the house admin gate");
  has(sql, "STABLE\nSECURITY DEFINER\nSET search_path = public", "definer rights with a pinned search_path, and read-only");
  assert(!/\b(INSERT|UPDATE|DELETE)\s+(INTO|FROM)?\s*public\./i.test(sql.replace(/--[^\n]*/g, "")), "the preview function writes nothing");
  has(sql, "FROM PUBLIC, anon, authenticated;", "the revoke names the roles that hold the grant");
  has(sql, "TO authenticated, service_role;", "signed-in users keep EXECUTE");
  has(sql, "NOTIFY pgrst, 'reload schema';", "PostgREST sees the new function at once");
  has(sql, "ERRCODE = 'QT002'", "the self-check rolls itself back");
});

test("not-a-question bucket: the panel's names are the tagger's", () => {
  const mine = read(`${PANEL_DIR}/junkBucket.ts`);
  has(mine, 'subject: "Unclassified", chapter: "Unclassified", topic: "Not a Real Question"', "junkBucket.ts");
  const TAGGER = "supabase/functions/topic-tagger/classify.ts";
  const tagger = existsSync(resolve(ROOT, TAGGER)) ? read(TAGGER) : "";
  if (!/not a real question/i.test(tagger)) {
    console.log("     (the tagger does not name the bucket yet — nothing to compare)");
    return;
  }
  // The panel folds case and spaces when it matches, so compare the same way.
  assert(/["'`]\s*unclassified\s*["'`]/i.test(tagger), `${TAGGER} names the bucket topic but not an "Unclassified" subject/chapter — update junkBucket.ts`);
  assert(/["'`]\s*not a real question\s*["'`]/i.test(tagger), `${TAGGER}: the topic name changed — update junkBucket.ts`);
});

test("no operator address or admin route in the new files", () => {
  const files = { "adminTopics.ts": LIB, "syllabusSeed/index.ts": SEED, ...PANEL };
  for (const [f, src] of Object.entries(files)) {
    assert(!/@mocksetu\.in/i.test(src), `${f} names an operator address`);
    assert(!/barnwal/i.test(src), `${f} names the admin route`);
  }
});

console.log(`\n${"─".repeat(60)}\n  ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`\nFailed tests:\n${failures.map((f) => `  • ${f}`).join("\n")}`);
console.log("─".repeat(60) + "\n");
process.exit(failed ? 1 : 0);
