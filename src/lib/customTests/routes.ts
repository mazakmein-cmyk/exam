/**
 * routes.ts — every custom-test URL, built in one place.
 *
 * Six screens link to each other (hub, builder, test page, runner, result,
 * share landing). Spelling a path by hand in each of them is how one ends up
 * pointing at `/custom-test/…`; they all build their links here instead, and
 * src/App.tsx declares the same six patterns.
 *
 * Pure: no React, no Supabase, and NO import from ./ask/ at run time: src/App.tsx reads the route patterns
 * from here, so this file is in the app's first chunk, and one import of ask/types.ts would carry every
 * constant of "Create custom test with AI" (about 8 kB) into every page's first load (ct-ask-gate pins it).
 */

/**
 * The URL flag for "Create custom test with AI": on the hub (/custom-tests?ask=1) and on the builder
 * (/custom-tests/new?step=setup&ask=1). Defined here for the reason above; ask/types.ts re-exports it.
 */
export const ASK_URL_PARAM = "ask";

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
    /** "Create custom test with AI" handed a spec over (sessionStorage ct-ask-spec-v1): `ask=1`. */
    ask?: boolean;
};

/** The hub's own link; `ask` opens the "Create custom test with AI" window over it (?ask=1). */
export type CtHubLink = {
    ask?: boolean;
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
    hub: (link: CtHubLink = {}) => (link.ask ? `${CT_BASE}?${ASK_URL_PARAM}=1` : CT_BASE),
    builder: (link: CtBuilderLink = {}) => {
        const params = new URLSearchParams();
        if (link.step) params.set("step", link.step);
        if (link.quick) params.set("quick", link.quick);
        if (link.from) params.set("from", link.from);
        if (link.category) params.set("category", link.category);
        if (link.view) params.set("view", link.view);
        if (link.ask) params.set(ASK_URL_PARAM, "1");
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
