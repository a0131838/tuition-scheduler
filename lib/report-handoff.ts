import { prisma } from "@/lib/prisma";
import { learningReportDeliveryApproval, learningReportMeta, type LearningReportKind } from "./learning-report-delivery";

type ReportState = {
  status: string;
  archivedAt: Date | null;
  deliveredAt?: Date | null;
  reportJson: unknown;
};

export function canOpenHandoff(row: ReportState | null, version: number) {
  if (!row || row.status !== "SUBMITTED" || row.archivedAt || row.deliveredAt) return false;
  const meta = learningReportMeta(row.reportJson);
  const approval = learningReportDeliveryApproval(row.reportJson);
  return !meta.lockedAfterForwarded && !meta.forwardedAt && !!approval.approvedAt &&
    Date.parse(approval.approvedAt) === version;
}

export async function emilyExports(kind: LearningReportKind, ids: string[]) {
  const result = new Map<string, Date>();
  if (!ids.length) return result;
  const logs = await prisma.auditLog.groupBy({
    by: ["entityId"],
    where: {
      module: "LEARNING_REPORT_DELIVERY", entityType: kind === "FINAL" ? "FinalReport" : "MidtermReport",
      action: "EXPORT_" + kind + "_PDF", entityId: { in: ids }, actorName: "Emily",
    },
    _max: { createdAt: true },
  });
  for (const log of logs) if (log.entityId && log._max.createdAt) result.set(log.entityId, log._max.createdAt);
  return result;
}
