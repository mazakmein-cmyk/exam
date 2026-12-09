// supabase/functions/fallback-verify/index.ts
//
// Fallback email verification — called on the 3rd resend attempt.
// Generates a verification link via Supabase Admin API, then sends
// the email directly via Resend HTTP API (bypasses SMTP entirely).
//
// This is a different delivery pathway than attempts 1-2:
//   Attempt 1-2: Supabase auth.resend() → Resend SMTP
//   Attempt 3:   admin.generateLink() → Resend HTTP API (this function)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// SECURITY (2026-12-06). Anyone holding the public anon key can call this, so:
//   - the redirect after verifying is only ever this site's own /verified page
//     (it used to be whatever the caller sent, and the login lands there);
//   - fallback_verify_gate (20261206000000) holds limits that survive restarts
//     and span every server (site-wide, per address, per IP), and limits the
//     e-mail to accounts actually waiting for verification;
//   - the reply's status and text are the same whether or not an address has
//     an account waiting. Only its timing differs (a real send makes two
//     round trips), which tells no more than check_account_exists already
//     answers by design, and the gate's limits bound how often it can be asked;
//   - the address is cleaned up ONCE (trimmed, lower-cased) and that one string
//     goes to the limiter, the gate, generateLink and Resend. If the gate saw a
//     cleaned address but generateLink the raw one, " victim@x.in" would pass
//     the gate and then fail at generateLink only when an account is waiting.
// What a person who has just signed up sees is unchanged.

// Simple in-memory rate limiter (kept: it answers before the database is asked).
// It starts on EVERY accepted request, sent or not: if only a real send started
// it, a second request within 30 seconds would show which addresses have an
// account waiting. Entries are kept in the order they were set, so expired ones
// are dropped from the front, and the map never holds more than
// RATE_LIMIT_MAX_ENTRIES (the oldest go first; the gate's own per-address limit
// still applies to anything that slips through that way).
const rateLimitMap = new Map<string, number>();
const RATE_LIMIT_MS = 30_000; // 30 seconds
const RATE_LIMIT_MAX_ENTRIES = 10_000;
const MAX_EMAIL_LENGTH = 255; // the same bound the gate and Supabase Auth use

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

// The one reply for "sent", whether or not anything was: an address with no
// account waiting gets exactly what a real one gets.
const SENT = () =>
  new Response(
    JSON.stringify({ success: true, message: "Verification email sent via alternate delivery." }),
    { status: 200, headers: jsonHeaders }
  );

// Where a verification link may land: this site's /verified page.
// ALLOWED_REDIRECT_ORIGINS (comma-separated, optional) adds more origins.
const REDIRECT_ORIGINS = new Set(
  [
    Deno.env.get("SITE_URL"),
    "https://mocksetu.in",
    "https://www.mocksetu.in",
    "https://examt.vercel.app",
    "http://localhost:8080",
    ...(Deno.env.get("ALLOWED_REDIRECT_ORIGINS") ?? "").split(","),
  ]
    .map((value) => {
      try {
        return value && value.trim() ? new URL(value.trim()).origin : null;
      } catch {
        return null;
      }
    })
    .filter((origin): origin is string => origin !== null)
);

/** The caller's redirectTo if it is one of ours, else undefined (Supabase then uses the project's Site URL). */
function safeRedirect(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const url = new URL(raw);
    if (REDIRECT_ORIGINS.has(url.origin) && url.pathname === "/verified" && !url.username && !url.password) {
      return `${url.origin}/verified`;
    }
  } catch {
    /* not a URL */
  }
  return undefined;
}

/**
 * The client's IP, only where Cloudflare vouches for it: it sets and overwrites
 * cf-connecting-ip, while x-forwarded-for and x-real-ip can be written by the
 * caller (dodging the per-IP limit) or collapse to a shared proxy (turning it
 * into a site-wide one). Same rule as check_account_exists. No IP means no
 * per-IP limit; the gate's site-wide cap still applies.
 */
function clientIp(req: Request): string | null {
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  return ip ? ip.slice(0, 45) : null;
}

