/**
 * ShareCard — what a share link offers (UX 3.11): the test's name, its size,
 * clock and mode, what the mode means (a friend who has never been here reads
 * "Exam mode" as a word, section 12), its sections (else its exams) and where
 * its questions come from. Never a question: the landing has none to show (custom_test_shared
 * returns no ids and no text).
 *
 * The card's edge is a ring, not a border: a border sits outside the clip of a
 * rounded box, so the purple strip along the top showed a grey notch at both
 * corners. A ring follows the radius, and the strip runs into it cleanly.
 */
import { holdPhrase } from "@/lib/customTests/format";
import { displayName } from "@/lib/customTests/names";
import type { CtShared } from "@/lib/customTests/types";
import { keepUnits, modeMeaning, sharedMeta, sharedParts, sharedSource } from "./testModel";

const ShareCard = ({ shared }: { shared: CtShared }) => {
    const parts = sharedParts(shared);
    const source = sharedSource(shared.categories);
    return (
        <article className="overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-border/60">
            <div className="h-1 w-full bg-gradient-to-r from-[#6C3EF4] via-[#8B5CF6] to-[#A855F7]" />
            <div className="space-y-2 p-5">
                <h2 className="break-words text-lg font-bold leading-snug text-foreground [text-wrap:balance]">{displayName(shared.name, shared.categories)}</h2>
                <div className="space-y-1 text-sm text-muted-foreground [font-variant-numeric:tabular-nums]">
                    <p className="font-medium text-foreground/80">{keepUnits(sharedMeta(shared))}</p>
                    <p>{modeMeaning(shared.mode)}</p>
                    {parts && <p>{keepUnits(parts)}</p>}
                    {source && <p className="[text-wrap:balance]">{holdPhrase(source, shared.categories[0])}</p>}
                </div>
            </div>
        </article>
    );
};

export default ShareCard;
