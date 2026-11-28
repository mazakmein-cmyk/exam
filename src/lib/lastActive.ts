import { supabase } from "@/integrations/supabase/client";

// Stamps profiles.last_active_at so the admin console's DAU/MAU see people who
// stay signed in (a refreshed token never moves auth.users.last_sign_in_at).
// The server throttles to 10 minutes too; this just avoids the round trip.
const KEY = "mocksetu:last-active-touch";
const INTERVAL_MS = 10 * 60 * 1000;

export const touchLastActive = (userId: string) => {
    const key = `${KEY}:${userId}`;
    try {
        const last = Number(localStorage.getItem(key) || 0);
        if (Date.now() - last < INTERVAL_MS) return;
        localStorage.setItem(key, String(Date.now()));
    } catch {
        // Storage blocked: fall through, the server-side throttle still holds.
    }
    // Fire and forget. Until 20261128000000 is pasted this 404s, and the
    // stamp above keeps that to one failed call per 10 minutes.
    (supabase.rpc as any)("touch_last_active").then(() => {}, () => {});
};
