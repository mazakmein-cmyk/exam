/**
 * CustomTestBuilder — /custom-tests/new?step=exam|choose|questions|setup
 * (docs/custom-tests-ux.md 3.3–3.9, 4.9, 4.12).
 *
 * The student builds a test in two numbered steps — Topics → Your test —
 * inside one frame with one pinned bar. The question list ("questions") is no
 * longer a step everyone walks through: it is a side trip from Your test, for
 * the student who wants to look, always include a question or leave one out,
 * and its button ("Done") goes back to where it was opened from. The draft
 * lives in BuilderProvider (kept on the phone for the day); this page decides
 * which screen is up, wires the bar's primary button to what it says, and
 * turns the hub's shortcuts into a filled-in draft.
 *
 *   ?step=…            the step. A step that is not allowed yet (no exam,
 *                      nothing matches) is replaced by the first one that is:
 *                      "exam" when the bank holds more than one exam, else
 *                      "choose" (UX 4.9).
 *   ?quick=quick10 | subject:<key>   a Start fast row (UX 4.11)
 *   ?from=<testId>     "New questions, same recipe"
 *   ?category=<key>    the hub chip's exam, ticked for a fresh draft
 *   ?ask=1             "Create custom test with AI" handed over a spec in
 *                      sessionStorage (ct-ask-spec-v1; docs/custom-tests-ask.md 9.3)
 *
 * The shortcut parameters are read once, turned into the draft, and removed
 * from the URL with `replace`, so Back and a reload do not apply them a
 * second time. When the draft they replace had choices in it, a toast says so
 * and offers Undo. The hand-off's spec is removed together with ?ask=1, and
 * only once its boot has run: after a failed read both stay, so Try again or
 * a reload finds the spec again. No spec (or one that cannot be used) leaves
 * the saved draft alone and says "Your typed request did not come through."
 *
 * The steps take no props and read the same draft. Everything the old "Your
 * test" drawer and rail did has a home on the steps themselves: topics are
 * unticked where they were ticked, a filter is taken off by its chip, the
 * always-included and left-out questions are counted on Your test, and "Start
 * over" sits under the step.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import SEO from "@/components/SEO";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/use-user-role";
import { Notice, SlowHint, StudentOnly, TreeSkeleton, UndoStub } from "@/components/customTests/kit";
import { BuilderProvider, useBuilder } from "@/components/customTests/builder/BuilderProvider";
import type { CtBuilderMessage } from "@/components/customTests/builder/BuilderProvider";
import BuilderFrame from "@/components/customTests/builder/BuilderFrame";
import TestBar from "@/components/customTests/builder/TestBar";
import StepExam from "@/components/customTests/builder/StepExam";
import StepChoose from "@/components/customTests/builder/StepChoose";
import { StepQuestions } from "@/components/customTests/builder/StepQuestions";
import { StepSetup } from "@/components/customTests/builder/StepSetup";
import { useStartFlow } from "@/components/customTests/builder/StartButton";
import { ctKeys, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { ctGet, ctQuestions, ctTree, isRefused } from "@/lib/customTests/api";
import { hasChanges, isPristine, makeClientToken, PREFER_NOT_MAX } from "@/lib/customTests/draft";
import { askDraft, quickDraft, recipeDraft } from "@/lib/customTests/quick";
import { readHandoff, removeHandoff } from "@/lib/customTests/ask/handoff";
import { ASK_URL_PARAM } from "@/lib/customTests/ask/types";
import { handoffNoSpec } from "@/lib/customTests/ask/copy";
import { bankCategories, defaultLanguage, findCategory } from "@/lib/customTests/tree";
import type { CtBankCategoryRef } from "@/lib/customTests/tree";
import { ctRoutes, isCtId, isCtStep } from "@/lib/customTests/routes";
import type { CtStep } from "@/lib/customTests/routes";
import type { CtBank, CtQuestion, CtRole, CtScope, CtTestDetail } from "@/lib/customTests/types";

/** Left to right, for the slide: the question list opens "forward" from Your test and closes "back". */
const ORDER: Record<CtStep, number> = { exam: 0, choose: 1, setup: 2, questions: 3 };
/** Where the primary leads. The question list is not on the way: its "Done" goes back (see onPrimary). */
const NEXT: Record<CtStep, CtStep | null> = { exam: "choose", choose: "setup", questions: "setup", setup: null };
/** The hub's chip remembers the exam it last showed (UX 3.1). */
const HUB_CATEGORY_KEY = "ct-hub-cat";
const MESSAGE_MS = 10_000;
/** BuilderProvider replaceDraft's label for the change a replace makes (what the "replaced" toast undoes). */
const REPLACE_LABEL = "Started a new test";
const TREE_STALE_MS = 5 * 60_000;
/** custom_test_questions looks up at most this many ids a call. */
const CARDS_PER_CALL = 100;

