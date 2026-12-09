import { ReactNode, useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ChevronDown, Clock } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SEO from "@/components/SEO";
import { loadPost, relatedPosts } from "@/data/blog";
import { setContentGroup } from "@/lib/contentGroup";
// Shared with scripts/prerender.mjs, which writes this same JSON-LD into the
// static HTML at build time.
import { buildBlogPostJsonLd } from "@/lib/seo/structuredData";

/** Render inline [text](/path) internal links inside body text as router links. */
const renderInline = (text: string): ReactNode[] => {
  const re = /\[([^\]]+)\]\((\/[^)\s]*)\)/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    nodes.push(
      <Link
        key={`lnk-${key++}`}
        to={m[2]}
        className="text-primary font-medium underline underline-offset-4 decoration-primary/40 hover:decoration-primary transition-colors"
      >
        {m[1]}
      </Link>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};

const FaqItem = ({ q, a, idx }: { q: string; a: string; idx: number }) => {
  const [open, setOpen] = useState(idx === 0);
  return (
    <div className="border-b border-border/50 last:border-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start justify-between gap-4 py-5 text-left"
      >
        <span className="text-[15px] sm:text-[16px] font-semibold text-foreground tracking-tight pr-4">
          {q}
        </span>
        <ChevronDown className={`h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="pb-5 text-[14px] sm:text-[15px] text-muted-foreground leading-[1.7]">{a}</div>
      )}
    </div>
  );
};

/**
 * Cluster CTAs, resolved by tag.
 *
 * A cluster exists to lift one URL, so every post in it ends on that URL rather
 * than on the generic library — routing a JEE reader to /marketplace spends the
 * article's intent on a page that has to ask them what exam they're sitting.
 * Tag-driven so a new post joins its funnel by being tagged, with no edit here.
 * Order matters only if a post carries two cluster tags, which no post does.
 */
const CLUSTER_CTAS = [
  {
    tag: "SSC MTS",
    to: "/ssc-mts",
    blurb:
      "Reading diagnoses; attempting improves. Sit a real SSC MTS previous year paper — free, timed, on the actual exam screen.",
    label: "SSC MTS Previous Year Papers — Free",
  },
  {
    tag: "JEE Main",
    to: "/mock-test/jee-main",
    blurb:
      "Reading diagnoses; attempting improves. Sit a full-length JEE Main paper — free, 3 hours, 300 marks, on the real NTA-style exam screen.",
    label: "Free JEE Main Mock Test — Start Now",
  },
  /**
   * JEE Advanced spokes. Listed AFTER JEE Main on purpose: the first match
   * wins, and the comparison pieces carry both tags, so a post about both exams
   * funnels to the JEE Main pillar (the page the larger cluster lifts) while a
   * post tagged "JEE Advanced" alone funnels to the Advanced page.
   */
  {
    tag: "JEE Advanced",
    to: "/mock-test/jee-advanced",
    blurb:
      "Reading diagnoses; attempting improves. Sit a two-paper JEE Advanced mock — free, with partial marking and numerical answers scored the IIT way, on the real CBT screen.",
    label: "Free JEE Advanced Mock Test — Start Now",
  },
  /** MBA spokes: the CAT pillar for anything tagged "CAT", the XAT pillar for the XAT-only posts (their CAT comparisons carry "CAT vs XAT", not the bare tag). */
  {
    tag: "CAT",
    to: "/mock-test/cat",
    blurb:
      "Reading diagnoses; attempting improves. Sit a full CAT mock — free, three 40-minute sections with auto-lock, on-screen calculator and percentile analytics.",
    label: "Free CAT Mock Test — Start Now",
  },
  {
    tag: "XAT",
    to: "/mock-test/xat",
    blurb:
      "Reading diagnoses; attempting improves. Sit a full XAT mock — free, one 170-minute Part 1 clock, Decision Making, +1 / −0.25 scoring, then the GK part.",
    label: "Free XAT Mock Test — Start Now",
  },
  /**
   * The creator cluster. Appended rather than prepended on purpose: the two
   * entries above are STUDENT funnels, and the first match wins, so a post that
   * ever carried both tags would silently route a coaching owner to a student
   * pillar. No post may carry "For Creators" alongside a student cluster tag —
   * src/__tests__/creator-cluster-tags.test.mjs enforces exactly that, which is
   * what makes appending here safe rather than merely lucky.
   */
  {
    tag: "For Creators",
    to: "/for-creators",
    blurb:
      "Reading explains; publishing teaches. Turn your next question paper into a timed online exam your students sit on the real CBT screen — free, in minutes.",
    label: "Create Your First Online Exam — Free",
  },
] as const;

const resolveCta = (tags: string[]) => CLUSTER_CTAS.find((c) => tags.includes(c.tag));

const PostFallback = () => (
  <div className="min-h-screen bg-background">
    <Navbar />
    <div className="pt-40 pb-32 flex items-center justify-center">
      <div className="h-8 w-8 rounded-full border-2 border-muted border-t-foreground animate-spin" />
    </div>
    <Footer />
  </div>
);

const BlogPost = () => {
  const { slug } = useParams<{ slug: string }>();

  const { data: post, isLoading } = useQuery({
    queryKey: ["blog-post", slug],
    queryFn: () => loadPost(slug!),
    enabled: !!slug,
    staleTime: Infinity,
  });

  /**
   * Report this article's category to GA4 as the page's content group, so a
   * whole cluster ("For Educators", "Exam Strategy") reads as one line instead
   * of two hundred separate URLs.
   *
   * Placed ABOVE the early returns below — React requires every hook to run on
   * every render, and the `post` guards return before the component body ends.
   * Cleared on unmount so a non-article route can never inherit the group.
   */
  const category = post?.category;
  useEffect(() => {
    setContentGroup(category ?? null);
    return () => setContentGroup(null);
  }, [category]);

  if (!slug) return <Navigate to="/blog" replace />;
  if (isLoading) return <PostFallback />;
  if (!post) return <Navigate to="/blog" replace />;

  const related = relatedPosts(post.slug, post.category, 3);
  const cta = resolveCta(post.tags);

  return (
    <div className="min-h-screen bg-background">
      <SEO
        title={post.metaTitle}
        description={post.metaDescription}
        path={`/blog/${post.slug}`}
        keywords={post.keywords}
        ogType="article"
        publishedTime={post.publishedAt}
        modifiedTime={post.updatedAt}
        jsonLd={buildBlogPostJsonLd(post)}
      />
      <Navbar />

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#07091A] pt-28 pb-16 px-5">
        <div className="absolute inset-0">
          <div className="absolute top-[-15%] left-1/2 -translate-x-1/2 w-[700px] h-[400px] rounded-full bg-[#6C3EF4] opacity-[0.12] blur-[120px]" />
        </div>
        <div className="relative z-10 container mx-auto max-w-3xl">
          <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-2 text-[12px] text-white/40">
            <Link to="/" className="hover:text-white/80 transition-colors">Home</Link>
            <span>/</span>
            <Link to="/blog" className="hover:text-white/80 transition-colors">Blog</Link>
            <span>/</span>
            <span className="text-white/60 truncate">{post.category}</span>
          </nav>

          <div className="text-[11px] font-bold tracking-widest text-amber-400/80 uppercase mb-4">
            {post.hero.eyebrow}
          </div>
          <h1 className="text-[30px] sm:text-[44px] md:text-[52px] font-black text-white leading-[1.1] tracking-[-0.03em] mb-5">
            {post.hero.h1}
          </h1>
          <p className="text-[16px] sm:text-[18px] text-white/55 leading-[1.7] mb-6">{post.hero.lede}</p>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-white/40">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3 w-3" /> {post.readingMinutes} min read
            </span>
            <span>·</span>
            <time dateTime={post.publishedAt}>
              Published {new Date(post.publishedAt).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" })}
            </time>
            <span>·</span>
            <time dateTime={post.updatedAt}>
              Updated {new Date(post.updatedAt).toLocaleDateString("en-IN", { year: "numeric", month: "long", day: "numeric" })}
            </time>
          </div>
        </div>
      </section>

      {/* Body */}
      <section className="py-12 sm:py-16 px-5">
        <article className="container mx-auto max-w-3xl prose-mocksetu">
          {post.content.map((block, i) => {
            if (block.type === "h2") {
              return (
                <h2
                  key={i}
                  className="text-[22px] sm:text-[28px] font-black text-foreground tracking-[-0.025em] mt-10 mb-4 first:mt-0"
                >
                  {block.text}
                </h2>
              );
            }
            if (block.type === "p") {
              return (
                <p key={i} className="text-[15px] sm:text-[16.5px] text-foreground/85 leading-[1.85] mb-5">
                  {renderInline(block.text)}
                </p>
              );
            }
            if (block.type === "ul") {
              return (
                <ul key={i} className="space-y-2.5 mb-6 mt-2">
                  {block.items.map((item) => (
                    <li
                      key={item}
                      className="text-[14.5px] sm:text-[15.5px] text-foreground/80 leading-[1.75] pl-5 relative"
                    >
                      <span className="absolute left-0 top-[10px] w-1.5 h-1.5 rounded-full bg-primary" />
                      {renderInline(item)}
                    </li>
                  ))}
                </ul>
              );
            }
            if (block.type === "quote") {
              return (
                <blockquote
                  key={i}
                  className="my-8 border-l-4 border-primary/60 pl-5 py-1 italic text-[16px] sm:text-[18px] text-foreground/75 leading-[1.7]"
                >
                  {block.text}
                </blockquote>
              );
            }
            return null;
          })}

          {/* FAQs */}
          <div className="mt-14 pt-10 border-t border-border/50">
            <h2 className="text-[22px] sm:text-[28px] font-black text-foreground tracking-[-0.025em] mb-5">
              Frequently asked
            </h2>
            <div className="rounded-2xl border border-border/60 bg-card px-5 sm:px-7">
              {post.faqs.map((f, i) => (
                <FaqItem key={f.question} q={f.question} a={f.answer} idx={i} />
              ))}
            </div>
          </div>

          {/* Tags */}
          <div className="mt-12 flex flex-wrap gap-2">
            {post.tags.map((t) => (
              <span
                key={t}
                className="px-3 py-1 rounded-full bg-secondary text-[12px] font-medium text-muted-foreground"
              >
                #{t}
              </span>
            ))}
          </div>

          {/* CTA. Cluster posts funnel to the pillar URL their cluster exists to
              lift; everything else keeps the library CTA, because routing a CGL
              reader to an MTS page helps neither them nor the rankings. See
              CLUSTER_CTAS above. */}
          {cta ? (
            <div className="mt-12 rounded-2xl bg-gradient-to-br from-amber-500/10 via-[#6C3EF4]/5 to-transparent border border-amber-500/25 p-6 sm:p-8 text-center">
              <p className="text-[15px] sm:text-[16px] text-foreground/80 mb-4">{cta.blurb}</p>
              <Link
                to={cta.to}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[14px] font-semibold text-white bg-[#6C3EF4] hover:bg-[#5B2FE3] shadow-md transition-all"
              >
                {cta.label} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <div className="mt-12 rounded-2xl bg-gradient-to-br from-[#6C3EF4]/10 via-[#A855F7]/5 to-transparent border border-primary/20 p-6 sm:p-8 text-center">
              <p className="text-[15px] sm:text-[16px] text-foreground/80 mb-4">
                Want to actually apply what you just read? Start a free MockSetu mock test now.
              </p>
              <Link
                to="/marketplace"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[14px] font-semibold text-white bg-[#6C3EF4] hover:bg-[#5B2FE3] shadow-md transition-all"
              >
                Browse Free Mock Tests <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}
        </article>
      </section>

      {/* Related */}
      {related.length > 0 && (
        <section className="py-16 px-5 bg-secondary/20">
          <div className="container mx-auto max-w-4xl">
            <h2 className="text-[22px] sm:text-[28px] font-black text-foreground tracking-[-0.025em] mb-6">
              Keep reading
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {related.map((r) => (
                <Link
                  key={r.slug}
                  to={`/blog/${r.slug}`}
                  className="group rounded-2xl border border-border/60 bg-card p-6 hover:border-primary/40 transition-all"
                >
                  <span className="text-[11px] font-bold tracking-widest text-primary/70 uppercase">
                    {r.category}
                  </span>
                  <h3 className="mt-2 text-[16px] sm:text-[18px] font-bold text-foreground tracking-tight group-hover:text-primary transition-colors">
                    {r.title}
                  </h3>
                  <p className="mt-2 text-[13px] text-muted-foreground leading-[1.65] line-clamp-2">
                    {r.excerpt}
                  </p>
                </Link>
              ))}
            </div>
            <div className="mt-8 text-center">
              <Link
                to="/blog"
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to all articles
              </Link>
            </div>
          </div>
        </section>
      )}

      <Footer />
    </div>
  );
};

export default BlogPost;
