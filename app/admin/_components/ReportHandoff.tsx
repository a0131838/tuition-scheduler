import { t, type Lang } from "@/lib/i18n";
import { formatBusinessDateTime } from "@/lib/date-only";
import type { LearningReportDeliveryApproval } from "@/lib/learning-report-delivery";

export function ReportHandoff({ lang, approval, exportedAt, assignedAt, kind }: {
  lang: Lang;
  approval: LearningReportDeliveryApproval;
  exportedAt?: Date;
  assignedAt: Date;
  kind: "MIDTERM" | "FINAL";
}) {
  if (!approval.approvedAt) return null;
  const approved = new Date(approval.approvedAt);
  const day = 86400000;
  const expired = Date.now() - approved.getTime() > 14 * day ||
    Date.now() - assignedAt.getTime() > (kind === "FINAL" ? 180 : 120) * day;
  return <div role="status" style={{ padding: "12px 14px", marginBlock: 10, background: "#fff8eb",
    borderLeft: "3px solid #cb831a", borderRadius: 6, color: "#75410c", lineHeight: 1.55, minWidth: 190 }}>
    <strong>{expired ? t(lang, "Delivery unconfirmed · Reminder expired", "尚未登记交付 · 待办已过期")
      : t(lang, "Approved for Emily · Awaiting delivery confirmation", "已交给 Emily · 等待确认发送")}</strong>
    <div>{t(lang, "Approved by", "审核人")} {approval.approvedByName || "—"} · {formatBusinessDateTime(approved)}</div>
    {exportedAt && exportedAt >= approved && <div>{t(lang, "Emily last exported the PDF", "Emily 最近导出 PDF")} · {formatBusinessDateTime(exportedAt)}</div>}
    <div>{expired ? t(lang, "Check with Emily before sending again.", "请先与 Emily 核实，避免重复发送。")
      : t(lang, "No further action needed from you. Emily sends the PDF and records delivery in Communication Reminders.",
        "你无需再操作。Emily 在「AI 沟通提醒」中发送 PDF 后登记交付。")}</div>
  </div>;
}

export function ManualDeliveryCheck({lang, approvedAt}: {lang: Lang; approvedAt: string | null}) {
  return <>
    <input type="hidden" name="approvalVersion" value={approvedAt ? String(Date.parse(approvedAt)) : ""} />
    <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <input type="checkbox" name="sentToParent" value="yes" required />
      {t(lang, "I confirm the PDF was sent to the parent.", "我已确认 PDF 实际发给了家长。")}
    </label>
  </>;
}
