/**
 * examGroupSuggest.ts — ask the exam-group-suggest edge function which group
 * a new category belongs to, for the one case the rules cannot answer.
 *
 * Only the admin Settings panel calls this, only after no rule matched the
 * name being typed, and only to SUGGEST: nothing is written until the admin
 * presses Add. Every failure (not deployed, no key, Gemini down, a reply that
 * cannot be read) is an ExamGroupSuggestError the panel turns into "no
 * suggestion — filed under Others", never a blocked add.
 *
 * supabase.functions.invoke folds any non-2xx into `error` and keeps the body
 * on error.context (a Response); the function answers failures with
 * {error:{code,message}} — surface that instead of "non-2xx". A gateway 404
 * with no envelope means the function was never deployed.
 */
import { supabase } from "@/integrations/supabase/client";

export const EXAM_GROUP_SUGGEST_FUNCTION = "exam-group-suggest";

export type ExamGroupSuggestion = {
    /** The group's display name, exactly as it should be created or matched. */
    group: string;
    /** True when `group` is not one of the names the caller offered. */
    isNew: boolean;
    reason: string;
};

export class ExamGroupSuggestError extends Error {
    code: string;
    status: number;
    constructor(message: string, code: string, status: number) {
        super(message);
        this.name = "ExamGroupSuggestError";
        this.code = code;
        this.status = status;
    }
}

/**
 * @param category   the category name the admin typed (tidied)
 * @param groupNames every existing group name, so Gemini prefers one of them
 */
export async function suggestExamGroup(category: string, groupNames: string[]): Promise<ExamGroupSuggestion> {
    const { data, error } = await supabase.functions.invoke(EXAM_GROUP_SUGGEST_FUNCTION, {
        body: { action: "suggest", category, groups: groupNames },
    });
    if (error) {
        let code = "request_failed";
        let message = error.message || "No suggestion came back.";
        let status = 0;
        const ctx = (error as any)?.context;
        if (ctx && typeof ctx.json === "function") {
            status = typeof ctx.status === "number" ? ctx.status : 0;
            try {
                const j = await ctx.json();
                if (j?.error?.code) code = String(j.error.code);
                if (j?.error?.message) message = String(j.error.message);
            } catch {
                /* body was not JSON */
            }
        }
        if (status === 404 && code === "request_failed") {
            code = "not_deployed";
            message = `The suggestion function is not deployed on this project yet (${EXAM_GROUP_SUGGEST_FUNCTION}).`;
        }
        throw new ExamGroupSuggestError(message, code, status);
    }
    const envelope = (data as any)?.error;
    if (envelope && typeof envelope === "object") {
        throw new ExamGroupSuggestError(
            String(envelope.message ?? "The suggestion function refused."),
            String(envelope.code ?? "request_failed"),
            200
        );
    }
    const s = (data as any)?.suggestion;
    const group = typeof s?.group === "string" ? s.group.trim().replace(/\s+/g, " ") : "";
    if (!group) throw new ExamGroupSuggestError("The reply named no group.", "empty", 200);
    return {
        group,
        isNew: s.is_new === true,
        reason: typeof s.reason === "string" ? s.reason : "",
    };
}
