import { useEffect, useState } from "react";
import { FileJson, ChevronRight, ArrowUp, Copy, Check, AlertTriangle } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SEO from "@/components/SEO";
import { STATIC_PAGE_SEO } from "@/data/staticPageSeo";
import { useToast } from "@/hooks/use-toast";
import { EXTRACTION_PROMPT } from "@/lib/extractionPrompt.js";

const tocSections = [
  { id: "before-you-start", label: "Before you start" },
  { id: "step-1-copy", label: "Step 1 — Copy the prompt" },
  { id: "step-2-run", label: "Step 2 — Run it in your AI" },
  { id: "step-3-save", label: "Step 3 — Copy the JSON" },
  { id: "step-4-upload", label: "Step 4 — Paste or upload" },
  { id: "step-5-review", label: "Step 5 — Review & confirm" },
  { id: "step-6-repeat", label: "Step 6 — Repeat per language" },
  { id: "step-7-publish", label: "Step 7 — Publish" },
  { id: "passage-questions", label: "Passage-based questions" },
  { id: "sample-json", label: "Sample JSON" },
  { id: "fixing-errors", label: "Fixing errors" },
  { id: "fix-missing-answers", label: "→ Missing answers" },
  { id: "fix-invalid-json", label: "→ Invalid JSON syntax" },
  { id: "fix-schema-version", label: "→ Wrong schema version" },
  { id: "fix-language-mismatch", label: "→ Language mismatch" },
  { id: "fix-missing-sections", label: "→ No sections" },
  { id: "fix-file-too-large", label: "→ JSON too large" },
  { id: "fix-file-read", label: "→ Couldn't read file" },
  { id: "troubleshooting", label: "Troubleshooting" },
];



const FIX_MISSING_ANSWERS_PROMPT = String.raw`The JSON you produced has "correct_answer": null on questions
whose answers ARE printed in the PDF I gave you.

Do this before re-emitting:

1. Read the WHOLE PDF again, LAST PAGES FIRST. Exam papers print
   the key at the end — a page headed ANSWER KEY / ANSWERS / KEY /
   SOLUTIONS / HINTS & SOLUTIONS / उत्तर कुंजी, a bare grid of
   numbers with no heading, "Ans.(b)" lines under the questions,
   "S25. Ans.(d)" solution items, or one bold / ticked option per
   question. Also check the cover for a Set / Series / Booklet Code
   / Shift, and use ONLY that column of the key.

2. Transcribe the key into _extraction_summary.answer_key.transcript
   BEFORE re-emitting any question — one token per question,
   "<printed q_no>:<answer exactly as printed>", e.g.
   "1:3 2:1 3:(b) 21:7.00 30:Bonus". Copy the printed LABELS, not
   indices. Pair each answer with the question NUMBER printed beside
   it, never with its position in the text flow.

3. Convert each label to a ZERO-BASED index: (1)/(a)/(A)/(क) → "0",
   (2)/(b) → "1", (3)/(c) → "2", (4)/(d) → "3", (5)/(e) → "4".
   A printed digit is a LABEL, not an index — a key of "(3)" is
   "correct_answer": "2", never "3".

4. Never solve a question to find its answer, and never answer from
   your own knowledge. Only transcribe what the PDF states.

5. LEAVE PLACEHOLDERS ALONE. A question whose options are
   "[Manual entry needed — unsupported type in v1]" and
   "[See PDF Q<n> for the actual answer]" is a numeric / TITA /
   match question that this format cannot hold. Its correct_answer
   stays null even though the PDF prints an answer — an index there
   would tick one of those two placeholder strings. Put the printed
   value in its needs_manual_review reason instead, as
   "placeholder — numeric/TITA unsupported in v1 (key: 7.00)".

6. Any other question you still cannot answer keeps
   "correct_answer": null AND gets an entry in
   _extraction_summary.needs_manual_review whose reason starts with
   "answer key — " and quotes what the PDF printed.

Do NOT change anything else — questions, options, section names,
passages, marks and math must be preserved exactly.

Re-emit the FULL JSON between <<<EXAM_JSON_START>>> and
<<<EXAM_JSON_END>>>. Here is the JSON to fix — paste it below this
prompt:`;

const FIX_INVALID_JSON_PROMPT = String.raw`The JSON file you generated for me is structurally invalid —
MockSetu's parser failed because of a syntax error somewhere in
the file.

Please:
1. Re-emit the FULL JSON between the literal delimiters
   <<<EXAM_JSON_START>>> and <<<EXAM_JSON_END>>>.
2. Make the JSON STRICTLY valid:
   - All strings double-quoted
   - No trailing commas
   - No comments and no shell-style ## headers
   - All braces { } and brackets [ ] balanced
   - Every " INSIDE a string value either escaped as \" or
     converted to a Unicode curly quote (“ ” ‘ ’). This is the
     #1 cause — check book / essay titles in passages first
     (e.g. "Writing Ocean Worlds", "The Affluent Society").
   - No other unescaped double-quotes inside string values
   - Every LaTeX backslash DOUBLED inside JSON strings
     (e.g. LaTeX \frac{a}{b} becomes "\\frac{a}{b}" in JSON;
     \sqrt{7} becomes "\\sqrt{7}")
3. Do NOT change any content — questions, options, answers, marks,
   section names, passages, and math must be preserved exactly.
4. Mentally parse the JSON before emitting; make sure it would
   parse with a strict parser.

Here is the broken JSON to fix — paste it below this prompt:`;

