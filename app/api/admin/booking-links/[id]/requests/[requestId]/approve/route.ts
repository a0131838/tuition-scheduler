import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { getOrCreateOneOnOneClassForStudent } from "@/lib/oneOnOne";
import { coursePackageAccessibleByStudent } from "@/lib/package-sharing";
import { pickTeacherSessionConflict } from "@/lib/session-conflict";
import { getSchedulablePackageDecision } from "@/lib/scheduling-package";
import { formatBusinessDateTime } from "@/lib/date-only";
import { studentTimeConflict, studentTimeError, withStudentTimeCheck } from "@/lib/student-time-guard";

function bad(message: string, status = 400, extra?: Record<string, unknown>) {
  return Response.json({ ok: false, message, ...(extra ?? {}) }, { status });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string; requestId: string }> }) {
  const admin = await requireAdmin();
  const { id: linkId, requestId } = await ctx.params;
  if (!linkId) return bad("Missing id", 409);
  if (!requestId) return bad("Missing requestId", 409);

  let body: any;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const note = String(body?.note ?? "").trim();
  const fmt = (d: Date) => formatBusinessDateTime(new Date(d));

  const reqRow = await prisma.studentBookingRequest.findUnique({
    where: { id: requestId },
    include: { link: true },
  });
  if (!reqRow || reqRow.linkId !== linkId) return bad("Request not found", 404);
  if (reqRow.status !== "PENDING") return bad("Request already processed", 409);

  const teacherSessions = await prisma.session.findMany({
    where: {
      startAt: { lt: reqRow.endAt },
      endAt: { gt: reqRow.startAt },
      OR: [{ teacherId: reqRow.teacherId }, { teacherId: null, class: { teacherId: reqRow.teacherId } }],
    },
    select: {
      id: true,
      classId: true,
      startAt: true,
      endAt: true,
      studentId: true,
      class: { select: { capacity: true, oneOnOneStudentId: true } },
      attendances: {
        select: {
          studentId: true,
          status: true,
          excusedCharge: true,
          deductedMinutes: true,
          deductedCount: true,
        },
      },
    },
  });
  const teacherSession = pickTeacherSessionConflict(teacherSessions, reqRow.studentId);
  if (teacherSession) {
    return bad(
      `Teacher conflict with session ${teacherSession.id} (class ${teacherSession.classId}) ${fmt(teacherSession.startAt)} - ${fmt(teacherSession.endAt)}`,
      409
    );
  }

  const teacherAppt = await prisma.appointment.findFirst({
    where: { teacherId: reqRow.teacherId, startAt: { lt: reqRow.endAt }, endAt: { gt: reqRow.startAt } },
    select: { id: true, startAt: true, endAt: true },
  });
  if (teacherAppt) {
    return bad(`Teacher conflict with appointment ${fmt(teacherAppt.startAt)} - ${fmt(teacherAppt.endAt)}`, 409);
  }

  const conflict = await studentTimeConflict(prisma, [reqRow.studentId], reqRow);
  if (conflict) return bad(conflict, 409);

  const candidateClasses = await prisma.class.findMany({
    where: {
      teacherId: reqRow.teacherId,
      enrollments: { some: { studentId: reqRow.studentId } },
    },
    include: { enrollments: { select: { studentId: true } } },
    take: 50,
  });
  let oneOnOneClass = candidateClasses.find((c) => c.enrollments.length === 1 && c.enrollments[0]?.studentId === reqRow.studentId);

  if (!oneOnOneClass) {
    const pkg = await prisma.coursePackage.findFirst({
      where: {
        AND: [
          coursePackageAccessibleByStudent(reqRow.studentId),
          { status: "ACTIVE" },
          { validFrom: { lte: reqRow.startAt } },
          { OR: [{ validTo: null }, { validTo: { gte: reqRow.startAt } }] },
        ],
      },
      orderBy: { updatedAt: "desc" },
      select: { courseId: true },
    });
    const enrollmentRef = await prisma.enrollment.findFirst({
      where: { studentId: reqRow.studentId },
      orderBy: { id: "desc" },
      include: { class: { select: { courseId: true, subjectId: true } } },
    });
    const teacherRef = await prisma.class.findFirst({
      where: { teacherId: reqRow.teacherId },
      orderBy: { id: "desc" },
      select: { courseId: true, subjectId: true },
    });
    const fallbackCourse = await prisma.course.findFirst({
      orderBy: { name: "asc" },
      select: { id: true },
    });
    const courseId = pkg?.courseId ?? enrollmentRef?.class.courseId ?? teacherRef?.courseId ?? fallbackCourse?.id;
    if (!courseId) return bad("No course found for auto class creation", 409);

    const candidateSubjectIds = Array.from(
      new Set(
        [enrollmentRef?.class.subjectId ?? null, teacherRef?.subjectId ?? null].filter(
          (value): value is string => Boolean(value)
        )
      )
    );
    const subjectId = candidateSubjectIds.length === 1 ? candidateSubjectIds[0] : null;
    if (!subjectId) {
      const subjectCount = await prisma.subject.count({ where: { courseId } });
      if (subjectCount > 1) {
        return bad("Cannot auto-create 1-on-1 class for multi-subject course without a resolved subject", 409, {
          code: "SUBJECT_REQUIRED_FOR_AUTO_CLASS",
        });
      }
    }

    const onlineCampus = await prisma.campus.findFirst({ where: { isOnline: true }, select: { id: true } });
    const anyCampus = onlineCampus ? null : await prisma.campus.findFirst({ select: { id: true } });
    const campusId = onlineCampus?.id ?? anyCampus?.id;
    if (!campusId) return bad("No campus found for auto class creation", 409);

    let created: { id: string } | null = null;
    try {
      created = await getOrCreateOneOnOneClassForStudent({
        teacherId: reqRow.teacherId,
        studentId: reqRow.studentId,
        courseId,
        subjectId,
        campusId,
        roomId: null,
        ensureEnrollment: true,
      });
    } catch (error) {
      const raw = error instanceof Error ? error.message : "Failed to create 1-on-1 class";
      return bad(raw, 409);
    }
    if (!created) return bad("Failed to create 1-on-1 class", 409);

    oneOnOneClass =
      (await prisma.class.findUnique({
        where: { id: created.id },
        include: { enrollments: { select: { studentId: true } } },
      })) ?? undefined;
    if (!oneOnOneClass) return bad("Failed to load 1-on-1 class", 409);
  }

  const durationMin = Math.max(1, Math.round((reqRow.endAt.getTime() - reqRow.startAt.getTime()) / 60000));
  const packageDecision = await getSchedulablePackageDecision(prisma, {
    studentId: reqRow.studentId,
    courseId: oneOnOneClass.courseId,
    at: reqRow.startAt,
    requiredHoursMinutes: durationMin,
  });
  if (!packageDecision.ok) {
    return bad(packageDecision.message, 409, {
      code: packageDecision.code,
      packageId: packageDecision.packageId,
    });
  }

  const target = oneOnOneClass;
  try {
    const sessionId = await withStudentTimeCheck([reqRow.studentId], reqRow, async tx => {
      await tx.enrollment.upsert({
        where: { classId_studentId: { classId: target.id, studentId: reqRow.studentId } },
        update: {},
        create: { classId: target.id, studentId: reqRow.studentId },
      });
      const session = await tx.session.create({
        data: {
          classId: target.id, startAt: reqRow.startAt, endAt: reqRow.endAt,
          studentId: reqRow.studentId,
          teacherId: reqRow.teacherId === target.teacherId ? null : reqRow.teacherId,
        },
        select: { id: true },
      });
      await tx.studentBookingRequest.update({
        where: { id: requestId, status: "PENDING", studentId: reqRow.studentId, teacherId: reqRow.teacherId,
          startAt: reqRow.startAt, endAt: reqRow.endAt },
        data: {
          status: "APPROVED", reviewedAt: new Date(), reviewedBy: admin.name,
          adminNote: note || `Approved by admin ${admin.name}: session created directly`,
          appointmentId: null, sessionId: session.id,
        },
      });
      return session.id;
    });
    return Response.json({ ok: true, sessionId }, { status: 201 });
  } catch (error) {
    const message = studentTimeError(error);
    if (message) return bad(message, 409);
    if (["P2002","P2025"].includes((error as {code?:string}).code ?? "")) return bad("预约或排课已变化，请刷新核对", 409);
    throw error;
  }
}