Deno.serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { email, redirectTo } = await req.json();

    if (!email || typeof email !== "string") {
      return new Response(
        JSON.stringify({ error: "Email is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // The one form of the address used from here on.
    const address = email.trim().toLowerCase();
    if (address.length < 3 || address.length > MAX_EMAIL_LENGTH || !address.includes("@")) {
      return new Response(
        JSON.stringify({ error: "A valid email address is required" }),
        { status: 400, headers: jsonHeaders }
      );
    }

    // Rate limit check
    const now = Date.now();
    for (const [key, at] of rateLimitMap) {
      if (now - at < RATE_LIMIT_MS && rateLimitMap.size < RATE_LIMIT_MAX_ENTRIES) break;
      rateLimitMap.delete(key);
    }
    const lastSent = rateLimitMap.get(address);
    if (lastSent && now - lastSent < RATE_LIMIT_MS) {
      const waitSeconds = Math.ceil((RATE_LIMIT_MS - (now - lastSent)) / 1000);
      return new Response(
        JSON.stringify({ error: `Please wait ${waitSeconds} seconds before trying again.` }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    rateLimitMap.delete(address); // re-inserted at the end, keeping the map in time order
    rateLimitMap.set(address, now);

    // --- Step 1: Generate verification link via Admin API ---
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // The gate: limits every server shares, and only an account still waiting
    // for verification gets an e-mail. Until 20261206000000 is pasted the RPC
    // does not exist (PostgREST: PGRST202), and the old behaviour carries on
    // rather than breaking. Any OTHER failure stops here: falling back on every
    // error would hand the old send-to-anyone path to whoever can make the
    // gate fail.
    const { data: gate, error: gateError } = await supabaseAdmin.rpc("fallback_verify_gate", {
      p_email: address,
      p_ip: clientIp(req),
    });
    const gateMissing = gateError?.code === "PGRST202" || gateError?.code === "42883";
    if (gateError && !gateMissing) {
      console.error("fallback_verify_gate failed:", gateError.message);
      return new Response(
        JSON.stringify({ error: "Could not send the email right now. Please try again later." }),
        { status: 500, headers: jsonHeaders }
      );
    }
    if (gateMissing) {
      console.warn("fallback_verify_gate is not installed yet (paste 20261206000000); in-memory limit only");
    } else if (gate === "throttled") {
      return new Response(
        JSON.stringify({ error: "Please wait a few minutes before trying again." }),
        { status: 429, headers: jsonHeaders }
      );
    } else if (gate !== "ok") {
      return SENT();
    }

    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "signup",
      email: address,
      options: {
        redirectTo: safeRedirect(redirectTo),
      },
    });

    if (linkError) {
      console.error("generateLink error:", linkError);
      // A 4xx ("no such user", "already registered", "invalid address")
      // describes the account or the address, so it gets the same reply as a
      // send. With the gate installed it should not happen at all: the gate
      // only lets through the address of an account waiting for verification.
      const status = (linkError as { status?: number }).status ?? 500;
      if (status >= 400 && status < 500) return SENT();
      return new Response(
        JSON.stringify({ error: "Failed to generate verification link" }),
        { status: 500, headers: jsonHeaders }
      );
    }

    const verificationUrl = linkData?.properties?.action_link;
    if (!verificationUrl) {
      return new Response(
        JSON.stringify({ error: "Failed to generate verification link" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Step 2: Send email via Resend HTTP API (bypasses SMTP) ---
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({ error: "Email service not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const siteUrl = Deno.env.get("SUPABASE_URL")?.replace(".supabase.co", "") || "https://mocksetu.in";
    const publicSiteUrl = Deno.env.get("SITE_URL") || "https://examt.vercel.app";

    const emailHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <div style="display:none;font-size:1px;color:#f4f4f7;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
    One quick step and you're in. Your first mock exam is waiting.
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr>
      <td align="center" style="padding:40px 20px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:16px;border:1px solid #e8e8ed;box-shadow:0 2px 8px rgba(0,0,0,0.04);">
          <tr>
            <td align="center" style="padding:32px 40px 0 40px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:8px;vertical-align:middle;">
                    <img src="${publicSiteUrl}/mocksetu-logo.png" alt="MockSetu" width="32" height="32" style="display:block;width:32px;height:32px;border:0;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <span style="font-size:18px;font-weight:700;color:#1a1a2e;letter-spacing:-0.02em;">Mock<span style="color:#6C3EF4;">Setu</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr><td style="padding:20px 40px 0 40px;"><div style="height:1px;background-color:#eeeef2;"></div></td></tr>
          <tr>
            <td style="padding:28px 40px 0 40px;">
              <h1 style="margin:0 0 20px 0;font-size:24px;font-weight:800;color:#1a1a2e;line-height:1.3;">Welcome to MockSetu! 🎓</h1>
              <p style="margin:0 0 8px 0;font-size:15px;color:#555770;line-height:1.7;">Hey there,</p>
              <p style="margin:0 0 28px 0;font-size:15px;color:#555770;line-height:1.7;">We're trying a different delivery method for you. Click below to verify your email.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:0 40px;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#6C3EF4;">
                    <a href="${verificationUrl}" target="_blank" style="display:inline-block;padding:14px 36px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;background-color:#6C3EF4;">
                      Verify My Email &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr><td style="padding:28px 40px 0 40px;"><div style="height:1px;background-color:#eeeef2;"></div></td></tr>
          <tr>
            <td style="padding:20px 40px 0 40px;">
              <p style="margin:0 0 10px 0;font-size:13px;font-weight:600;color:#1a1a2e;">What's waiting for you:</p>
              <p style="margin:0 0 6px 0;font-size:13px;color:#555770;line-height:1.6;">✓ &nbsp;Question-level analytics to find weak spots</p>
              <p style="margin:0;font-size:13px;color:#555770;line-height:1.6;">✓ &nbsp;Mark-for-review, section navigation — real exam feel</p>
            </td>
          </tr>
          <tr><td style="padding:24px 40px 0 40px;"><div style="height:1px;background-color:#eeeef2;"></div></td></tr>
          <tr>
            <td align="center" style="padding:20px 40px 32px 40px;">
              <p style="margin:0 0 4px 0;font-size:11px;color:#b0b0c0;">&copy; 2025 MockSetu &middot; <a href="${publicSiteUrl}/privacy-policy" style="color:#b0b0c0;text-decoration:underline;">Privacy Policy</a> &middot; <a href="${publicSiteUrl}/terms-of-service" style="color:#b0b0c0;text-decoration:underline;">Terms of Service</a></p>
              <p style="margin:0;font-size:11px;color:#c8c8d4;">MockSetu, India &middot; You received this because you signed up at mocksetu.in</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "MockSetu <hey@mocksetu.in>",
        to: [address],
        subject: "Welcome to MockSetu — verify your email ✨",
        html: emailHtml,
      }),
    });

    const resendResult = await resendResponse.json();

    if (!resendResponse.ok) {
      console.error("Resend API error:", resendResult);
      return new Response(
        JSON.stringify({ error: "Failed to send fallback email" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return SENT();

  } catch (err) {
    console.error("Unexpected error:", err);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
