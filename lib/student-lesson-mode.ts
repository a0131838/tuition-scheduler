export const modes = ["online", "offline", "mixed", "pending"] as const;
export type LessonMode = (typeof modes)[number];
export type ModeFilter = LessonMode | "";

type Lesson = { startAt: Date; class: { campus: { isOnline: boolean; name: string } } };
const evidence = (s: Lesson) => ({ at: s.startAt.toISOString(), campus: s.class.campus.name });

/** Inputs are in chronological order and already scoped to this student's attendance. */
export function lessonModeSummary(future: Lesson[], last: Lesson | undefined, now: Date) {
  const next = future[0];
  const basis = next ?? last;
  const other = next && future.find(s => s.class.campus.isOnline !== next.class.campus.isOnline);
  const mode: LessonMode = !basis ? "pending" : other ? "mixed" : basis.class.campus.isOnline ? "online" : "offline";
  return {
    mode,
    upcoming: !!next,
    historical: !!last && !next && now.getTime() - last.startAt.getTime() > 90 * 86400000,
    evidence: basis ? [evidence(basis), ...(other ? [evidence(other)] : [])] : [],
  };
}

export function parseMode(value: string): ModeFilter {
  return modes.find(m => m === value) ?? "";
}

export function filterByMode(rows: { id: string; mode: LessonMode }[], filter: ModeFilter) {
  const counts = { "": rows.length, online: 0, offline: 0, mixed: 0, pending: 0 };
  const ids: string[] = [];
  for (const { id, mode } of rows) {
    counts[mode]++;
    if (mode === "mixed") {
      counts.online++;
      counts.offline++;
    }
    if (!filter || mode === filter || (mode === "mixed" && (filter === "online" || filter === "offline"))) ids.push(id);
  }
  return { counts, ids };
}
