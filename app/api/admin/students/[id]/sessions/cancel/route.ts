import { createHash } from "node:crypto";
import {
  assertOpenCancellationPayroll,
  canSetCancellationMinutes,
} from "@/lib/cancellation-minutes";
import {
  packageModeFromNote,
  packageModeSupportsClass,
  pickPreferredActivePackage,
} from "@/lib/package-mode";
import {
  resolveLessonCancellation,
  resolveCancellationDeduction,
} from "@/lib/lesson-cancellation-policy";
import { recordSchedulingChange } from "@/lib/scheduling-change-history";
import { Prisma } from "@prisma/client";
import { sessionBelongsToStudentWhere } from "@/lib/session-students";
import { cancellationLedgerEvidence } from "@/lib/cancellation-ledger-evidence";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import {
  coursePackageAccessibleByStudent,
  coursePackageMatchesCourse,
} from "@/lib/package-sharing";
import { formatBusinessDateTime } from "@/lib/date-only";
import {
  applyAdminLinkedTicketSchedulingAction,
  TicketSchedulingActionContextError,
} from "@/lib/ticket-scheduling-action-write";

function bad(message: string, status = 400, extra?: Record<string, unknown>) {
  return Response.json({ ok: false, message, ...(extra ?? {}) }, { status });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireAdmin();
  if (user.role === "FINANCE")
    return bad(
      "Finance cancellation records are read only / 财务仅可查询取消记录",
      403,
    );
  const { id: studentId } = await params;
  if (!studentId) return bad("Missing studentId");

  let body: any;
  try {
    body = await req.json();
  } catch {
    return bad("Invalid JSON body");
  }

  const sessionId = String(body?.sessionId ?? "");
  let policy;
  try {
    policy = resolveLessonCancellation({
      requestedBy: body?.requestedBy,
      charge: body?.charge,
      note: body?.note,
    });
  } catch (error) {
    return bad(
      error instanceof Error ? error.message : "Invalid cancellation",
      400,
    );
  }
  const { charge, note, requestedBy } = policy;
  const ticketId = String(body?.ticketId ?? "").trim();
  const ticketActionId = String(body?.ticketActionId ?? "").trim();

  if (!sessionId) return bad("Missing sessionId");
  if (Boolean(ticketId) !== Boolean(ticketActionId))
    return bad("Invalid ticket action context", 409);

  const custom =
    body.studentMinutes !== undefined || body.tutorMinutes !== undefined;
  const editing = body.editCancelled === true;
  if (custom && !canSetCancellationMinutes(user))
    return bad("Admin only / 仅管理员可调整分钟", 403);
  if ((editing && !custom) || (custom && ticketId))
    return bad("Use the student calendar / 请通过学生课表办理", 409);
  let confirmation = "",
    previousStudent = 0,
    previousTutor = 0;
  let desiredDeductedMinutes = 0;
  let desiredDeductedCount = 0;
  try {
    await prisma.$transaction(
      async (tx) => {
        if (ticketId) {
          await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;
          const ticket = await tx.ticket.findUnique({
            where: { id: ticketId },
            select: { studentId: true },
          });
          if (ticket?.studentId !== studentId)
            throw new TicketSchedulingActionContextError(
              "Ticket belongs to another student / 工单与学生不一致",
            );
        }
        await tx.$queryRaw`SELECT id FROM "Session" WHERE id = ${sessionId} FOR UPDATE`;
        const session = await tx.session.findFirst({
          where: { id: sessionId, ...sessionBelongsToStudentWhere(studentId) },
          select: {
            id: true,
            studentId: true,
            startAt: true,
            endAt: true,
            classId: true,
            teacherId: true,
            class: {
              select: {
                teacherId: true,
                oneOnOneStudentId: true,
                courseId: true,
                capacity: true,
              },
            },
          },
        });
        if (!session)
          throw new TicketSchedulingActionContextError(
            "Lesson not found for this student / 未找到属于该学生的课程",
          );
        const durationMin = Math.max(
          0,
          Math.round(
            (session.endAt.getTime() - session.startAt.getTime()) / 60000,
          ),
        );
        const existing = await tx.attendance.findUnique({
          where: { sessionId_studentId: { sessionId, studentId } },
        });
        const reject = (msg: string): never => {
          throw new TicketSchedulingActionContextError(msg);
        };
        if (!custom && existing?.cancellationTutorMinutes != null)
          reject("Use Edit cancellation minutes / 请用调整取消分钟");
        if (custom) {
          if (
            ![body.studentMinutes, body.tutorMinutes].every(
              (x) => Number.isSafeInteger(x) && x >= 0 && x <= durationMin,
            ) ||
            charge !== body.studentMinutes > 0 ||
            durationMin < 1
          )
            reject(
              "Use whole minutes from 0 to lesson duration / 分钟数应为0至原课时长的整数",
            );
          if (
            session.class.capacity !== 1 ||
            session.studentId !== studentId ||
            (session.class.oneOnOneStudentId &&
              session.class.oneOnOneStudentId !== studentId) ||
            (await tx.attendance.count({
              where: { sessionId, studentId: { not: studentId } },
            }))
          )
            reject(
              "Assigned one-to-one lessons only / 仅限已绑定学生的一对一课程",
            );
          if (
            editing !== (existing?.status === "EXCUSED") ||
            (editing && existing?.cancellationRequestedBy !== requestedBy) ||
            (!editing &&
              existing &&
              (existing.status !== "UNMARKED" ||
                existing.deductedMinutes ||
                existing.deductedCount)) ||
            existing?.deductedCount
          )
            reject(
              "Status or requester changed. Refresh / 课次状态或发起方不符，请刷新核对",
            );
          if (editing && body.reviewed !== true)
            reject("Check previous credits first / 请先确认未另行补时或调薪");
          await assertOpenCancellationPayroll(
            tx,
            session.teacherId ?? session.class.teacherId,
            session.startAt,
          );
          previousStudent = existing?.deductedMinutes ?? 0;
          previousTutor =
            existing?.cancellationTutorMinutes ??
            (existing?.excusedCharge ? durationMin : 0);
          if (
            editing &&
            previousStudent === body.studentMinutes &&
            previousTutor === body.tutorMinutes
          )
            reject("No change / 分钟数未变化");
          if (editing && existing?.packageId) {
            const pkg = await tx.coursePackage.findUniqueOrThrow({
              where: { id: existing.packageId },
            });
            if (
              pkg.type !== "HOURS" ||
              packageModeFromNote(pkg.note) !== "HOURS_MINUTES"
            )
              reject("Minute packages only / 仅支持分钟课包");
            if (
              body.studentMinutes < previousStudent &&
              (await tx.packageTxn.findFirst({
                where: {
                  packageId: pkg.id,
                  kind: "GIFT",
                  createdAt: { gte: existing.createdAt },
                },
              }))
            )
              reject(
                "Gift credit found. Reconcile before refund / 已有赠送流水，请先核对，避免重复返还",
              );
          }
        }
        let packageId = existing?.packageId ?? null;
        let resolved = { units: 0, deductedMinutes: 0, deductedCount: 0 };
        const previousUnits =
          (existing?.deductedCount || 0) > 0
            ? existing!.deductedCount
            : existing?.deductedMinutes || 0;
        if (charge) {
          const candidates = await tx.coursePackage.findMany({
            where: {
              AND: [
                coursePackageAccessibleByStudent(studentId),
                coursePackageMatchesCourse(session.class.courseId),
                { status: "ACTIVE" },
                { validFrom: { lte: session.startAt } },
                {
                  OR: [
                    { validTo: null },
                    { validTo: { gte: session.startAt } },
                  ],
                },
              ],
            },
            orderBy: [{ updatedAt: "desc" }, { createdAt: "asc" }],
          });
          const isGroup = session.class.capacity !== 1;
          const eligible = candidates
            .map((pkg) => {
              const mode =
                pkg.type === "MONTHLY"
                  ? ("MONTHLY" as const)
                  : packageModeFromNote(pkg.note);
              const deduction = resolveCancellationDeduction(
                mode,
                custom ? body.studentMinutes : durationMin,
              );
              return { ...pkg, mode, deduction };
            })
            .filter(
              (pkg) =>
                (pkg.mode === "MONTHLY" ||
                  packageModeSupportsClass(pkg.mode, isGroup)) &&
                (pkg.mode === "MONTHLY" ||
                  (pkg.remainingMinutes || 0) +
                    (pkg.id === existing?.packageId ? previousUnits : 0) >=
                    pkg.deduction.units),
            );
          const picked =
            (packageId ? eligible.find((pkg) => pkg.id === packageId) : null) ||
            pickPreferredActivePackage(eligible, isGroup);
          if (!picked)
            throw new TicketSchedulingActionContextError(
              "No eligible package for this cancellation / 没有可用于本次取消扣课的有效课包",
            );
          if (packageId && previousUnits > 0 && packageId !== picked.id)
            throw new TicketSchedulingActionContextError(
              "Review the original deduction package first / 请先核对原扣课课包",
            );
          if (custom && picked.mode !== "HOURS_MINUTES")
            reject("Minute packages only / 仅支持分钟课包");
          packageId = picked.id;
          resolved = picked.deduction;
        }
        desiredDeductedMinutes = resolved.deductedMinutes;
        desiredDeductedCount = resolved.deductedCount;
        if (custom) {
          const ledgers = await tx.packageTxn.findMany({
            where: { sessionId },
            orderBy: { id: "asc" },
          });
          if (existing?.status === "EXCUSED") {
            const evidence = cancellationLedgerEvidence({
              studentId,
              exclusiveStudentId: session.studentId,
              durationMinutes: durationMin,
              attendances: await tx.attendance.findMany({
                where: { sessionId },
                include: { package: true },
              }),
              transactions: ledgers,
            });
            if (evidence.status !== "VERIFIED") reject(evidence.message);
          }
          if (packageId) {
            const pkg = await tx.coursePackage.findUniqueOrThrow({
              where: { id: packageId },
            });
            const sum = await tx.packageTxn.aggregate({
              where: { packageId },
              _sum: { deltaMinutes: true },
            });
            if (pkg.remainingMinutes !== sum._sum.deltaMinutes)
              reject("Package ledger mismatch / 课包流水与余额不符");
          }
          confirmation = createHash("sha256")
            .update(
              JSON.stringify([
                user.email,
                session,
                studentId,
                packageId,
                existing?.updatedAt,
                ledgers,
                body.studentMinutes,
                body.tutorMinutes,
                requestedBy,
                note,
                editing,
              ]),
            )
            .digest("hex");
          if (body.mode !== "preview" && body.confirmation !== confirmation)
            reject("Preview expired. Review again / 预览已失效，请重新核对");
        }
        if (body?.mode === "preview") return;
        if (
          body?.expectedDeductedMinutes !== undefined &&
          (body.expectedDeductedMinutes !== desiredDeductedMinutes ||
            body.expectedDeductedCount !== desiredDeductedCount)
        )
          throw new TicketSchedulingActionContextError(
            "Deduction changed since preview; review again / 预检后扣课数量已变化，请重新核对",
          );
        const delta = resolved.units - previousUnits;
        if (delta !== 0) {
          if (!packageId)
            throw new TicketSchedulingActionContextError(
              "Original package missing / 缺少原课包，请核对",
            );
          if (delta > 0) {
            const changed = await tx.coursePackage.updateMany({
              where: { id: packageId, remainingMinutes: { gte: delta } },
              data: { remainingMinutes: { decrement: delta } },
            });
            if (changed.count !== 1)
              throw new TicketSchedulingActionContextError(
                "Package balance changed / 课包余额已变化，请刷新核对",
              );
          } else
            await tx.coursePackage.update({
              where: { id: packageId },
              data: { remainingMinutes: { increment: -delta } },
            });
          await tx.packageTxn.create({
            data: {
              packageId,
              kind: delta > 0 ? "DEDUCT" : "ROLLBACK",
              deltaMinutes: -delta,
              sessionId,
              note: `Cancel ${delta > 0 ? "charge" : "rollback"}. studentId=${studentId}`,
            },
          });
        }

        await tx.attendance.upsert({
          where: { sessionId_studentId: { sessionId, studentId } },
          create: {
            sessionId,
            studentId,
            status: "EXCUSED",
            ...(custom
              ? {
                  cancellationStudentMinutes: body.studentMinutes,
                  cancellationTutorMinutes: body.tutorMinutes,
                }
              : {}),
            deductedCount: desiredDeductedCount,
            deductedMinutes: desiredDeductedMinutes,
            packageId: charge ? packageId : null,
            note: editing ? existing?.note : note || "Canceled",
            excusedCharge: charge,
            cancellationRequestedBy: requestedBy,
            cancellationReason: editing ? existing?.cancellationReason : note,
            waiveDeduction: !charge,
            waiveReason: charge ? null : "Cancellation without deduction",
          },
          update: {
            status: "EXCUSED",
            ...(custom
              ? {
                  cancellationStudentMinutes: body.studentMinutes,
                  cancellationTutorMinutes: body.tutorMinutes,
                }
              : {}),
            deductedCount: desiredDeductedCount,
            deductedMinutes: desiredDeductedMinutes,
            packageId: charge ? packageId : null,
            note: editing ? existing?.note : note || "Canceled",
            excusedCharge: charge,
            cancellationRequestedBy: requestedBy,
            cancellationReason: editing ? existing?.cancellationReason : note,
            waiveDeduction: !charge,
            waiveReason: charge ? null : "Cancellation without deduction",
          },
        });
        if (custom)
          await tx.auditLog.create({
            data: {
              actorEmail: user.email,
              actorName: user.name,
              actorRole: user.role,
              module: "SCHEDULING",
              action: "CANCELLATION_MINUTES_SET",
              entityType: "Session",
              entityId: sessionId,
              meta: {
                studentId,
                teacherId: session.teacherId ?? session.class.teacherId,
                packageId,
                requestedBy,
                reason: note,
                durationMin,
                editing,
                previousStudent,
                previousTutor,
                studentMinutes: body.studentMinutes,
                tutorMinutes: body.tutorMinutes,
                delta,
              },
            },
          });
        if (!editing)
          await recordSchedulingChange(tx, {
            actor: user,
            action: "SESSION_CANCELLED",
            sessionId,
            classId: session.classId,
            before: {
              startAt: session.startAt.toISOString(),
              endAt: session.endAt.toISOString(),
            },
            after: {
              status: charge ? "Cancelled - charged" : "Cancelled - no charge",
            },
            reason: `${requestedBy}: ${note}`,
            source: "WEB",
          });
        // Even without a ticket, a counter change must reconcile with actual ledger entries.
        const evidence = cancellationLedgerEvidence({
          studentId,
          exclusiveStudentId: session.studentId,
          durationMinutes: durationMin,
          attendances: await tx.attendance.findMany({
            where: { sessionId },
            include: {
              package: { select: { id: true, type: true, note: true } },
            },
          }),
          transactions: await tx.packageTxn.findMany({ where: { sessionId } }),
        });
        if (evidence.status !== "VERIFIED")
          throw new TicketSchedulingActionContextError(evidence.message);
        if (ticketId && ticketActionId) {
          await applyAdminLinkedTicketSchedulingAction(tx, {
            ticketId,
            actionId: ticketActionId,
            actionType: "CANCEL_SESSION",
            sourceSessionId: sessionId,
            resultSessionId: sessionId,
            chargePolicy: charge ? "CHARGE" : "NO_CHARGE",
            resultText: `已处理请假/取消：${formatBusinessDateTime(session.startAt)}；${charge ? "保留扣课" : "不扣课"}。`,
            appliedByUserId: user.id,
            actorEmail: user.email,
            actorName: user.name,
            actorRole: user.role,
            auditAction: "ADMIN_TICKET_SESSION_CANCEL_APPLIED",
          });
        }
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e: any) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      (e.code === "P2034" || (e.code === "P2010" && e.meta?.code === "40001"))
    ) {
      return bad(
        "Records changed. Refresh and retry / 记录已变化，请刷新后重新核对",
        409,
        { code: "CANCELLATION_RETRY" },
      );
    }
    if (e instanceof TicketSchedulingActionContextError)
      return bad(e.message, 409, { code: "TICKET_ACTION_CONTEXT" });
    const code = String(e?.code ?? "");
    if (code === "NO_ACTIVE_HOURS_PACKAGE")
      return bad("No active HOURS package", 409, { code });
    if (code === "PKG_NOT_FOUND")
      return bad("Package not found", 409, { code });
    if (code === "PKG_NOT_HOURS")
      return bad("Package not HOURS", 409, { code });
    if (code === "PKG_REMAIN_NULL")
      return bad("Package remaining minutes is null", 409, { code });
    if (code === "PKG_NOT_ENOUGH")
      return bad("Not enough remaining minutes", 409, { code });
    return bad(e?.message ?? "Cancel failed", 500);
  }

  return Response.json({
    ok: true,
    status: "EXCUSED",
    excusedCharge: charge,
    deductedMinutes: desiredDeductedMinutes,
    deductedCount: desiredDeductedCount,
    ...(custom
      ? {
          confirmation,
          previousStudent,
          previousTutor,
          tutorMinutes: body.tutorMinutes,
        }
      : {}),
    ticketActionApplied: Boolean(ticketId && ticketActionId),
  });
}
