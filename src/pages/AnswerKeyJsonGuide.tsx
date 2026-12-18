import { useEffect, useState } from "react";
import { ListChecks, ChevronRight, ArrowUp, ArrowRight, Copy, Check, AlertTriangle } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SEO from "@/components/SEO";
import { STATIC_PAGE_SEO } from "@/data/staticPageSeo";
import { useToast } from "@/hooks/use-toast";
import { ANSWER_KEY_JSON_PROMPT, ANSWER_KEY_SAMPLE_JSON } from "@/lib/answerKeyImport/jsonPrompt.js";

const tocSections = [
  { id: "before-you-start", label: "Before you start" },
  { id: "step-1-copy", label: "Step 1 · Copy the prompt" },
  { id: "step-2-run", label: "Step 2 · Run it in your AI" },
  { id: "step-3-copy", label: "Step 3 · Copy the JSON" },
  { id: "step-4-upload", label: "Step 4 · Upload in MockSetu" },
  { id: "step-5-review", label: "Step 5 · Check and save" },
  { id: "json-format", label: "The JSON format" },
  { id: "fixing-errors", label: "Fixing errors" },
  { id: "faq", label: "Questions" },
];

// The "Need a look" lines of the review, in the matcher's own words (Q numbers
// and section names left out), and what each one means. The test checks every
// left-hand text against what keyMatch.js prints.
const needALookRows: [string, string][] = [
  ["Not in the key", "The key does not name these questions. Their answers stay as they are."],
  ["Key gives no answer", "The key has a dash or a blank for these, or the AI could not read them. Nothing changes."],
  [
    "Excluded from scoring, left as is",
    "These questions do not count in the score, so their answers are not changed.",
  ],
  [
    'key says "Bonus"',
    "The key prints a word (Bonus, Dropped) instead of an answer, or a word where an option should be. Nothing is saved for it. If you want an answer there, click it on the Answer Key screen and set it yourself.",
  ],
  [
    'key says "Bonus", but this is a numeric question',
    "A numeric question takes a number, and the key prints a word here. Nothing is saved for it. Check the key, or set the answer yourself on the Answer Key screen.",
  ],
  [
    'key says "F", but this question has 4 options',
    "The key names an option the question does not have, or gives a fraction such as 3/4 where an option should be. See Fixing errors below.",
  ],
  [
    'key says "b", but this is a numeric question with no options',
    "The key picks an option, but this numeric question has no options to pick from. Check that the question numbers match. If the question really has options, add them, then upload the key again.",
  ],
  [
    'key says "3/4", but a numeric question cannot take a fraction',
    "Students type a numeric answer in a number box, and a fraction cannot go in it. Nothing is saved for it. To keep the fraction, open the question, set its Question Type to Text, then upload the key again.",
  ],
  ["key gives two answers for a numeric question", "A numeric question takes one answer. Check the key."],
  [
    "option 4 of this question is empty",
    "The key picks an option that has no text or picture yet. Fill in the options, then upload the key again.",
  ],
  ["this question has no options yet", "Add the options to the question first, then upload the key again."],
  [
    "this question's type is not set",
    "Open the question, pick its Question Type, then upload the key again.",
  ],
  [
    'Section "Physics" in the key does not match any section of this paper',
    "Change that name in the JSON to the section's name in your paper, then press Read JSON again.",
  ],
  ["In the key but not in this paper", "See Fixing errors below."],
  [
    'In the key under "Physics" but not in this paper',
    "The key has answers under that heading for question numbers your paper does not have. Those answers are skipped. See Fixing errors below.",
  ],
];

const SectionHeading =({ id, title, sub }: { id: string; title: string; sub?: string }) => (
  <div id={id} className="scroll-mt-24 pt-10 pb-3 border-b border-border/50 mb-6">
    {sub && <p className="text-xs font-bold tracking-widest text-primary uppercase mb-1">{sub}</p>}
    <h2 className="text-[22px] font-bold text-foreground tracking-tight">{title}</h2>
  </div>
);

const P = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[15px] text-muted-foreground leading-[1.85] mb-4">{children}</p>
);

