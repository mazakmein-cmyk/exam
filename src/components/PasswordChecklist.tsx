/**
 * PasswordChecklist: the rules, in plain words, right under the field.
 *
 * Shown BEFORE the user types, so nobody has to guess and fail first. Each line
 * turns green the moment it is met. Once every rule is met the list folds into
 * one green line, so the form gets quieter as the password gets better.
 *
 * Grey while typing, never red: an unmet rule only turns red after the user
 * has tried to submit (`showErrors`), so half-typed passwords are not scolded.
 *
 * Icons are lucide SVGs, not typed ✓ / ✗ characters: those fall back to an odd
 * system font on some devices.
 */

import { Check, Circle, X } from "lucide-react";
import { PASSWORD_RULES, isPasswordStrongEnough } from "@/lib/passwordRules";

type Tone = "dark" | "light";

const TONES: Record<Tone, { met: string; todo: string; error: string; heading: string }> = {
  dark: {
    met: "text-emerald-400",
    todo: "text-white/45",
    error: "text-rose-400",
    heading: "text-white/50",
  },
  light: {
    met: "text-emerald-600",
    todo: "text-muted-foreground",
    error: "text-destructive",
    heading: "text-muted-foreground",
  },
};

interface PasswordChecklistProps {
  password: string;
  /** Matches the input's aria-describedby, so screen readers read the rules. */
  id: string;
  tone?: Tone;
  /** True after a submit attempt: unmet rules turn red instead of grey. */
  showErrors?: boolean;
}

export const PasswordChecklist = ({ password, id, tone = "dark", showErrors = false }: PasswordChecklistProps) => {
  const c = TONES[tone];

  if (isPasswordStrongEnough(password)) {
    return (
      <p id={id} className={`flex items-center gap-1.5 text-xs font-medium pt-0.5 ${c.met}`}>
        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Strong password. You're good to go.
      </p>
    );
  }

  return (
    <div id={id} className="pt-1">
      <p className={`text-[11px] font-medium mb-1 ${c.heading}`}>Your password needs:</p>
      <ul className="space-y-0.5">
        {PASSWORD_RULES.map((rule) => {
          const met = rule.test(password);
          const color = met ? c.met : showErrors ? c.error : c.todo;
          const Icon = met ? Check : showErrors ? X : Circle;
          return (
            <li key={rule.id} className={`flex items-center gap-1.5 text-xs transition-colors ${color}`}>
              <Icon className={met || showErrors ? "h-3.5 w-3.5 shrink-0" : "h-3 w-3 shrink-0 mx-[1px]"} aria-hidden="true" />
              <span>
                {rule.label}
                <span className="sr-only">{met ? " (done)" : " (not yet)"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

interface PasswordMatchHintProps {
  password: string;
  confirmPassword: string;
  tone?: Tone;
  /** True after a submit attempt: a mismatch is reported even while it could still be mid-typing. */
  showErrors?: boolean;
}

/**
 * One line under "Confirm password". Says nothing while the user is still
 * typing the same thing (what they typed so far matches the start of the
 * password), so it never shouts "doesn't match" after the first keystroke.
 */
export const PasswordMatchHint = ({ password, confirmPassword, tone = "dark", showErrors = false }: PasswordMatchHintProps) => {
  const c = TONES[tone];
  if (!confirmPassword) return null;
  if (confirmPassword === password) {
    return (
      <p className={`flex items-center gap-1.5 text-xs font-medium pt-0.5 ${c.met}`} aria-live="polite">
        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Passwords match
      </p>
    );
  }
  const stillTyping = password.startsWith(confirmPassword);
  if (stillTyping && !showErrors) return null;
  return (
    <p className={`flex items-center gap-1.5 text-xs font-medium pt-0.5 ${c.error}`} aria-live="polite">
      <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Passwords don't match yet
    </p>
  );
};

export default PasswordChecklist;
