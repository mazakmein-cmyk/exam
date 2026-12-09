/**
 * PASSWORD RULES — the one copy the whole app checks against.
 *
 * Supabase Auth → Password requirements is set to "Lowercase, uppercase letters,
 * digits and symbols", and GoTrue rejects any new password (sign-up, reset,
 * set-password) that is missing one of those groups. These rules MIRROR that
 * server check so the checklist under each password field can never show every
 * tick green and still have the server refuse it.
 *
 * KEEP IN STEP WITH THE DASHBOARD:
 *  - MIN_PASSWORD_LENGTH = Supabase Auth → "Minimum password length".
 *  - SYMBOLS is GoTrue's own symbol set, character for character. A character
 *    outside it (₹, £, a space, an emoji) does NOT count as a symbol on the
 *    server, so it must not count here either.
 *
 * Existing accounts are untouched: GoTrue only checks the rule when a password
 * is SET, so people whose old password is weaker still log in as before.
 */

export const MIN_PASSWORD_LENGTH = 8;

const LOWERCASE = "abcdefghijklmnopqrstuvwxyz";
const UPPERCASE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS = "0123456789";
// GoTrue: !@#$%^&*()_+-=[]{};'\:"|<>?,./`~
export const SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";

const containsAny = (value: string, set: string) => {
  for (const ch of value) if (set.includes(ch)) return true;
  return false;
};

export interface PasswordRule {
  id: "length" | "upper" | "lower" | "digit" | "symbol";
  /** Shown in the checklist. Students' words, not ours. */
  label: string;
  /** Used inside a sentence: "Add a capital letter and a symbol." */
  short: string;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  {
    id: "length",
    label: `At least ${MIN_PASSWORD_LENGTH} characters`,
    short: `at least ${MIN_PASSWORD_LENGTH} characters`,
    test: (p) => [...p].length >= MIN_PASSWORD_LENGTH,
  },
  {
    id: "upper",
    label: "One capital letter (A–Z)",
    short: "a capital letter",
    test: (p) => containsAny(p, UPPERCASE),
  },
  {
    id: "lower",
    label: "One small letter (a–z)",
    short: "a small letter",
    test: (p) => containsAny(p, LOWERCASE),
  },
  {
    id: "digit",
    label: "One number (0–9)",
    short: "a number",
    test: (p) => containsAny(p, DIGITS),
  },
  {
    id: "symbol",
    label: "One symbol, like ! @ # $ or *",
    short: "a symbol like ! @ # $",
    test: (p) => containsAny(p, SYMBOLS),
  },
];

/** The rules this password does not meet yet, in checklist order. */
export const missingPasswordRules = (password: string) =>
  PASSWORD_RULES.filter((rule) => !rule.test(password));

export const isPasswordStrongEnough = (password: string) =>
  missingPasswordRules(password).length === 0;

const joinWithAnd = (parts: string[]) =>
  parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/**
 * One plain sentence naming only what is still missing, for the toast when a
 * form is submitted too early: "Add a capital letter and a symbol like ! @ # $."
 */
export const describeMissingRules = (password: string) => {
  const missing = missingPasswordRules(password);
  if (missing.length === 0) return "";
  const lengthMissing = missing.find((r) => r.id === "length");
  const others = missing.filter((r) => r.id !== "length").map((r) => r.short);
  if (lengthMissing && others.length === 0) {
    return `Use ${lengthMissing.short}.`;
  }
  const sentence = `Add ${joinWithAnd(others)}.`;
  return lengthMissing ? `${sentence} It also needs ${lengthMissing.short}.` : sentence;
};

/**
 * Turn a Supabase password refusal into the same plain words the checklist
 * uses. Only reached if the server's rule ever drifts from ours (for example
 * the minimum length is raised in the dashboard but not above). Anything that
 * is not a password-strength error comes back as null, so the caller keeps its
 * own message.
 */
export const friendlyWeakPasswordMessage = (
  error: { code?: string; message?: string } | null | undefined,
  password: string,
): string | null => {
  if (!error) return null;
  const msg = (error.message ?? "").toLowerCase();
  const isWeak =
    error.code === "weak_password" ||
    msg.includes("password should") ||
    msg.includes("password is known to be weak") ||
    msg.includes("weak password");
  if (!isWeak) return null;
  if (msg.includes("known to be weak") || msg.includes("pwned")) {
    return "This password is too common and easy to guess. Please choose a different one.";
  }
  const fromRules = describeMissingRules(password);
  if (fromRules) return fromRules;
  const lengthMatch = msg.match(/at least (\d+) characters/);
  if (lengthMatch) return `Use at least ${lengthMatch[1]} characters.`;
  return "Please choose a stronger password: mix capital and small letters, a number and a symbol.";
};