const FIX_SCHEMA_VERSION_PROMPT = `The JSON you produced has an unsupported or missing
schema_version. MockSetu only accepts schema_version "1.0".

Please re-emit the FULL JSON with:
  "schema_version": "1.0"
as the first field after the opening brace.

Do NOT change anything else — keep questions, options, answers,
marks, and section names exactly as they are.

Output between <<<EXAM_JSON_START>>> and <<<EXAM_JSON_END>>>.

Here is the JSON to fix — paste it below this prompt:`;

const FIX_LANGUAGE_PROMPT = `The JSON's "language" field doesn't match the language slot I
am uploading to in MockSetu.

The correct language code for this upload is: "______"
(use "en" for English, "hi" for Hindi).

Please re-emit the FULL JSON with that exact value in the
"language" field. Do NOT change anything else — keep questions,
options, answers, marks, and section names exactly as they are.

Output between <<<EXAM_JSON_START>>> and <<<EXAM_JSON_END>>>.

Here is the JSON to fix — paste it below this prompt:`;

const FIX_MISSING_SECTIONS_PROMPT = `The JSON you produced is missing the "sections" array (or it is
empty). MockSetu requires at least one section, and every question
must live inside a section.

Please re-extract from the original PDF, making sure to group all
questions into "sections", each with a "name" field that matches
my exam's section names exactly.

My exam's section names, in order:
  1. ______
  2. ______
  3. ______
  (add more lines if your exam has more sections)

For each section, put its questions inside a "questions" array.
Follow the schema in my original prompt.

Output between <<<EXAM_JSON_START>>> and <<<EXAM_JSON_END>>>.`;

const PASSAGE_EXAMPLE_JSON = String.raw`{
  "schema_version": "1.0",
  "language": "en",
  "sections": [
    {
      "name": "Verbal Ability and Reading Comprehension",
      "questions": [
        {
          "q_no": 1,
          "passage": "The Indian Ocean world is a term used to describe the very long-lasting connections among the coasts of East Africa, the Arab coasts, and South and East Asia. These connections were made possible by the geography of the Indian Ocean — for much of history, travel by sea was much easier than by land.",
          "text": "According to the passage, what made the Indian Ocean connections possible?",
          "answer_type": "single",
          "options": [
            "Advances in shipbuilding technology",
            "The geography of the Indian Ocean",
            "Colonial trading policies",
            "Religious pilgrimage routes"
          ],
          "correct_answer": "1"
        },
        {
          "q_no": 2,
          "passage": "The Indian Ocean world is a term used to describe the very long-lasting connections among the coasts of East Africa, the Arab coasts, and South and East Asia. These connections were made possible by the geography of the Indian Ocean — for much of history, travel by sea was much easier than by land.",
          "text": "Which of the following is NOT mentioned in the passage as part of the Indian Ocean world?",
          "answer_type": "single",
          "options": [
            "East Africa",
            "Arab coasts",
            "Western Europe",
            "South Asia"
          ],
          "correct_answer": "2"
        }
      ]
    }
  ]
}`;

const SAMPLE_JSON = String.raw`{
  "schema_version": "1.0",
  "language": "en",
  "_extraction_summary": {
    "source_pdf": "sample-exam.pdf",
    "model": "gpt-5",
    "total_in_pdf": 3,
    "extracted": 3,
    "skipped": [],
    "needs_manual_review": [],
    "marks_source": "not_present",
    "answers_source": "found_in_pdf",
    "answer_key": {
      "found": true,
      "applied": true,
      "format": "grid",
      "pages": [12],
      "label_style": "abcd",
      "numbering": "restarts_per_section",
      "sets_in_key": [],
      "set_used": null,
      "transcript": {
        "Verbal": "1:b",
        "Quantitative": "1:b 2:b"
      },
      "answered": 3,
      "left_null": 0,
      "note": ""
    }
  },
  "sections": [
    {
      "name": "Verbal",
      "questions": [
        {
          "q_no": 1,
          "text": "Passage:\n\nThe Indian Ocean world is a term used to describe the very long-lasting connections among the coasts of East Africa, the Arab coasts, and South and East Asia. These connections were made possible by the geography of the Indian Ocean — for much of history, travel by sea was much easier than by land.\n\nQuestion: According to the passage, what made the Indian Ocean connections possible?",
          "answer_type": "single",
          "options": [
            "Advances in shipbuilding technology",
            "The geography of the Indian Ocean",
            "Colonial trading policies",
            "Religious pilgrimage routes"
          ],
          "correct_answer": "1"
        }
      ]
    },
    {
      "name": "Quantitative",
      "questions": [
        {
          "q_no": 1,
          "text": "If $\\sqrt{5x+9} + \\sqrt{5x-9} = 3(2+\\sqrt{2})$, then $\\sqrt{10x+9}$ is equal to:",
          "answer_type": "single",
          "options": ["$3\\sqrt{7}$", "$4\\sqrt{5}$", "$3\\sqrt{31}$", "$2\\sqrt{7}$"],
          "correct_answer": "1"
        },
        {
          "q_no": 2,
          "text": "A rectangle has length-to-width ratio 5:3. If twice the perimeter is 96 cm, find the area (in $\\text{cm}^2$).",
          "answer_type": "single",
          "options": ["225", "135", "196", "180", "154"],
          "correct_answer": "1"
        }
      ]
    }
  ]
}`;

