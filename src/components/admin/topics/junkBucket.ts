/**
 * The bucket the tagger files non-questions into — text that is not a question
 * at all ("asdsa", "dsfs"): Subject "Unclassified" › Chapter "Unclassified" ›
 * Topic "Not a Real Question", created once per exam through the normal path,
 * so it arrives in New from AI like any other entry.
 *
 * Why the panel names it: a reject sends its questions back to the AI, which
 * files them straight back here — a loop that only spends Gemini calls. The
 * right move is to approve it and fix or delete those questions in their exams.
 *
 * The names mirror the tagger's (supabase/functions/topic-tagger/classify.ts);
 * admin-topics-static.test.mjs fails if the two drift apart.
 */
export const JUNK_BUCKET = { subject: "Unclassified", chapter: "Unclassified", topic: "Not a Real Question" } as const;

const fold = (s: string | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Which part of the bucket an entry is, from its path (exam first, the entry last). */
export function junkBucketPart(path: { level: number; name: string }[]): "subject" | "chapter" | "topic" | null {
    const leaf = path[path.length - 1];
    const named = (level: number) => path.find(p => p.level === level)?.name;
    if (!leaf || fold(named(2)) !== fold(JUNK_BUCKET.subject)) return null;
    if (leaf.level === 2) return "subject";
    if (fold(named(3)) !== fold(JUNK_BUCKET.chapter)) return null;
    if (leaf.level === 3) return "chapter";
    return leaf.level === 4 && fold(leaf.name) === fold(JUNK_BUCKET.topic) ? "topic" : null;
}
