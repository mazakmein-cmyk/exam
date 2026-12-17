import { LogIn, LogOut, Menu, User, ChevronRight, Sparkles } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { lazy, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import MockSetuLogo from "@/components/MockSetuLogo";
import LazyDialogHost from "@/components/LazyDialogHost";

/**
 * The Navbar renders on nearly every page, so anything it imports statically is
 * on the critical path for all of them. The profile dialog is behind a menu
 * click and fetches nothing until it opens, so it loads on demand instead.
 */
const ProfileDialog = lazy(() => import("@/components/ProfileDialog"));

interface NavbarProps {
  navButtonLabel?: string;
  navButtonLink?: string;
  /**
   * The home page is student-only by design — no route to the creator
   * platform may exist on it. Everywhere else the mobile sheet keeps its
   * quiet "Creator Login" entry.
   */
  hideCreatorEntry?: boolean;
}

/**
 * The default label/destination depend on who is signed in. These props are
 * left UNSET by default (rather than hard-coded to the student library) so the
 * component can tell "the caller chose nothing" from "the caller chose this":
 * when a page passes its own label and link — Marketplace's "Analytics",
 * ForCreators' "Student Home" — those win untouched; when it passes neither
 * (every public/SEO page that renders a bare <Navbar/>), the destination is
 * resolved from the signed-in user's role below. A creator landing on the blog
 * or a mock-test page should be pointed at their own dashboard, not sent to
 * /marketplace, which the role guard only bounces them straight back from.
 */
const Navbar = ({ navButtonLabel, navButtonLink, hideCreatorEntry = false }: NavbarProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState<any>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const openProfile = () => setShowProfile(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSession(session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => setSession(session));
    const handleScroll = () => setScrolled(window.scrollY > 16);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => { subscription.unsubscribe(); window.removeEventListener("scroll", handleScroll); };
  }, []);

  const isHome = location.pathname === "/";

  // Who is signed in decides where the brand and the default nav button go.
  // Mirrors use-user-role.ts exactly: a signed-in user with no user_type is a
  // legacy creator, so the fallback for "logged in but unlabelled" is creator;
  // signed-out visitors are treated as students (the public library is theirs).
  // This is only a navigation hint — every table stays guarded by RLS server-
  // side — so reading the claim straight off the persisted session is fine.
  const isCreator =
    !!session && (session.user?.user_metadata?.user_type ?? "creator") === "creator";

  // The logo: a creator's home is the creator landing page, a student's is the
  // student landing. (From /for-creators the "Start Creating Exams" CTA then
  // carries a signed-in creator on to their dashboard.)
  const brandLink = isCreator ? "/for-creators" : "/";

  // The nav button: an explicit label/link from the page wins; otherwise point
  // a creator at their dashboard ("Exam Library" is meaningless to them — they
  // don't sit exams) and everyone else at the public library.
  const resolvedNavLabel = navButtonLabel ?? (isCreator ? "Dashboard" : "Exam Library");
  const resolvedNavLink = navButtonLink ?? (isCreator ? "/dashboard" : "/marketplace");

  // Get user initial for avatar
  const getUserInitial = () => {
    const email = session?.user?.email || "";
    return email.charAt(0).toUpperCase() || "U";
  };

  const AvatarButton = ({ size = "w-9 h-9", textSize = "text-sm" }: { size?: string; textSize?: string }) => (
    <button
      className={`${size} rounded-full flex items-center justify-center ${textSize} font-semibold transition-all duration-200 ring-2 ring-offset-2 ring-offset-transparent focus:outline-none ${
        isHome && !scrolled
          ? "bg-white/20 text-white ring-white/30 hover:bg-white/30 hover:ring-white/50"
          : "bg-gradient-to-br from-[#6C3EF4] to-[#A855F7] text-white ring-[#6C3EF4]/30 hover:ring-[#6C3EF4]/60 hover:shadow-lg hover:shadow-[#6C3EF4]/20"
      }`}
      aria-label="User menu"
    >
      {getUserInitial()}
    </button>
  );

  return (
    <>
      <LazyDialogHost open={showProfile}>
        <ProfileDialog isOpen={showProfile} onOpenChange={setShowProfile} />
      </LazyDialogHost>
      <nav
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          scrolled || !isHome
            ? "bg-white/80 dark:bg-[#080B14]/80 backdrop-blur-2xl border-b border-black/[0.06] dark:border-white/[0.06] shadow-sm"
            : "bg-transparent"
        }`}
      >
        <div className="container mx-auto max-w-6xl px-5">
          <div className="flex h-[60px] items-center justify-between">
            {/* Brand */}
            <Link to={brandLink} className="flex items-center gap-2.5 group" aria-label="MockSetu Home">
              <div className="w-8 h-8 flex items-center justify-center">
                <MockSetuLogo />
              </div>
              <span
                className={`text-[17px] font-bold tracking-[-0.02em] transition-colors ${
                  isHome && !scrolled ? "text-white" : "text-foreground"
                }`}
              >
                Mock<span className="text-gradient">Setu</span>
              </span>
            </Link>

            {/* Desktop nav */}
            <div className="hidden md:flex items-center gap-1">
              {/* The <button> that used to sit inside this <Link> was interactive
                  content nested in interactive content — invalid, and it is the
                  button, not the anchor, that a click lands on. The styling was
                  always the button's; it moves up onto the link itself. */}
              <Link
                to={resolvedNavLink}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-150 ${
                  isHome && !scrolled
                    ? "text-white/70 hover:text-white hover:bg-white/10"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                }`}
              >
                {resolvedNavLabel}
              </Link>

              {session ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <div className="ml-2">
                      <AvatarButton />
                    </div>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 rounded-xl shadow-xl shadow-black/10 border-border/60">
                    <DropdownMenuItem
                      onClick={openProfile}
                      className="flex items-center gap-2.5 py-2.5 cursor-pointer"
                    >
                      <User className="h-4 w-4 text-[#6C3EF4]" />
                      User Profile
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => { await supabase.auth.signOut(); navigate("/"); }}
                      className="flex items-center gap-2.5 py-2.5 text-red-500 focus:text-red-500 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Link
                  to={location.pathname === "/marketplace" ? "/student-auth?from=marketplace" : "/student-auth"}
                  className="flex items-center gap-2 px-4 py-1.5 rounded-xl text-sm font-semibold bg-[#6C3EF4] text-white hover:bg-[#5B2FE3] shadow-md shadow-[#6C3EF4]/25 hover:shadow-lg hover:shadow-[#6C3EF4]/30 hover:-translate-y-[1px] transition-all duration-200 btn-primary-glow ml-2"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Login Free
                </Link>
              )}
            </div>

            {/* Mobile hamburger */}
            <div className="md:hidden flex items-center gap-2">
              {/* Mobile avatar */}
              {session && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <div>
                      <AvatarButton size="w-8 h-8" textSize="text-xs" />
                    </div>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44 rounded-xl shadow-xl shadow-black/10 border-border/60">
                    <DropdownMenuItem
                      onClick={openProfile}
                      className="flex items-center gap-2.5 py-2.5 cursor-pointer"
                    >
                      <User className="h-4 w-4 text-[#6C3EF4]" />
                      User Profile
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => { await supabase.auth.signOut(); navigate("/"); }}
                      className="flex items-center gap-2.5 py-2.5 text-red-500 focus:text-red-500 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <Sheet open={isOpen} onOpenChange={setIsOpen}>
                <SheetTrigger asChild>
                  <button
                    className={`p-2 rounded-lg ${
                      isHome && !scrolled ? "text-white hover:bg-white/10" : "text-foreground hover:bg-secondary"
                    }`}
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[300px] border-border/60">
                  <SheetHeader className="text-left mb-6">
                    <SheetTitle className="flex items-center gap-2.5">
                      <MockSetuLogo />
                      <span className="font-bold text-[17px] tracking-tight">Mock<span className="text-gradient">Setu</span></span>
                    </SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-col gap-1">
                    <Link to={resolvedNavLink} onClick={() => setIsOpen(false)}>
                      <div className="flex items-center justify-between px-3 py-3 rounded-xl hover:bg-secondary transition-colors text-sm font-medium">
                        {resolvedNavLabel} <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </div>
                    </Link>

                    {!session && (
                      <Link
                        to={location.pathname === "/marketplace" ? "/student-auth?from=marketplace" : "/student-auth"}
                        onClick={() => setIsOpen(false)}
                      >
                        <div className="mt-3 flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#6C3EF4] text-white text-sm font-semibold shadow-lg shadow-[#6C3EF4]/25">
                          <LogIn className="h-4 w-4" /> Login Free
                        </div>
                      </Link>
                    )}

                    {!hideCreatorEntry && (
                      <div className="mt-4 pt-4 border-t border-border/60">
                        <Link to="/auth" onClick={() => setIsOpen(false)}>
                          <div className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-secondary transition-colors text-sm text-muted-foreground">
                            <Sparkles className="h-3.5 w-3.5" /> Creator Login
                          </div>
                        </Link>
                      </div>
                    )}
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </div>
      </nav>
      {/* Spacer for fixed nav */}
      {(!isHome) && <div className="h-[60px]" />}
    </>
  );
};

export default Navbar;
