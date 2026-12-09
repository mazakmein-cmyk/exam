import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { getSignInErrorToast } from "@/lib/signInErrors";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";

import EmailVerificationModal from "@/components/EmailVerificationModal";
import ForgotPasswordModal from "@/components/ForgotPasswordModal";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import OnboardingModal from "@/components/OnboardingModal";
import { PasswordChecklist, PasswordMatchHint } from "@/components/PasswordChecklist";
import { describeMissingRules, friendlyWeakPasswordMessage, isPasswordStrongEnough } from "@/lib/passwordRules";
import SEO from "@/components/SEO";
import { completeGoogleAuth } from "@/lib/googleAuth";
import { isOAuthLanding } from "@/lib/oauthLanding";

const Auth = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  // Set by the first "Create account" click: unmet rules then turn red.
  const [signupAttempted, setSignupAttempted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [authTab, setAuthTab] = useState("signin");
  const [googleLoading, setGoogleLoading] = useState(isOAuthLanding);
  // True only while the return leg is in flight. isOAuthLanding is fixed for
  // the page's life, so using it directly would keep saying "Signing you in"
  // on a retry after a failed return.
  const [oauthReturning, setOauthReturning] = useState(isOAuthLanding);
  const signupEmailRef = useRef<HTMLInputElement>(null);
  // A Google return is handled exactly once, by whichever of the mount effect or
  // a late SIGNED_IN gets there first.
  const oauthHandledRef = useRef(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    // Returning from Google. Deliberately driven from the mount effect rather
    // than the SIGNED_IN listener below: auth-js raises that event for a
    // URL-borne session from inside _initialize on a setTimeout(…, 0), and this
    // page is a lazy() route whose listener subscribes after it has gone past.
    const finishGoogle = async () => {
      if (oauthHandledRef.current) return;
      oauthHandledRef.current = true;

      // Everything below is wrapped: an unexpected throw (storage blocked, a
      // network failure inside supabase-js) would otherwise leave the button
      // stuck on its busy label with no way back.
      try {
        const result = await completeGoogleAuth("creator");
        if (result.status === "none") return;

        if (result.status === "error") {
          toast({ title: "Google sign-in failed", description: result.message, variant: "destructive" });
          return;
        }
        if (result.status === "wrong-portal") {
          // Same rule the password path enforces — the account's own user_type
          // decides which portal it belongs to, never the button that was clicked.
          await supabase.auth.signOut();
          toast({
            title: "Wrong account type",
            description: "This Google account is registered as a student. Please log in from the Student login page.",
            variant: "destructive",
          });
          return;
        }

        toast({ title: "Welcome!", description: "Signed in with Google." });
        await checkProfileAndRedirect();
      } catch (err) {
        console.error("Google sign-in failed to complete:", err);
        toast({
          title: "Google sign-in failed",
          description: "Something went wrong finishing your sign-in. Please try again.",
          variant: "destructive",
        });
      } finally {
        // Always released, so the button is never left spinning.
        setGoogleLoading(false);
        setOauthReturning(false);
      }
    };

    const checkUser = async () => {
      if (isOAuthLanding) {
        await finishGoogle();
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        if (session.user.user_metadata?.user_type === 'creator') {
          navigate("/dashboard");
        }
      }
    };
    checkUser();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      // PASSWORD_RECOVERY is handled globally in AuthStateListener, which
      // routes to the dedicated /reset-password page.
      if (event === "SIGNED_IN" && session) {
        // A Google return owns its own routing — it still has a user_type to
        // write and a JWT to refresh before anyone may navigate.
        if (isOAuthLanding) return;
        if (session.user.user_metadata?.user_type === 'creator') {
          navigate("/dashboard");
        }
      }
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupAttempted(true);
    // Checked here, before Supabase, so the answer names exactly what to add.
    if (!isPasswordStrongEnough(password)) {
      toast({ title: "Your password needs a little more", description: describeMissingRules(password), variant: "destructive" });
      document.getElementById("signup-password")?.focus();
      return;
    }
    if (password !== confirmPassword) {
      toast({ title: "Passwords do not match", description: "Type the same password in both boxes.", variant: "destructive" });
      document.getElementById("signup-confirm-password")?.focus();
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: `${window.location.origin}/verified`, data: { user_type: "creator" } },
    });
    if (error) {
      const weakMessage = friendlyWeakPasswordMessage(error, password);
      if (error.message.includes("already registered") || error.message.includes("User already exists")) {
        toast({ title: "Account already exists", description: "Please log in instead." });
      } else if (weakMessage) {
        toast({ title: "Please choose a stronger password", description: weakMessage, variant: "destructive" });
      } else {
        toast({ title: "Sign up failed", description: error.message, variant: "destructive" });
      }
    } else if (data.user && data.user.identities && data.user.identities.length === 0) {
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (!signInError && signInData.user) {
        toast({ title: "Account already exists", description: "Please log in to your account." });
      } else if (signInError && signInError.message.includes("Email not confirmed")) {
        const { error: resendError } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${window.location.origin}/verified` } });
        if (resendError) {
          toast({ title: "Account already exists", description: "Please log in instead." });
        } else {
          toast({ title: "Account exists", description: "We've resent the verification email. Please check your inbox." });
          setShowVerificationModal(true);
        }
      } else {
        toast({ title: "Account already exists", description: "Please log in instead." });
      }
    } else {
      setShowVerificationModal(true);
    }
    setLoading(false);
  };

  // "Try a different email". The unverified account stays in Supabase, which is
  // harmless — the user can still come back and confirm it later — so this only
  // has to hand the form back, emptied and focused.
  const handleUseDifferentEmail = () => {
    setShowVerificationModal(false);
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setSignupAttempted(false);
    setAuthTab("signup");
    // The signup panel is unmounted while the sign-in tab is showing, so the
    // input does not exist until the tab switch has rendered.
    requestAnimationFrame(() => signupEmailRef.current?.focus());
  };

  const handleVerificationComplete = () => {
    setShowVerificationModal(false);
    toast({ title: "Success!", description: "Account verified successfully." });
    checkProfileAndRedirect();
  };

  const checkProfileAndRedirect = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
    if (!profile) {
      setShowOnboardingModal(true);
    } else {
      const hasPendingUpload = sessionStorage.getItem('pendingPdfUpload');
      navigate(hasPendingUpload ? "/" : "/dashboard");
    }
  };

  const handleOnboardingComplete = () => {
    setShowOnboardingModal(false);
    const hasPendingUpload = sessionStorage.getItem('pendingPdfUpload');
    navigate(hasPendingUpload ? "/" : "/dashboard");
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      toast(await getSignInErrorToast(error, email));
    } else {
      if (!data.user?.email_confirmed_at) {
        await supabase.auth.signOut();
        toast({ title: "Verification required", description: "Please verify your email before logging in.", variant: "destructive" });
        setLoading(false);
        return;
      }
      const userType = data.user?.user_metadata?.user_type;
      if (userType === "student") {
        await supabase.auth.signOut();
        toast({ title: "Wrong account type", description: "This is a student account. Please log in from the Student login page.", variant: "destructive" });
      } else {
        toast({ title: "Welcome back!", description: "Logged in successfully." });
        checkProfileAndRedirect();
      }
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4">
      <SEO
        title="Creator Log In | MockSetu"
        description="Log in to your MockSetu creator account to publish and manage mock tests."
        path="/auth"
        noindex
      />
      {/* Deep gradient background */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0a0618] via-[#110d2a] to-[#0d1a33]" />
      {/* Ambient glow orbs */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-[#6C3EF4]/20 rounded-full blur-3xl animate-pulse" />
      <div className="absolute bottom-1/4 right-1/4 w-72 h-72 bg-[#A855F7]/15 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1.2s' }} />

      {/* Modals */}
      <EmailVerificationModal isOpen={showVerificationModal} onOpenChange={setShowVerificationModal} email={email} onVerified={handleVerificationComplete}
        onUseDifferentEmail={handleUseDifferentEmail}
        verifyCredentials={async () => {
          if (!password) return false;
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          return !error && !!data.session;
        }}
      />
      <ForgotPasswordModal isOpen={showForgotPasswordModal} onOpenChange={setShowForgotPasswordModal} defaultEmail={email} />
      <OnboardingModal isOpen={showOnboardingModal} onComplete={handleOnboardingComplete} />

      {/* Back Button */}
      <Link to="/" className="absolute top-6 left-6 z-10 flex items-center gap-2 px-3 py-2 rounded-xl text-white/60 hover:text-white hover:bg-white/8 transition-all text-sm font-medium">
        <ArrowLeft className="h-4 w-4" />Back to Home
      </Link>

      <div className="relative z-10 w-full max-w-[420px]">
        {/* Brand identity */}
        <div className="flex flex-col items-center mb-8 gap-2">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#6C3EF4]/30 to-[#A855F7]/20 border border-white/10 flex items-center justify-center shadow-xl shadow-[#6C3EF4]/20 mb-1">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
              <defs>
                <linearGradient id="auth-g" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#6C3EF4" /><stop offset="100%" stopColor="#A855F7" />
                </linearGradient>
              </defs>
              <path d="M3 22 C3 22 3 10 8.5 10 C10.5 10 12 12 14 14 C16 12 17.5 10 19.5 10 C25 10 25 22 25 22" stroke="url(#auth-g)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <path d="M7 22 C7 22 7 14 11 14 C12.5 14 13.2 15.5 14 17 C14.8 15.5 15.5 14 17 14 C21 14 21 22 21 22" stroke="url(#auth-g)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.5" />
            </svg>
          </div>
          <span className="text-2xl font-bold tracking-[-0.02em] text-white">
            Mock<span className="bg-gradient-to-r from-[#6C3EF4] to-[#A855F7] bg-clip-text text-transparent">Setu</span>
          </span>
          <span className="text-xs font-semibold text-white/30 tracking-widest uppercase">Creator Portal</span>
        </div>

        {/* Glass Card */}
        <div className="relative rounded-2xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-2xl shadow-2xl shadow-black/60 overflow-hidden">
          <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-[#6C3EF4]/50 to-transparent" />
          <div className="p-7">
            {/* Above the tabs, not inside them: one Google click both signs an
                existing creator in and creates a new account, so it belongs to
                neither panel. */}
            <GoogleAuthButton
              portal="creator"
              loading={googleLoading}
              loadingLabel={oauthReturning ? "Signing you in..." : undefined}
              disabled={loading}
              onLoadingChange={setGoogleLoading}
              onError={(message) => toast({ title: "Google sign-in failed", description: message, variant: "destructive" })}
            />
            <div className="relative my-5 flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-white/[0.09]" />
              <span className="text-[11px] font-medium uppercase tracking-widest text-white/45">or</span>
              <span className="h-px flex-1 bg-white/[0.09]" />
            </div>
            <Tabs value={authTab} onValueChange={setAuthTab} className="w-full">
              <TabsList className="grid w-full grid-cols-2 bg-white/[0.04] border border-white/[0.07] rounded-xl p-1 mb-6 h-10">
                <TabsTrigger value="signin" className="rounded-lg text-[13px] font-medium text-white/40 data-[state=active]:bg-[#6C3EF4] data-[state=active]:text-white transition-all duration-200 h-8">Log In</TabsTrigger>
                <TabsTrigger value="signup" className="rounded-lg text-[13px] font-medium text-white/40 data-[state=active]:bg-[#6C3EF4] data-[state=active]:text-white transition-all duration-200 h-8">Create Account</TabsTrigger>
              </TabsList>

              {/* Log In Tab */}
              <TabsContent value="signin" className="mt-0">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="signin-email" className="text-white/60 text-xs font-semibold tracking-wide uppercase">Email</Label>
                    <Input id="signin-email" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required
                      className="bg-white/[0.05] border-white/[0.09] text-white placeholder:text-white/20 focus-visible:border-[#6C3EF4]/60 focus-visible:ring-[#6C3EF4]/15 rounded-xl h-11" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="signin-password" className="text-white/60 text-xs font-semibold tracking-wide uppercase">Password</Label>
                      <button type="button" onClick={() => setShowForgotPasswordModal(true)} className="text-[11px] text-[#A855F7]/80 hover:text-[#A855F7] transition-colors">Forgot?</button>
                    </div>
                    <div className="relative">
                      <Input id="signin-password" type={showPassword ? "text" : "password"} placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} required
                        className="bg-white/[0.05] border-white/[0.09] text-white placeholder:text-white/20 focus-visible:border-[#6C3EF4]/60 focus-visible:ring-[#6C3EF4]/15 rounded-xl h-11 pr-11" />
                      <button type="button" tabIndex={-1} onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/70 transition-colors">
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <button type="submit" disabled={loading || googleLoading}
                    className="w-full h-11 mt-2 rounded-xl bg-[#6C3EF4] hover:bg-[#5B2FE3] text-white font-semibold text-sm shadow-lg shadow-[#6C3EF4]/30 hover:-translate-y-[1px] transition-all duration-200 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2">
                    {loading
                      ? <><svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>Logging in...</>
                      : "Log In to Dashboard"}
                  </button>
                  <p className="text-center text-[11px] text-white/25 pt-1">
                    Taking exams?{" "}
                    <Link to="/student-auth?mode=signin" className="text-[#A855F7]/70 hover:text-[#A855F7] cursor-pointer transition-colors">Student login →</Link>
                  </p>
                </form>
              </TabsContent>

              {/* Sign Up Tab */}
              <TabsContent value="signup" className="mt-0">
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-email" className="text-white/60 text-xs font-semibold tracking-wide uppercase">Email</Label>
                    <Input id="signup-email" ref={signupEmailRef} type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required
                      className="bg-white/[0.05] border-white/[0.09] text-white placeholder:text-white/20 focus-visible:border-[#6C3EF4]/60 focus-visible:ring-[#6C3EF4]/15 rounded-xl h-11" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-password" className="text-white/60 text-xs font-semibold tracking-wide uppercase">Password</Label>
                    <div className="relative">
                      <Input id="signup-password" type={showPassword ? "text" : "password"} placeholder="Create a password" value={password} onChange={e => setPassword(e.target.value)} required
                        autoComplete="new-password" aria-describedby="signup-password-rules"
                        className="bg-white/[0.05] border-white/[0.09] text-white placeholder:text-white/20 focus-visible:border-[#6C3EF4]/60 focus-visible:ring-[#6C3EF4]/15 rounded-xl h-11 pr-11" />
                      <button type="button" tabIndex={-1} onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/70 transition-colors">
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <PasswordChecklist id="signup-password-rules" password={password} showErrors={signupAttempted} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="signup-confirm-password" className="text-white/60 text-xs font-semibold tracking-wide uppercase">Confirm Password</Label>
                    <div className="relative">
                      <Input id="signup-confirm-password" type={showConfirmPassword ? "text" : "password"} placeholder="Type it again" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required
                        autoComplete="new-password"
                        className="bg-white/[0.05] border-white/[0.09] text-white placeholder:text-white/20 focus-visible:border-[#6C3EF4]/60 focus-visible:ring-[#6C3EF4]/15 rounded-xl h-11 pr-11" />
                      <button type="button" tabIndex={-1} onClick={() => setShowConfirmPassword(v => !v)} aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/70 transition-colors">
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <PasswordMatchHint password={password} confirmPassword={confirmPassword} showErrors={signupAttempted} />
                  </div>
                  <button type="submit" disabled={loading || googleLoading}
                    className="w-full h-11 mt-2 rounded-xl bg-[#6C3EF4] hover:bg-[#5B2FE3] text-white font-semibold text-sm shadow-lg shadow-[#6C3EF4]/30 hover:-translate-y-[1px] transition-all duration-200 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2">
                    {loading
                      ? <><svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>Creating account...</>
                      : "Create Creator Account"}
                  </button>
                  <p className="text-center text-[11px] text-white/25 pt-1">
                    Taking exams?{" "}
                    <Link to="/student-auth?mode=signup" className="text-[#A855F7]/70 hover:text-[#A855F7] cursor-pointer transition-colors">Student sign-up →</Link>
                  </p>
                </form>
              </TabsContent>
            </Tabs>
          </div>
        </div>

        {/* These two pointed at "/terms" and "/privacy", which are not routes —
            App.tsx declares "/terms-of-service" and "/privacy-policy", so both
            links have been landing on the 404 page. Corrected while converting. */}
        <p className="text-center text-[11px] text-white/20 mt-5">
          By continuing you agree to our{" "}
          <Link to="/terms-of-service" className="text-white/35 hover:text-white/60 cursor-pointer transition-colors">Terms</Link>
          {" & "}
          <Link to="/privacy-policy" className="text-white/35 hover:text-white/60 cursor-pointer transition-colors">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
};

export default Auth;
