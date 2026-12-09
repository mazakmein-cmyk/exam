/**
 * RunnerScreen — a sitting of a custom test, on the mock simulator's CBT
 * screen (docs/custom-tests-ux.md 3.12–3.14, 4.13, 8).
 *
 * Everything that changes the sitting goes through the RunnerEngine; this
 * component only lays the pieces out and decides what each button means:
 *
 *   exam mode      Save & Next; on the last question it reads "Submit test"
 *                  (or, with a clock per section, "Finish section") and opens it.
 *                  Before the last section the palette also holds "Submit whole
 *                  test": the same dialog, saying which sections stay unopened.
 *   practice mode  one primary whose words follow the question's phase:
 *                  Skip › → Check answer → Checking… → Next question › (the
 *                  last question's Skip / Next read "Submit test" too). Until
 *                  the first check a line says how checking works.
 *   the clock      at zero the engine submits (time up) or, per section,
 *                  shows the section screen; the screen just follows.
 *
 * Keyboard and screen readers (UX 8): native radio and tick rows for the
 * options (arrows, Space), dialogs and the sheet trap and return focus and
 * close on Esc, the palette's tiles are named "Question 7, answered, marked
 * for review", the practice verdict is a status, and the clock is quiet
 * except at 5 minutes, 1 minute and a change of section.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
    canAnswer,
    canClear,
    pendingCount,
    practicePhase,
    practicePrimaryLabel,
    practiceTally,
    questionAt,
    questionNumber,
    questionStatus,
    sectionAccess,
    sectionCounts,
    step,
    submitSummary,
    tileLabel,
    totalQuestions,
    unopenedSections,
} from "@/lib/customTests/runnerState";
import type { CtPosition, CtRunnerState } from "@/lib/customTests/runnerState";
import { shortName } from "@/lib/customTests/names";
import type { CtStartPayload } from "@/lib/customTests/types";
import { Button } from "@/components/ui/button";
import { RunnerSkeleton } from "@/components/customTests/kit";
import FinishSectionDialog from "./FinishSectionDialog";
import LeaveGuard from "./LeaveGuard";
import { PaletteColumn, PaletteSheet } from "./PaletteSheet";
import type { PaletteContentProps } from "./PaletteSheet";
import PracticeBand from "./PracticeBand";
import QuestionPane from "./QuestionPane";
import RunnerBar from "./RunnerBar";
import RunnerFrame from "./RunnerFrame";
import RunnerHeader from "./RunnerHeader";
import SectionChangeScreen from "./SectionChangeScreen";
import SectionTabRow from "./SectionTabRow";
import type { SectionTab } from "./SectionTabRow";
import SubmitDialog from "./SubmitDialog";
import TimeUpScreen from "./TimeUpScreen";
import { checkRefused } from "./runnerEngine";
import type { RunnerExit, RunnerView } from "./runnerEngine";
import { RUNNER_COPY, keyParts, sourceLine } from "./runnerText";
import { useMinWidth, useRemaining, useRunner } from "./useRunner";

export type RunnerScreenProps = {
    payload: CtStartPayload;
    testId: string;
    onExit: (exit: RunnerExit) => void;
    /** The client time the payload's server_now describes; the clock's offset is taken against it. */
    receivedAt?: number;
};

/** The header on its own, so only it re-renders with the clock each second. */
const LiveHeader = ({ title, view }: { title: string; view: RunnerView }) => {
    const { state, phase } = view;
    const remaining = useRemaining(state, state.timing !== "none");
    const section = state.timing === "sections" ? state.sections[state.sectionIndex] : null;
    return (
        <RunnerHeader
            title={title}
            remaining={phase.kind === "time-up" && remaining !== null ? 0 : remaining}
            clockFor={section ? section.name : null}
            status={view.savedFlash ? "saved" : view.offline ? "offline" : null}
        />
    );
};

