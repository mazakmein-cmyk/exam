/**
 * admin.ts — what the admin console's "Custom tests" card reads and writes:
 * the switch, sharing and the four limits in the `custom_tests` row of
 * app_settings, and one line of usage.
 *
 * Same contract as paperTypeSettings.ts: a flat `{ok, reason, message}`
 * result rather than a thrown error, with `reason: "missing-migration"` when
 * 20261204000000_custom_tests.sql has not been pasted. Both calls go through
 * api.ts; nothing here talks to a custom_test function directly.
 *
 * Installed is judged the way the rest of the app judges it (gate.ts): the
 * settings row existing. The stats function is asked at the same time, and it
 * is what tells "not pasted" from "could not be read": a failed read of the
 * row resolves to null exactly like a missing row, and an admin told to paste
 * SQL that is already in goes looking for the wrong problem.
 */
import type { QueryClient } from "@tanstack/react-query";
import { invalidateAppSetting, readAppSetting } from "@/lib/appSettings";
import { ctKeys } from "@/hooks/use-custom-tests";
import { adminCtSettingsSet, adminCtStats, isCtApiError, isRefused } from "./api";
import { gateFromSetting } from "./gate";
import type { CtAdminStats, CtLimits, CtSettings } from "./types";
import { CT_DEFAULT_LIMITS, CUSTOM_TESTS_MIGRATION, CUSTOM_TESTS_SETTINGS_KEY } from "./types";

export { CUSTOM_TESTS_MIGRATION };

export type CtLimitKey = keyof CtLimits;

/** The ranges admin_custom_test_settings_set accepts; the database says the same in its error. */
export const CT_LIMIT_RANGES: Record<CtLimitKey, { min: number; max: number }> = {
    max_questions: { min: 5, max: 300 },
    max_minutes: { min: 5, max: 600 },
    max_tests_per_day: { min: 1, max: 200 },
    max_saved: { min: 5, max: 500 },
};

export const CT_LIMIT_KEYS: CtLimitKey[] = ["max_questions", "max_minutes", "max_tests_per_day", "max_saved"];

/** Every setting, every gap filled. */
export type CtAdminValues = CtLimits & { enabled: boolean; sharing: boolean };

/**
 * Flat shapes, not discriminated unions: the project compiles with
 * strictNullChecks off, where narrowing on `ok` does not hold.
 */
export type CtAdminLoadResult = {
    ok: boolean;
    reason?: "missing-migration" | "error";
    message?: string;
    values?: CtAdminValues;
    /** Null when only the usage could not be read; the settings still can be changed. */
    stats?: CtAdminStats | null;
    statsError?: string | null;
    /**
     * The functions are in but the settings row is not (deleted by hand):
     * `values` are the defaults, and one Save puts the row back.
     */
    rowMissing?: boolean;
};

export type CtAdminSaveResult = {
    ok: boolean;
    reason?: "missing-migration" | "error";
    message?: string;
    /** The settings as the database now holds them. */
    values?: CtAdminValues;
};

const MISSING_MESSAGE = `Apply ${CUSTOM_TESTS_MIGRATION} first`;
const NETWORK_MESSAGE = "Couldn't reach the server. Your changes are kept.";

/**
 * The stored value with every gap filled, read the way the database reads it
 * (custom_test__settings): a key that is missing, or a number out of its
 * range after a hand edit, is its default. gate.ts does the reading; the range
 * check is the one thing it leaves to the server.
 */
export function adminValuesFrom(value: unknown): CtAdminValues {
    const gate = gateFromSetting(value ?? {});
    const limits = { ...gate.limits };
    for (const key of CT_LIMIT_KEYS) {
        const { min, max } = CT_LIMIT_RANGES[key];
        if (limits[key] < min || limits[key] > max) limits[key] = CT_DEFAULT_LIMITS[key];
    }
    return { enabled: gate.state !== "off", sharing: gate.sharing, ...limits };
}

/** Read the row afresh: the memo may hold a value from before this admin's last save. */
function readRow(): Promise<CtSettings | null> {
    invalidateAppSetting(CUSTOM_TESTS_SETTINGS_KEY);
    return readAppSetting<CtSettings>(CUSTOM_TESTS_SETTINGS_KEY);
}

