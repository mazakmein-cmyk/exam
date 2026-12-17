/**
 * PaperTable.tsx — the paper at a glance: the table every big platform opens
 * its exam instructions with. One row per section, questions, maximum marks,
 * and (for papers sat one section at a time) each section's clock.
 *
 * Built from LIVE exam data at view time, never parsed out of the stored
 * instruction text, so it cannot go stale the way prose does; the
 * engine-written sentence repeating these numbers is dropped from display
 * while the table is present (dropShapeLine), leaving the prose to say what a
 * table cannot.
 *
 * Columns appear only when they have something true to show: Maximum Marks
 * needs a marking scheme somewhere on the paper, Sectional Timing is only a
 * fact in locked mode (a free paper's sections share one clock, stated in
 * prose), and a section with no clock set shows — rather than a number the
 * runner would not enforce.
 *
 * It lives here, not in ExamIntro, because two screens draw it: the student's
 * intro page and the creator's preview of the Exam Instruction field. One
 * component and one pooling rule (poolGroupRows) is what keeps the preview
 * from showing a table the student never sees.
 */
import { formatMarks } from "@/services/scoringEngine";
import { groupDisplayName } from "@/lib/timingGroups.js";
import { type TimingGroupRow } from "@/lib/timingGroupSettings";

export type PaperTableRow = {
  name: string;
  questions: number;
  maxMarks: number;
  minutes: number | null;
  /**
   * Shared-pool annotation (timing groups). Present on every member of a
   * group; the FIRST member renders one pooled timing cell spanning the
   * whole group, because per-member minutes are clocks the runner does not
   * enforce — the pool is the only true number.
   */
  group?: { key: string; name: string; minutes: number; size: number; indexInGroup: number } | null;
};

/** A row before pooling: which timing group it resolved to, if any. */
export type PaperTableBaseRow = Omit<PaperTableRow, "group"> & { rawGroupId: string | null };

/**
 * Coalesce consecutive rows of one timing group into a single pooled timing
 * cell. `grouped` is the caller's answer to "does this paper run any pool at
 * all" (hasGroupUnits over the runner's own units) — when it is false every
 * row keeps its own clock.
 */
export function poolGroupRows(
  base: PaperTableBaseRow[],
  timingGroups: TimingGroupRow[],
  lang: string,
  grouped: boolean
): PaperTableRow[] {
  const strip = ({ rawGroupId: _ignored, ...row }: PaperTableBaseRow): PaperTableRow => row;
  if (!grouped) return base.map(strip);

  const rows: PaperTableRow[] = [];
  for (let i = 0; i < base.length; ) {
    const gid = base[i].rawGroupId;
    const group = gid ? timingGroups.find((g) => g.id === gid) : undefined;
    if (!group) {
      rows.push(strip(base[i]));
      i += 1;
      continue;
    }
    let j = i;
    while (j < base.length && base[j].rawGroupId === gid) j += 1;
    const size = j - i;
    if (size === 1) {
      // A group with one rendered row behaves solo — same rule as the runner.
      rows.push(strip(base[i]));
      i = j;
      continue;
    }
    const memberMinutes = base.slice(i, j).map((r) => r.minutes);
    const pool =
      group.time_minutes && group.time_minutes > 0
        ? group.time_minutes
        : memberMinutes.every((m) => m !== null)
          ? memberMinutes.reduce((n, m) => n + (m || 0), 0)
          : 0;
    for (let k = i; k < j; k++) {
      rows.push({
        ...strip(base[k]),
        group: {
          key: gid!,
          name: groupDisplayName(group, lang),
          minutes: pool,
          size,
          indexInGroup: k - i,
        },
      });
    }
    i = j;
  }
  return rows;
}

const PAPER_TABLE_LABELS: Record<string, { sl: string; section: string; questions: string; marks: string; time: string; total: string; min: string; shared: string }> = {
  en: { sl: "Sl No.", section: "Section Name", questions: "No. of Questions", marks: "Maximum Marks", time: "Sectional Timing", total: "Total", min: "min", shared: "shared" },
  hi: { sl: "क्रम", section: "खंड का नाम", questions: "प्रश्नों की संख्या", marks: "अधिकतम अंक", time: "खंड का समय", total: "कुल", min: "मिनट", shared: "साझा" },
};

export default function PaperTable({ rows, lang, showTime }: { rows: PaperTableRow[]; lang: string; showTime: boolean }) {
  const labels = PAPER_TABLE_LABELS[lang] ?? PAPER_TABLE_LABELS.en;
  const showMarks = rows.some((r) => r.maxMarks > 0);
  // The paper's time: pools count once per group, solo clocks as-is; any
  // unknown clock silences the total rather than understating it.
  const timeTotal = (() => {
    let total = 0;
    let known = true;
    const pooled = new Set<string>();
    for (const r of rows) {
      if (r.group) {
        if (pooled.has(r.group.key)) continue;
        pooled.add(r.group.key);
        if (r.group.minutes > 0) total += r.group.minutes;
        else known = false;
      } else if (r.minutes !== null) {
        total += r.minutes;
      } else {
        known = false;
      }
    }
    return known ? total : null;
  })();
  const cell = "border border-border/60 px-3 py-2";
  return (
    <div className="overflow-x-auto rounded-lg border border-border/60">
      <table className="w-full min-w-[26rem] border-collapse text-sm">
        <thead>
          <tr className="bg-[#6C3EF4]/10 text-left text-foreground">
            <th className={`${cell} font-semibold`}>{labels.sl}</th>
            <th className={`${cell} font-semibold`}>{labels.section}</th>
            <th className={`${cell} font-semibold`}>{labels.questions}</th>
            {showMarks && <th className={`${cell} font-semibold`}>{labels.marks}</th>}
            {showTime && <th className={`${cell} font-semibold`}>{labels.time}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={i % 2 === 1 ? "bg-muted/40" : "bg-card"}>
              <td className={`${cell} tabular-nums`}>{i + 1}</td>
              <td className={cell}>{r.name}</td>
              <td className={`${cell} tabular-nums`}>{r.questions}</td>
              {showMarks && <td className={`${cell} tabular-nums`}>{formatMarks(r.maxMarks)}</td>}
              {showTime &&
                (r.group ? (
                  r.group.indexInGroup === 0 ? (
                    // One pooled cell for the whole group — the only
                    // clock the runner enforces over these rows.
                    <td className={`${cell} tabular-nums align-middle`} rowSpan={r.group.size}>
                      {r.group.minutes > 0 ? `${r.group.minutes} ${labels.min}` : "—"}
                      <span className="block text-[11px] font-medium text-muted-foreground">
                        {r.group.name} · {labels.shared}
                      </span>
                    </td>
                  ) : null
                ) : (
                  <td className={`${cell} tabular-nums`}>
                    {r.minutes !== null ? `${r.minutes} ${labels.min}` : "—"}
                  </td>
                ))}
            </tr>
          ))}
          {rows.length > 1 && (
            <tr className="bg-muted/60 font-semibold text-foreground">
              <td className={cell} colSpan={2}>{labels.total}</td>
              <td className={`${cell} tabular-nums`}>{rows.reduce((n, r) => n + r.questions, 0)}</td>
              {showMarks && (
                <td className={`${cell} tabular-nums`}>
                  {formatMarks(Math.round(rows.reduce((n, r) => n + r.maxMarks, 0) * 100) / 100)}
                </td>
              )}
              {showTime && (
                <td className={`${cell} tabular-nums`}>
                  {timeTotal !== null ? `${timeTotal} ${labels.min}` : "—"}
                </td>
              )}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