/** The section screen's live "Its timer has started: 19:51 left". */
const SectionScreen = ({ view, onGo, onSubmitInstead }: { view: RunnerView; onGo: () => void; onSubmitInstead: () => void }) => {
    const { state, phase } = view;
    const remaining = useRemaining(state, phase.kind === "section");
    if (phase.kind !== "section") return null;
    const finished = state.sections[phase.finished];
    const counts = sectionCounts(state, phase.finished);
    const moved = state.sectionIndex > phase.finished;
    const nextSection = moved ? state.sections[state.sectionIndex] : null;
    const isLast = state.sectionIndex >= state.sections.length - 1;
    const emptyLast = !!nextSection && nextSection.questions.length === 0 && isLast;
    return (
        <SectionChangeScreen
            reason={phase.reason}
            finishedName={finished?.name ?? ""}
            counts={counts}
            next={nextSection ? { number: state.sectionIndex + 1, of: state.sections.length, name: nextSection.name, count: nextSection.questions.length } : null}
            remaining={remaining}
            syncing={phase.syncing}
            onGo={onGo}
            onSubmitInstead={emptyLast && !phase.syncing ? onSubmitInstead : null}
        />
    );
};

/** The submit dialog's counts and its live "You have 3:47 left." */
const LiveSubmitDialog = ({
    view,
    open,
    onOpenChange,
    onSubmit,
    onGoTo,
    onCloseAutoFocus,
}: {
    view: RunnerView;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: () => void;
    onGoTo: (pos: CtPosition) => void;
    onCloseAutoFocus: (event: Event) => void;
}) => {
    const remaining = useRemaining(view.state, open && view.state.timing !== "none");
    const summary = useMemo(() => submitSummary(view.state), [view.state]);
    const unopened = useMemo(() => unopenedSections(view.state), [view.state]);
    // A timer for each section with sections still to come: handing in now ends the whole test early.
    const whole = view.state.timing === "sections" && view.state.sectionIndex < view.state.sections.length - 1;
    return (
        <SubmitDialog
            open={open}
            onOpenChange={onOpenChange}
            summary={summary}
            remaining={view.state.timing === "none" ? null : remaining}
            whole={whole}
            unopened={unopened}
            status={view.submitStatus}
            onSubmit={onSubmit}
            onGoTo={onGoTo}
            onCloseAutoFocus={onCloseAutoFocus}
        />
    );
};

function paletteTiles(state: CtRunnerState): PaletteContentProps["tiles"] {
    const section = state.current.section;
    return (state.sections[section]?.questions ?? []).map((q, index) => {
        const status = questionStatus(state, q.id);
        const number = questionNumber(state, { section, index });
        return {
            id: q.id,
            number,
            index,
            tone: status.tone,
            answered: status.answered,
            marked: status.marked,
            label: tileLabel(number, status),
            current: index === state.current.index,
            verdict: status.checked ? status.verdict : null,
        };
    });
}

