import type { Prisma } from "@prisma/client";
import { formatBusinessDateTime, formatBusinessTimeOnly } from "./date-only";
import { pickStudentSessionConflict } from "./session-conflict";
import { getSessionStudentIds } from "./session-students";
import { prisma } from "./prisma";

type Db = Prisma.TransactionClient;
type Slot = { startAt: Date; endAt: Date };
type Move = Slot & { session: Slot & { id: string } };
export class StudentTimeError extends Error {}

export function studentTimeError(error: unknown) {
  if (error instanceof StudentTimeError) return error.message;
  if ((error as { code?: string })?.code === "P2034")
    return "课表正在更新，请刷新后重新检查 / Schedule changed, refresh and retry";
  return null;
}

function range(slot: Slot) {
  return (
    formatBusinessDateTime(slot.startAt) +
    "–" +
    formatBusinessTimeOnly(slot.endAt)
  );
}

export async function studentTimeConflict(
  db: Db,
  ids: string[],
  slot: Slot,
  exclude: string[] = [],
) {
  if (!ids.length) return null;
  const studentId = { in: ids };
  const overlap = { startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt } };
  const lessons = await db.session.findMany({
    where: {
      ...overlap,
      id: { notIn: exclude },
      OR: [
        { studentId },
        { class: { oneOnOneStudentId: studentId } },
        { class: { enrollments: { some: { studentId } } } },
        { attendances: { some: { studentId } } },
      ],
    },
    select: {
      id: true,
      startAt: true,
      endAt: true,
      studentId: true,
      teacher: { select: { name: true } },
      class: {
        select: {
          capacity: true,
          oneOnOneStudentId: true,
          enrollments: { select: { studentId: true } },
          teacher: { select: { name: true } },
          course: { select: { name: true } },
          subject: { select: { name: true } },
          campus: { select: { name: true } },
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
    orderBy: { startAt: "asc" },
  });
  const appointments = await db.appointment.findMany({
    where: { ...overlap, studentId },
    select: {
      studentId: true,
      startAt: true,
      endAt: true,
      teacher: { select: { name: true } },
    },
  });
  for (const id of ids) {
    const lesson = pickStudentSessionConflict(lessons, id);
    const existing = lesson ?? appointments.find((a) => a.studentId === id);
    if (!existing) continue;
    const student = await db.student.findUnique({
      where: { id },
      select: { name: true },
    });
    const label = lesson
      ? [
          lesson.class.subject?.name ?? lesson.class.course.name,
          (lesson.teacher ?? lesson.class.teacher).name,
          lesson.class.campus.name,
        ].join(" / ")
      : "预约 / Appointment";
    const minutes = Math.ceil(
      (Math.min(+existing.endAt, +slot.endAt) -
        Math.max(+existing.startAt, +slot.startAt)) /
        60000,
    );
    return (
      "学生时间冲突 / Student conflict · " +
      (student?.name ?? id) +
      " · 已有 " +
      range(existing) +
      " " +
      label +
      " · 拟排 " +
      range(slot) +
      " · 重叠 " +
      minutes +
      " 分钟"
    );
  }
  return null;
}

// Compare against the final batch, excluding old slots only for lessons being moved.
export async function checkStudentMoves(db: Db, classId: string, plan: Move[]) {
  const ids = plan.map((p) => p.session.id);
  const current = await db.session.findMany({
    where: { id: { in: ids }, classId },
    select: {
      id: true,
      studentId: true,
      startAt: true,
      endAt: true,
      class: {
        select: {
          capacity: true,
          oneOnOneStudentId: true,
          enrollments: { select: { studentId: true } },
        },
      },
      attendances: { select: { studentId: true, status: true } },
    },
  });
  const byId = new Map(current.map((s) => [s.id, s]));
  const previous = new Map<string, Slot>();
  const conflicts: string[] = [];
  for (const item of [...plan].sort((a, b) => +a.startAt - +b.startAt)) {
    const s = byId.get(item.session.id);
    if (
      !s ||
      +s.startAt !== +item.session.startAt ||
      +s.endAt !== +item.session.endAt ||
      s.attendances.some((a) => a.status !== "UNMARKED")
    )
      return "课次或考勤已变化，请刷新后重试";
    if (
      s.class.capacity === 1 &&
      !s.studentId &&
      !s.class.oneOnOneStudentId &&
      s.class.enrollments.length !== 1
    )
      return "一对一课次学生归属不明确，请先核对学生";
    const students = getSessionStudentIds(s);
    for (const student of students) {
      const last = previous.get(student);
      if (last && last.endAt > item.startAt)
        return (
          "批次内学生时间重叠 / Student conflict: " +
          range(last) +
          " / " +
          range(item)
        );
      previous.set(student, item);
    }
    const conflict = await studentTimeConflict(db, students, item, ids);
    if (conflict) conflicts.push(conflict);
  }
  return conflicts.length ? conflicts.join("\n") : null;
}

export async function withStudentTimeCheck<T>(
  studentIds: string[],
  slot: Slot,
  write: (tx: Db) => Promise<T>,
  exclude: string[] = [],
) {
  return prisma.$transaction(
    async (tx) => {
      const error = await studentTimeConflict(tx, studentIds, slot, exclude);
      if (error) throw new StudentTimeError(error);
      return write(tx);
    },
    { isolationLevel: "Serializable" },
  );
}
