/**
 * starterSyllabus.js — "is this starter syllabus really in the database, and
 * may the panel load it by itself?" The pure half of the admin Topics panel's
 * answer; the panel's hook (components/admin/topics/useStarterSyllabus.ts)
 * supplies the reads. Plain JavaScript, so the node tests can load it without
 * a build step.
 *
 * A starter file (src/data/syllabusSeed/*.json) belongs to the exam entry —
 * level 1 of syllabus_nodes — that admin_syllabus_seed would load it into: the
 * live entry whose name has the file's canonical key, else the entry a retired
 * spelling of that name now points at, else a new one.
 *
 * An entry with the right NAME proves nothing. The tagger creates an empty one
 * for the first paper of every category, "Add exam" makes one by hand, and the
 * AI then fills either with topics of its own. So a file counts as loaded only
 * when its exam's entry holds entries a starter load created (origin 'seed').
 *
 * What may be loaded WITHOUT anyone pressing a button is narrower still: only
 * for an exam somebody uses — it has papers (the tagger made its entry), an
 * admin added it by hand, or it is one of the exam categories — and only when
 * that exam holds NOTHING from a starter file. So an exam the admin has pruned
 * keeps its gaps, an exam nobody uses is never created, and one exam's
 * syllabus is never poured into another's. Per file:
 *
 *   "loaded"     its exam's entry holds starter entries
 *
 *   "missing"    it is not in the database; `reason` says why, `auto` whether
 *                the panel loads it by itself:
 *     "unloaded"  auto   the exam has an entry with nothing from a starter
 *                        file in it — the tagger's or an admin's (the case the
 *                        old name-only tick got wrong), or a category's exam
 *                        emptied of everything a load had put there
 *     "new"       auto   no entry yet, and an exam category by this name:
 *                        loaded before its first paper arrives
 *     "deleted"   —      an entry a starter load made, emptied since, for an
 *                        exam no category uses: it stays as the admin left it
 *     "unused"    —      no entry and no category by this name: nothing needs
 *                        it, and an exam deleted on purpose looks the same
 *     "unknown"   —      the categories could not be read, so nobody can say
 *                        whether a name with no entry — or an entry a load
 *                        made, emptied since — is still wanted: left alone
 *
 *   "elsewhere"  the exam was renamed, or merged into another: its name now
 *                leads to a differently named entry. Never loaded on its own.
 */
import { syllabusKey } from "./syllabusKey.js";

/**
 * Where every starter file stands.
 *
 *   seeds   [{ exam }]                                               the bundled files
 *   roots   [{ id, name, origin, subjects, chapters, topics }]       admin_syllabus_roots
 *   reads   {
 *     countStarter(rootId)   how many entries under that exam a starter load created
 *     fetchTree(rootId)      { aliases: [{ parent_id, name }] } — admin_syllabus_tree
 *     categories             the exam categories' names, or null when they could not be read
 *     elsewhere              Map: file key -> id of the entry its name was found to lead to.
 *                            It may outlive this call (the hook keeps it per browser):
 *                            trusting it can only ever stop a load.
 *     everyName              also look for a retired spelling behind the files no category
 *                            vouches for. The hook asks for this before a load the admin
 *                            pressed, which — unlike the automatic one — would load them too.
 *     afresh                 trust nothing remembered: read the trees for every file that has
 *                            no entry of its own. Also for a load the admin pressed — what is
 *                            remembered may stop a load, but it must never aim one.
 *   }
 *
 * Returns [{ seed, root, status, reason?, auto? }] in the order of `seeds`.
 * `root` is the exam's own entry, or for "elsewhere" the entry its name leads to.
 *
 * The counts are asked for together. Every exam's tree is read — once, all
 * together — only when a file with no entry of its own has to be told from a
 * retired spelling and nothing is remembered about it: that is the one thing
 * only a tree shows, and missing it is the mistake this function exists to
 * prevent.
 */
