import { requireAdminAreaUser, isManagerUser } from "@/lib/auth";
import { listCommunicationReminders } from "@/lib/communication-reminders";
import { parseLearningReportDeliveryReminderKey } from "@/lib/learning-report-delivery";
import { canOpenHandoff } from "@/lib/report-handoff";
import { buildFinalReportPdfResponse } from "@/lib/final-report-pdf";
import { buildMidtermReportPdfResponse } from "@/lib/midterm-report-pdf";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const user = await requireAdminAreaUser();
  if (user.isObserver || !(user.operationsAdmin || user.role === "ADMIN" || user.role === "CS" ||
    user.workspaces.includes("CS") || await isManagerUser(user))) return new Response("Forbidden", { status: 403 });

  const key = new URL(req.url).searchParams.get("key") ?? "";
  const task = parseLearningReportDeliveryReminderKey(key);
  const unavailable = () => new Response("Refresh the report task / 请刷新报告待办", { status: 409 });
  if (!task || !(await listCommunicationReminders()).some(item => item.key === key && item.reportDeliveryReady)) {
    return unavailable();
  }
  const { reportId: id, kind, approvalVersion } = task;
  const select = { status: true, archivedAt: true, reportJson: true, updatedAt: true };
  const read = () => kind === "FINAL"
    ? prisma.finalReport.findUnique({ where: { id }, select: { ...select, deliveredAt: true } })
    : prisma.midtermReport.findUnique({ where: { id }, select });
  const row = await read();
  if (!row || !canOpenHandoff(row, approvalVersion)) return unavailable();
  const pdf = kind === "FINAL"
    ? await buildFinalReportPdfResponse(id, user.language, user, { allowLegacyEnglishFallback: true })
    : await buildMidtermReportPdfResponse(id, user.language, user);
  // A revocation, edit or delivery during rendering invalidates this copy.
  const current = await read();
  if (!current || current.updatedAt.getTime() !== row.updatedAt.getTime() ||
      !canOpenHandoff(current, approvalVersion)) return unavailable();
  pdf.headers.set("Cache-Control", "private, no-store");
  return pdf;
}
