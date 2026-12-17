/**
 * gate.ts — is the custom-test feature installed, and is it on?
 *
 * The migration is pasted by hand, so the client ships first and must be
 * harmless until the SQL exists (plan section 3, rule 11). The migration
 * inserts its settings row in `app_settings`; THE ROW EXISTING is how the
 * client knows the feature is installed (contract section 1):
 *
 *   no row, or no app_settings table      →  'absent': no entry point anywhere
 *   `enabled: false`                       →  'off': "paused right now"
 *   anything else                          →  'on'
 *
 * A read that FAILED (offline, a 5xx, a timeout) is none of these. "Absent"
 * sends every /custom-tests* screen back to the library, so a network blip
 * mistaken for it would throw a student out of a running test.
 * `fetchCustomTestsGate` therefore throws on a failed read, and the hook keeps
 * what it knew: the last gate read this session, else an "on" remembered on
 * this phone for the day, else 'loading' while it quietly asks again.
 *
 * A key the row does not carry, or carries out of range, means its default —
 * read with the server's own ranges (custom_test__settings in the migration),
 * so the client never offers a limit the server would not honour.
 *
 * "Create custom test with AI" (docs/custom-tests-ask.md 9.1): the gate gains
 * `ask` only when the row has an `ask` part, read by ask/settings.ts. The
 * day's remembered "on" is stored and rebuilt without it, and lastKnownGate()
 * returns its gate without it, so no button that says "AI" is drawn before a
 * read has succeeded on this visit. A later re-read that fails keeps the last
 * good gate, `ask` included: that is the hook's own (query.data stays).
 */
import { supabase } from "@/integrations/supabase/client";
import { APP_SETTINGS_TABLE } from "@/lib/appSettings";
import type { CtGate, CtLimits, CtSettings } from "./types";
import { CT_DEFAULT_LIMITS, CUSTOM_TESTS_SETTINGS_KEY } from "./types";
import { localDay } from "./format";
import { readAskSettings } from "./ask/settings";

export const CT_GATE_LOADING: CtGate = { state: "loading", sharing: false, limits: CT_DEFAULT_LIMITS };

/** The server's range for each limit (custom_test__settings, admin_custom_test_settings_set). */
export const CT_LIMIT_RANGES: Record<keyof CtLimits, [number, number]> = {
    max_questions: [5, 300],
    max_minutes: [5, 600],
    max_tests_per_day: [1, 200],
    max_saved: [5, 500],
};

/** Where an "on" is remembered for the day, for a first read that fails. */
export const GATE_STORAGE_KEY = "ct-gate-v1";

/**
 * custom_test__int_in: an integral JSON number inside the range, else the
 * default. A string "50" is not a number to the server, so it is not one here.
 */
function limit(value: unknown, key: keyof CtLimits): number {
    const [lo, hi] = CT_LIMIT_RANGES[key];
    return typeof value === "number" && Number.isInteger(value) && value >= lo && value <= hi ? value : CT_DEFAULT_LIMITS[key];
}

/** The gate from the stored value (null when there is no row). */
export function gateFromSetting(value: unknown): CtGate {
    if (value == null) return { state: "absent", sharing: false, limits: CT_DEFAULT_LIMITS };
    // A row with a hand-mangled value still means "installed": every key is its default.
    if (typeof value !== "object" || Array.isArray(value)) return { state: "on", sharing: true, limits: CT_DEFAULT_LIMITS };
    const s = value as CtSettings;
    const limits: CtLimits = {
        max_questions: limit(s.max_questions, "max_questions"),
        max_minutes: limit(s.max_minutes, "max_minutes"),
        max_tests_per_day: limit(s.max_tests_per_day, "max_tests_per_day"),
        max_saved: limit(s.max_saved, "max_saved"),
    };
    // The server reads a switch only when it is a JSON boolean; anything else is its default (true).
    const gate: CtGate = {
        state: s.enabled === false ? "off" : "on",
        sharing: s.sharing !== false,
        limits,
    };
    // The `ask` part only when the row has one: no key is "not installed", never "off".
    if (Object.prototype.hasOwnProperty.call(value, "ask")) gate.ask = readAskSettings((value as { ask?: unknown }).ask);
    return gate;
}

/** The gate without its `ask` part: what is remembered, and what stands in after a failed read. */
function withoutAsk(gate: CtGate): CtGate {
    const plain = { ...gate };
    delete plain.ask;
    return plain;
}

/** A read of the settings row that did not get an answer. Never "absent". */
export class CtGateReadError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CtGateReadError";
    }
}

type ReadError = { code?: string; message?: string; details?: string; hint?: string } | null;

/** PostgREST or Postgres saying the table itself is not there: the migrations are not pasted. */
function isMissingTable(error: ReadError): boolean {
    const code = String(error?.code ?? "");
    if (code === "PGRST205" || code === "42P01") return true;
    const text = `${error?.message ?? ""} ${error?.details ?? ""}`;
    return /could not find the table|relation .* does not exist/i.test(text);
}

// ── What this session, and this phone today, last knew ──────────────────────

let sessionGate: CtGate | null = null;

type GateStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function gateStorage(): GateStorage | null {
    try {
        return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
    } catch {
        return null;
    }
}

function remember(read: CtGate, storage: GateStorage | null, now: number) {
    sessionGate = read;
    const gate = withoutAsk(read);
    if (!storage) return;
    try {
        if (gate.state === "on") storage.setItem(GATE_STORAGE_KEY, JSON.stringify({ day: localDay(now), gate }));
        else storage.removeItem(GATE_STORAGE_KEY);
    } catch {
        // Blocked storage: the session's memory still holds it.
    }
}

/**
 * What to show when a read has failed: the last gate read this session, else
 * an "on" this phone saw today, else null (keep showing 'loading'). Never with
 * an `ask` part.
 */
export function lastKnownGate(storage: GateStorage | null = gateStorage(), now: number = Date.now()): CtGate | null {
    if (sessionGate) return withoutAsk(sessionGate);
    if (!storage) return null;
    try {
        const raw = storage.getItem(GATE_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.day !== localDay(now) || parsed.gate?.state !== "on") return null;
        return { state: "on", sharing: parsed.gate.sharing !== false, limits: gateFromSetting(parsed.gate.limits ?? {}).limits };
    } catch {
        return null;
    }
}

/** Test seam: forget what this session knew. */
export function __forgetGate() {
    sessionGate = null;
}

/**
 * Read the settings row. Resolves the gate when the database answered — no
 * row and no table are answers ('absent') — and THROWS a CtGateReadError when
 * it did not, so the caller keeps what it knew and tries again.
 */
export async function fetchCustomTestsGate(): Promise<CtGate> {
    let result: { data: { value?: unknown } | null; error: ReadError };
    try {
        result = await (supabase as any)
            .from(APP_SETTINGS_TABLE)
            .select("key, value")
            .eq("key", CUSTOM_TESTS_SETTINGS_KEY)
            .maybeSingle();
    } catch (e) {
        throw new CtGateReadError((e as Error)?.message ?? "Could not read the custom tests setting");
    }
    const { data, error } = result ?? { data: null, error: null };
    let gate: CtGate;
    if (error) {
        if (!isMissingTable(error)) throw new CtGateReadError(error.message ?? "Could not read the custom tests setting");
        gate = gateFromSetting(null);
    } else {
        // The row is there: installed, whatever its value says (a null value is every default).
        gate = data ? gateFromSetting(data.value ?? {}) : gateFromSetting(null);
    }
    remember(gate, gateStorage(), Date.now());
    return gate;
}