export async function readStarterStanding(seeds, roots, reads) {
  const { countStarter, fetchTree, categories, elsewhere = new Map(), everyName = false, afresh = false } = reads;
  const byKey = new Map();
  for (const root of roots) byKey.set(syllabusKey(root.name), root);
  const byId = new Map(roots.map((root) => [root.id, root]));
  const wanted = new Set((categories ?? []).map(syllabusKey));

  const files = seeds.map((seed) => {
    const key = syllabusKey(seed.exam);
    return { seed, key, own: byKey.get(key) ?? null };
  });

  // An exam with nothing under it holds no starter entries: nothing to count.
  const held = new Map();
  await Promise.all(files.map(async ({ own }) => {
    if (own && (own.subjects || own.chapters || own.topics)) held.set(own.id, await countStarter(own.id));
  }));

  // Retired spellings of exam names, read off every exam's tree the first time one is needed.
  let retired = null;
  const remembered = (key) => (afresh ? null : byId.get(elsewhere.get(key)) ?? null);
  const homeOf = async (key) => {
    const known = remembered(key);
    if (known) return known;
    elsewhere.delete(key);
    if (!retired) {
      const trees = await Promise.all(roots.map((root) => fetchTree(root.id)));
      retired = new Map();
      trees.forEach((tree, i) => {
        for (const alias of tree?.aliases ?? []) {
          if (alias.parent_id == null) retired.set(syllabusKey(alias.name), roots[i]);
        }
      });
    }
    const home = retired.get(key) ?? null;
    if (home) elsewhere.set(key, home.id);
    return home;
  };

  const rows = [];
  for (const { seed, key, own } of files) {
    if (own) {
      // The name has an entry of its own again: whatever retired spelling was remembered for it is gone.
      elsewhere.delete(key);
      if ((held.get(own.id) ?? 0) > 0) {
        rows.push({ seed, root: own, status: "loaded" });
      } else if (own.origin !== "seed" || wanted.has(key)) {
        // An entry a load made answers only to a category; any other entry has papers or an admin behind it.
        rows.push({ seed, root: own, status: "missing", reason: "unloaded", auto: true });
      } else {
        // Without the categories nobody can say whether this was deleted for good or is still wanted.
        rows.push({ seed, root: own, status: "missing", reason: categories ? "deleted" : "unknown", auto: false });
      }
      continue;
    }
    const vouched = wanted.has(key);
    // What is remembered costs nothing to honour; the trees are read only where a load could follow.
    const home = vouched || everyName || afresh ? await homeOf(key) : remembered(key);
    if (home) rows.push({ seed, root: home, status: "elsewhere" });
    else if (vouched) rows.push({ seed, root: null, status: "missing", reason: "new", auto: true });
    else rows.push({ seed, root: null, status: "missing", reason: categories ? "unused" : "unknown", auto: false });
  }
  return rows;
}

/**
 * Is this row's verdict still true of the exam list as it is NOW? Asked right
 * before every load call, pressed or not: an exam renamed or merged since the
 * check — or since the last call of a long Load all — would send the load
 * down a retired spelling, into another exam.
 */
export function stillStands(row, roots) {
  const key = syllabusKey(row.seed.exam);
  const own = roots.find((root) => syllabusKey(root.name) === key) ?? null;
  // Filed under another exam: the name still has no entry of its own, and that exam is still there.
  if (row.status === "elsewhere") return own === null && roots.some((root) => root.id === row.root?.id);
  return row.root ? own?.id === row.root.id : own === null;
}

/** The standing in numbers, for the Overview's checklist line. */
export function starterSummary(rows) {
  const count = (test) => rows.filter(test).length;
  return {
    files: rows.length,
    loaded: count((r) => r.status === "loaded"),
    /** Not in the database although the panel was to load them: a load failed, or is still to run. */
    due: count((r) => r.status === "missing" && r.auto),
    /** Not in the database, and left that way on purpose. */
    idle: count((r) => r.status === "missing" && !r.auto && r.reason !== "unknown"),
    /** Not in the database, and nobody could say whether it should be: the categories were unreadable. */
    unsure: count((r) => r.status === "missing" && r.reason === "unknown"),
    elsewhere: count((r) => r.status === "elsewhere"),
  };
}

/**
 * Would a load of this file still go where `shown` said it would? Asked right
 * before a load the admin pressed, with `now` read afresh: the button was
 * pressed on what a row said, and the row may be from before a rename or a
 * merge.
 */
export function sameDestination(shown, now) {
  return (shown.root?.id ?? null) === (now.root?.id ?? null)
    && (shown.status === "elsewhere") === (now.status === "elsewhere");
}
