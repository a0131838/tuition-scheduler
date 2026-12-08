export type PreviewRow = { index: number; startAt: string; endAt: string; ok: boolean; reason?: string };

export function reviewedWeeks(rows: PreviewRow[], weeks: number, policy: "skip" | "reject") {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 16 || rows.length !== weeks ||
      !rows.every((row, i) => row?.index === i + 1 && typeof row.ok === "boolean" &&
        Number.isFinite(Date.parse(row.startAt)) && Date.parse(row.endAt) > Date.parse(row.startAt))) return null;
  const available = rows.filter(row => row.ok).map(row => row.index);
  const conflicts = weeks - available.length;
  return { available, conflicts, allowed: available.length > 0 && (!conflicts || policy === "skip") };
}

// A previously unavailable week may become free between review and confirmation.
// Only narrow the requested batch. All included weeks still undergo live validation.
export function validSelection(value: unknown, weeks: number, policy: string): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.length <= weeks &&
    (policy === "skip" || value.length === weeks) &&
    value.every((n, i) => Number.isInteger(n) && n >= 1 && n <= weeks && (!i || n > value[i - 1]));
}
