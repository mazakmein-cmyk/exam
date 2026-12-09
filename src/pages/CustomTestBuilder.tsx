/**
 * CustomTestBuilder — /custom-tests/new?step=exam|choose|questions|setup
 * (docs/custom-tests-ux.md 3.3–3.9, 4.9, 4.12).
 *
 * The student builds a test in three numbered steps — Choose → Questions →
 * Set up — inside one frame with one pinned bar. The draft lives in
 * BuilderProvider (kept on the phone for the day); this page decides which
 * step is on screen, wires the bar's primary button to what it says, and
 * turns the hub's shortcuts into a filled-in draft.
 *
 *   ?step=…            the step. A step that is not allowed yet (no exam,
 *                      nothing matches) is replaced by the first one that is:
 *                      "exam" when the bank holds more than one exam, else
 *                      "choose" (UX 4.9).
 *   ?quick=quick10 | subject:<key>   a Start fast row (UX 4.11)
 *   ?from=<testId>     "New questions, same recipe"
 *   ?category=<key>    the hub chip's exam, ticked for a fresh draft
 *
 * The three shortcut parameters are read once, turned into the draft, and
 * removed from the URL with `replace`, so Back and a reload do not apply them
 * a second time. When the draft they replace had choices in it, a toast says
 * so and offers Undo.
 *
 * Steps 2 and 3 belong to the other half of the builder (StepQuestions,
 * StepSetup, StartButton); they take no props and read the same draft.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import SEO from "@/components/SEO";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/use-user-role";
import { Notice, SlowHint, StudentOnly, TreeSkeleton, UndoStub } from "@/components/customTests/kit";
import { BuilderProvider, useBuilder } from "@/components/customTests/builder/BuilderProvider";
import type { CtBuilderMessage } from "@/components/customTests/builder/BuilderProvider";
import BuilderFrame from "@/components/customTests/builder/BuilderFrame";
import TestBar, { BarButtons } from "@/components/customTests/builder/TestBar";
import RecipeList from "@/components/customTests/builder/RecipeList";
import StepExam from "@/components/customTests/builder/StepExam";
import StepChoose from "@/components/customTests/builder/StepChoose";
import { StepQuestions } from "@/components/customTests/builder/StepQuestions";
import { StepSetup } from "@/components/customTests/builder/StepSetup";
import { useStartFlow } from "@/components/customTests/builder/StartButton";
import { ctKeys, useCustomTestsGate } from "@/hooks/use-custom-tests";
import { ctGet, ctQuestions, ctTree, isRefused } from "@/lib/customTests/api";
import { hasChanges, makeClientToken, PREFER_NOT_MAX } from "@/lib/customTests/draft";
import { quickDraft, recipeDraft } from "@/lib/customTests/quick";
import { bankCategories, defaultLanguage, findCategory } from "@/lib/customTests/tree";
import type { CtBankCategoryRef } from "@/lib/customTests/tree";
import { ctRoutes, isCtId, isCtStep } from "@/lib/customTests/routes";
import type { CtStep } from "@/lib/customTests/routes";
import type { CtBank, CtQuestion, CtRole, CtScope, CtTestDetail } from "@/lib/customTests/types";

const ORDER: Record<CtStep, number> = { exam: 0, choose: 1, questions: 2, setup: 3 };
const NEXT: Record<CtStep, CtStep | null> = { exam: "choose", choose: "questions", questions: "setup", setup: null };
/** The hub's chip remembers the exam it last showed (UX 3.1). */
const HUB_CATEGORY_KEY = "ct-hub-cat";
const MESSAGE_MS = 10_000;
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

function useMinWidth(px: number): boolean {
    const query = `(min-width: ${px}px)`;
    const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
    const [on, setOn] = useState(read);
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const mql = window.matchMedia(query);
        const change = () => setOn(mql.matches);
        change();
        mql.addEventListener?.("change", change);
        return () => mql.removeEventListener?.("change", change);
    }, [query]);
    return on;
}

