/**
 * routes.ts — every custom-test URL, built in one place.
 *
 * Six screens link to each other (hub, builder, test page, runner, result,
 * share landing). Spelling a path by hand in each of them is how one ends up
 * pointing at `/custom-test/…`; they all build their links here instead, and
 * src/App.tsx declares the same six patterns.
 *
 * Pure: no React, no Supabase.
 */

export const CT_STEPS = ["exam", "choose", "questions", "setup"] as const;
export type CtStep = (typeof CT_STEPS)[number];

export const CT_BASE = "/custom-tests";

/** The patterns src/App.tsx registers, in the order it registers them. */
export const CT_ROUTE_PATTERNS = {
    hub: CT_BASE,
    builder: `${CT_BASE}/new`,
    share: `${CT_BASE}/s/:code`,
    result: `${CT_BASE}/result/:attemptId`,
    attempt: `${CT_BASE}/:testId/attempt/:attemptId`,
    test: `${CT_BASE}/:testId`,
} as const;

export type CtBuilderLink = {
    step?: CtStep;
    /** "quick10" or "subject:<key>": a Start fast row (UX 4.11). */
    quick?: string;
    /** A saved test whose recipe to ask again ("New questions, same recipe"). */
    from?: string;
    /** The category the hub's chip had chosen. */
    category?: string;
    /** Step "questions" only: open on the Pinned or the Removed view. */
    view?: "pinned" | "removed";
};

export function isCtStep(value: unknown): value is CtStep {
    return typeof value === "string" && (CT_STEPS as readonly string[]).includes(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A test or attempt id from the URL. Anything else must never reach the
 * database: a malformed uuid fails in PostgREST's cast (HTTP 400) before the
 * function can answer "not found".
 */
export function isCtId(value: unknown): value is string {
    return typeof value === "string" && UUID.test(value);
}

export const ctRoutes = {
    hub: () => CT_BASE,
    builder: (link: CtBuilderLink = {}) => {
        const params = new URLSearchParams();
        if (link.step) params.set("step", link.step);
        if (link.quick) params.set("quick", link.quick);
        if (link.from) params.set("from", link.from);
        if (link.category) params.set("category", link.category);
        if (link.view) params.set("view", link.view);
        const query = params.toString();
        return query ? `${CT_BASE}/new?${query}` : `${CT_BASE}/new`;
    },
    test: (testId: string) => `${CT_BASE}/${encodeURIComponent(testId)}`,
    attempt: (testId: string, attemptId: string) =>
        `${CT_BASE}/${encodeURIComponent(testId)}/attempt/${encodeURIComponent(attemptId)}`,
    result: (attemptId: string) => `${CT_BASE}/result/${encodeURIComponent(attemptId)}`,
    share: (code: string) => `${CT_BASE}/s/${encodeURIComponent(code)}`,
    /** The library, on the tab a student came from. */
    library: (tab: "mock" | "live" = "mock") => (tab === "live" ? "/marketplace?tab=live" : "/marketplace"),
    /** The source paper of a question, as the review links to it. */
    paper: (examId: string) => `/exam/${encodeURIComponent(examId)}/intro`,
};

/** The absolute link a student shares. */
export function ctShareUrl(code: string, origin: string = window.location.origin): string {
    return `${origin}${ctRoutes.share(code)}`;
}
