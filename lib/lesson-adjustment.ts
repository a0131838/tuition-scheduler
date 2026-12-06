import { toPayrollRange } from "@/lib/teacher-payroll";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { campusRequiresRoom } from "@/lib/campus";
import {
  formatBusinessDateOnly,
  formatBusinessDateTime,
} from "@/lib/date-only";
import { roomReservationConflict } from "@/lib/room-reservation-conflict";
import { checkTeacherSchedulingAvailability } from "@/lib/teacher-scheduling-availability";
import {
  campusDeliveryMode,
  checkTeacherDeliveryMode,
  checkTeacherTravelBuffer,
} from "@/lib/teacher-delivery-mode";
import {
  pickStudentSessionConflict,
  pickTeacherSessionConflict,
} from "@/lib/session-conflict";
import { getSchedulablePackageDecision } from "@/lib/scheduling-package";
import { COURSE_CHANGE_REMINDER_REQUEUE_ERROR } from "@/lib/package-course-transition";

function publishedPeriodContains(month: string, start: Date) {
  const range = toPayrollRange(month);
  return !range || (range.start <= start && start < range.end);
}

export class AdjustmentError extends Error {}
function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new AdjustmentError(message);
}
type Actor = {
  email: string;
  name: string;
  role: string;
  isObserver: boolean;
  operationsAdmin: boolean;
};
export function canAdjust(user: Actor | null) {
  return (
    !!user &&
    !user.isObserver &&
    (user.role === "ADMIN" || user.operationsAdmin) &&
    process.env.SGT_LESSON_EDIT !== "off" &&
    (user.role === "ADMIN" || process.env.SGT_LESSON_EDIT === "operations")
  );
}
type Db = Prisma.TransactionClient;
const identity = { id: true, name: true };
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function context(db: Db, id: string, studentId: string) {
  const lesson = await db.session.findUnique({
    where: { id },
    include: {
      student: { select: identity },
      teacher: { select: identity },
      class: {
        include: {
          teacher: { select: identity },
          course: true,
          subject: true,
          level: true,
          campus: true,
          room: true,
          enrollments: true,
          oneOnOneStudent: { select: identity },
        },
      },
      attendances: true,
      payrollOverride: { select: { id: true } },
      _count: {
        select: {
          feedbacks: true,
          managerFeedbacks: true,
          bookingRequests: true,
          signInAlerts: true,
        },
      },
      schedulingActionsAsSource: {
        where: { status: { notIn: ["APPLIED", "CANCELLED"] } },
        select: { id: true },
      },
      schedulingActionsAsResult: {
        where: { status: { notIn: ["APPLIED", "CANCELLED"] } },
        select: { id: true },
      },
    },
  });
  ensure(lesson, "课次不存在");
  const c = lesson.class;
  ensure(c.capacity === 1, "仅可调整一对一课次");
  // Legacy one-to-one classes can be reused across unrelated time slots.
  // Only accept a shared roster when this session explicitly names an enrolled
  // student and the class has no dedicated owner. Never infer from attendance.
  const sharedSlot =
    c.oneOnOneStudentId === null &&
    lesson.studentId === studentId &&
    c.enrollments.some((e) => e.studentId === studentId);
  const owners = [
    lesson.studentId,
    c.oneOnOneStudentId,
    ...c.enrollments.map((e) => e.studentId),
  ].filter(Boolean);
  ensure(
    sharedSlot || (owners.length > 0 && owners.every((v) => v === studentId)),
    "课次与班级的学生信息不一致或不完整，请先核对学生归属",
  );
  ensure(
    c.subject &&
      c.subject.courseId === c.courseId &&
      (!c.level || c.level.subjectId === c.subjectId),
    "课程、科目或级别不匹配，请先核对班级设置",
  );
  ensure(
    lesson.startAt > new Date() && lesson.endAt > lesson.startAt,
    "仅可调整未开始的课次",
  );
  ensure(
    !lesson.payrollOverride &&
      !Object.values(lesson._count).some(Boolean) &&
      !lesson.attendances.some(
        (a) =>
          a.studentId !== studentId ||
          a.status !== "UNMARKED" ||
          a.deductedCount ||
          a.deductedMinutes ||
          a.packageId ||
          a.excusedCharge ||
          a.waiveDeduction ||
          a.cancellationReason ||
          a.cancellationRequestedBy,
      ),
    "已有考勤、请假、预约、反馈或课酬记录，无法调整",
  );
  ensure(
    !lesson.schedulingActionsAsSource.length &&
      !lesson.schedulingActionsAsResult.length &&
      !(await db.ticket.findFirst({
        where: {
          studentId,
          isArchived: false,
          status: { notIn: ["Completed", "Cancelled"] },
          type: { in: ["改上课老师", "改上课地点", "调课", "取消课次"] },
        },
        select: { id: true },
      })),
    "请先处理相关排课工单",
  );
  const teacher = lesson.teacher ?? c.teacher;
  const latest = await db.auditLog.findFirst({
    where: { entityType: "Session", entityId: id, module: "SCHEDULING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  const before = {
    classId: c.id,
    studentId,
    courseId: c.courseId,
    subjectId: c.subject.id,
    levelId: c.levelId,
    teacherId: teacher.id,
    campusId: c.campusId,
    roomId: c.roomId ?? "",
    startAt: lesson.startAt.toISOString(),
    endAt: lesson.endAt.toISOString(),
    subject: c.subject.name,
    teacher: teacher.name,
    campus: c.campus.name,
    room: c.room?.name ?? "",
  };
  return { lesson, before, version: digest([before, latest]) };
}
export async function adjustmentOptions(id: string, studentId: string) {
  const { lesson, before, version } = await context(prisma, id, studentId);
  const c = lesson.class;
  const [subjects, teachers, campuses, history] = await Promise.all([
    prisma.subject.findMany({
      where: {
        courseId: c.courseId,
        ...(c.level ? { levels: { some: { name: c.level.name } } } : {}),
      },
      select: identity,
      orderBy: { name: "asc" },
    }),
    prisma.teacher.findMany({
      where: {
        OR: [
          { subjects: { some: { courseId: c.courseId } } },
          { subjectCourse: { courseId: c.courseId } },
        ],
      },
      select: {
        ...identity,
        subjectCourseId: true,
        subjects: { select: { id: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.campus.findMany({
      include: {
        rooms: {
          select: identity,
          where: { capacity: { gte: 1 } },
          orderBy: { name: "asc" },
        },
      },
    }),
    prisma.auditLog.findMany({
      where: { entityType: "Session", entityId: id, action: "LESSON_ADJUSTED" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { actorName: true, createdAt: true, meta: true },
    }),
  ]);
  return {
    before,
    version,
    subjects,
    teachers,
    campuses: campuses.filter(
      (x) => campusDeliveryMode(x) === campusDeliveryMode(c.campus),
    ),
    history: history.map((h) => ({
      actor: h.actorName,
      time: formatBusinessDateTime(h.createdAt),
      summary: String((h.meta as Prisma.JsonObject)?.summary ?? ""),
    })),
    label: [
      lesson.student?.name ??
        c.oneOnOneStudent?.name ??
        (await prisma.student.findUniqueOrThrow({ where: { id: studentId } }))
          .name,
      formatBusinessDateTime(lesson.startAt),
      String((+lesson.endAt - +lesson.startAt) / 60000) + " min",
      c.course.name,
      c.level?.name,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
export type AdjustInput = {
  studentId: string;
  version: string;
  teacherId: string;
  subjectId: string;
  campusId: string;
  roomId: string;
  reason: string;
  confirmation?: string;
};
export async function adjustLesson(
  id: string,
  input: AdjustInput,
  actor: Actor,
) {
  ensure(canAdjust(actor), "无权限");
  const { studentId, teacherId, subjectId, campusId, roomId, reason } = input;
  ensure(
    [studentId, teacherId, subjectId, campusId, reason].every(
      (x) => typeof x === "string" && x.trim() && x.length <= 300,
    ) && typeof roomId === "string",
    "请选择完整安排并填写原因",
  );
  return prisma.$transaction(
    async (db) => {
      const { lesson, before, version } = await context(db, id, studentId);
      ensure(version === input.version, "安排已变化，请重新打开调整窗口");
      const { startAt, endAt, class: c } = lesson;
      const { courseId } = c;
      const locationChanged =
        campusId !== c.campusId || roomId !== before.roomId;
      ensure(
        locationChanged ||
          subjectId !== c.subjectId ||
          teacherId !== before.teacherId,
        "请先修改安排",
      );
      const [subject, teacher, campus, room] = await Promise.all([
        db.subject.findFirst({
          where: { id: subjectId, courseId },
          include: { levels: true },
        }),
        db.teacher.findFirst({
          where: {
            id: teacherId,
            OR: [
              { subjectCourseId: subjectId },
              { subjects: { some: { id: subjectId } } },
            ],
          },
          select: {
            ...identity,
            employeeProfile: {
              select: {
                employmentStatus: true,
                endDate: true,
                startDate: true,
              },
            },
          },
        }),
        db.campus.findUnique({ where: { id: campusId } }),
        roomId ? db.room.findUnique({ where: { id: roomId } }) : null,
      ]);
      ensure(subject, "禁止跨课程调整");
      const levelId = c.level
        ? subject.levels.find((l) => l.name === c.level?.name)?.id
        : null;
      ensure(!c.level || levelId, "目标科目缺少匹配年级");
      ensure(teacher, "老师没有目标科目授课资格");
      const job = teacher.employeeProfile;
      ensure(
        !job ||
          (job.employmentStatus === "ACTIVE" &&
            job.startDate <= startAt &&
            (!job.endDate ||
              formatBusinessDateOnly(job.endDate) >=
                formatBusinessDateOnly(endAt))),
        "老师不在有效任职期",
      );
      ensure(
        campus && campusDeliveryMode(campus) === campusDeliveryMode(c.campus),
        "不能变更授课方式",
      );
      ensure(
        roomId
          ? room && room.campusId === campusId && room.capacity >= 1
          : !campusRequiresRoom(campus),
        "教室与校区不匹配或容量不足",
      );
      const overlap = { startAt: { lt: endAt }, endAt: { gt: startAt } };
      const errors = [
        await checkTeacherSchedulingAvailability(
          db,
          teacherId,
          startAt,
          endAt,
          [id],
        ),
        await checkTeacherDeliveryMode(db, teacherId, campus),
        await checkTeacherTravelBuffer(db, {
          teacherId,
          startAt,
          endAt,
          sessionId: id,
          campus,
        }),
        roomId
          ? await roomReservationConflict(db, roomId, startAt, endAt)
          : null,
      ];
      for (const error of errors) if (error) throw new AdjustmentError(error);
      const others = await db.session.findMany({
        where: { id: { not: id }, ...overlap },
        select: {
          id: true,
          studentId: true,
          teacherId: true,
          class: {
            select: {
              teacherId: true,
              capacity: true,
              oneOnOneStudentId: true,
              roomId: true,
              enrollments: { select: { studentId: true } },
            },
          },
          attendances: {
            select: {
              studentId: true,
              status: true,
              excusedCharge: true,
              deductedCount: true,
              deductedMinutes: true,
            },
          },
        },
      });
      ensure(
        !pickTeacherSessionConflict(
          others.filter(
            (s) => (s.teacherId ?? s.class.teacherId) === teacherId,
          ),
        ),
        "老师有其他课次",
      );
      ensure(!pickStudentSessionConflict(others, studentId), "学生有其他课次");
      ensure(
        !roomId ||
          !pickTeacherSessionConflict(
            others.filter((s) => s.class.roomId === roomId),
          ),
        "教室已被占用",
      );
      ensure(
        !(await db.appointment.findFirst({
          where: { ...overlap, OR: [{ teacherId }, { studentId }] },
        })) &&
          !(await db.studentBookingRequest.findFirst({
            where: {
              ...overlap,
              status: "PENDING",
              OR: [{ teacherId }, { studentId }],
            },
          })),
        "老师或学生已有预约",
      );
      const pkg = await getSchedulablePackageDecision(db, {
        studentId,
        courseId,
        at: startAt,
        requiredHoursMinutes: (+endAt - +startAt) / 60000,
      });
      ensure(pkg.ok, "课时包余额、有效期或财务状态不符合排课要求");
      const payroll = await db.appSetting.findUnique({
        where: { key: "teacher_payroll_publish_v1" },
      });
      if (payroll) {
        const items = JSON.parse(payroll.value);
        ensure(
          Array.isArray(items) &&
            !items.some(
              (x) =>
                [before.teacherId, teacherId].includes(x.teacherId) &&
                publishedPeriodContains(x.month, startAt),
            ),
          "相关月份工资已发布或状态异常",
        );
      }
      if (teacherId !== before.teacherId || subjectId !== before.subjectId) {
        const rates = await db.teacherCourseRate.findMany({
          where: {
            teacherId,
            courseId,
            teachingMode: "ONE_ON_ONE",
            subjectKey: { in: [subjectId, ""] },
            levelKey: { in: [levelId ?? "", ""] },
          },
        });
        const rate =
          rates.find(
            (r) => r.subjectKey === subjectId && r.levelKey === (levelId ?? ""),
          ) ??
          rates.find((r) => r.subjectKey === subjectId && !r.levelKey) ??
          rates.find((r) => !r.subjectKey && !r.levelKey);
        ensure(
          rate && rate.hourlyRateCents > 0,
          "目标老师的课酬标准未配置，请联系主管核对",
        );
      }
      const after = {
        ...before,
        subjectId,
        teacherId,
        campusId,
        roomId,
        levelId: levelId ?? null,
        subject: subject.name,
        teacher: teacher.name,
        campus: campus.name,
        room: room?.name ?? "",
      };
      const confirmation = digest([
        id,
        actor.email,
        version,
        after,
        reason,
        pkg.packageId,
      ]);
      if (!input.confirmation) return { confirmation, before, after };
      ensure(input.confirmation === confirmation, "预览已失效，请重新检查");
      let classId = c.id;
      if (locationChanged || subjectId !== c.subjectId) {
        const target = {
          courseId,
          subjectId,
          levelId: levelId ?? null,
          teacherId,
          campusId,
          roomId: roomId || null,
          capacity: 1,
          oneOnOneStudentId: studentId,
        };
        const existing = await db.class.findFirst({
          where: {
            ...target,
            enrollments: { some: { studentId }, every: { studentId } },
            sessions: { none: overlap },
          },
          select: { id: true },
        });
        const destination =
          existing ??
          (await db.class.create({
            data: { ...target, enrollments: { create: { studentId } } },
          }));
        classId = destination.id;
        after.classId = classId;
      }
      ensure(startAt > new Date(), "课次已开始");
      await db.session.update({
        where: {
          id,
          classId: c.id,
          teacherId: lesson.teacherId,
          startAt,
          endAt,
        },
        data: {
          classId,
          teacherId:
            classId !== c.id || teacherId === c.teacherId ? null : teacherId,
        },
      });
      if (before.teacherId !== teacherId)
        await db.sessionTeacherChange.create({
          data: {
            sessionId: id,
            fromTeacherId: before.teacherId,
            toTeacherId: teacherId,
            reason,
            changedBy: actor.email,
          },
        });
      await db.miniappNotificationOutbox.updateMany({
        where: {
          status: "PENDING",
          targetType: "Session",
          templateKey: "course_reminder_24h",
          targetId: id + ":24h",
        },
        data: {
          status: "SKIPPED",
          error: COURSE_CHANGE_REMINDER_REQUEUE_ERROR,
        },
      });
      const describe = (x: typeof before) =>
        [x.subject, x.teacher, x.campus, x.room].filter(Boolean).join(" / ");
      const summary =
        describe(before) + " → " + describe(after) + " · " + reason;
      await db.auditLog.create({
        data: {
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.role,
          module: "SCHEDULING",
          action: "LESSON_ADJUSTED",
          entityType: "Session",
          entityId: id,
          meta: {
            classId,
            source: "WEB",
            scope: "single",
            before,
            after,
            summary,
            reason,
            confirmation,
          },
        },
      });
      return { saved: true };
    },
    { isolationLevel: "Serializable", timeout: 10000 },
  );
}
