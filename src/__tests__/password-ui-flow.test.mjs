/**
 * PASSWORD RULES AT THE UI LEVEL: what a person sees and what reaches Supabase
 *
 * Run with: node src/__tests__/password-ui-flow.test.mjs
 *
 * Two layers check a new password. The FORM checks first and explains, in plain
 * words, while the person types. SUPABASE checks again on the server (Auth →
 * Password requirements: lowercase, uppercase, digits, symbols; minimum 8) and
 * is the one that cannot be bypassed. This suite pins the first layer and how
 * it hands over to the second, on the REAL pages, mounted in jsdom, typed into
 * one key at a time, submitted with the real buttons:
 *
 *  1. THE RULES ARE THERE BEFORE TYPING. Nobody has to fail once to learn them.
 *  2. THEY TICK AS YOU TYPE, grey (not red) while unmet, so half a password is
 *     not scolded; one calm green line once everything is met.
 *  3. A WEAK PASSWORD NEVER LEAVES THE PAGE. Submitting it does not call
 *     Supabase; the toast names only what is missing, unmet lines turn red, and
 *     the cursor goes back to the password box. No native "lengthen this text"
 *     bubble gets there first (the old minLength is gone).
 *  4. A GOOD PASSWORD GOES TO SUPABASE, exactly as typed, once.
 *  5. SUPABASE STILL HAS THE LAST WORD. If it refuses anyway (the dashboard
 *     rule drifted, or a symbol like ₹ we must not count), the refusal is shown
 *     in the same plain words, not GoTrue's raw character list.
 *
 * All four places that set a password: student sign-up, creator sign-up, the
 * reset-password page, and the "Set a password" dialog for Google accounts.
 *
 * Only the I/O edges are stubbed: the Supabase client (records calls, returns
 * scripted results), the toast hook (records toasts), and the Google button,
 * modals and SEO tag that these flows never reach.
 *
 * Mutants (each must make this suite fail; each logs when it applies):
 *   PW_MUTANT=no-gate      node src/__tests__/password-ui-flow.test.mjs
 *   PW_MUTANT=rupee-symbol node src/__tests__/password-ui-flow.test.mjs
 *   PW_MUTANT=min-6        node src/__tests__/password-ui-flow.test.mjs
 */