const UL = ({ items }: { items: React.ReactNode[] }) => (
  <ul className="mb-5 space-y-2">
    {items.map((item, i) => (
      <li key={i} className="flex gap-3 text-[14.5px] text-muted-foreground leading-[1.75]">
        <ChevronRight className="h-4 w-4 mt-[3px] flex-shrink-0 text-primary/50" />
        <span>{item}</span>
      </li>
    ))}
  </ul>
);

const OL = ({ items }: { items: React.ReactNode[] }) => (
  <ol className="mb-5 space-y-2 list-decimal pl-5">
    {items.map((item, i) => (
      <li key={i} className="text-[14.5px] text-muted-foreground leading-[1.75]">
        {item}
      </li>
    ))}
  </ol>
);

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="px-1.5 py-0.5 rounded bg-secondary text-[12.5px] font-mono text-foreground">
    {children}
  </code>
);

function CopyBlock({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({
        title: "Copied!",
        description: label ? `${label} copied to clipboard.` : "Copied to clipboard.",
      });
    } catch {
      toast({
        title: "Couldn't copy",
        description: "Select the text manually and copy it.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="relative mb-6 group">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm transition-all"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Copied!" : "Copy"}
      </button>
      <pre className="bg-[#0c0f1a] text-slate-100 text-[12.5px] leading-[1.6] p-5 pt-14 pr-28 rounded-lg overflow-x-auto whitespace-pre font-mono max-h-[520px]">
        {text}
      </pre>
    </div>
  );
}

const AnswerKeyJsonGuide = () => {
  const [activeSection, setActiveSection] = useState("before-you-start");
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowTop(window.scrollY > 400);
      const ids = tocSections.map((s) => s.id);
      for (let i = ids.length - 1; i >= 0; i--) {
        const el = document.getElementById(ids[i]);
        if (el && el.getBoundingClientRect().top <= 120) {
          setActiveSection(ids[i]);
          break;
        }
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Honor #anchor in the URL on mount and on hash changes (the browser's own
  // hash scroll fires before this tree has painted).
  useEffect(() => {
    const scrollToHash = () => {
      const hash = window.location.hash.slice(1);
      if (!hash) return;
      requestAnimationFrame(() => {
        const el = document.getElementById(hash);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
          setActiveSection(hash);
        }
      });
    };
    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <SEO {...STATIC_PAGE_SEO.answerKeyJsonGuide} />
      <Navbar />

      {/* Hero */}
      <div className="bg-[#07091A] pt-32 pb-16 px-5 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#6C3EF4]/15 border border-[#6C3EF4]/25 mb-6">
          <ListChecks className="h-7 w-7 text-[#6C3EF4]" />
        </div>
        <h1 className="text-[36px] sm:text-[48px] font-black text-white tracking-[-0.03em] leading-tight">
          Answer Key JSON Guide
        </h1>
        <p className="mt-3 text-white/40 text-[15px] max-w-xl mx-auto">
          Turn a printed answer key into JSON with ChatGPT, then upload it to the Answer Key
          screen of your paper in a minute.
        </p>
      </div>

      {/* Body */}
      <div className="container mx-auto max-w-6xl px-5 py-16">
        <div className="flex gap-12">
          {/* Sticky ToC */}
          <aside className="hidden lg:block w-56 flex-shrink-0">
            <div className="sticky top-24">
              <p className="text-[11px] font-bold tracking-widest text-muted-foreground/60 uppercase mb-4">
                Contents
              </p>
              <nav className="space-y-0.5">
                {tocSections.map((s) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className={`block px-3 py-1.5 rounded-lg text-[13px] transition-all duration-150 ${
                      activeSection === s.id
                        ? "bg-primary/8 text-primary font-semibold"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                    }`}
                  >
                    {s.label}
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          {/* Content */}
          <div className="flex-1 min-w-0 max-w-3xl">
            {/* Before you start */}
            <SectionHeading id="before-you-start" title="Before you start" />
            <P>You need three things:</P>
            <UL
              items={[
                <>
                  <strong>Your paper on MockSetu, with its questions already in it.</strong> The
                  key is matched to those questions, so add them first.
                </>,
                <>
                  <strong>The printed answer key.</strong> A screenshot, a photo, a PDF page or
                  plain text all work. Example: the ANSWER KEYS grid at the end of a paper.
                </>,
                <>
                  <strong>Any AI chat:</strong> ChatGPT, Gemini or Claude.
                </>,
              ]}
            />
            <P>
              If the admin has switched on AI reading for your account, the Answer Key screen can
              read a screenshot directly. This page is the way that works for everyone.
            </P>

            {/* Step 1 */}
            <SectionHeading id="step-1-copy" title="Step 1 · Copy the prompt" sub="Step 1 of 5" />
            <P>Press Copy at the top right of the box. You paste it into your AI in Step 2.</P>
            <CopyBlock text={ANSWER_KEY_JSON_PROMPT} label="Prompt" />
            <P>
              The prompt tells the AI to copy the key, never to solve the questions. Every answer
              must come from your printed key.
            </P>

            {/* Step 2 */}
            <SectionHeading id="step-2-run" title="Step 2 · Run it in your AI" sub="Step 2 of 5" />
            <OL
              items={[
                "Open ChatGPT, Gemini or Claude and start a new chat.",
                "Paste the prompt from Step 1.",
                "Under the prompt, attach the screenshot or photo of the key, or paste the key as text.",
                "Send.",
              ]}
            />
            <span className="block rounded-md bg-amber-50 dark:bg-amber-950/30 border-l-4 border-amber-400 dark:border-amber-500 px-3 py-2.5 mb-5">
              <span className="flex gap-2 text-[14.5px] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 mt-[3px] flex-shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <strong>Two sets in one key?</strong> If the key has columns such as Set A and
                  Set B, the AI will ask which one you want. Answer it, for example "Set B". Pick
                  the set printed on your paper.
                </span>
              </span>
            </span>

            {/* Step 3 */}
            <SectionHeading id="step-3-copy" title="Step 3 · Copy the JSON" sub="Step 3 of 5" />
            <P>
              Press the copy button on the AI's reply. Copying the whole reply is fine. The
              uploader finds the JSON inside it and ignores the words around it.
            </P>

            {/* Step 4 */}
            <SectionHeading id="step-4-upload" title="Step 4 · Upload in MockSetu" sub="Step 4 of 5" />
            <OL
              items={[
                <>
                  Open your paper and press <strong>Answer key</strong> in the bar at the top. On
                  a phone it is in the three-dot menu, as <strong>Answer Key</strong>.
                </>,
                <>
                  Press <strong>Upload key</strong>. It shows only while the paper is not published.
                  On a paper with more than one language, switch to its primary language first.
                </>,
                <>
                  In the box <strong>JSON from ChatGPT</strong>, paste the JSON. Or press{" "}
                  <strong>Choose file</strong> and pick a <Code>.json</Code> file.
                </>,
                <>
                  Press <strong>Read JSON</strong>.
                </>,
              ]}
            />
            <P>Nothing is saved yet. You see a summary first.</P>

            {/* Step 5 */}
            <SectionHeading id="step-5-review" title="Step 5 · Check and save" sub="Step 5 of 5" />
            <P>
              The screen <strong>Check before saving</strong> counts the answers. Example: "60
              will change, 12 already the same, 3 need a look".
            </P>
            <UL
              items={[
                <>
                  <strong>Will change:</strong> each answer shows the old one and the new one, like
                  3{" "}
                  <ArrowRight
                    className="inline h-3.5 w-3.5 align-[-2px] text-muted-foreground"
                    aria-label="becomes"
                  />{" "}
                  4. These are saved. An answer with a small orange dot has a short note under it;
                  it is still saved.
                </>,
                <>
                  <strong>Need a look:</strong> these rows are not saved. Each line says why, in
                  the words of the table below.
                </>,
                <>
                  <strong>Already the same:</strong> left as they are.
                </>,
              ]}
            />
            <div className="overflow-x-auto rounded-lg border border-border/50 mb-6">
              <table className="w-full text-[13.5px]">
                <thead className="bg-secondary/60 text-foreground">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-semibold w-2/5">The line says</th>
                    <th className="text-left py-2.5 px-4 font-semibold">What it means</th>
                  </tr>
                </thead>
                <tbody className="text-muted-foreground">
                  {needALookRows.map(([says, means]) => (
                    <tr key={says} className="border-t border-border/30 align-top">
                      <td className="py-3 px-4">{says}</td>
                      <td className="py-3 px-4">{means}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <P>
              Other lines are notes in plain words, such as a question number that appears twice
              in the key. Read them before you save. An answer a note says was used is under Will
              change.
            </P>
            <P>
              <strong>Some answers change the question's type too.</strong> When the key's answer
              cannot fit the question as it is, the key wins. The type changes with the answer, and
              the note under the answer says how. A line under Will change counts them: "2 of these
              also change the question's type or options to match the key; their notes say how."
              Nothing changes until you press Save. The notes you may see:
            </P>
            <UL
              items={[
                <>
                  A question imported with the two placeholder options "Manual entry needed" and "See
                  PDF" takes the key's answer as typed. A number makes it a numeric question:
                  "becomes a numeric question; its 2 placeholder options are removed". Anything else,
                  such as a word or a letter, makes it a text question: "becomes a text question; its
                  2 placeholder options are removed".
                </>,
                <>
                  A number past the options, such as "2035" on a question with four options:
                  "becomes a numeric question; its 4 options are removed".
                </>,
                <>
                  Options 1 and 3 on a single-choice question: "becomes a multiple-answer question;
                  the key gives options 1 and 3".
                </>,
                <>
                  An option number or letter on a numeric or text question that has real options:
                  "becomes a single-choice question; the key gives option 2".
                </>,
                <>
                  A numeric or text question that still has options from an earlier change of type,
                  even empty ones, loses them too: "its 4 options are removed; a numeric question has
                  no options", or "its 4 options are removed; a text question has no options".
                </>,
                <>
                  A fraction such as "3/4" makes a text question, not a numeric one, because the
                  number box on the exam screen cannot take a slash. Students then score only by
                  typing 3/4 as the key shows it; 0.75 is marked wrong. That is only when the type
                  changes: on a numeric question, or on a question with real options, a fraction goes
                  under Need a look.
                </>,
              ]}
            />
            <P>
              If questions you know have real options say "options are removed", the key does not
              match your paper. Do not save: press <strong>Back</strong> and check the set and the
              question numbers.
            </P>
            <P>
              When it looks right, press <strong>Save N answers</strong>. The button shows the real
              number, such as Save 60 answers. Each answer under Will change replaces the one stored
              in your paper, with the change its note describes. A question the key does not mention
              is left as it is, and listed so you can see it.
            </P>

            {/* JSON format */}
            <SectionHeading id="json-format" title="The JSON format" />
            <P>
              The prompt makes the AI write this shape. Each section has a name and its answers.
              Inside <Code>"answers"</Code>, each question number is followed by its answer.
            </P>
            <CopyBlock text={ANSWER_KEY_SAMPLE_JSON} label="Sample JSON" />
            <P>An answer can be one of these:</P>
            <UL
              items={[
                <>
                  <strong>An option number.</strong> <Code>4</Code> means the fourth option.
                </>,
                <>
                  <strong>An option letter.</strong> <Code>"b"</Code> means the second option.
                </>,
                <>
                  <strong>A number to type</strong>, written as text. <Code>"2035"</Code>,{" "}
                  <Code>"0.5"</Code> or <Code>"-3"</Code>. Use this for numeric questions.
                </>,
                <>
                  <strong>Several correct options</strong>, in a list. <Code>[1, 3]</Code> means the
                  first and the third.
                </>,
                <>
                  <strong>A word</strong>, as printed. It is saved on a text question, and on a
                  question that still says Manual entry needed, which then becomes a text question.
                  On any other question a word is not saved; it shows under Need a look so you can
                  decide. <Code>"Bonus"</Code> or <Code>"Dropped"</Code> is never saved.
                </>,
                <>
                  <strong>No answer.</strong> <Code>null</Code> leaves that question as it is.
                </>,
              ]}
            />
            <P>
              <strong>Option numbers count from 1, exactly as printed.</strong> A key that prints
              (3) means the third option, so the JSON says <Code>3</Code>. Never write 2 for it.
              MockSetu does the counting itself.
            </P>
            <P>
              You do not tell MockSetu what kind of question it is. It looks at each question in
              your paper and reads the answer the right way: 4 is an option on a choice question
              and a number on a numeric one. When the answer cannot fit the question as it is,
              such as "2035" on a choice question, the question's type is changed to fit the
              answer, and the screen Check before saving says so before anything is saved.
            </P>
            <P>
              <strong>Sections.</strong> If the numbering starts again in each section (Physics 1
              to 25, Chemistry 1 to 25), the key must have one section per heading, named like the
              sections of your paper. If the numbers run straight through, one section named{" "}
              <Code>All</Code> is enough.
            </P>

            {/* Fixing errors */}
            <SectionHeading id="fixing-errors" title="Fixing errors" />
            <div className="overflow-x-auto rounded-lg border border-border/50 mb-6">
              <table className="w-full text-[13.5px]">
                <thead className="bg-secondary/60 text-foreground">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-semibold w-2/5">What you see</th>
                    <th className="text-left py-2.5 px-4 font-semibold">What to do</th>
                  </tr>
                </thead>
                <tbody className="text-muted-foreground">
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">This is not valid JSON</td>
                    <td className="py-3 px-4">
                      Part of the reply was cut off. Copy the whole reply again, from the first{" "}
                      <Code>{"{"}</Code> to the last <Code>{"}"}</Code>. Or ask the AI to send the
                      JSON again. If the AI asked you a question instead (such as which set),
                      answer it and copy the reply that follows.
                    </td>
                  </tr>
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">Could not find the answers</td>
                    <td className="py-3 px-4">
                      The JSON has a different shape. It needs <Code>"sections"</Code> with{" "}
                      <Code>"answers"</Code> inside, like the sample above. Run Step 2 again with the
                      prompt unchanged.
                    </td>
                  </tr>
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">The JSON has no answers in it</td>
                    <td className="py-3 px-4">
                      The AI sent the shape with nothing inside, such as{" "}
                      <Code>"answers": {"{ }"}</Code>. Run Step 2 again, and check that the key is
                      attached or pasted under the prompt.
                    </td>
                  </tr>
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">This paper restarts the numbering in each section</td>
                    <td className="py-3 px-4">
                      Your paper numbers 1, 2, 3 again in every section, so the key needs section
                      headings. Put the headings in the screenshot, or add <Code>"sections"</Code>{" "}
                      to the JSON, one per heading.
                    </td>
                  </tr>
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">
                      key says "F", but this question has 4 options
                    </td>
                    <td className="py-3 px-4">
                      The key names an option the question does not have. Check that the key
                      matches your paper: same question numbers, same set. A whole or decimal
                      number such as "2035" is not an error, because the question becomes a numeric
                      question, as Step 5 explains. A fraction such as "3/4" is one: if an option
                      reads 3/4, click that option on the Answer Key screen yourself.
                    </td>
                  </tr>
                  <tr className="border-t border-border/30 align-top">
                    <td className="py-3 px-4">In the key but not in this paper</td>
                    <td className="py-3 px-4">
                      The key has more questions than your paper (for example 76 to 90 when the
                      paper stops at 75), or it is for another paper or set. Those rows are skipped.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* FAQ */}
            <SectionHeading id="faq" title="Questions" />
            <P>
              <strong>Does it change my questions or options?</strong> Usually only the answers
              change. When the key's answer does not fit a question, its type changes too, and a
              question that becomes numeric or text loses its options. A numeric or text question
              that still had options loses them as well. The note under that answer says so before
              you save. After such a change, your paper may show "Worth a check." at the top of
              Exam Details, because the instructions can name the question types. Read them over
              before you publish.
            </P>
            <P>
              <strong>Can I undo it?</strong> Upload your old key again, or open{" "}
              <strong>Answer key</strong> and click any answer to change it. A question whose type
              or options changed is different: an old key does not bring its options back, and may
              not change its type back. Open the question, set its Question Type, and type the
              options again if they went.
            </P>
            <P>
              <strong>My paper has more than one language.</strong> Upload on the primary language.
              The other languages follow it.
            </P>
          </div>
        </div>
      </div>

      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="fixed bottom-8 right-8 z-30 inline-flex items-center justify-center w-11 h-11 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 transition-all"
          aria-label="Back to top"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      )}

      <Footer />
    </div>
  );
};

export default AnswerKeyJsonGuide;
