/**
 * AskBox — the box of "Create custom test with AI" and the line under it
 * (plan 9.2, 17.2, 18).
 *
 * The box takes 300 characters; Enter sends, as does Send (Shift+Enter is a new
 * line; a key pressed while an input method is composing never sends). Masked
 * for Clarity (data-clarity-mask). What is typed is kept while the window is
 * closed, and a message the window closed on before it was read comes back.
 *
 * Under it, always, the one line that is true for this student now: "Google's
 * AI may read this. Do not type name, phone, e-mail." when AI reading may be
 * used — a button that opens the full privacy text, shown open the first time
 * on this phone (localStorage ct-ask-privacy-v1) — or "Read on your phone.
 * Nothing is sent to Google." when it will not be. While the on-screen
 * keyboard is open the full text is not drawn and the box takes a lower cap,
 * so the reply being answered stays in view. Every word comes from
 * ask/copy.ts.
 */
import { useEffect, useId, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { BOX_MAX_CHARS, boxHint, boxPhoneOnly, boxPlaceholder, boxPrivacyFull, boxPrivacyShort, boxSend } from "@/lib/customTests/ask/copy";
import { markPrivacySeen, privacySeen } from "@/lib/customTests/ask/handoff";
import type { AskStorage } from "@/lib/customTests/ask/handoff";
import type { AskUnder } from "@/lib/customTests/ask/turn";

export type AskDraft = { text: string; restored?: string | null };

/** The box and its invisible copy wrap alike: kept line breaks, a long word broken anywhere (nothing widens a 320 px screen). */
const BOX_WRAP = "whitespace-pre-wrap break-words [overflow-wrap:anywhere]";

export type AskBoxProps = {
    /** What is typed, kept by the host while the window is closed; `restored`: the unsent message already put back. */
    draft: AskDraft;
    /** The session takes a message now. */
    canSend: boolean;
    /** Nothing can be sent any more (the day's test limit met mid-chat). */
    blocked: boolean;
    /** A message the window closed on before it was read. */
    unsent: string | null;
    under: AskUnder;
    /**
     * The on-screen keyboard is open: the full privacy text gives way (the short line stays, still the button)
     * and the box and its copy take a lower cap, so the reply being answered stays in view above them.
     */
    keyboard?: boolean;
    onSend: (text: string) => Promise<void>;
};

function localStore(): AskStorage | null {
    try {
        return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
    } catch {
        return null;
    }
}

const Privacy = ({ under, keyboard }: { under: AskUnder; keyboard: boolean }) => {
    const id = useId();
    // Open the first time this line is shown on this phone, then a tap away.
    const [open, setOpen] = useState(() => under === "ai" && !privacySeen(localStore()));
    // While the keyboard is open the full text is not drawn (it is back when the keyboard closes, if it was open).
    const shown = open && !keyboard;
    useEffect(() => {
        if (under !== "ai") return;
        const store = localStore();
        if (!privacySeen(store)) {
            setOpen(true);
            markPrivacySeen(store);
        }
    }, [under]);
    if (under === "phone") {
        return (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground" data-ask-under="phone">
                {boxPhoneOnly}
            </p>
        );
    }
    return (
        <div className="mt-1" data-ask-under="ai">
            <button
                type="button"
                aria-expanded={shown}
                aria-controls={id}
                onClick={() => setOpen(!shown)}
                className="min-h-11 w-full rounded-lg py-1 text-left text-xs leading-relaxed text-muted-foreground underline decoration-dotted underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {boxPrivacyShort}
            </button>
            {shown && (
                <p id={id} className="pb-1 text-xs leading-relaxed text-muted-foreground" data-ask-privacy-full="">
                    {boxPrivacyFull}
                </p>
            )}
        </div>
    );
};

const AskBox = ({ draft, canSend, blocked, unsent, under, keyboard = false, onSend }: AskBoxProps) => {
    // A message the window closed on comes back into an empty box, once: the session keeps `unsent` until
    // the next message, so without the mark a message the student then erased came back on every open.
    const [text, setTextState] = useState(() => {
        if (!draft.text && unsent && draft.restored !== unsent) {
            draft.restored = unsent;
            draft.text = unsent;
        }
        return draft.text;
    });
    const setText = (value: string) => {
        draft.text = value;
        setTextState(value);
    };
    useEffect(() => {
        if (!unsent) {
            draft.restored = null;
            return;
        }
        if (draft.text || draft.restored === unsent) return;
        draft.restored = unsent;
        draft.text = unsent;
        setTextState(unsent);
    }, [unsent, draft]);

    const ready = canSend && !blocked && text.trim().length > 0;
    const send = () => {
        if (!ready) return;
        const message = text.trim();
        setText("");
        void onSend(message);
    };
    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        send();
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key !== "Enter" || e.shiftKey) return;
        // A typing helper is composing a word: never a send. Safari ends the composition before the Enter that
        // picks the word, so that keydown has isComposing false and keyCode 229 (MDN's rule: either one).
        if (e.nativeEvent.isComposing) return;
        if (e.nativeEvent.keyCode === 229) return;
        e.preventDefault();
        send();
    };
    // The box and its invisible copy always take the same cap: lower while the keyboard is open.
    const cap = keyboard ? "max-h-20" : "max-h-32";

    return (
        <div className="shrink-0 border-t border-border/60 bg-background px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3">
            <form onSubmit={onSubmit} data-clarity-mask="true" className="flex items-end gap-2">
                {/*
                 * The box grows with what is typed, up to max-h-32 (max-h-20 while the keyboard is open), then
                 * scrolls inside itself (no measuring: jsdom has no layout). An invisible copy of the text, with the
                 * textarea's font, line height, padding, border width, wrapping and cap, sits in the same grid cell
                 * and sets the cell's height. It holds what the student typed, so it stays inside the Clarity mask.
                 */}
                <div className="grid min-w-0 flex-1 grid-cols-1">
                    <div
                        aria-hidden="true"
                        data-ask-box-mirror=""
                        className={`invisible ${cap} min-h-11 overflow-hidden border border-transparent px-3 py-2.5 text-base leading-snug [grid-area:1/1/2/2] ${BOX_WRAP}`}
                    >
                        {`${text} `}
                    </div>
                    {/*
                     * Off (the day's test limit met mid-chat) by readOnly + aria-disabled, never `disabled`: a browser
                     * blurs a focused field that becomes disabled, and focus fell out of the window to the page. It
                     * takes no typing, says so to a screen reader, keeps focus; send() refuses too.
                     */}
                    <textarea
                        aria-label={boxPlaceholder}
                        placeholder={boxHint}
                        maxLength={BOX_MAX_CHARS}
                        rows={1}
                        enterKeyHint="send"
                        value={text}
                        readOnly={blocked}
                        aria-disabled={blocked || undefined}
                        onChange={(e) => setText(e.target.value.slice(0, BOX_MAX_CHARS))}
                        onKeyDown={onKeyDown}
                        className={`${cap} min-h-11 w-full resize-none overflow-y-auto rounded-xl border border-input bg-background px-3 py-2.5 text-base leading-snug text-foreground [grid-area:1/1/2/2] placeholder:text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-60 ${BOX_WRAP}`}
                    />
                </div>
                <button
                    type="submit"
                    aria-disabled={!ready || undefined}
                    className="flex h-11 min-w-[4.5rem] shrink-0 items-center justify-center rounded-xl bg-[#6C3EF4] px-4 text-sm font-semibold text-white hover:bg-[#5B2FE3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:bg-[#6C3EF4]/50 aria-disabled:hover:bg-[#6C3EF4]/50"
                >
                    {boxSend}
                </button>
            </form>
            <Privacy under={under} keyboard={keyboard} />
        </div>
    );
};

export default AskBox;
