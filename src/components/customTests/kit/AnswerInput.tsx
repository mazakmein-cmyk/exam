/**
 * AnswerInput — how a student answers one bank question, by its family.
 *
 *   single   one radio row per option     value "2"          (the option index, as a string)
 *   multi    one tick row per option      value ["0", "2"]   (indexes as strings, in tick order)
 *   numeric  a number field               value "12.5"       (the text as typed)
 *   text     a text field                 value "Paris"
 *
 * These are exactly the shapes ExamSimulator's handleAnswerChange stores, so
 * custom_test_save, custom_test_check and grade_mock_answer read them as they
 * read a mock's. An emptied field sends "" and an unticked last box sends []:
 * both are "no answer" to hasAnswer, as in the simulator.
 *
 * Every option row is a <label> around a real, visually hidden input: the
 * whole 52 px row is the target, the browser supplies arrow keys and Space,
 * and the focus ring is drawn on the row.
 *
 * `locked` (practice mode, once the answer is sent for checking) keeps the
 * answer on show at full strength and refuses every change. `disabled` is for
 * a question that cannot be answered at all right now: greyed and inert.
 */
import { useId } from "react";
import { cn } from "@/lib/utils";
import type { CtJson, CtQuestion } from "@/lib/customTests/types";
import ChoiceMark from "./ChoiceMark";
import OptionContent from "./OptionContent";
import { displayOptions, optionGridClass, optionImage, optionLetter } from "./helpers";

export type AnswerInputProps = {
    question: Pick<CtQuestion, "id" | "family" | "options" | "option_image_urls">;
    value: CtJson;
    onChange: (value: CtJson) => void;
    disabled?: boolean;
    locked?: boolean;
    /** The group's accessible name: "Question 13". */
    label?: string;
    className?: string;
};

const ROW = cn(
    "relative flex min-h-[52px] items-start gap-3 rounded-xl border bg-card px-3 py-3 transition-colors duration-150 motion-reduce:transition-none",
    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
);

const FIELD = cn(
    "h-12 w-full max-w-xs rounded-xl border border-input bg-background px-3.5 text-lg text-foreground placeholder:text-base placeholder:text-muted-foreground",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    "disabled:cursor-not-allowed disabled:opacity-60 read-only:bg-muted/40",
);

const HOVER = "[@media(hover:hover)]:hover:border-[#6C3EF4]/50 [@media(hover:hover)]:hover:bg-[#6C3EF4]/[0.03]";

/** The longest typed answer the field takes. */
const TYPED_ANSWER_MAX = 500;

const AnswerInput = ({ question, value, onChange, disabled = false, locked = false, label, className }: AnswerInputProps) => {
    const name = useId();
    const frozen = disabled || locked;
    const change = (next: CtJson) => {
        if (!frozen) onChange(next);
    };

    if (question.family === "numeric" || question.family === "text") {
        const text = value === null || value === undefined ? "" : String(value);
        const numeric = question.family === "numeric";
        return (
            <div className={cn("flex items-center gap-2", className)}>
                <input
                    type="text"
                    inputMode={numeric ? "decimal" : "text"}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label={label ? `${label}, your answer` : "Your answer"}
                    placeholder={numeric ? "Enter number" : "Enter your answer"}
                    value={text}
                    // The server takes an answer of up to 2,000 characters of JSON and
                    // drops a longer one from a save without a word (custom_test__answer_ok):
                    // 500 typed characters stay under that even when every one is escaped.
                    maxLength={TYPED_ANSWER_MAX}
                    readOnly={locked}
                    disabled={disabled}
                    // A numeric key has no letters in it; a stray one can only cost the mark.
                    onChange={(e) => change(numeric ? e.target.value.replace(/[^0-9.+\-/]/g, "") : e.target.value)}
                    className={cn(FIELD, numeric && "tabular-nums")}
                />
                {numeric && (
                    // A phone's decimal keypad (iOS) has no minus key.
                    <button
                        type="button"
                        aria-label="Switch between positive and negative"
                        disabled={frozen}
                        onClick={() => change(text.startsWith("-") ? text.slice(1) : `-${text.replace(/^\+/, "")}`)}
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-lg font-semibold text-foreground transition-colors [@media(hover:hover)]:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        ±
                    </button>
                )}
            </div>
        );
    }

    const options = displayOptions(question.options);
    const multi = question.family === "multi";
    const picked: string[] = multi
        ? Array.isArray(value)
            ? value.map(String)
            : []
        : value === null || value === undefined || value === ""
          ? []
          : [String(value)];

    return (
        <div
            role={multi ? "group" : "radiogroup"}
            aria-label={label}
            aria-readonly={locked || undefined}
            aria-disabled={disabled || undefined}
            className={cn("grid gap-2.5", optionGridClass(options, question.option_image_urls), className)}
        >
            {options.map((option, i) => {
                const v = String(i);
                const checked = picked.includes(v);
                const letter = optionLetter(i);
                return (
                    <label
                        key={i}
                        className={cn(
                            ROW,
                            checked ? "border-[#6C3EF4] bg-[#6C3EF4]/[0.06]" : "border-border",
                            frozen ? "cursor-default" : "cursor-pointer",
                            // Hover only on unchosen rows, and only where a pointer really
                            // hovers: a phone keeps :hover on the row just tapped, which
                            // painted the chosen option at half strength.
                            !checked && !frozen && HOVER,
                            disabled && "opacity-60",
                        )}
                    >
                        <input
                            type={multi ? "checkbox" : "radio"}
                            name={name}
                            value={v}
                            checked={checked}
                            disabled={disabled}
                            onChange={(e) => {
                                if (!multi) return change(v);
                                change(e.target.checked ? [...picked, v] : picked.filter((p) => p !== v));
                            }}
                            className="sr-only"
                        />
                        <ChoiceMark kind={multi ? "check" : "radio"} checked={checked} letter={letter} />
                        <span className="sr-only">Option {letter}:</span>
                        <OptionContent option={option} imageUrl={optionImage(question.option_image_urls, i)} letter={letter} />
                    </label>
                );
            })}
        </div>
    );
};

export default AnswerInput;
