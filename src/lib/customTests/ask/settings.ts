/**
 * ask/settings.ts — the `ask` part of the custom-test settings, as the gate
 * carries it, and who sees the hub's "Create custom test with AI" button.
 *
 * Contract (docs/custom-tests-ask.md):
 *   6.1  the `ask` part of the `custom_tests` row: `mode` "off" | "testers" |
 *        "on" (anything else reads as "off"), `per_student` an integer 0..100
 *        (else 20), `per_day` an integer 0..5000 (else 500) — the server's own
 *        reading, so the client never believes a switch the server would not.
 *   9.1  who sees the button: only while the gate is "on" and carries an `ask`
 *        part; mode "on" → every student, and guests; mode "testers" → a
 *        signed-in student whose ct_ask_status() says on_for_me (called only in
 *        this mode, only for a signed-in student); mode "off", no `ask` part, or
 *        no settings read yet → nobody. A creator never. At the daily test
 *        limit it is drawn off, like Build a test.
 *
 * Pure: no React, no Supabase, no storage.
 */
import type { CtGate, CtRole } from "../types";
import type { AskSettings, AskSwitch } from "./types";
import { ASK_DEFAULT_SETTINGS, ASK_LIMIT_RANGES, ASK_SWITCHES } from "./types";

/** An integral JSON number inside the inclusive range, else the default (custom_test__int_in). */
function askLimit(value: unknown, key: keyof typeof ASK_LIMIT_RANGES): number {
    const [lo, hi] = ASK_LIMIT_RANGES[key];
    return typeof value === "number" && Number.isInteger(value) && value >= lo && value <= hi ? value : ASK_DEFAULT_SETTINGS[key];
}

/**
 * The `ask` part of the settings row read by contract 6.1. Anything that is
 * not an object (null, a string, an array) is every default, so mode "off".
 */
export function readAskSettings(value: unknown): AskSettings {
    const s = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const mode: AskSwitch = typeof s.mode === "string" && (ASK_SWITCHES as readonly string[]).includes(s.mode) ? (s.mode as AskSwitch) : "off";
    return {
        mode,
        per_student: askLimit(s.per_student, "per_student"),
        per_day: askLimit(s.per_day, "per_day"),
    };
}

/**
 * The `ask` settings the page may act on, or null: null while the gate is not
 * "on" (loading, absent, off) or carries no `ask` part (the SQL not pasted,
 * or the gate rebuilt after a failed first read — gate.ts never remembers it).
 */
export function askSettings(gate: CtGate | null | undefined): AskSettings | null {
    if (!gate || gate.state !== "on" || !gate.ask) return null;
    return readAskSettings(gate.ask);
}

export type AskButtonInput = {
    gate: CtGate | null | undefined;
    /** A session is present (auth), whatever the bank says. */
    signedIn: boolean;
    /** The bank's role; null while the bank has not answered. Ignored when signed out (a guest). */
    role: CtRole | null;
    /**
     * Testers mode only: ct_ask_status()'s `on_for_me`. Null while not asked or
     * not answered yet; pass false when the call failed or could not say (the
     * button never appears on a failed read, plan 18).
     */
    tester: boolean | null;
    /** Today's test limit is reached (the hub's amber line). */
    atTestLimit: boolean;
};

export type AskButtonState = "hidden" | "shown" | "drawn_off";

export type AskButtonAnswer = {
    button: AskButtonState;
    /** ct_ask_status() must be called (and answered) before the button can show: testers mode, a signed-in student. */
    callStatus: boolean;
    /**
     * Every input the answer depends on is known. False while the gate is
     * loading, a signed-in caller's role is not known, or (testers mode) the
     * status has not answered: the button stays hidden, and an arrival on
     * ?ask=1 waits rather than deciding (contract 9.2).
     */
    settled: boolean;
};

/** Contract 9.1, as one function. */
export function askButton(input: AskButtonInput): AskButtonAnswer {
    const { gate, signedIn, role, tester, atTestLimit } = input;
    const hidden = (settled: boolean, callStatus = false): AskButtonAnswer => ({ button: "hidden", callStatus, settled });
    if (!gate || gate.state === "loading") return hidden(false);
    const settings = askSettings(gate);
    if (!settings || settings.mode === "off") return hidden(true);
    // Signed out is a guest, whatever a stale bank says; signed in, the role must be known.
    const who: CtRole | null = signedIn ? (role === "student" || role === "creator" ? role : null) : "guest";
    if (who === "creator") return hidden(true);
    const shown = (): AskButtonAnswer => ({ button: atTestLimit && who === "student" ? "drawn_off" : "shown", callStatus: settings.mode === "testers", settled: true });
    if (settings.mode === "on") {
        // A signed-in caller whose role is not known yet may be a creator: wait.
        if (who === null) return hidden(false);
        return shown();
    }
    // testers: a signed-in student on the list, learnt from ct_ask_status().
    if (who === "guest") return hidden(true);
    if (who === null) return hidden(false);
    if (tester === null) return hidden(false, true);
    if (!tester) return hidden(true, true);
    return shown();
}