import { readFileSync, rmSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(resolve(ROOT, "package.json"));

let build;
let JSDOM;
try {
  ({ build } = require("esbuild"));
  ({ JSDOM } = require("jsdom"));
} catch (e) {
  console.log(`\n  ⏭  ${e?.message?.split("\n")[0] ?? e} — skipping (this suite needs esbuild + jsdom)`);
  process.exit(0);
}

// ─── jsdom globals: must exist before React DOM is evaluated ─────────────────
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const { window } = dom;
for (const key of Object.getOwnPropertyNames(window)) {
  if (key in globalThis) continue;
  try {
    globalThis[key] = window[key];
  } catch {}
}
// Node ships its own Event & co.; jsdom's dispatchEvent rejects foreign ones.
const FORCE = [
  "Event", "CustomEvent", "EventTarget", "UIEvent", "FocusEvent", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "InputEvent", "MutationObserver", "getComputedStyle",
  "requestAnimationFrame", "cancelAnimationFrame", "Node", "Element", "HTMLElement",
  "Text", "Document", "DocumentFragment", "Range", "Selection",
];
const forced = { window, document: window.document, navigator: window.navigator, localStorage: window.localStorage, sessionStorage: window.sessionStorage };
for (const k of FORCE) if (window[k] !== undefined) forced[k] = window[k];
for (const [k, v] of Object.entries(forced)) {
  Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
}
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
window.HTMLElement.prototype.scrollIntoView ??= function () {};

// ─── What the stubs record, and what the next Supabase call returns ──────────
const rec = (globalThis.__pw = {
  toasts: [],
  signUp: [],
  updateUser: [],
  session: null,
  next: {}, // { signUp: {data, error}, updateUser: {data, error} } for ONE call
});
const resetRecords = () => {
  rec.toasts.length = 0;
  rec.signUp.length = 0;
  rec.updateUser.length = 0;
  rec.next = {};
};

const STUBS = {
  "@/integrations/supabase/client": `
    const rec = globalThis.__pw;
    const user = () => ({ id: "u1", email: "student@example.com", user_metadata: { user_type: "student" }, identities: [{}] });
    const take = (k, fallback) => { const v = rec.next[k]; delete rec.next[k]; return v ?? fallback; };
    export const supabase = {
      auth: {
        getSession: async () => ({ data: { session: rec.session } }),
        getUser: async () => ({ data: { user: user() }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signUp: async (args) => { rec.signUp.push(args); return take("signUp", { data: { user: user() }, error: null }); },
        updateUser: async (args) => { rec.updateUser.push(args); return take("updateUser", { data: { user: user() }, error: null }); },
        signInWithPassword: async () => ({ data: {}, error: { message: "test: not used" } }),
        signOut: async () => ({ error: null }),
        resend: async () => ({ error: null }),
        reauthenticate: async () => ({ error: null }),
        resetPasswordForEmail: async () => ({ error: null }),
      },
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }) }),
    };`,
  "@/hooks/use-toast": `
    const toast = (t) => { globalThis.__pw.toasts.push(t); return { id: "t", dismiss() {}, update() {} }; };
    export const useToast = () => ({ toast, toasts: [], dismiss() {} });
    export { toast };`,
  "@/components/GoogleAuthButton": `export default function GoogleAuthButton() { return null; }`,
  "@/components/EmailVerificationModal": `export default function EmailVerificationModal() { return null; }`,
  "@/components/ForgotPasswordModal": `export default function ForgotPasswordModal() { return null; }`,
  "@/components/OnboardingModal": `export default function OnboardingModal() { return null; }`,
  "@/components/SEO": `export default function SEO() { return null; }`,
  "@/lib/googleAuth": `export async function completeGoogleAuth() { return { status: "none" }; }`,
  "@/services/examService": `export async function saveExamAttempt() { return null; }`,
};

// Mutants rewrite the real source in memory only; the working tree is untouched.
const MUTANT = process.env.PW_MUTANT ?? "";
const MUTANTS = {
  "no-gate": { file: /StudentAuth\.tsx$/, from: "if (!isPasswordStrongEnough(password)) {", to: "if (false) {" },
  "rupee-symbol": { file: /passwordRules\.ts$/, from: 'export const SYMBOLS = "', to: 'export const SYMBOLS = "₹' },
  "min-6": { file: /passwordRules\.ts$/, from: "MIN_PASSWORD_LENGTH = 8", to: "MIN_PASSWORD_LENGTH = 6" },
};
if (MUTANT && !MUTANTS[MUTANT]) {
  console.log(`unknown PW_MUTANT ${MUTANT}`);
  process.exit(2);
}

const OUT = resolve(ROOT, `.password-ui-flow-bundle-${process.pid}.mjs`);
await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { act } from "react";
      import { MemoryRouter, Routes, Route } from "react-router-dom";
      import StudentAuth from "@/pages/StudentAuth";
      import Auth from "@/pages/Auth";
      import ResetPassword from "@/pages/ResetPassword";
      import SetPasswordModal from "@/components/SetPasswordModal";
      export { React, createRoot, act, MemoryRouter, Routes, Route, StudentAuth, Auth, ResetPassword, SetPasswordModal };`,
    resolveDir: ROOT,
    loader: "tsx",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  outfile: OUT,
  alias: { "@": resolve(ROOT, "src") },
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"development"' },
  logLevel: "error",
  plugins: [
    {
      name: "stubs-and-mutants",
      setup(b) {
        b.onResolve({ filter: /^@\// }, (args) => (STUBS[args.path] ? { path: args.path, namespace: "stub" } : undefined));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: STUBS[args.path], loader: "tsx" }));
        if (MUTANT) {
          const m = MUTANTS[MUTANT];
          b.onLoad({ filter: m.file }, (args) => {
            const src = readFileSync(args.path, "utf8");
            if (!src.includes(m.from)) throw new Error(`mutant ${MUTANT} did not match ${args.path}`);
            console.log(`  [mutant ${MUTANT} applied to ${args.path.split(/[\\/]/).pop()}]`);
            return { contents: src.replace(m.from, m.to), loader: args.path.endsWith(".tsx") ? "tsx" : "ts" };
          });
        }
      },
    },
  ],
});
let mod;
try {
  mod = await import(pathToFileURL(OUT).href);
} finally {
  rmSync(OUT, { force: true });
}
const { React, createRoot, act, MemoryRouter, Routes, Route, StudentAuth, Auth, ResetPassword, SetPasswordModal } = mod;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

// ─── Runner + DOM helpers ────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}\n     → ${e?.message ?? e}`);
    failed++;
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || "assertion failed");
};
async function waitFor(pred, label, timeout = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try { v = pred(); } catch {}
    if (v) return v;
    await sleep(20);
  }
  throw new Error(`timed out waiting for: ${label}`);
}
const flush = () => sleep(30);
const $ = (sel) => document.querySelector(sel);
const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const button = (label) => [...document.querySelectorAll("button")].find((b) => text(b) === label);