/** The card's data: the settings and the usage, or why there are none. */
export async function loadCustomTestsAdmin(): Promise<CtAdminLoadResult> {
    const [first, statsOutcome] = await Promise.all([
        readRow(),
        adminCtStats().then(
            (data) => ({ data, error: null as unknown }),
            (error: unknown) => ({ data: null, error }),
        ),
    ]);

    const statsError = statsOutcome.error;
    if (isCtApiError(statsError) && statsError.kind === "missing") {
        return { ok: false, reason: "missing-migration", message: MISSING_MESSAGE };
    }
    const stats = statsOutcome.data && !isRefused(statsOutcome.data) ? statsOutcome.data : null;
    const statsMessage = stats
        ? null
        : isCtApiError(statsError) && statsError.kind === "network"
            ? "Usage could not be loaded."
            : ((statsError as Error)?.message ?? "Usage could not be loaded.");

    let row = first;
    if (row == null && stats) {
        // The functions are in, so a null row is either a row someone deleted
        // or a read that failed. Ask once more. Still none: the SQL is in and
        // only its row is gone, so do not send the admin to paste 3,700 lines
        // again — the setter writes the row, and one Save puts it back.
        row = await readRow();
        if (row == null) return { ok: true, values: adminValuesFrom({}), stats, statsError: null, rowMissing: true };
    }
    if (row == null) {
        return { ok: false, reason: "error", message: statsMessage ?? "Custom tests could not be loaded." };
    }
    return { ok: true, values: adminValuesFrom(row), stats, statsError: statsMessage };
}

/**
 * Merge `patch` into the settings row. Admin only: the function checks the
 * address itself, so this is the call, not a permission check. A bad value
 * comes back as the function's own sentence ("max_questions must be a whole
 * number from 5 to 300."), for the card to show as it is.
 *
 * On success the memoised row is dropped and the gate and bank queries are
 * refreshed, so every custom-test screen open in this tab reads the new
 * switch and limits; other students pick them up on their next load.
 */
export async function saveCustomTestsSettings(
    patch: Record<string, unknown>,
    queryClient?: QueryClient | null,
): Promise<CtAdminSaveResult> {
    let merged: unknown;
    try {
        merged = await adminCtSettingsSet(patch as CtSettings);
    } catch (e) {
        if (isCtApiError(e) && e.kind === "missing") return { ok: false, reason: "missing-migration", message: MISSING_MESSAGE };
        if (isCtApiError(e) && e.kind === "network") return { ok: false, reason: "error", message: NETWORK_MESSAGE };
        return { ok: false, reason: "error", message: (e as Error)?.message || "Failed to save the custom test settings" };
    }
    if (isRefused(merged)) return { ok: false, reason: "error", message: "Failed to save the custom test settings" };

    invalidateAppSetting(CUSTOM_TESTS_SETTINGS_KEY);
    if (queryClient) {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ctKeys.gate() }),
            queryClient.invalidateQueries({ queryKey: ctKeys.bank() }),
        ]);
    }
    // The setter answers with every key filled in, so this is the row as it
    // now stands — no second read that a stale schema cache could answer.
    return { ok: true, values: adminValuesFrom(merged) };
}

const count = (n: number, one: string, many = `${one}s`) => `${(n ?? 0).toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** "412 tests · 1,203 sittings · 87 students · 14 shared — last 7 days: 96 tests, 240 sittings, 41 students" */
export function formatCustomTestsUsage(stats: CtAdminStats): string {
    const all = [
        count(stats.tests, "test"),
        count(stats.attempts, "sitting"),
        count(stats.students, "student"),
        `${(stats.shared ?? 0).toLocaleString("en-IN")} shared`,
    ].join(" · ");
    const week = stats.last7 ?? { tests: 0, attempts: 0, students: 0 };
    const recent = [count(week.tests, "test"), count(week.attempts, "sitting"), count(week.students, "student")].join(", ");
    return `${all} — last 7 days: ${recent}`;
}
