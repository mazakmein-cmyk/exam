/**
 * PASSWORD RULES: the checklist must agree with Supabase, character for character.
 *
 * Run with: node src/__tests__/password-rules.test.mjs
 *
 * Supabase Auth is set to "lowercase, uppercase, digits and symbols", minimum 8.
 * If the checklist ticks a box the server does not (a ₹ counted as a symbol, a
 * length counted in UTF-16 units), the user sees all green and still gets
 * refused: the exact frustration the checklist exists to prevent. Also pins
 * that every page that sets a password shows the checklist and blocks a weak
 * password before calling Supabase.
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const rules = await import("../lib/passwordRules.ts");

let failed = 0;
const check = (name, cond) => {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.log(`  FAIL ${name}`); }
};

console.log("rules");
check("minimum length is 8 (matches dashboard)", rules.MIN_PASSWORD_LENGTH === 8);
check("GoTrue symbol set, exactly", rules.SYMBOLS === "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~");
check("strong password passes", rules.isPasswordStrongEnough("Mock@2026"));
check("7 chars fails on length only", rules.missingPasswordRules("Mo@2026").map(r => r.id).join() === "length");
check("no symbol fails", rules.missingPasswordRules("Mock2026x").map(r => r.id).join() === "symbol");
check("₹ is not a symbol to the server, so not to us", !rules.isPasswordStrongEnough("Mock2026₹"));
check("space is not a symbol", !rules.isPasswordStrongEnough("Mock 2026"));
check("backslash counts", rules.isPasswordStrongEnough("Mock\\2026"));
check("backtick counts", rules.isPasswordStrongEnough("Mock`2026"));
check("Hindi letters are not small letters", !rules.isPasswordStrongEnough("MOCKपरीक्षा@1"));
check("empty misses all five", rules.missingPasswordRules("").length === 5);

console.log("messages");
check("names only what is missing", rules.describeMissingRules("mock2026x") === "Add a capital letter and a symbol like ! @ # $.");
check("length alone", rules.describeMissingRules("Mo@2026") === "Use at least 8 characters.");
check("one missing, no comma", rules.describeMissingRules("Mock2026x") === "Add a symbol like ! @ # $.");
check("met → empty", rules.describeMissingRules("Mock@2026") === "");
check("server weak_password reworded", rules.friendlyWeakPasswordMessage({ code: "weak_password", message: "Password should contain at least one character of each: ..." }, "mock2026x") === "Add a capital letter and a symbol like ! @ # $.");
check("drifted server length still explained", rules.friendlyWeakPasswordMessage({ code: "weak_password", message: "Password should be at least 10 characters." }, "Mock@2026") === "Use at least 10 characters.");
check("pwned reworded", /too common/.test(rules.friendlyWeakPasswordMessage({ code: "weak_password", message: "Password is known to be weak and easy to guess" }, "Mock@2026")));
check("other errors untouched", rules.friendlyWeakPasswordMessage({ message: "User already registered" }, "x") === null);

console.log("every password-setting form uses it");
const forms = {
  "src/pages/StudentAuth.tsx": "signup-password-rules",
  "src/pages/Auth.tsx": "signup-password-rules",
  "src/pages/ResetPassword.tsx": "new-password-rules",
  "src/components/SetPasswordModal.tsx": "set-password-rules",
};
for (const [file, id] of Object.entries(forms)) {
  const src = readFileSync(resolve(ROOT, file), "utf8").replace(/\r\n/g, "\n");
  check(`${file}: checklist shown`, src.includes(`<PasswordChecklist`) && src.includes(`"${id}"`));
  check(`${file}: blocks weak password before Supabase`, src.includes("isPasswordStrongEnough(password)"));
  check(`${file}: no stale "Min. 6" hint or minLength`, !/Min\. 6|minLength=\{6\}|MIN_LENGTH/.test(src));
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