/**
 * The cards of a recipe's left-out ids, so each counts where it sits, and of
 * the questions the test had, so Set up can say how many can be new
 * (quick.ts recipeDraft). Null when a call is refused; a lost connection
 * throws, and the shortcut offers Try again.
 */
/** "New questions" looks this many tests back along the line it was built from (one read each). */
const LINE_BACK = 4;

/**
 * The questions of the tests `test` was itself built again from ("New
 * questions" of "New questions" …), newest first, until PREFER_NOT_MAX ids
 * with its own or LINE_BACK tests. A test that is gone or cannot be read ends
 * the line: what was found is used.
 */
async function earlierInLine(queryClient: QueryClient, test: CtTestDetail, own: number): Promise<string[]> {
    const out: string[] = [];
    const seen = new Set([test.id]);
    let parent = test.recipe.from_test;
    for (let hop = 0; parent && !seen.has(parent) && hop < LINE_BACK && own + out.length < PREFER_NOT_MAX; hop++) {
        seen.add(parent);
        const id = parent;
        const prev = await queryClient.fetchQuery({ queryKey: ctKeys.test(id), queryFn: () => ctGet(id) }).catch(() => null);
        if (!prev || isRefused(prev)) break;
        out.push(...(prev.section_question_ids ?? []).flat());
        parent = prev.recipe.from_test;
    }
    return out;
}

async function cardsOf(scope: CtScope, ids: string[]): Promise<CtQuestion[] | null> {
    const out: CtQuestion[] = [];
    for (let i = 0; i < ids.length; i += CARDS_PER_CALL) {
        const page = await ctQuestions(scope, { ids: ids.slice(i, i + CARDS_PER_CALL) });
        if (isRefused(page)) return null;
        out.push(...page.questions);
    }
    return out;
}

function hubCategory(): string | null {
    try {
        return window.localStorage.getItem(HUB_CATEGORY_KEY);
    } catch {
        return null;
    }
}

/** Where the hand-off's spec waits; null when the browser blocks site data (reading the property can throw). */
function sessionStore(): Storage | null {
    try {
        return window.sessionStorage;
    } catch {
        return null;
    }
}

/** The exam screen's answer, kept for the hub: its chip shows it and "Build a test" skips the question next time. */
function rememberHubCategory(key: string): void {
    try {
        window.localStorage.setItem(HUB_CATEGORY_KEY, key);
    } catch {
        // Private mode: the exam screen is simply asked again next time.
    }
}

/** The shortcut's exam: the one the hub named, else the draft's, else the hub's last, else the biggest. */
function shortcutCategory(bank: CtBank, named: string | null, drafted: string[]): CtBankCategoryRef | null {
    const all = bankCategories(bank);
    const pick = (key: string | null | undefined) => (key ? all.find((c) => c.key === key) ?? null : null);
    return pick(named) ?? pick(drafted[0]) ?? pick(hubCategory()) ?? [...all].sort((a, b) => b.questions - a.questions)[0] ?? null;
}

const treeScope = (categories: string[], language: string): CtScope => ({
    categories,
    language,
    nodes: null,
    paper_types: null,
    years: null,
    papers: null,
    answer_types: null,
    history: "any",
});

