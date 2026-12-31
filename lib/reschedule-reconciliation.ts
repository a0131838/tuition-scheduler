import type { ParentCommunicationTask, Prisma } from "@prisma/client";
import type { SchedulingHistoryActor } from "./scheduling-change-history";
import { prisma } from "./prisma";

export const NOTICE_PREFIX = "RESCHEDULE_NOTICE:";
export const REVIEW = "NOTICE_REVIEW";
export const INVALID = "INVALIDATED";
export const ACTIVE_NOTICES = [
  "READY_TO_SEND",
  "CLAIMED",
  "WAITING_PARENT",
  "ATTENTION",
  "PENDING_REVIEW",
  "RETURNED",
];
export const reviewText =
  "原改课通知已失效，请核实家长是否已获知取消或最新安排，记录跟进结果。不要转发原文。";
const system = {
  email: "system@sgtmanage.com",
  name: "改课通知自动核查",
  role: "SYSTEM",
};
type Tx = Prisma.TransactionClient;
type Row = ParentCommunicationTask;

export function matchesTime(
  row: Pick<Row, "templateVariables">,
  session?: { startAt: Date; endAt: Date } | null,
) {
  const d = row.templateVariables as {
    afterStart?: string;
    afterEnd?: string;
  } | null;
  return (
    !!session &&
    session.startAt.toISOString() === d?.afterStart &&
    session.endAt.toISOString() === d?.afterEnd
  );
}

// Siblings can share a notice. A parent link can also change between revisions.
function household(
  row: Pick<Row, "studentId" | "parentId" | "templateVariables">,
) {
  const students = (row.templateVariables as { studentIds?: unknown } | null)
    ?.studentIds;
  return new Set(
    [row.studentId, ...(Array.isArray(students) ? students : [])].filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    ),
  );
}
export async function deliveryCheck(tx: Tx, sessionId: string) {
  const related = await tx.parentCommunicationTask.findMany({
    where: {
      sessionId,
      kind: { in: ["COURSE_CHANGE", "COURSE_REMINDER_PARENT"] },
    },
    select: {
      id: true,
      studentId: true,
      parentId: true,
      templateVariables: true,
      manualSentAt: true,
      evidenceUrl: true,
      copiedAt: true,
      status: true,
    },
  });
  const outbox = await tx.miniappNotificationOutbox.findMany({
    where: {
      targetId: { in: [sessionId, ...related.map((r) => r.id)] },
      OR: [
        { sentAt: { not: null } },
        { status: { in: ["PROCESSING", "SENT", "PENDING"] } },
      ],
    },
    select: { targetId: true, studentId: true, parentId: true },
  });
  const traces = related.filter(
    (r) =>
      r.manualSentAt ||
      r.evidenceUrl ||
      r.copiedAt ||
      r.status === "WAITING_PARENT" ||
      outbox.some((o) => o.targetId === r.id),
  );
  return (row: Pick<Row, "studentId" | "parentId" | "templateVariables">) => {
    const students = household(row);
    if (!students.size && !row.parentId) return true;
    return (
      traces.some((r) => {
        const ids = household(r);
        return (
          (!ids.size && !r.parentId) ||
          (!!r.parentId && row.parentId === r.parentId) ||
          [...ids].some((id) => students.has(id))
        );
      }) ||
      outbox.some(
        (o) =>
          o.parentId === row.parentId ||
          (!!o.studentId && students.has(o.studentId)) ||
          (o.targetId === sessionId && !o.studentId),
      )
    );
  };
}
async function retire(
  tx: Tx,
  row: Row,
  reason: string,
  needsReview: boolean,
  actor: SchedulingHistoryActor,
) {
  const status = needsReview ? REVIEW : INVALID,
    now = new Date();
  const changed = await tx.parentCommunicationTask.updateMany({
    where: { id: row.id, status: row.status, updatedAt: row.updatedAt },
    data: {
      status,
      note: reason,
      completedAt: needsReview ? null : now,
      supersededAt: now,
    },
  });
  if (changed.count !== 1) throw Error("改课任务已发生变化，请刷新后重试。");
  await noticeAudit(tx, row, status, reason, actor);
}