const RunnerScreen = ({ payload, testId, onExit, receivedAt }: RunnerScreenProps) => {
    const { engine, view } = useRunner(payload, testId, onExit, receivedAt);
    const { state, phase } = view;
    const wide = useMinWidth(1024);
    const headingId = useId();
    const scrollRef = useRef<HTMLDivElement>(null);
    const bandRef = useRef<HTMLDivElement>(null);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [submitOpen, setSubmitOpen] = useState(false);
    const [finishOpen, setFinishOpen] = useState(false);

    const question = questionAt(state);
    const answer = question ? state.answers[question.id] : undefined;
    const practice = state.mode === "practice";
    const sectional = state.timing === "sections";
    const lastSection = state.sectionIndex >= state.sections.length - 1;
    const endsInFinish = sectional && !lastSection;
    const total = totalQuestions(state);

    // A new question starts at its top.
    useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [question?.id]);

    // The clock took over (section screen, time up): nothing else stays open. The
    // submit dialog goes too: before the last section it names the sections still
    // unopened, and the clock has just opened one. (The section screen's own
    // "Submit test", for an empty last section, opens it after this has run.)
    useEffect(() => {
        if (phase.kind === "running") return;
        setPaletteOpen(false);
        setFinishOpen(false);
        setSubmitOpen(false);
    }, [phase.kind]);

    // Leaving with answers this phone has not had acknowledged: the browser asks.
    const unsaved = pendingCount(state) > 0 || state.inFlight !== null || phase.kind === "time-up";
    useEffect(() => {
        if (!unsaved) return;
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [unsaved]);

    // ── focus, as UX 8 asks: a dialog or the sheet gives focus back on close ──
    // Radix returns it to a Trigger, and these open from code (Save & Next on the
    // last question, the palette's foot), so without this a keyboard student's
    // focus fell to the page. The opener is remembered when one opens, unless
    // focus is inside another dialog that is closing (the sheet's Submit test):
    // then the earlier opener (Palette) is the one to go back to.
    const opener = useRef<HTMLElement | null>(null);
    const rememberOpener = useCallback(() => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return;
        if (active.closest("[role=dialog], [role=alertdialog]")) return;
        opener.current = active;
    }, []);
    /** "Go to them" or a palette tile took the student to a question: focus lands on it. */
    const focusQuestion = useRef(false);
    const phaseKind = useRef(phase.kind);
    phaseKind.current = phase.kind;
    const returnFocus = useCallback(
        (event: Event) => {
            event.preventDefault();
            // The clock took over: the section or time-up screen has put focus on its heading.
            if (phaseKind.current !== "running") return;
            // The sheet closed to open the submit dialog: focus is that dialog's now.
            if (document.querySelector("[role=dialog][data-state=open], [role=alertdialog][data-state=open]")) return;
            const toQuestion = focusQuestion.current;
            focusQuestion.current = false;
            const heading = document.getElementById(headingId);
            const back = opener.current;
            if (!toQuestion && back?.isConnected) back.focus({ preventScroll: true });
            else heading?.focus({ preventScroll: true });
        },
        [headingId],
    );

    const openSubmit = useCallback(() => {
        rememberOpener();
        engine.openSubmit();
        setSubmitOpen(true);
    }, [engine, rememberOpener]);
    const openFinish = useCallback(() => {
        rememberOpener();
        engine.openFinish();
        setFinishOpen(true);
    }, [engine, rememberOpener]);
    const openPalette = useCallback(() => {
        rememberOpener();
        setPaletteOpen(true);
    }, [rememberOpener]);
    /** Past the last question that can be reached: hand in, or finish the section. */
    const atEnd = useCallback(() => (endsInFinish ? openFinish() : openSubmit()), [endsInFinish, openFinish, openSubmit]);
    const advance = useCallback(() => {
        if (!engine.next()) atEnd();
    }, [engine, atEnd]);

    const jump = useCallback(
        (pos: CtPosition) => {
            focusQuestion.current = true;
            setSubmitOpen(false);
            engine.go(pos);
        },
        [engine],
    );

    // ── what the question column holds in each phase ────────────────────────
    let body: ReactNode;
    /** Which practice band is under the question, if any: a new one is scrolled into view. */
    let bandKind: "gone" | "right" | "wrong" | "refused" | "failed" | null = null;
    let tabRow: ReactNode = null;
    let bar: ReactNode = null;
    let palette: PaletteContentProps | null = null;

    if (phase.kind === "time-up") {
        body = <TimeUpScreen status={phase.status} onRetry={() => void engine.retryTimeUp()} />;
    } else if (phase.kind === "section") {
        body = <SectionScreen view={view} onGo={engine.enterNextSection} onSubmitInstead={openSubmit} />;
    } else {
        const status = question ? questionStatus(state, question.id) : null;
        const gone = question ? !!view.gone[question.id] : false;
        const rawPhase = question ? practicePhase(state, question.id) : "skip";
        // A check the server refused for this very answer is not offered again: the student moves on, or changes it.
        const refusedHere = !!question && rawPhase === "failed" && !!status?.answered && checkRefused(view, question.id, answer?.a);
        // A failed check whose answer was then cleared has nothing left to check: it is a skip again.
        const shownPhase = gone || refusedHere ? "next" : rawPhase === "failed" && !status?.answered ? "skip" : rawPhase;

        // On the last question it can reach, moving on means handing in (or finishing
        // the section): the button says so rather than "Save & Next" (UX 12 rules 5, 11).
        const lastHere = !!question && step(state, "next") === null;
        const endLabel = endsInFinish ? RUNNER_COPY.finishSection : RUNNER_COPY.submitTest;
        let primaryLabel: string = lastHere ? endLabel : RUNNER_COPY.saveNext;
        let onPrimary = advance;
        let primaryTone: "filled" | "quiet" = "filled";
        if (practice) {
            // A failed check: the primary itself is "Try again" (the band keeps only a
            // quiet Next question ›), rather than a purple "Check answer" beside a band's Try again.
            primaryLabel = shownPhase === "failed" ? RUNNER_COPY.tryAgain : practicePrimaryLabel(shownPhase);
            if (lastHere && (shownPhase === "skip" || shownPhase === "next")) primaryLabel = endLabel;
            onPrimary = shownPhase === "check" || shownPhase === "failed" ? () => void engine.check() : advance;
            // Skip › on a fresh question is not what the student came to do: a tint, not a fill.
            if (shownPhase === "skip") primaryTone = "quiet";
        }

        let band: ReactNode = null;
        if (practice && question) {
            if (gone) {
                band = <PracticeBand phase="gone" onNext={advance} />;
                bandKind = "gone";
            } else if (answer?.x) {
                bandKind = answer.k === true ? "right" : "wrong";
                const source = sourceLine(question);
                if (answer.k === true) {
                    const tally = practiceTally(state);
                    band = <PracticeBand phase="right" right={tally.right} checked={tally.checked} source={source} />;
                } else {
                    const key = keyParts(question, answer.c ?? null);
                    band = <PracticeBand phase="wrong" keyParts={key.parts} typedKey={key.typed} source={source} />;
                }
            } else if (refusedHere) {
                band = <PracticeBand phase="refused" onNext={advance} />;
                bandKind = "refused";
            } else if (rawPhase === "failed" && status?.answered) {
                band = <PracticeBand phase="failed" onNext={advance} />;
                bandKind = "failed";
            } else if (practiceTally(state).checked === 0) {
                // Until the sitting's first check: picking does not commit, Check answer does.
                band = <PracticeBand phase="hint" />;
            }
        }

        // Sections with no questions left (their papers were removed) get no tab.
        const tabs: SectionTab[] = state.sections
            .map((s, index) => {
                const counts = sectionCounts(state, index);
                return { index, name: s.name, answered: counts.answered, total: counts.total, access: sectionAccess(state, index) };
            })
            .filter((tab) => tab.total > 0);
        if (tabs.length > 1) {
            tabRow = <SectionTabRow tabs={tabs} active={state.current.section} onSelect={(i) => engine.go({ section: i, index: 0 })} />;
        }

        palette = {
            tiles: paletteTiles(state),
            sectionName: tabs.length > 1 ? shortName(state.sections[state.current.section]?.name ?? "") : null,
            footLabel: endsInFinish ? RUNNER_COPY.finishSection : RUNNER_COPY.submitTest,
            onFoot: () => {
                setPaletteOpen(false);
                atEnd();
            },
            // Before the last section of a test with a timer for each: the whole test can be handed in from here too.
            second: endsInFinish
                ? {
                      label: RUNNER_COPY.submitWholeTest,
                      onClick: () => {
                          setPaletteOpen(false);
                          openSubmit();
                      },
                  }
                : null,
            onJump: (index) => {
                focusQuestion.current = true;
                setPaletteOpen(false);
                engine.go({ section: state.current.section, index });
            },
        };

        bar = (
            <RunnerBar
                primaryLabel={primaryLabel}
                onPrimary={onPrimary}
                primaryDisabled={!question}
                primaryBusy={practice && shownPhase === "checking"}
                primaryTone={primaryTone}
                onClear={engine.clear}
                clearDisabled={!question || !canClear(state, question.id)}
                onPalette={wide ? null : openPalette}
            />
        );

        body = (
            // The bar sits under this scroller, never over it; pb-8 is the air under the last thing.
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-5">
                    {!question && totalQuestions(state) > 0 ? (
                        // The section the clock is in came back empty and is being
                        // skipped on the server: the next one's first question is on its way.
                        <RunnerSkeleton />
                    ) : question ? (
                        <QuestionPane
                            key={question.id}
                            question={question}
                            number={questionNumber(state)}
                            total={total}
                            answer={answer}
                            locked={!canAnswer(state, question.id)}
                            canPrev={step(state, "prev") !== null}
                            onPrev={engine.prev}
                            canMark={!answer?.x && sectionAccess(state, state.current.section) === "open"}
                            onToggleMark={engine.toggleMark}
                            onAnswer={engine.answer}
                            band={band ? <div ref={bandRef}>{band}</div> : null}
                            headingId={headingId}
                        />
                    ) : (
                        <div className="mx-auto max-w-md space-y-4 py-10 text-center">
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                None of this test's questions are available any more — their papers were removed.
                            </p>
                            <Button type="button" onClick={openSubmit} className="h-12 rounded-xl bg-[#6C3EF4] px-6 font-semibold text-white hover:bg-[#5B2FE3]">
                                {RUNNER_COPY.submitTest}
                            </Button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // A verdict (or a failed check) landed: bring its band fully into view above
    // the thumb bar. At 360 × 640 it used to land wholly under the bar, and the
    // student tapped Check and saw nothing happen. The scroll is the smallest
    // that shows the band's foot, so the options stay on screen when they fit;
    // the band's top is never pushed above the view (a tall band shows its top).
    const bandKey = bandKind && question ? `${question.id}:${bandKind}` : null;
    useEffect(() => {
        if (!bandKey) return;
        const run = () => {
            const scroller = scrollRef.current;
            const el = bandRef.current;
            if (!scroller || !el) return;
            const view = scroller.getBoundingClientRect();
            const box = el.getBoundingClientRect();
            const margin = 16;
            const below = box.bottom + margin - view.bottom;
            if (below <= 0) return;
            const by = Math.min(below, Math.max(0, box.top - view.top - margin));
            if (by <= 0) return;
            const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            if (typeof scroller.scrollBy === "function") scroller.scrollBy({ top: by, behavior: reduce ? "auto" : "smooth" });
            else scroller.scrollTop += by;
        };
        if (typeof requestAnimationFrame !== "function") {
            run();
            return;
        }
        // After the frame that laid the band out (and swapped the options for the verdict rows).
        const frame = requestAnimationFrame(run);
        return () => cancelAnimationFrame(frame);
    }, [bandKey]);

    // One tree in every phase, so the dialogs and the live region below stay
    // mounted when the clock swaps the question for a section or time-up screen.
    return (
        <>
            <RunnerFrame
                header={<LiveHeader title={payload.test.name} view={view} />}
                tabs={tabRow}
                bar={bar}
                aside={wide && palette ? <PaletteColumn {...palette} /> : null}
            >
                {body}
            </RunnerFrame>
            {!wide && palette && <PaletteSheet open={paletteOpen} onOpenChange={setPaletteOpen} onCloseAutoFocus={returnFocus} {...palette} />}
            <LiveSubmitDialog
                view={view}
                open={submitOpen}
                onOpenChange={setSubmitOpen}
                onSubmit={() => void engine.submit()}
                onGoTo={jump}
                onCloseAutoFocus={returnFocus}
            />
            {sectional && (
                <FinishSectionDialog
                    open={finishOpen}
                    onOpenChange={setFinishOpen}
                    sectionName={state.sections[state.sectionIndex]?.name ?? ""}
                    answered={sectionCounts(state, state.sectionIndex).answered}
                    total={sectionCounts(state, state.sectionIndex).total}
                    status={view.finishStatus}
                    onFinish={() => void engine.finishSection()}
                    onCloseAutoFocus={returnFocus}
                />
            )}
            <LeaveGuard shouldBlock={engine.shouldBlockLeave} unsaved={unsaved} />
            {/* The clock's marks and section changes, said once each. */}
            <div aria-live="polite" className="sr-only">
                {view.announcement && <span key={view.announcement.id}>{view.announcement.text}</span>}
            </div>
        </>
    );
};

export default RunnerScreen;