/** A builder-change notice ("Sections were rebuilt for your new picks."), gone after 10 s. */
const MessageNotice = ({ message, onDone }: { message: CtBuilderMessage; onDone: (id: number) => void }) => {
    useEffect(() => {
        const t = setTimeout(() => onDone(message.id), MESSAGE_MS);
        return () => clearTimeout(t);
    }, [message.id, onDone]);
    return <Notice tone="info" text={message.text} />;
};

const BarSkeleton = () => (
    <div className="shrink-0 border-t border-border/60 bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2" aria-hidden="true">
        <div className="mx-auto flex w-full max-w-[688px] flex-col gap-2">
            <div className="flex h-8 items-center px-1">
                <Skeleton className="h-4 w-40" />
            </div>
            <Skeleton className="h-12 w-full rounded-xl" />
        </div>
    </div>
);

/** The frame with skeletons in it: the gate, the bank, or a shortcut still on its way. */
const LoadingFrame = ({ onRetry, loading = true }: { onRetry?: () => void; loading?: boolean }) => {
    const navigate = useNavigate();
    return (
        <BuilderFrame
            step="choose"
            direction="forward"
            examChip={{ label: "", onChange: null }}
            dirty={false}
            onLeave={() => navigate(ctRoutes.hub())}
            footer={<BarSkeleton />}
            receipt=""
        >
            <div className="space-y-4">
                <Skeleton className="h-7 w-3/4 max-w-sm" />
                <TreeSkeleton />
                {onRetry && <SlowHint loading={loading} onRetry={onRetry} />}
            </div>
        </BuilderFrame>
    );
};