// React ignores a plain `.value =`; go through the native setter + an input event.
function setValue(el, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
/** Types one character at a time, the way a person does, and returns the
 *  checklist state seen after each key. */
async function typeInto(el, value) {
  el.focus();
  const seen = [];
  for (let i = 1; i <= value.length; i++) {
    setValue(el, value.slice(0, i));
    await flush();
    seen.push(value.slice(0, i));
  }
  return seen;
}
async function clear(el) {
  setValue(el, "");
  await flush();
}

/** The checklist under a field: per rule, met / todo / error, read the way a
 *  screen reader and a sighted person both get it (sr-only text + colour). */
function checklist(id) {
  const box = document.getElementById(id);
  if (!box) return null;
  if (/Strong password/.test(text(box))) return { allMet: true, text: text(box) };
  const items = {};
  for (const li of box.querySelectorAll("li")) {
    const label = text(li).replace(/ \((done|not yet)\)$/, "");
    const done = /\(done\)/.test(text(li));
    const red = /rose|destructive/.test(li.className);
    items[label] = done ? "met" : red ? "error" : "todo";
  }
  return { allMet: false, heading: text(box.querySelector("p")), items };
}
const RULE = {
  length: "At least 8 characters",
  upper: "One capital letter (A–Z)",
  lower: "One small letter (a–z)",
  digit: "One number (0–9)",
  symbol: "One symbol, like ! @ # $ or *",
};
const lastToast = () => rec.toasts[rec.toasts.length - 1];

// ─── Mounting ────────────────────────────────────────────────────────────────
let root = null;
let host = null;
async function mount(element) {
  await unmount();
  resetRecords();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(element);
  await flush();
}
async function unmount() {
  if (root) root.unmount();
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
  await flush();
}
const page = (path, El) =>
  React.createElement(MemoryRouter, { initialEntries: [path] },
    React.createElement(Routes, null,
      React.createElement(Route, { path: path.split("?")[0], element: React.createElement(El) }),
      React.createElement(Route, { path: "*", element: React.createElement("div", { id: "navigated-away" }) })));

/** Radix tab triggers switch on a primary-button mousedown. */
async function openTab(label) {
  const trigger = [...document.querySelectorAll("[role=tab]")].find((t) => text(t) === label);
  assert(trigger, `no "${label}" tab`);
  trigger.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  await flush();
}

/**
 * The same journey, run against each of the four forms.
 *   f.rulesId / f.pwSel / f.confirmSel / f.submit   where things are
 *   f.fillOther()                                   e.g. the e-mail box
 *   f.calls()                                       the Supabase calls that carry the password
 *   f.sentPassword(call)                            the password inside one of them
 *   f.nextKey                                       "signUp" or "updateUser", to script a refusal
 */
async function journey(name, f) {
  console.log(`\n${name}`);
  await f.open();

  const pw = () => $(f.pwSel);
  const confirm = () => $(f.confirmSel);
  const submit = async () => {
    const btn = button(f.submit);
    assert(btn, `no "${f.submit}" button`);
    btn.click();
    await flush();
    await flush();
  };

  await step("1. the rules are visible before anything is typed, minimum 8", async () => {
    const c = await waitFor(() => checklist(f.rulesId), "checklist");
    assert(!c.allMet, "an empty password showed as strong");
    assert(c.heading === "Your password needs:", `heading was "${c.heading}"`);
    for (const label of Object.values(RULE)) assert(c.items[label] === "todo", `"${label}" was ${c.items[label]} on an empty box`);
    assert(pw().getAttribute("aria-describedby") === f.rulesId, "password box is not described by the checklist (screen readers would not hear the rules)");
    assert(!pw().hasAttribute("minlength"), "native minLength is back: the browser bubble would pre-empt the plain-words explanation");
    assert(pw().getAttribute("autocomplete") === "new-password", "autocomplete is not new-password (password managers will not offer a strong one)");
  });

  await step("2. ticks appear key by key, unmet rules stay grey (not red) while typing", async () => {
    await typeInto(pw(), "m");
    let c = checklist(f.rulesId);
    assert(c.items[RULE.lower] === "met", "small letter not ticked after typing m");
    assert(c.items[RULE.upper] === "todo" && c.items[RULE.length] === "todo", "an unmet rule turned red before any submit");
    await clear(pw());
    await typeInto(pw(), "mock2026");
    c = checklist(f.rulesId);
    assert(c.items[RULE.length] === "met" && c.items[RULE.lower] === "met" && c.items[RULE.digit] === "met", `expected length/small/number met: ${JSON.stringify(c.items)}`);
    assert(c.items[RULE.upper] === "todo" && c.items[RULE.symbol] === "todo", `expected capital/symbol todo: ${JSON.stringify(c.items)}`);
  });

  await step("3. weak password + matching confirm: Supabase is NOT called; toast names only what's missing; red marks; cursor back in the box", async () => {
    f.fillOther?.();
    await typeInto(confirm(), "mock2026");
    await submit();
    assert(f.calls().length === 0, `Supabase was called with a weak password (${f.calls().length} call(s))`);
    const t = lastToast();
    assert(t, "no toast at all: the person would not know why nothing happened");
    assert(t.title === "Your password needs a little more", `toast title "${t?.title}"`);
    assert(t.description === "Add a capital letter and a symbol like ! @ # $.", `toast said "${t?.description}"`);
    const c = checklist(f.rulesId);
    assert(c.items[RULE.upper] === "error" && c.items[RULE.symbol] === "error", `unmet rules did not turn red: ${JSON.stringify(c.items)}`);
    assert(c.items[RULE.lower] === "met", "a met rule turned red");
    assert(document.activeElement === pw(), `focus is on ${document.activeElement?.id || document.activeElement?.tagName}, not the password box`);
  });

  await step("4. 7 characters with everything else: only the length is asked for", async () => {
    await clear(pw());
    await typeInto(pw(), "Mo@2026");
    await clear(confirm());
    await typeInto(confirm(), "Mo@2026");
    await submit();
    assert(f.calls().length === 0, "Supabase was called with a 7-character password");
    assert(lastToast()?.description === "Use at least 8 characters.", `toast said "${lastToast()?.description}"`);
  });

  await step("5. ₹ is not a symbol (Supabase would refuse it), so it is not ticked and not sent", async () => {
    await clear(pw());
    await typeInto(pw(), "Mock2026₹");
    const c = checklist(f.rulesId);
    assert(!c.allMet && c.items[RULE.symbol] !== "met", `₹ ticked the symbol rule: ${JSON.stringify(c)}`);
    await clear(confirm());
    await typeInto(confirm(), "Mock2026₹");
    await submit();
    assert(f.calls().length === 0, "a ₹-only password was sent to Supabase");
  });

  await step("6. strong password: the list folds to one green line", async () => {
    await clear(pw());
    await typeInto(pw(), "Mock@2026");
    const c = checklist(f.rulesId);
    assert(c.allMet, `not all met for Mock@2026: ${JSON.stringify(c)}`);
    assert(/Strong password\. You're good to go\./.test(c.text), `said "${c.text}"`);
  });

  await step("7. strong but the boxes differ: not sent, mismatch named, cursor in the confirm box", async () => {
    await clear(confirm());
    await typeInto(confirm(), "Mock@2025");
    assert(/Passwords don't match yet/.test(text(confirm().closest(".space-y-1\\.5, .space-y-2"))), "no mismatch line under the confirm box");
    await submit();
    assert(f.calls().length === 0, "a mismatched pair was sent");
    assert(lastToast()?.title === "Passwords do not match", `toast "${lastToast()?.title}"`);
    assert(document.activeElement === confirm(), "focus did not move to the confirm box");
  });

  // (The "half-typed confirm stays quiet" check is step 12, on a fresh form:
  // after a submit attempt a mismatch is reported even mid-typing, on purpose.)
  await step("8. a full match says so under the confirm box", async () => {
    const box = confirm().closest(".space-y-1\\.5, .space-y-2");
    await clear(confirm());
    await typeInto(confirm(), "Mock@2026");
    assert(/Passwords match/.test(text(box)), "no match line");
  });

  await step("9. strong + matching: sent to Supabase once, exactly as typed (Supabase does the final check)", async () => {
    await submit();
    await waitFor(() => f.calls().length > 0, "a Supabase call");
    assert(f.calls().length === 1, `${f.calls().length} calls`);
    assert(f.sentPassword(f.calls()[0]) === "Mock@2026", `sent "${f.sentPassword(f.calls()[0])}"`);
  });

  // Supabase's own refusal: the dashboard rule moved past ours (min 10 here).
  await f.open();
  await step("10. Supabase refuses anyway (server minimum raised to 10): shown in plain words, not GoTrue's raw text", async () => {
    f.fillOther?.();
    await typeInto(pw(), "Mock@2026");
    await typeInto(confirm(), "Mock@2026");
    rec.next[f.nextKey] = {
      data: { user: null, session: null },
      error: { name: "AuthWeakPasswordError", code: "weak_password", status: 422, message: "Password should be at least 10 characters.", reasons: ["length"] },
    };
    await submit();
    await waitFor(() => f.calls().length === 1, "the Supabase call");
    const t = await waitFor(() => rec.toasts.find((x) => x.title === "Please choose a stronger password"), "the stronger-password toast");
    assert(t.description === "Use at least 10 characters.", `toast said "${t.description}"`);
    assert(t.variant === "destructive", "not shown as an error");
  });

  await f.open();
  await step("11. Supabase refuses with its character-group message: the raw a-z list never reaches the person", async () => {
    f.fillOther?.();
    await typeInto(pw(), "Mock@2026");
    await typeInto(confirm(), "Mock@2026");
    rec.next[f.nextKey] = {
      data: { user: null, session: null },
      error: { code: "weak_password", status: 422, message: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~.", reasons: ["characters"] },
    };
    await submit();
    await waitFor(() => f.calls().length === 1, "the Supabase call");
    const shown = rec.toasts.map((x) => `${x.title} ${x.description}`).join(" | ");
    assert(!/abcdefghijklmnopqrstuvwxyz/.test(shown), `the raw GoTrue list was shown: ${shown}`);
    assert(rec.toasts.some((x) => x.title === "Please choose a stronger password"), `no plain-words toast: ${shown}`);
  });

  await f.open();
  await step("12. on a fresh form, a half-typed confirm shows no error", async () => {
    await typeInto(pw(), "Mock@2026");
    await typeInto(confirm(), "Mock@");
    const box = confirm().closest(".space-y-1\\.5, .space-y-2");
    assert(!/match/i.test(text(box).replace(/Confirm (New )?Password/i, "")), `premature line: "${text(box)}"`);
  });
}

// ─── The four forms ──────────────────────────────────────────────────────────
await journey("Student sign-up (/student-auth?mode=signup)", {
  open: async () => {
    await mount(page("/student-auth?mode=signup", StudentAuth));
    await waitFor(() => $("#signup-password"), "student sign-up form");
  },
  fillOther: () => setValue($("#signup-email"), "student@example.com"),
  rulesId: "signup-password-rules",
  pwSel: "#signup-password",
  confirmSel: "#signup-confirm-password",
  submit: "Create Student Account",
  calls: () => rec.signUp,
  sentPassword: (c) => c.password,
  nextKey: "signUp",
});

await journey("Creator sign-up (/auth → Create Account tab)", {
  open: async () => {
    await mount(page("/auth", Auth));
    await waitFor(() => document.querySelector("[role=tab]"), "creator auth tabs");
    await openTab("Create Account");
    await waitFor(() => $("#signup-password"), "creator sign-up form");
  },
  fillOther: () => setValue($("#signup-email"), "creator@example.com"),
  rulesId: "signup-password-rules",
  pwSel: "#signup-password",
  confirmSel: "#signup-confirm-password",
  submit: "Create Creator Account",
  calls: () => rec.signUp,
  sentPassword: (c) => c.password,
  nextKey: "signUp",
});

await journey("Reset password (/reset-password, valid link)", {
  open: async () => {
    await unmount();
    rec.session = { user: { email: "student@example.com" } };
    await mount(page("/reset-password", ResetPassword));
    await waitFor(() => $("#new-password"), "reset form (link accepted)");
  },
  rulesId: "new-password-rules",
  pwSel: "#new-password",
  confirmSel: "#confirm-new-password",
  submit: "Update Password",
  calls: () => rec.updateUser,
  sentPassword: (c) => c.password,
  nextKey: "updateUser",
});

await journey("Set a password dialog (Google account)", {
  open: async () => {
    await mount(React.createElement(SetPasswordModal, { isOpen: true, onOpenChange: () => {}, required: true }));
    await waitFor(() => $("#set-password"), "set-password dialog");
  },
  rulesId: "set-password-rules",
  pwSel: "#set-password",
  confirmSel: "#set-password-confirm",
  submit: "Set Password",
  calls: () => rec.updateUser,
  sentPassword: (c) => c.password,
  nextKey: "updateUser",
});

await unmount();
console.log(`\n${passed} passed, ${failed} failed${MUTANT ? ` (mutant: ${MUTANT})` : ""}`);
process.exit(failed ? 1 : 0);
