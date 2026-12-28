export const trackingPath = "/admin/hr/tutor-contracts/tracking";

export function isRenewalReviewer(actor: { id: string; role: string; isObserver: boolean }) {
  // Only the designated finance identity, independent of mutable login names.
  return actor.role === "FINANCE" && !actor.isObserver &&
    actor.id === "515dc1c7-3960-4c26-953a-5a34743735fe";
}

export function canDownloadAsReviewer(actor: Parameters<typeof isRenewalReviewer>[0], status: string) {
  return status === "COMPLETE" && isRenewalReviewer(actor);
}

export function groupByTutor<T extends { teacherId: string }>(newestFirst: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of newestFirst) {
    const history = groups.get(row.teacherId) ?? [];
    history.push(row);
    groups.set(row.teacherId, history);
  }
  return groups;
}
