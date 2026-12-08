import type { Prisma } from "@prisma/client";
import { toPayrollRange } from "./teacher-payroll";
import { TicketSchedulingActionContextError as Conflict } from "./ticket-scheduling-action-write";

export function canSetCancellationMinutes(
  user: { role: string; isObserver: boolean } | null,
) {
  return user?.role === "ADMIN" && !user.isObserver;
}

export async function assertOpenCancellationPayroll(
  tx: Prisma.TransactionClient,
  teacherId: string,
  start: Date,
) {
  const key = "teacher_payroll_publish_v1";
  const row = await tx.appSetting.findUnique({ where: { key } });
  if (!row) return;
  const items = JSON.parse(row.value);
  if (
    !Array.isArray(items) ||
    items.some((x) => {
      if (x.teacherId !== teacherId) return false;
      const range = toPayrollRange(x.month);
      return !range || (range.start <= start && start < range.end);
    })
  )
    throw new Conflict(
      "Payroll already released. Contact Finance / 工资已发布，请联系财务核对",
    );
}
