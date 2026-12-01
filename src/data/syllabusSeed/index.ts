/**
 * Starter syllabi — one JSON file per exam category in this folder, shaped
 *   { "exam": string, "version": 1,
 *     "subjects": [ { "name", "chapters": [ { "name", "topics": [string] } ] } ] }
 * and loaded into the database by the admin console's Topics tab through
 * admin_syllabus_seed (one exam per call) — by itself for an exam in use that
 * holds none of its file, or from the "Starter syllabus" part's buttons.
 *
 * The glob is LAZY (no `eager`): every file becomes its own chunk, fetched only
 * when the admin opens the Topics tab — never in the main bundle, never for
 * students. Zero files is a valid state (the list is simply empty); a file
 * that is not the expected shape is skipped rather than breaking the list.
 */
import type { SeedSubject } from "@/lib/adminTopics";

export type SeedFile = {
  exam: string;
  subjects: SeedSubject[];
  counts: { subjects: number; chapters: number; topics: number };
};

export const SYLLABUS_SEED_LOADERS = import.meta.glob("./*.json") as Record<string, () => Promise<unknown>>;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The file's content as a SeedFile, or null when it is not one. Exported for tests. */
export function normalizeSeedFile(raw: unknown): SeedFile | null {
  const data = raw && typeof raw === "object" && "default" in (raw as object) ? (raw as any).default : raw;
  if (!data || typeof data !== "object") return null;
  const exam = str((data as any).exam);
  if (!exam || !Array.isArray((data as any).subjects)) return null;
  const subjects: SeedSubject[] = [];
  let chapters = 0;
  let topics = 0;
  for (const s of (data as any).subjects) {
    const name = str(s?.name);
    if (!name) continue;
    const outChapters: SeedSubject["chapters"] = [];
    for (const c of Array.isArray(s.chapters) ? s.chapters : []) {
      const cName = str(c?.name);
      if (!cName) continue;
      const cTopics = (Array.isArray(c.topics) ? c.topics : []).map(str).filter(Boolean);
      outChapters.push({ name: cName, topics: cTopics });
      chapters += 1;
      topics += cTopics.length;
    }
    subjects.push({ name, chapters: outChapters });
  }
  return { exam, subjects, counts: { subjects: subjects.length, chapters, topics } };
}

/**
 * Every starter syllabus in this folder, sorted by exam name. A file that is
 * not the expected shape is skipped; a file that could not be FETCHED (a
 * chunk gone after a redeploy, a network blip) makes the whole call throw, so
 * the panel never lists — or "Load all"s — a silently shorter set.
 */
export async function listSyllabusSeeds(): Promise<SeedFile[]> {
  let unfetched = 0;
  const loaded = await Promise.all(
    Object.values(SYLLABUS_SEED_LOADERS).map((load) =>
      load().then(normalizeSeedFile, () => {
        unfetched += 1;
        return null;
      }),
    ),
  );
  if (unfetched > 0) {
    throw new Error(
      `${unfetched} starter syllabus ${unfetched === 1 ? "file" : "files"} could not be fetched — reload the page and try again.`,
    );
  }
  return loaded
    .filter((f): f is SeedFile => f !== null)
    .sort((a, b) => a.exam.localeCompare(b.exam, undefined, { numeric: true }));
}
