
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { isRecoveryLanding } from "@/lib/recoveryLanding";
import { isVerificationLanding } from "@/lib/verificationLanding";
import { isOAuthLanding } from "@/lib/oauthLanding";
import { hasPendingSubmissions } from "@/lib/pendingSubmissions.js";
import { touchLastActive } from "@/lib/lastActive";

const AuthStateListener = () => {
    const navigate = useNavigate();

    useEffect(() => {
        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
            console.log("Global Auth State Change:", event);

            // Get the current pathname at the time of the event, not from react-router state
            // This ensures we have the most up-to-date pathname
            const currentPath = window.location.pathname;

            // Throttled inside; counts toward the admin console's DAU/MAU.
            if (session && event !== 'SIGNED_OUT') touchLastActive(session.user.id);

            // Check if user is on exam-related pages - never redirect from these
            const isExamPage = currentPath.includes('/exam/') ||
                currentPath.includes('/simulator') ||
                currentPath.includes('/review') ||
                currentPath.includes('/intro');

            // Ignore TOKEN_REFRESHED events completely - these happen during tab switches
            if (event === 'TOKEN_REFRESHED') {
                console.log("Token refreshed, ignoring...");
                return;
            }

            if (event === 'PASSWORD_RECOVERY') {
                // Password-reset email links sign the user in and emit this event.
                // Always route to the dedicated reset page, no matter where the
                // link landed (Site URL fallback sends users to the homepage).
                if (currentPath !== '/reset-password') {
                    navigate('/reset-password');
                }
                return;
            }

            // Safety net for the Site-URL fallback: if the app started on a
            // recovery URL but we subscribed too late to catch the one-shot
            // PASSWORD_RECOVERY event, the recovery session still arrives here as
            // INITIAL_SESSION/SIGNED_IN. Route it to the reset page too.
            if (isRecoveryLanding && session && currentPath !== '/reset-password') {
                navigate('/reset-password');
                return;
            }

            // Sign-up confirmation links open in a fresh tab, so this tab has no
            // journey to continue — the user's real destination is still open in
            // the tab they signed up from. Show the terminal "you're verified"
            // page and go no further. Also catches the Site-URL fallback, where
            // Supabase drops the confirmation on the homepage because its
            // Redirect URLs allowlist is missing /verified.
            if (isVerificationLanding && session && currentPath !== '/verified') {
                navigate('/verified');
                return;
            }

            if (event === 'SIGNED_OUT') {
                // Never redirect if user is taking an exam
                if (isExamPage) {
                    console.log("Skipping redirect on exam page due to SIGNED_OUT event");
                    return;
                }

                // Auth pages sign the user out themselves (wrong account type,
                // post password-reset) and handle their own navigation — a
                // forced trip to the homepage would override it.
                if (currentPath === '/auth' || currentPath === '/student-auth' || currentPath === '/reset-password') {
                    return;
                }

                // Double-check session after a delay to handle false SIGNED_OUT events
                // that can occur during token refresh
                if (session === null) {
                    setTimeout(async () => {
                        const { data: { session: currentSession } } = await supabase.auth.getSession();
                        // Re-check current path in case user navigated
                        const pathNow = window.location.pathname;
                        const stillOnExamPage = pathNow.includes('/exam/') ||
                            pathNow.includes('/simulator') ||
                            pathNow.includes('/review') ||
                            pathNow.includes('/intro');
                        const onAuthPage = pathNow === '/auth' || pathNow === '/student-auth' || pathNow === '/reset-password';

                        if (currentSession === null && !stillOnExamPage && !onAuthPage) {
                            navigate("/");
                        }
                    }, 500);
                }

            } else if (event === 'SIGNED_IN' && session) {
                // A Google return is still mid-flight: the portal page has a
                // user_type to write and a JWT to refresh before anyone may
                // navigate, and it decides for itself whether the account even
                // belongs to that portal. Navigating here would race all of it.
                // Note the two paths below already sit in the SIGNED_OUT
                // skip-list, so a wrong-portal sign-out is left alone too.
                if (isOAuthLanding) return;

                // Only redirect from auth pages
                const isAuthPage = currentPath === '/auth' || currentPath === '/student-auth';

                if (isAuthPage) {
                    const userType = session.user.user_metadata?.user_type;
                    if (userType === 'creator') {
                        navigate('/dashboard');
                    } else if (userType === 'student') {
                        // Post-exam-submit flow: leave navigation to StudentAuth so it can
                        // save pending submissions to the DB before sending the user to the
                        // review page. Detect via either URL trigger or pending payload.
                        const params = new URLSearchParams(window.location.search);
                        const isExamSubmitFlow = params.get('trigger') === 'exam_submit'
                            // Checks the durable queue and the legacy keys alike.
                            || hasPendingSubmissions();
                        if (!isExamSubmitFlow) {
                            navigate('/marketplace');
                        }
                    }
                }
            }
        });

        // A tab left open for days never re-fires an auth event worth trusting,
        // so coming back to it is the activity signal.
        const onVisible = async () => {
            if (document.visibilityState !== 'visible') return;
            const { data: { session } } = await supabase.auth.getSession();
            if (session) touchLastActive(session.user.id);
        };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            subscription.unsubscribe();
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [navigate]);

    return null;
};

export default AuthStateListener;