const BuilderScreen = () => {
    const b = useBuilder();
    const { draft, bank, derived } = b;
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const location = useLocation();
    const queryClient = useQueryClient();
    const { toast } = useToast();
    const startFlow = useStartFlow();

    const raw = params.get("step");
    const quick = params.get("quick");
    const from = params.get("from");
    const categoryParam = params.get("category");
    const ask = params.get(ASK_URL_PARAM) === "1";

    const categories = bankCategories(bank);
    const multiExam = categories.length > 1;
    const validCats = draft.categories.filter((k) => categories.some((c) => c.key === k));

    const [restartStub, setRestartStub] = useState(false);
    const [askStartOver, setAskStartOver] = useState(false);
    const startOverButton = useRef<HTMLButtonElement>(null);

    // ── The shortcuts: ?quick=, ?from=, ?category=, ?ask=1 (read once, then removed) ──
    const [booting, setBooting] = useState(() => !!(quick || from || categoryParam || ask));
    const [bootFailed, setBootFailed] = useState(false);
    const [missingTest, setMissingTest] = useState(false);
    /** ?ask=1 with no spec to use: the saved draft is left alone and the page says so. */
    const [askMissed, setAskMissed] = useState(false);
    const [bootRound, setBootRound] = useState(0);
    const bootDone = useRef(-1);
    // The shortcut as the URL held it on arrival. While a failed shortcut waits
    // for Try again, the step guard below moves a fresh draft to the first step
    // and the URL loses its ?quick=/?from=, so the retry reads them from here.
    const arrival = useRef({ quick, from, category: categoryParam, ask, step: raw });

    // The "replaced" toast's Undo takes back the replace, and only that: the
    // provider's undo undoes whatever the last change is NOW, so once another
    // undoable change (Start over, a cleared filter) or an Undo has moved the
    // draft on, the toast's Undo would undo the wrong thing — the toast goes.
    const lastChange = useRef(draft.lastChange);
    lastChange.current = draft.lastChange;
    const replacedToast = useRef<{ dismiss: () => void } | null>(null);
    const undo = b.undo;
    const replaced = useCallback(() => {
        const shown = toast({
            title: "Started a new test. Your earlier choices were replaced.",
            duration: 6000,
            action: (
                <ToastAction
                    altText="Undo"
                    onClick={() => {
                        if (lastChange.current?.label === REPLACE_LABEL) undo();
                    }}
                >
                    Undo
                </ToastAction>
            ),
        });
        replacedToast.current = { dismiss: shown.dismiss };
    }, [toast, undo]);
    useEffect(() => {
        // Runs after the replace has rendered (its last change is then the replace's).
        if (replacedToast.current && draft.lastChange?.label !== REPLACE_LABEL) {
            replacedToast.current.dismiss();
            replacedToast.current = null;
        }
    }, [draft.lastChange]);

    useEffect(() => {
        if (!bank || bootDone.current === bootRound) return;
        bootDone.current = bootRound;
        const { quick, from, category: categoryParam, ask, step: arrivedOn } = arrival.current;
        if (!quick && !from && !categoryParam && !ask) {
            setBooting(false);
            return;
        }

        let landOn: CtStep | undefined = isCtStep(arrivedOn) ? arrivedOn : undefined;
        const stripParams = () => {
            // The hand-off's spec and ?ask=1 go together, once its boot has run.
            if (ask) removeHandoff(sessionStore());
            navigate(ctRoutes.builder({ step: landOn }), { replace: true });
        };

        const run = async (): Promise<void> => {
            if (ask) {
                // "See your test" in the window (contract 9.3). No spec (blocked storage,
                // a new tab, a link typed by hand), one that cannot be read, or one this
                // library can no longer honour: the saved draft stays exactly as it is, and
                // the page lands where ?step=setup lands, saying so. Every ending lands
                // there, whatever step the address named (or none: a link typed by hand).
                landOn = "setup";
                const spec = readHandoff(sessionStore());
                const known = !!spec && spec.categories.every((key) => findCategory(bank, key)?.languages.some((l) => l.code === spec.language));
                if (!spec || !known) {
                    setAskMissed(true);
                    return;
                }
                // The exams without filters and without nodes: a filter cannot make a chosen topic look gone.
                const scope = treeScope(spec.categories, spec.language);
                const tree = await queryClient.fetchQuery({ queryKey: ctKeys.tree(scope), queryFn: () => ctTree(scope), staleTime: TREE_STALE_MS });
                const result = isRefused(tree) ? null : askDraft(spec, { bank, tree, token: makeClientToken() });
                if (!result) {
                    setAskMissed(true);
                    return;
                }
                if (b.replaceDraft(result.draft, result.messages).replacedChanges) replaced();
                return;
            }
            if (quick) {
                const cat = shortcutCategory(bank, categoryParam, draft.categories);
                const language = cat ? defaultLanguage(bank, [cat.key]) : null;
                if (!cat || !language) return;
                const scope = treeScope([cat.key], language);
                const tree = await queryClient.fetchQuery({ queryKey: ctKeys.tree(scope), queryFn: () => ctTree(scope), staleTime: TREE_STALE_MS });
                if (isRefused(tree)) return;
                const result = quickDraft(quick, { bank, tree, category: cat.key, token: makeClientToken() });
                if (!result) {
                    // A subject row the bank no longer has (or a mangled link): the
                    // student wanted to pick something in this exam, so open the
                    // picking step on it rather than Set up over an old draft.
                    if (!hasChanges(draft)) b.setCategories([cat.key]);
                    landOn = "choose";
                    return;
                }
                if (b.replaceDraft(result.draft, result.messages).replacedChanges) replaced();
                return;
            }
            if (from) {
                // A test that is gone (deleted in another tab), someone else's, or a
                // mangled id: say so; the draft on the phone is left as it was.
                if (!isCtId(from)) {
                    setMissingTest(true);
                    return;
                }
                const test = await queryClient.fetchQuery({ queryKey: ctKeys.test(from), queryFn: () => ctGet(from) });
                if (isRefused(test)) {
                    if (test.reason !== "not_enabled") setMissingTest(true);
                    return;
                }
                // The recipe's exams without its filters: a topic a filter now empties still exists,
                // and only a topic that has really gone should be dropped and named.
                const scope = treeScope(test.recipe.scope.categories, test.recipe.scope.language);
                const tree = await queryClient.fetchQuery({ queryKey: ctKeys.tree(scope), queryFn: () => ctTree(scope), staleTime: TREE_STALE_MS });
                // The questions it had, and those of the tests it was itself built again
                // from: "questions you haven't had first" holds along the line, not only
                // for the last test. Then the left-out ids and all of those (Set up says
                // how many can be new): one look-up.
                const own = (test.section_question_ids ?? []).flat();
                const earlier = await earlierInLine(queryClient, test, own.length);
                const had = [...new Set([...own, ...earlier])].slice(0, PREFER_NOT_MAX);
                const ids = [...new Set([...(test.recipe.removed ?? []), ...had])];
                const cards = ids.length ? await cardsOf(test.recipe.scope, ids) : [];
                const result = recipeDraft(test, isRefused(tree) ? null : tree, bank, makeClientToken(), cards, earlier);
                if (b.replaceDraft(result.draft, result.messages).replacedChanges) replaced();
                return;
            }
            if (categoryParam && validCats.length === 0 && findCategory(bank, categoryParam)) b.setCategories([categoryParam]);
        };

        run()
            .then(() => {
                setBootFailed(false);
                stripParams();
            })
            .catch(() => setBootFailed(true))
            .finally(() => setBooting(false));
        // The shortcut is applied once per round, from the URL as it was on arrival.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bank, bootRound]);

    // ── Which step may be on screen (UX 4.9) ─────────────────────────────────
    const firstStep: CtStep = multiExam ? "exam" : "choose";
    const allowed = (): CtStep => {
        if (!isCtStep(raw)) return firstStep;
        if (raw === "exam") return multiExam ? "exam" : "choose";
        if (validCats.length === 0) return firstStep;
        if ((raw === "questions" || raw === "setup") && derived.zero) return "choose";
        return raw;
    };
    const needsAutoExam = !!bank && categories.length === 1 && validCats.length === 0;
    const settled = !!bank && !booting && !needsAutoExam && validCats.length === draft.categories.length;
    const step = settled ? allowed() : null;

    useEffect(() => {
        if (!bank || booting) return;
        // An exam that has left the bank since the draft was saved.
        if (validCats.length !== draft.categories.length) {
            b.setCategories(validCats);
            return;
        }
        // One exam in the bank: it is the exam, no question asked.
        if (needsAutoExam) {
            b.setCategories([categories[0].key]);
            return;
        }
        // A hand-off whose read failed keeps ?ask=1 (and its spec) while it waits for Try again, so a reload finds it too.
        if (step && step !== raw) navigate(ctRoutes.builder({ step, ask: ask && bootFailed }), { replace: true });
        // b.setCategories changes identity with the draft; the values below are what decide.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bank, booting, validCats.join(","), draft.categories.join(","), needsAutoExam, step, raw, ask, bootFailed]);

    // ── Slide direction: forward unless the step went back ───────────────────
    const [motion, setMotion] = useState<{ step: CtStep | null; direction: "forward" | "back" }>({ step, direction: "forward" });
    if (step && motion.step !== step) {
        setMotion({ step, direction: motion.step && ORDER[step] < ORDER[motion.step] ? "back" : "forward" });
    }

    // A step entry remembers the step it was opened from. The bar's Back then steps
    // back through history when the entry behind is that step, instead of pushing
    // it again: otherwise Back on Your test followed by the phone's own back would
    // land on Your test once more — "back" walking the student forward.
    const cameFrom = (location.state as { ctFrom?: unknown } | null)?.ctFrom;
    const go = (next: CtStep) => navigate(ctRoutes.builder({ step: next }), { state: { ctFrom: step } });
    const goBack = (to: CtStep) => {
        if (cameFrom === to) navigate(-1);
        else go(to);
    };

    if (!bank || booting || !step || step !== raw) {
        if (!bank && b.error != null) {
            return (
                <BuilderFrame
                    step="choose"
                    direction="forward"
                    examChip={{ label: "", onChange: null }}
                    dirty={false}
                    onLeave={() => navigate(ctRoutes.hub())}
                    footer={<BarSkeleton />}
                    receipt=""
                >
                    <Notice tone="error" text="Something went wrong. Your choices are kept." actions={[{ label: "Try again", onClick: b.retry }]} />
                </BuilderFrame>
            );
        }
        return <LoadingFrame onRetry={b.retry} loading={!bank || booting} />;
    }

    // The question list has no Back of its own: its one button, "Done", is the way back.
    const back: CtStep | null = step === "setup" ? "choose" : step === "choose" && multiExam ? "exam" : null;
    /** Where the question list was opened from, and so where "Done" returns to. */
    const listReturn: CtStep = cameFrom === "choose" ? "choose" : "setup";

    // While the create is in flight the bar says so, whatever the provider has caught up with.
    const bar =
        startFlow.pending && !b.bar.primary.busy
            ? { ...b.bar, receipt: "Building your test…", primary: { ...b.bar.primary, busy: true, disabled: true } }
            : b.bar;

    const onPrimary = () => {
        switch (bar.primary.action) {
            case "next": {
                if (step === "questions") {
                    goBack(listReturn);
                    break;
                }
                // One exam ticked on the exam screen: that is the student's exam, here and on the hub.
                if (step === "exam" && validCats.length === 1) rememberHubCategory(validCats[0]);
                const next = NEXT[step];
                if (next) go(next);
                break;
            }
            case "clear-filters":
                b.clearFilters();
                break;
            case "my-tests":
                navigate(ctRoutes.hub());
                break;
            case "retry":
                b.retry();
                break;
            case "start":
                startFlow.start();
                break;
        }
    };

    // Thin and zero (UX 4.5) are the steps' own: in the body, at the top of what
    // the student is editing (BodyNotices). The bar holds the receipt and the buttons.

    const top = (
        <>
            {bootFailed && (
                <Notice
                    tone="error"
                    text="Something went wrong. Your choices are kept."
                    actions={[
                        {
                            label: "Try again",
                            onClick: () => {
                                setBooting(true);
                                setBootRound((r) => r + 1);
                            },
                        },
                    ]}
                />
            )}
            {/* The test page's own words for a test that is not there. */}
            {missingTest && <Notice tone="amber" text="We couldn't find that test." />}
            {askMissed && <Notice tone="amber" text={handoffNoSpec} />}
            {b.restoredLine && (
                <Notice
                    tone="info"
                    text={b.restoredLine}
                    actions={[
                        {
                            // One verb for it (UX 12 rule 2): the link at the foot of the step says the same.
                            label: "Start over",
                            onClick: () => {
                                b.startOver();
                                setRestartStub(true);
                            },
                        },
                    ]}
                />
            )}
            {restartStub && draft.lastChange?.label === "Start over" && (
                <UndoStub
                    label="Started a new test"
                    onUndo={() => {
                        b.undo();
                        setRestartStub(false);
                    }}
                    onExpire={() => setRestartStub(false)}
                />
            )}
            {/* Set up words its own messages, beside the controls they changed. */}
            {step !== "setup" && b.messages.map((m) => <MessageNotice key={m.id} message={m} onDone={b.dismissMessage} />)}
        </>
    );

    const hasTop = bootFailed || missingTest || askMissed || !!b.restoredLine || restartStub || (step !== "setup" && b.messages.length > 0);

    // Before the first tree, every count is a 0 the bank does not hold ("Everything
    // in SSC MTS · 0 questions"): the bar shimmers in its place (UX 5, Loading) — unless
    // it has something to say about the wait itself (slow, or failed with Try again).
    const firstTree = step !== "exam" && !b.tree && !b.slow && b.error == null && !startFlow.pending;
    const footer = firstTree ? (
        <BarSkeleton />
    ) : (
        <TestBar
            bar={bar}
            showBack={!!back}
            onBack={() => back && goBack(back)}
            onPrimary={onPrimary}
            errorLine={startFlow.errorLine}
            onRetryError={startFlow.retry}
        />
    );

    // "Start over" lives under the two steps a student edits (it used to hide in
    // the bar's drawer): only when there is something to start over from — a tick,
    // a filter, a question always included or left out, or a setting.
    const canStartOver = (step === "choose" || step === "setup") && !isPristine(draft);

    return (
        <>
            <BuilderFrame
                step={step}
                direction={motion.direction}
                examChip={{
                    label: derived.categoryLabel || "Which exam?",
                    onChange: multiExam && step !== "exam" ? () => go("exam") : null,
                }}
                dirty={hasChanges(draft)}
                onLeave={() => navigate(ctRoutes.hub())}
                top={hasTop ? top : null}
                footer={footer}
                receipt={bar.receipt}
            >
                {step === "exam" && <StepExam />}
                {step === "choose" && <StepChoose />}
                {step === "questions" && <StepQuestions />}
                {step === "setup" && <StepSetup />}
                {canStartOver && (
                    <div className="mt-6 border-t border-border/60 pt-2">
                        <button
                            ref={startOverButton}
                            type="button"
                            onClick={() => setAskStartOver(true)}
                            className="-ml-3 inline-flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
                        >
                            <RotateCcw aria-hidden="true" className="h-4 w-4" />
                            Start over
                        </button>
                    </div>
                )}
            </BuilderFrame>

            <AlertDialog open={askStartOver} onOpenChange={setAskStartOver}>
                <AlertDialogContent
                    className="w-[calc(100%-2rem)] rounded-2xl"
                    onCloseAutoFocus={(e) => {
                        // Opened by a plain button, not a Radix trigger: hand focus back to it —
                        // or, once everything is cleared and the button has gone, to the step's heading.
                        e.preventDefault();
                        const target = startOverButton.current ?? document.querySelector<HTMLElement>("[data-step-heading]");
                        target?.focus({ preventScroll: true });
                    }}
                >
                    <AlertDialogHeader>
                        <AlertDialogTitle>Start over?</AlertDialogTitle>
                        <AlertDialogDescription>Everything you picked and set for this test will be cleared.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 rounded-xl hover:bg-background hover:text-foreground [@media(hover:hover)]:hover:bg-muted">Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11 rounded-xl bg-[#6C3EF4] text-white hover:bg-[#5B2FE3]"
                            onClick={() => {
                                // The button sits at the foot of the step; its Undo appears at the top.
                                const body = startOverButton.current?.closest<HTMLElement>("[data-builder-body]");
                                b.startOver();
                                setRestartStub(true);
                                if (body) requestAnimationFrame(() => (body.scrollTop = 0));
                            }}
                        >
                            Start over
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {startFlow.overlays}
        </>
    );
};

/** A read the screen is using came back "switched off": a refusal, or the bank's own `enabled: false`. */
function serverSaysOff(queryClient: QueryClient): boolean {
    return queryClient
        .getQueryCache()
        .findAll({ queryKey: ctKeys.all })
        .some((query) => {
            if (query.getObserversCount() === 0) return false;
            const data = query.state.data as { ok?: boolean; reason?: string; enabled?: boolean } | undefined;
            return !!data && ((data.ok === false && data.reason === "not_enabled") || data.enabled === false);
        });
}

/**
 * The settings row is read once and kept for minutes, so a switch-off while a
 * student is building shows first as the server refusing a read (the tree after
 * a filter change, the next page of questions). Any such answer turns the whole
 * builder into the paused screen (UX 5, "Feature off"), as a fresh visit would,
 * instead of an empty tree over "0 questions". It latches: the steps that
 * asked unmount with it, and the screen must not flicker back. The draft stays on
 * the phone. A refused create is the start flow's own dialog (choices kept).
 */
function useServerPaused(): boolean {
    const queryClient = useQueryClient();
    const off = useSyncExternalStore(
        (notify) => queryClient.getQueryCache().subscribe(notify),
        () => serverSaysOff(queryClient),
    );
    const [latched, setLatched] = useState(false);
    if (off && !latched) setLatched(true);
    return off || latched;
}

const CustomTestBuilder = () => {
    const gate = useCustomTestsGate();
    const paused = useServerPaused();
    const { role, loading } = useUserRole();
    const [params] = useSearchParams();
    const raw = params.get("step");
    const ctRole: CtRole | null = loading ? null : role ?? "guest";

    return (
        <>
            <SEO
                title="Build a test | MockSetu"
                description="Pick topics from real exam papers, choose how many and how long."
                path="/custom-tests/new"
                noindex
            />
            <StudentOnly gate={paused && gate.state !== "absent" ? { state: "off" } : gate} role={ctRole} fallback={<LoadingFrame />}>
                <BuilderProvider step={isCtStep(raw) ? raw : "choose"}>
                    <BuilderScreen />
                </BuilderProvider>
            </StudentOnly>
        </>
    );
};

export default CustomTestBuilder;