// Called with the Session row locked in the deleting transaction.
export async function closeDeletedNotices(
  tx: Tx,
  sessionId: string,
  actor: SchedulingHistoryActor,
) {
  const rows = await tx.parentCommunicationTask.findMany({
    where: {
      sessionId,
      kind: "COURSE_CHANGE",
      taskKey: { startsWith: NOTICE_PREFIX },
      supersededAt: null,
      status: { in: [...ACTIVE_NOTICES, "COMPLETED"] },
    },
  });
  if (!rows.length) return;
  const traced = await deliveryCheck(tx, sessionId);
  for (const row of rows) {
    const trace = traced(row);
    if (row.status === "COMPLETED") {
      if (!row.manualSentAt && !row.evidenceUrl) continue;
      // Preserve the prior confirmation. Its cancellation needs a distinct decision.
      const followUp = await tx.parentCommunicationTask.create({
        data: {
          taskKey: NOTICE_PREFIX + sessionId + ":deleted:" + row.id,
          kind: row.kind,
          priority: "HIGH",
          status: REVIEW,
          studentId: row.studentId,
          parentId: row.parentId,
          teacherId: row.teacherId,
          sessionId,
          title: row.title,
          messageText: reviewText,
          templateVariables: row.templateVariables as Prisma.InputJsonValue,
          ownerUserId: row.ownerUserId,
          ownerName: row.ownerName,
          note: "已通知家长后删除课次，需另行核实取消。",
          supersededAt: new Date(),
        },
      });
      await noticeAudit(
        tx,
        followUp,
        REVIEW,
        "已确认的原通知：" + row.id,
        actor,
      );
    } else
      await retire(
        tx,
        row,
        trace
          ? "原课次已删除，存在沟通痕迹，需核实取消。"
          : "原课次已删除，未查到相关发送记录。",
        trace,
        actor,
      );
  }
}

export async function reconcileNotices(apply = false) {
  return prisma.$transaction(
    async (tx) => {
      if (!apply) await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const rows = await tx.parentCommunicationTask.findMany({
        where: {
          kind: "COURSE_CHANGE",
          taskKey: { startsWith: NOTICE_PREFIX },
          status: { in: ACTIVE_NOTICES },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      const ids = Array.from(
        new Set(rows.flatMap((r) => (r.sessionId ? [r.sessionId] : []))),
      );
      const sessions = await tx.session.findMany({
        where: { id: { in: ids } },
        select: { id: true, startAt: true, endAt: true },
      });
      const byId = new Map(sessions.map((s) => [s.id, s]));
      const deletions = await tx.auditLog.findMany({
        where: {
          entityType: "Session",
          action: "SESSION_DELETED",
          entityId: { in: ids },
        },
        select: { entityId: true, createdAt: true },
      });
      const result = {
        checked: rows.length,
        closedStillOpen: 0,
        missing: 0,
        duplicates: 0,
        outdated: 0,
        expired: 0,
        invalidated: 0,
        review: 0,
      };
      const seen = new Set<string>();
      const checks = new Map<
        string,
        Awaited<ReturnType<typeof deliveryCheck>>
      >();
      for (const row of rows) {
        const session = row.sessionId ? byId.get(row.sessionId) : undefined;
        const identity = JSON.stringify([
          row.sessionId,
          row.parentId,
          row.studentId,
          row.wechatGroupName,
        ]);
        let reason = "",
          confirmed = false;
        if (row.completedAt) {
          // Conflicting completion markers need reconciliation, never a fresh send.
          result.closedStillOpen++;
          reason = "存在完成时间但状态仍为待办";
        } else if (!session) {
          result.missing++;
          confirmed = deletions.some(
            (d) => d.entityId === row.sessionId && d.createdAt >= row.createdAt,
          );
          reason = confirmed ? "原课次已删除" : "未找到原课次，删除情况待核实";
        } else if (!matchesTime(row, session) || row.supersededAt) {
          result.outdated++;
          reason = "改课版本与当前课表不符";
        } else if (seen.has(identity)) {
          result.duplicates++;
          reason = "同一课次和家庭已有更新通知";
          confirmed = Boolean(row.studentId || row.parentId);
        } else {
          seen.add(identity);
          // Expiry is derived at read time so an active parent follow-up never disappears.
          if (session.startAt <= new Date()) result.expired++;
          continue;
        }
        if (confirmed && row.sessionId && !checks.has(row.sessionId))
          checks.set(row.sessionId, await deliveryCheck(tx, row.sessionId));
        const review =
          !confirmed || !row.sessionId || checks.get(row.sessionId)!(row);
        if (review) result.review++;
        else result.invalidated++;
        if (apply)
          await retire(
            tx,
            row,
            reason +
              (review ? "，请核对家长沟通情况。" : "，未查到相关发送记录。"),
            review,
            system,
          );
      }
      return result;
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
}

export async function noticeAudit(
  tx: Tx,
  row: Pick<Row, "id" | "status" | "sessionId" | "note">,
  target: string,
  reason: string,
  actor: SchedulingHistoryActor = system,
) {
  await tx.auditLog.create({
    data: {
      actorEmail: actor.email,
      actorName: actor.name,
      actorRole: actor.role,
      module: "COMMUNICATION",
      action:
        target === INVALID
          ? "INVALIDATE_RESCHEDULE_NOTICE"
          : "REVIEW_RESCHEDULE_NOTICE",
      entityType: "ParentCommunicationTask",
      entityId: row.id,
      meta: {
        reason,
        sessionId: row.sessionId,
        previousStatus: row.status,
        previousNote: row.note,
        status: target,
      },
    },
  });
}