const SectionHeading = ({ id, title, sub }: { id: string; title: string; sub?: string }) => (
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
      <pre className="bg-[#0c0f1a] text-slate-100 text-[12.5px] leading-[1.6] p-5 pr-28 rounded-lg overflow-x-auto whitespace-pre font-mono max-h-[520px]">
        {text}
      </pre>
    </div>
  );
}

const JsonUploadGuide = () => {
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

  // Honor #anchor in the URL on mount and on hash changes. The browser's
  // built-in hash scroll fires before this React tree has painted, so the
  // target element doesn't exist yet and the page lands at the top. We
  // re-run scrollIntoView after paint (via rAF) so deep links from the
  // upload dialog's "See how to fix this →" link land on the right section.
  useEffect(() => {
    const scrollToHash = () => {
      const hash = window.location.hash.slice(1);
      if (!hash) return;
      // Wait one frame so SectionHeading nodes are mounted.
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
      <SEO
        {...STATIC_PAGE_SEO.jsonUploadGuide}
      />
      <Navbar />

      {/* Hero */}
      <div className="bg-[#07091A] pt-32 pb-16 px-5 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#6C3EF4]/15 border border-[#6C3EF4]/25 mb-6">
          <FileJson className="h-7 w-7 text-[#6C3EF4]" />
        </div>
        <h1 className="text-[36px] sm:text-[48px] font-black text-white tracking-[-0.03em] leading-tight">
          JSON Upload Guide
        </h1>
        <p className="mt-3 text-white/40 text-[15px] max-w-xl mx-auto">
          Convert your exam PDF into JSON using your own AI, then paste it into MockSetu. About 5 minutes per language.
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
                    } ${s.label.startsWith("→") ? "pl-6" : ""}`}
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
            <P>You need three things to use this feature:</P>
            <UL
              items={[
                <>
                  <strong>An exam already created in MockSetu.</strong> Sections are optional: if
                  the exam has none yet, the upload preview creates them from your JSON's section
                  names (mock exams ask for a time per section). If it already has sections, note
                  their exact names — the JSON must match them.
                </>,
                <>
                  <strong>A PDF</strong> of your exam paper (the source you want to convert).
                </>,
                <>
                  <strong>A frontier-AI account</strong>: ChatGPT, Claude or Gemini, on their
                  current top tier with a thinking / reasoning mode. Small or older models
                  transcribe maths badly and lose answer keys — do not use them for this.
                </>,
              ]}
            />
            <P>Typical time: about 5 minutes per language.</P>

            {/* Step 1 */}
            <SectionHeading id="step-1-copy" title="Step 1 — Copy the prompt" sub="Step 1 of 7" />
            <P>
              Click the Copy button at the top-right of the block below. You'll paste this into
              your AI in Step 2.
            </P>
            <CopyBlock text={EXTRACTION_PROMPT} label="Prompt" />
            <P>
              What this prompt does: it instructs the AI to read your PDF and produce JSON in
              the exact format MockSetu expects, and to <strong>never invent</strong> answers or
              marks — only convert what's actually in the PDF.
            </P>

            {/* Step 2 */}
            <SectionHeading id="step-2-run" title="Step 2 — Run it in your AI" sub="Step 2 of 7" />
            <OL
              items={[
                "Open ChatGPT, Claude, or Gemini in a new tab and start a fresh chat.",
                "Paste the prompt from Step 1.",
                <span className="block rounded-md bg-amber-50 dark:bg-amber-950/30 border-l-4 border-amber-400 dark:border-amber-500 px-3 py-2.5 -ml-1">
                  <span className="flex gap-2">
                    <AlertTriangle className="h-4 w-4 mt-[3px] flex-shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="text-amber-900 dark:text-amber-200 font-semibold">
                      <strong>Before sending, don't skip this:</strong> fill in the placeholders at the
                      bottom of the prompt — the language code (<Code>en</Code> or <Code>hi</Code>) and
                      your exam's section names in the order they appear in MockSetu (or, if the exam
                      has no sections yet, the names you want it to have).
                    </span>
                  </span>
                </span>,
                "Attach your PDF to the chat.",
                "Send.",
              ]}
            />
            <P>
              The AI replies with a JSON block wrapped between{" "}
              <Code>&lt;&lt;&lt;EXAM_JSON_START&gt;&gt;&gt;</Code> and{" "}
              <Code>&lt;&lt;&lt;EXAM_JSON_END&gt;&gt;&gt;</Code>.
            </P>

            {/* Step 3 */}
            <SectionHeading id="step-3-save" title="Step 3 — Copy the JSON" sub="Step 3 of 7" />
            <P>
              There are two ways to get the JSON from your AI into MockSetu. Copying is the quick
              one; a file is worth making only when you want to keep or share the JSON.
            </P>
            <P>
              <strong>Option A — Copy it (recommended).</strong> Click the Copy button on the
              AI's code block, or select everything between the delimiters and copy. That's it —
              in Step 4 you paste it straight into MockSetu. Copying the whole reply is fine,
              delimiters and all: the parser strips the{" "}
              <Code>&lt;&lt;&lt;EXAM_JSON_START&gt;&gt;&gt;</Code> markers, markdown code fences
              and any explanation around the JSON. No file, no text editor, no encoding
              setting — which is also where the <Code>LozÃ¨re</Code>-style garbage usually
              creeps in.
            </P>
            <P>
              <strong>Option B — Save it as a file.</strong>
            </P>
            <OL
              items={[
                "Select everything between the delimiters in the AI's reply (including or excluding the delimiter lines — both work; the parser strips them).",
                "Copy.",
                "Open Notepad, TextEdit, or VS Code.",
                "Paste.",
                <>
                  Save the file with a <Code>.json</Code> extension <strong>and with UTF-8
                  encoding</strong>. In Notepad: <em>Save As → Encoding dropdown → UTF-8</em>.
                  In VS Code: confirm the bottom-right status bar reads <Code>UTF-8</Code>.
                  Avoid <em>ANSI</em> or <em>Western (Windows-1252)</em> — those mangle
                  accented letters and em-dashes into <Code>LozÃ¨re</Code>, <Code>â</Code>,
                  <Code>Â°</Code>, and friends.
                </>,
                <>
                  Tip: include the language code in the filename, e.g.{" "}
                  <Code>my-exam-en.json</Code>.
                </>,
              ]}
            />

            {/* Step 4 */}
            <SectionHeading
              id="step-4-upload"
              title="Step 4 — Paste or upload in MockSetu"
              sub="Step 4 of 7"
            />
            <OL
              items={[
                "Open your exam's edit page.",
                <>
                  Click the <strong>⋮</strong> menu in the top-right corner, then{" "}
                  <strong>Paste from AI</strong>.
                </>,
                <>
                  Find the row for the language you just generated. It has two buttons:{" "}
                  <strong>Paste JSON</strong> and <strong>Upload file</strong>.
                </>,
                <>
                  <strong>Paste JSON</strong> (the quick route): a text box opens — paste the
                  AI's reply with Ctrl+V (⌘V on Mac). MockSetu checks it as you paste. A green{" "}
                  <em>Readable</em> line means it parsed, and shows the section and question
                  counts; a red line means it didn't, and the exact problem — line, column and a
                  few lines of context — appears under the box so you can fix it right there.
                  Click <strong>Continue to preview</strong>, or press Ctrl+Enter.
                </>,
                <>
                  <strong>Upload file</strong>: pick the <Code>.json</Code> you saved. If it
                  fails to parse, the error banner offers <strong>Edit &amp; retry here</strong>,
                  which opens the file's text in the paste box with the same error under it.
                </>,
              ]}
            />
            <P>
              Both routes land on the same preview, so everything in Step 5 applies to either.
              The 10 MB limit applies to both as well.
            </P>

            {/* Step 5 */}
            <SectionHeading id="step-5-review" title="Step 5 — Review & confirm" sub="Step 5 of 7" />
            <P>The preview shows you exactly what will happen if you confirm:</P>
            <UL
              items={[
                "Per-section match status: ✓ matched in your exam, ✗ not in this exam.",
                "How many questions are valid vs skipped, with the reason for each skip.",
                "AI-flagged questions that need your eyes (math, images, ambiguity).",
                "Type-in questions (a number to type, a blank to fill, true/false): imported as Numeric, Text or True/False questions, with the answer filled in when the PDF's key prints one exact value for it. Any that still need an answer are listed with what the key printed.",
                "Placeholder questions (match-the-columns, or options the AI could not read — rows with the two sentinel options): they show as warnings; open each in the editor and fill the real options before publishing.",
                "Tables: a table in the paper (data sets, match-the-following lists) is imported as a real table — the same one Insert Table makes in the editor — so you can change a cell or add a row afterwards. The AI writes it as rows of text; MockSetu turns those rows into the table for you.",
                "Whether a marks scheme was found in the PDF.",
              ]}
            />
            <P>
              <strong>If section names don't match</strong>: a guided-fix panel appears at the
              top of the preview, with a one-click Copy prompt. Paste it into your AI along
              with the JSON — the AI returns a renamed version you can paste again. Or rename
              your exam's sections in MockSetu to match, or create the missing sections right
              from the preview.
            </P>
            <P>
              <strong>If the exam has no sections yet</strong>: you don't need to add any first.
              The preview opens with a <strong>Create N sections</strong> button that builds every
              section from your JSON, with its name and its questions. Mock exams ask for a time
              in minutes per section; live exams take timing from the JSON. Sections are created
              in every language of the exam at once, so do this from the <strong>primary</strong>{" "}
              language's JSON — then confirm the import as usual.
            </P>
            <P>
              <strong>If the language already has questions</strong>, you'll pick one of:
            </P>
            <UL
              items={[
                <>
                  <strong>Replace</strong> — deletes every question in this language and inserts
                  fresh ones. Destructive. Blocked if any student has already submitted attempts
                  on this language.
                </>,
                <>
                  <strong>Append</strong> — adds the new questions after the existing ones in
                  each matched section. Safe; the default.
                </>,
              ]}
            />
            <P>
              Click <strong>Confirm Upload</strong>. In a few seconds your questions are
              created.
            </P>

            {/* Step 6 */}
            <SectionHeading
              id="step-6-repeat"
              title="Step 6 — Repeat for other languages"
              sub="Step 6 of 7"
            />
            <P>
              If your exam supports more than one language (for example, English + Hindi),
              add one JSON per language — pasted or uploaded, it makes no difference:
            </P>
            <OL
              items={[
                <>
                  Add the <strong>primary</strong> language first — the one marked with the
                  PRIMARY badge in the dialog.
                </>,
                "Then add each secondary language. The system pairs its questions to primary by order.",
              ]}
            />
            <P>For secondary-language JSON:</P>
            <UL
              items={[
                <>
                  The AI's <Code>correct_answer</Code> is <strong>ignored</strong> — primary is
                  the source of truth for correct answers.
                </>,
                <>
                  The AI's <Code>marks_config</Code> is <strong>ignored</strong> — marks are
                  managed on the primary language only.
                </>,
                "Empty text, missing options, and count mismatches are allowed at upload time, but they will block publishing of that secondary language until you fix them.",
              ]}
            />

            {/* Step 7 */}
            <SectionHeading id="step-7-publish" title="Step 7 — Publish" sub="Step 7 of 7" />
            <P>When you publish your exam:</P>
            <UL
              items={[
                "The primary language publishes independently — your existing rules still apply (each section has at least one question, no blank stems, etc.).",
                "Each secondary language is checked against primary: same section count, same question count per section, every question linked back to primary, non-empty text, matching option counts, matching answer types.",
                "If a check fails, the Publish dialog lists exactly what to fix. Primary still publishes — secondary failures only block that secondary language.",
              ]}
            />

            {/* Passage-based questions */}
            <SectionHeading id="passage-questions" title="Passage-based questions" />
            <P>
              Reading-comprehension clusters, case studies, and shared-context sets are
              supported via an <strong>optional <Code>passage</Code> field</strong> on each
              question. The parser wraps it using the same HTML markup the manual-add flow uses,
              so the simulator renders the familiar <strong>two-column layout</strong>: passage
              on the left, question + options on the right.
            </P>
            <P>
              <strong>Rules:</strong>
            </P>
            <UL
              items={[
                <>
                  When N questions share a passage, emit the <Code>passage</Code> string on{" "}
                  <strong>each</strong> of those N questions — with identical content. This
                  duplication is intentional and matches how the editor already stores manual
                  passages.
                </>,
                <>
                  The <Code>text</Code> field holds only the question stem when{" "}
                  <Code>passage</Code> is present — no <Code>Passage:</Code> prefix needed.
                </>,
                <>
                  Plain text is best. Simple HTML allowed inside <Code>passage</Code>:{" "}
                  <Code>&lt;p&gt;</Code>, <Code>&lt;br&gt;</Code>, <Code>&lt;em&gt;</Code>,{" "}
                  <Code>&lt;strong&gt;</Code>, <Code>&lt;ul&gt;</Code>, <Code>&lt;li&gt;</Code>,{" "}
                  <Code>&lt;blockquote&gt;</Code>. The parser strips <Code>&lt;div&gt;</Code>{" "}
                  and <Code>&lt;script&gt;</Code> tags for safety.
                </>,
                <>
                  A passage with a chart, table or diagram: the prompt marks where the figure
                  sits (<Code>passage_image_region</Code>). Add the PDF when you upload and the
                  figure is cut out and shown <strong>inside the passage</strong> on every
                  question of the set. If the passage is only a picture with no text, the AI
                  leaves <Code>passage</Code> out and the picture is attached to each question
                  instead. You can replace either one later in the editor with the{" "}
                  <strong>Passage Image</strong> uploader.
                </>,
                <>
                  Multi-language: emit the translated passage on each question in the secondary
                  JSON, exactly the same way. Primary and secondary stay paired by{" "}
                  <Code>question_group_id</Code>.
                </>,
              ]}
            />
            <P>Example — 2 questions sharing one passage:</P>
            <CopyBlock text={PASSAGE_EXAMPLE_JSON} label="Passage example" />
            <P>
              <strong>Fallback (single-column):</strong> if you'd rather not use a separate
              field, you can still embed the passage inline in <Code>text</Code> using a{" "}
              <Code>Passage:\n\n…\n\nQuestion: …</Code> pattern. Renders as a single column —
              the two-column layout requires the <Code>passage</Code> field.
            </P>

            {/* Sample JSON */}
            <SectionHeading id="sample-json" title="Sample JSON" />
            <P>The smallest valid example — one section with one question:</P>
            <CopyBlock text={SAMPLE_JSON} label="Sample JSON" />
            <P>
              For the full schema (marks config, multi-section, per-question marks overrides),
              look at the SCHEMA block inside the prompt in Step 1.
            </P>

            {/* Fixing errors */}
            <SectionHeading id="fixing-errors" title="Fixing errors" />
            <P>
              When an upload fails, the dialog shows the exact error and links you here. Each
              section below covers one error type, what causes it, and a Copy-able prompt you
              can paste into your AI to fix the JSON without re-extracting from the PDF.
            </P>
            <P>
              Workflow for AI-fix-prompts: copy the prompt, open the same chat where you
              originally extracted the JSON (so the AI still has the PDF context), paste the
              prompt, then paste your broken JSON below it. The AI returns a corrected version
              between <Code>&lt;&lt;&lt;EXAM_JSON_START&gt;&gt;&gt;</Code> and{" "}
              <Code>&lt;&lt;&lt;EXAM_JSON_END&gt;&gt;&gt;</Code> — copy it and paste it into the{" "}
              <strong>Paste JSON</strong> box (or save it as <Code>.json</Code> and upload it
              again).
            </P>

            {/* Fix: Missing answers */}
            <SectionHeading id="fix-missing-answers" title="Missing answers" sub="Error type" />
            <P>
              The upload worked, but questions show{" "}
              <strong>"No correct answer marked"</strong> even though the PDF prints an
              answer key. This is the most common extraction failure: the key usually sits on
              the last pages, and a model that reads the paper front to back reaches it only
              after it has already written the questions.
            </P>
            <P>
              The Step 1 prompt fixes this by making the AI read the last pages first and
              write the key into <Code>_extraction_summary.answer_key.transcript</Code> before
              any question. If you used an older prompt, re-run Step 1 with the current one.
              If the AI still misses answers, copy this prompt into the same chat and paste
              your JSON below it:
            </P>
            <CopyBlock text={FIX_MISSING_ANSWERS_PROMPT} label="Missing-answers fix prompt" />
            <P>
              Two things to check in the returned JSON. First,{" "}
              <Code>answer_key.transcript</Code> should list one token per question — if it is
              empty, the AI never found the key and the PDF may genuinely not contain one.
              Second, watch for an <strong>off-by-one</strong>: a key that prints{" "}
              <Code>(3)</Code> means the third option, which is{" "}
              <Code>"correct_answer": "2"</Code>. Spot-check three questions against the
              printed key before you publish.
            </P>
            <P>
              Questions the AI could not answer carry a reason starting{" "}
              <Code>answer key —</Code> in the preview's review list, naming what the PDF
              printed, so you can finish them in the editor without reopening the file.
            </P>

            {/* Fix: Invalid JSON */}
            <SectionHeading id="fix-invalid-json" title="Invalid JSON syntax" sub="Error type" />
            <div className="rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-4 mb-5">
              <p className="text-[13.5px] text-blue-900 dark:text-blue-200 leading-[1.7]">
                <strong>Before this error reaches you, MockSetu auto-repairs common AI mistakes.</strong>{" "}
                The parser silently fixes unescaped quotes inside strings, trailing commas,
                markdown code fences, smart quotes, Python <Code>True</Code> /{" "}
                <Code>False</Code> / <Code>None</Code>, missing commas, and explanatory prose
                around the JSON. If you're seeing this error, even auto-repair couldn't
                recover the text — usually the AI's reply was truncated mid-output, or the
                content is genuinely corrupted. Either re-extract from the PDF or fix
                manually using the steps below.
              </p>
            </div>
            <P>
              <strong>What it looks like:</strong> a red line under the paste box, or a red
              toast and banner after a file upload, like{" "}
              <Code>{`"Couldn't parse JSON: Expected ',' or '}' after property value..."`}</Code>{" "}
              with a line-and-column reference and a few lines of context around the broken
              spot.
            </P>
            <P>
              <strong>What happened:</strong> the AI's output isn't valid JSON. Common causes
              are a missing comma, a stray quote, an unescaped character inside a string value,
              or extra prose the AI added outside the delimiters.
            </P>
            <P>
              <strong>Fix it manually (faster for one stray character):</strong>
            </P>
            <OL
              items={[
                <>
                  Get the text into the paste box. If you pasted it, it's already there with
                  the error underneath. If you uploaded a file, click{" "}
                  <strong>Edit &amp; retry here</strong> on the error banner — the file's text
                  opens in the same box, same error shown.
                </>,
                "Jump to the line and column shown in the error message.",
                <>
                  Fix the issue: add the missing comma, escape the stray quote (
                  <Code>\"</Code> inside strings), or remove the trailing comma. The check
                  re-runs as you type; when the line turns green, click{" "}
                  <strong>Continue to preview</strong>.
                </>,
                <>
                  Prefer a real editor for a big file? Open the <Code>.json</Code> in VS Code or
                  Notepad++ (not Word — Word introduces smart quotes that break JSON), fix,
                  save, and upload it again.
                </>,
              ]}
            />
            <P>
              <strong>Or have your AI fix it</strong> — copy this prompt and paste it into the
              same chat where you originally extracted the JSON:
            </P>
            <CopyBlock text={FIX_INVALID_JSON_PROMPT} label="Invalid-JSON fix prompt" />

            {/* Fix: Schema version */}
            <SectionHeading
              id="fix-schema-version"
              title="Wrong or missing schema version"
              sub="Error type"
            />
            <P>
              <strong>What it looks like:</strong>{" "}
              <Code>"Unsupported schema_version "X" — this builder supports "1.0""</Code>.
            </P>
            <P>
              <strong>What happened:</strong> the AI emitted a different version (or no version
              at all). MockSetu's parser is strict about this so old / future-incompatible JSONs
              can't sneak in.
            </P>
            <P>
              <strong>Fix it</strong> — copy this prompt and paste it into your AI chat:
            </P>
            <CopyBlock text={FIX_SCHEMA_VERSION_PROMPT} label="Schema-version fix prompt" />

            {/* Fix: Language mismatch */}
            <SectionHeading
              id="fix-language-mismatch"
              title="Language mismatch"
              sub="Error type"
            />
            <P>
              <strong>What it looks like:</strong> any of —
            </P>
            <UL
              items={[
                <>
                  <Code>"Missing 'language' field"</Code>
                </>,
                <>
                  <Code>"Language 'fr' is not supported by this exam"</Code>
                </>,
                <>
                  <Code>"JSON is for 'hi' but you picked the 'en' language"</Code>
                </>,
              ]}
            />
            <P>
              <strong>What happened:</strong> the JSON declares a language that doesn't match
              the row whose <strong>Paste JSON</strong> or <strong>Upload file</strong> button you
              clicked, or doesn't declare one at all.
            </P>
            <P>
              <strong>Fix it (option 1):</strong> use the right language row — the dialog shows
              one row per language; paste or upload into the one whose code matches the JSON.
            </P>
            <P>
              <strong>Fix it (option 2):</strong> ask your AI to change the language in the
              JSON to match the slot you want to upload to. Fill the underscore in the prompt
              with <Code>en</Code> or <Code>hi</Code>:
            </P>
            <CopyBlock text={FIX_LANGUAGE_PROMPT} label="Language fix prompt" />

            {/* Fix: No sections */}
            <SectionHeading
              id="fix-missing-sections"
              title="No sections in JSON"
              sub="Error type"
            />
            <P>
              <strong>What it looks like:</strong>{" "}
              <Code>"JSON has no 'sections' — nothing to import"</Code>.
            </P>
            <P>
              <strong>What happened:</strong> the JSON is missing the <Code>"sections"</Code>{" "}
              array or it's an empty array. MockSetu requires every question to live inside a
              section, and every JSON to declare at least one.
            </P>
            <P>
              <strong>Fix it</strong> — copy this prompt, fill in your exam's section names,
              and paste into your AI chat:
            </P>
            <CopyBlock
              text={FIX_MISSING_SECTIONS_PROMPT}
              label="Missing-sections fix prompt"
            />
            <P>
              If you don't remember your exam's section names, the upload dialog shows them at
              the top, and the paste box repeats them above the text area — re-open ⋮ → Upload
              JSON to see the list.
            </P>

            {/* Fix: File too large */}
            <SectionHeading
              id="fix-file-too-large"
              title="JSON too large"
              sub="Error type"
            />
            <P>
              <strong>What it looks like:</strong>{" "}
              <Code>"Too large — max 10 MB"</Code> under the paste box, or a{" "}
              <Code>"File too large — Max 10 MB"</Code> toast after picking a file.
            </P>
            <P>
              <strong>What happened:</strong> the JSON is over 10 MB — the limit is the same
              whether you paste or upload. Most exams should be a fraction of this; usually this
              means the AI duplicated long passages across questions, or your exam is genuinely
              enormous (~5000+ questions).
            </P>
            <P>
              <strong>Fix it</strong>:
            </P>
            <UL
              items={[
                "Check for repeated passages. If you have a comprehension section where each question repeats the full passage in its text, ask your AI to factor the passage out and reference it once per group instead.",
                "Split the JSON. Emit just some sections at a time and paste (or upload) them one after another. MockSetu's parser commits only the sections it finds in your exam — leaving the others untouched — so you can split safely.",
                "Re-extract on a leaner model setting (no verbose preambles, no explanations).",
              ]}
            />
            <P>
              There is no Copy-prompt for this one because the right fix depends on which
              cause it is.
            </P>

            {/* Fix: File read */}
            <SectionHeading
              id="fix-file-read"
              title="Couldn't read file"
              sub="Error type"
            />
            <P>
              <strong>What it looks like:</strong>{" "}
              <Code>"Couldn't read file"</Code> followed by a browser-specific message.
            </P>
            <P>
              <strong>What happened:</strong> the browser failed to read the file off disk.
              Rare — usually a deleted file, a cloud-sync conflict (OneDrive/Dropbox writing
              the file mid-read), or a permissions issue. Only the <strong>Upload file</strong>{" "}
              route can hit this; pasting the text never touches the disk.
            </P>
            <P>
              <strong>Fix it</strong>:
            </P>
            <UL
              items={[
                <>
                  Skip the file: copy the AI's reply again and use <strong>Paste JSON</strong>{" "}
                  instead.
                </>,
                <>
                  Re-save the file with a fresh name (e.g. <Code>my-exam-en-fixed.json</Code>).
                </>,
                "Move it out of any cloud-sync folder while uploading.",
                "Try a different browser (Chrome, Firefox, Edge) if one is misbehaving.",
                "If the file genuinely got corrupted on save, paste the AI's reply into a fresh editor window and save again.",
              ]}
            />

            {/* Troubleshooting */}
            <SectionHeading id="troubleshooting" title="Troubleshooting" />
            <div className="overflow-x-auto mb-6 rounded-lg border border-border/50">
              <table className="w-full text-[14px] border-collapse">
                <thead>
                  <tr className="bg-secondary/40 border-b border-border/50">
                    <th className="text-left py-3 px-4 font-semibold text-foreground w-2/5">
                      Symptom
                    </th>
                    <th className="text-left py-3 px-4 font-semibold text-foreground">Fix</th>
                  </tr>
                </thead>
                <tbody className="text-muted-foreground leading-[1.65]">
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Red line / toast: "Couldn't parse JSON"</td>
                    <td className="py-3 px-4">
                      The text isn't valid JSON. Pasted it? The error and its context sit under
                      the box — fix it there. Uploaded a file? Click{" "}
                      <strong>Edit &amp; retry here</strong> to get the same box.{" "}
                      <a
                        href="#fix-invalid-json"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Toast: "Unsupported schema_version"</td>
                    <td className="py-3 px-4">
                      The AI didn't emit <Code>"schema_version": "1.0"</Code>. Re-run with the
                      exact prompt above on a frontier model.{" "}
                      <a
                        href="#fix-schema-version"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Toast: "JSON is for X but you picked the Y language"</td>
                    <td className="py-3 px-4">
                      Wrong JSON for this language row. Paste or upload it on the row whose code
                      matches, or ask your AI to change the JSON's <Code>language</Code> field.{" "}
                      <a
                        href="#fix-language-mismatch"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Toast: "JSON has no 'sections'"</td>
                    <td className="py-3 px-4">
                      The AI's output is missing the <Code>sections</Code> array.{" "}
                      <a
                        href="#fix-missing-sections"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">"Too large" / "File too large"</td>
                    <td className="py-3 px-4">
                      The limit is 10 MB, pasted or uploaded.{" "}
                      <a
                        href="#fix-file-too-large"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Preview says "This exam has no sections yet"</td>
                    <td className="py-3 px-4">
                      Not an error. Click <strong>Create N sections…</strong>, set a time per
                      section if asked (mock exams), then confirm. This button appears for the
                      primary language only — a secondary language's sections are mirrored from
                      primary, so import primary first.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Preview shows ✗ next to a section</td>
                    <td className="py-3 px-4">
                      The JSON's section name doesn't match your exam. Use the in-app rename
                      prompt that appears in the preview — click its Copy button, paste into
                      your AI along with the JSON, then paste the result again — or create the
                      missing sections straight from the preview.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">Many questions show as "skipped"</td>
                    <td className="py-3 px-4">
                      Check the reasons in the preview. The current prompt only routes
                      questions to "skipped" when the stem is genuinely unreadable. If an
                      older or alternate prompt dropped many numeric / TITA / sequence-input
                      questions into "skipped", re-run with the Step 1 prompt: it now emits
                      those as placeholder MCQs at the correct q_no so the JSON's numbering
                      stays aligned with the PDF.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      Question count is lower than the PDF / numbering skips
                    </td>
                    <td className="py-3 px-4">
                      Same root cause: the AI dropped unsupported types instead of
                      emitting placeholders. Re-run Step 1 with the current prompt — for
                      every numeric / TITA / sequence-input it should emit a placeholder
                      MCQ at the right q_no with the sentinel options
                      <Code>[Manual entry needed — unsupported type in v1]</Code> and
                      <Code>[See PDF Q&lt;n&gt; for the actual answer]</Code>. On upload,
                      the numeric / TITA / fill-in / true-false ones become Numeric, Text
                      or True/False questions (with the key's answer when it prints one
                      exact value); the preview lists whatever still needs an answer or
                      real options.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      A placeholder lost its passage / diagram
                    </td>
                    <td className="py-3 px-4">
                      Placeholders in a shared-context cluster MUST carry the same
                      <Code>passage</Code> and the same figure field
                      (<Code>passage_image_region</Code>, or <Code>image_region</Code> in
                      older replies) as their MCQ siblings. If the AI omitted them, ask it
                      to re-emit the cluster and copy the passage and its figure field from
                      the sibling MCQs onto every placeholder in the group.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      Text shows <Code>LozÃ¨re</Code>, <Code>Â°</Code>, <Code>â€™</Code>,{" "}
                      <Code>â</Code>, or similar garbage
                    </td>
                    <td className="py-3 px-4">
                      UTF-8 mojibake — the file was saved (or the AI emitted) in
                      Windows-1252 instead of UTF-8. Pasting the text with{" "}
                      <strong>Paste JSON</strong> skips the save-as step where this usually
                      happens. If you need the file: open it in VS Code, change the
                      bottom-right encoding indicator to <Code>UTF-8</Code>, Save, upload
                      again. The parser also tries to auto-repair common mojibake; if it
                      succeeded, you'll see <Code>mojibake_fixed</Code> in the preview's repair
                      list.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      Math options render as the literal words "frac" or "sqrt"
                    </td>
                    <td className="py-3 px-4">
                      LaTeX backslashes weren't doubled. The parser auto-fixes most cases
                      (look for <Code>latex_escapes_fixed</Code> in the preview); if some
                      slipped through, ask the AI to re-emit with every <Code>\</Code> in
                      LaTeX replaced by <Code>\\</Code> and paste it again.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      Imported questions have no <Code>correct_answer</Code>
                    </td>
                    <td className="py-3 px-4">
                      Usually the AI never reached the answer key — it lives on the last
                      pages, after the questions. Check{" "}
                      <Code>_extraction_summary.answer_key</Code> in your JSON: an empty{" "}
                      <Code>transcript</Code> means it was not found.{" "}
                      <a
                        href="#fix-missing-answers"
                        className="text-primary font-semibold hover:underline"
                      >
                        See full fix →
                      </a>
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">
                      Answers are marked, but on the <strong>wrong option</strong>
                    </td>
                    <td className="py-3 px-4">
                      Almost always off by one, or the wrong booklet set. A key that prints{" "}
                      <Code>(3)</Code> means the third option, which is index{" "}
                      <Code>"2"</Code>. Check <Code>answer_key.set_used</Code> matches the
                      Set / Series printed on your paper's cover, then re-run Step 1.
                    </td>
                  </tr>
                  <tr className="border-b border-border/30 align-top">
                    <td className="py-3 px-4">AI's reply isn't wrapped in delimiters</td>
                    <td className="py-3 px-4">
                      Older or weaker model, or it stopped to ask you a question instead of
                      answering. Switch to a current frontier model and re-send the Step 1
                      prompt unchanged.
                    </td>
                  </tr>
                  <tr className="align-top">
                    <td className="py-3 px-4">Cannot publish a secondary language</td>
                    <td className="py-3 px-4">
                      Open the Publish dialog — it lists the exact parity failures (missing
                      section, wrong question count, empty text, option-count mismatch, etc.).
                      Fix each item and retry.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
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

export default JsonUploadGuide;