function hubCategory(): string | null {
    try {
        return window.localStorage.getItem(HUB_CATEGORY_KEY);
    } catch {
        return null;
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
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-2">
            <div className="flex h-11 items-center gap-2 px-1">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-10" />
            </div>
            <div className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0" />
                <Skeleton className="h-12 flex-1 rounded-xl" />
            </div>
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
            wide={false}
            footer={<BarSkeleton />}
            rail={null}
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
    const wide = useMinWidth(1280);

    const raw = params.get("step");
    const quick = params.get("quick");
    const from = params.get("from");
    const categoryParam = params.get("category");

    const categories = bankCategories(bank);
    const multiExam = categories.length > 1;
    const validCats = draft.categories.filter((k) => categories.some((c) => c.key === k));

    const [recipeOpen, setRecipeOpen] = useState(false);
    // Where focus goes when the recipe drawer closes: the control that opened it.
    // The drawer has no Radix trigger, so without this focus falls to the page body.
    const recipeOpener = useRef<HTMLElement | null>(null);
    const [restartStub, setRestartStub] = useState(false);

    // ── The shortcuts: ?quick=, ?from=, ?category= (read once, then removed) ──
    const [booting, setBooting] = useState(() => !!(quick || from || categoryParam));
    const [bootFailed, setBootFailed] = useState(false);
    const [missingTest, setMissingTest] = useState(false);
    const [bootRound, setBootRound] = useState(0);
    const bootDone = useRef(-1);
    // The shortcut as the URL held it on arrival. While a failed shortcut waits
    // for Try again, the step guard below moves a fresh draft to the first step
    // and the URL loses its ?quick=/?from=, so the retry reads them from here.
    const arrival = useRef({ quick, from, category: categoryParam, step: raw });

    const replaced = useCallback(
        () =>
            toast({
                title: "Started a new test. Your earlier choices were replaced.",
                duration: 6000,
                action: (
                    <ToastAction altText="Undo" onClick={b.undo}>
                        Undo
                    </ToastAction>
                ),
            }),
        [toast, b.undo],
    );

    useEffect(() => {
        if (!bank || bootDone.current === bootRound) return;
        bootDone.current = bootRound;
        const { quick, from, category: categoryParam, step: arrivedOn } = arrival.current;
        if (!quick && !from && !categoryParam) {
            setBooting(false);
            return;
        }

        let landOn: CtStep | undefined = isCtStep(arrivedOn) ? arrivedOn : undefined;
        const stripParams = () => navigate(ctRoutes.builder({ step: landOn }), { replace: true });

        const run = async (): Promise<void> => {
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
        if (step && step !== raw) navigate(ctRoutes.builder({ step }), { replace: true });
        // b.setCategories changes identity with the draft; the values below are what decide.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bank, booting, validCats.join(","), draft.categories.join(","), needsAutoExam, step, raw]);

    // ── Slide direction: forward unless the step went back ───────────────────
    const [motion, setMotion] = useState<{ step: CtStep | null; direction: "forward" | "back" }>({ step, direction: "forward" });
    if (step && motion.step !== step) {
        setMotion({ step, direction: motion.step && ORDER[step] < ORDER[motion.step] ? "back" : "forward" });
    }

    // A step entry remembers the step it was opened from. The bar's ‹ then steps
    // back through history when the entry behind is that step, instead of pushing
    // it again: otherwise ‹ on Set up followed by the phone's own back would land
    // on Set up once more — "back" walking the student forward.
    const go = (next: CtStep) => navigate(ctRoutes.builder({ step: next }), { state: { ctFrom: step } });
    const goBack = (to: CtStep) => {
        if ((location.state as { ctFrom?: unknown } | null)?.ctFrom === to) navigate(-1);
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
                    wide={false}
                    footer={<BarSkeleton />}
                    rail={null}
                    receipt=""
                >
                    <Notice tone="error" text="Something went wrong. Your choices are kept." actions={[{ label: "Try again", onClick: b.retry }]} />
                </BuilderFrame>
            );
        }
        return <LoadingFrame onRetry={b.retry} loading={!bank || booting} />;
    }

    const back: CtStep | null = step === "setup" ? "questions" : step === "questions" ? "choose" : step === "choose" && multiExam ? "exam" : null;

    // While the create is in flight the bar says so, whatever the provider has caught up with.
    const bar =
        startFlow.pending && !b.bar.primary.busy
            ? { ...b.bar, receipt: "Building your test…", primary: { ...b.bar.primary, busy: true, disabled: true } }
            : b.bar;

    const onPrimary = () => {
        switch (bar.primary.action) {
            case "next": {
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

    // "(View)" and "(Review pins)" open step 2 on that list (?view=pinned|removed);
    // on step 2 already, they switch its list without adding a history entry.
    const fromRecipe = (target: CtStep, view?: "pinned" | "removed") => {
        // Leaving for another step: the new step's heading takes focus, not the receipt.
        recipeOpener.current = null;
        setRecipeOpen(false);
        if (target !== step) navigate(ctRoutes.builder({ step: target, view }), { state: { ctFrom: step } });
        else if (view) navigate(ctRoutes.builder({ step: target, view }), { replace: true, state: location.state });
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
            {b.restoredLine && (
                <Notice
                    tone="info"
                    text={b.restoredLine}
                    actions={[
                        {
                            label: "Start fresh",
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

    const hasTop = bootFailed || missingTest || !!b.restoredLine || restartStub || (step !== "setup" && b.messages.length > 0);

    // Before the first tree, every count is a 0 the bank does not hold ("See 0
    // questions →"): the bar shimmers in its place (UX 5, Loading) — unless it has
    // something to say about the wait itself (slow, or failed with Try again).
    const firstTree = step !== "exam" && !b.tree && !b.slow && b.error == null && !startFlow.pending;
    const footer = firstTree ? (
        <BarSkeleton />
    ) : (
        <>
            <TestBar
                bar={bar}
                showBack={!!back}
                onBack={() => back && goBack(back)}
                onPrimary={onPrimary}
                onOpenRecipe={() => {
                    recipeOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    setRecipeOpen(true);
                }}
                recipeOpen={recipeOpen}
                errorLine={startFlow.errorLine}
                onRetryError={startFlow.retry}
            />
        </>
    );

    const rail = (
        <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5">
                <h2 className="font-display text-lg font-bold text-foreground">Your test</h2>
                <p className={`mt-1 text-sm font-medium tabular-nums ${bar.tone === "thin" ? "text-[hsl(38_92%_30%)]" : "text-muted-foreground"} ${bar.tone === "counting" ? "opacity-50" : ""}`}>
                    {firstTree ? <span aria-hidden="true" className="mt-1 block h-4 w-40 animate-pulse rounded-md bg-muted" /> : bar.receipt}
                </p>
                {/* "3 new tests left today" qualifies the receipt: it sits with it, not with the buttons. */}
                {!firstTree && bar.extraLine && <p className="mt-0.5 text-xs font-medium tabular-nums text-muted-foreground">{bar.extraLine}</p>}
                <RecipeList step={step} multiExam={multiExam} onNavigate={fromRecipe} className="mt-3" />
            </div>
            <div className="shrink-0 space-y-3 border-t border-border/60 bg-card px-5 py-4">
                {firstTree ? (
                    <Skeleton aria-hidden="true" className="h-12 w-full rounded-xl" />
                ) : (
                    <BarButtons primary={bar.primary} showBack={!!back} onBack={() => back && goBack(back)} onPrimary={onPrimary} />
                )}
                {startFlow.errorLine && (
                    <div role="alert" className="flex items-center justify-between gap-3">
                        <p className="min-w-0 text-xs font-medium text-[hsl(0_72%_38%)]">{startFlow.errorLine}</p>
                        <button
                            type="button"
                            onClick={startFlow.retry}
                            className="h-11 shrink-0 rounded-xl border border-input px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            Try again
                        </button>
                    </div>
                )}
            </div>
        </>
    );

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
                wide={wide}
                top={hasTop ? top : null}
                footer={footer}
                rail={rail}
                receipt={bar.receipt}
            >
                {step === "exam" && <StepExam />}
                {step === "choose" && <StepChoose />}
                {step === "questions" && <StepQuestions />}
                {step === "setup" && <StepSetup />}
            </BuilderFrame>

            {/* The recipe below 1280 px. From 1280 it is the rail, never both. */}
            {!wide && (
                // autoFocus: vaul leaves focus behind the overlay unless asked, and a
                // keyboard user would be stranded on a hidden page (UX 8: drawers trap focus).
                <Drawer open={recipeOpen} onOpenChange={setRecipeOpen} shouldScaleBackground={false} autoFocus>
                    <DrawerContent
                        className="flex max-h-[88vh] flex-col bg-card"
                        onCloseAutoFocus={(e) => {
                            e.preventDefault();
                            recipeOpener.current?.focus({ preventScroll: true });
                        }}
                    >
                        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                            <DrawerTitle className="font-display text-lg font-bold text-foreground">Your test</DrawerTitle>
                            <button
                                type="button"
                                onClick={() => setRecipeOpen(false)}
                                aria-label="Close"
                                className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <X aria-hidden="true" className="h-5 w-5" />
                            </button>
                        </div>
                        <DrawerDescription className="sr-only">{bar.receipt}</DrawerDescription>
                        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-1">
                            <RecipeList step={step} multiExam={multiExam} onNavigate={fromRecipe} />
                        </div>
                    </DrawerContent>
                </Drawer>
            )}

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
 * instead of an empty tree over "See 0 questions". It latches: the steps that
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
