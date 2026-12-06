import assert from "node:assert/strict";
import { prisma as db } from "@/lib/prisma";
import {
  adjustLesson,
  adjustmentOptions,
  canAdjust,
} from "@/lib/lesson-adjustment";
import { loadTeacherPayrollDetail } from "@/lib/teacher-payroll";
import { randomUUID } from "node:crypto";

async function run() {
  assert.equal(
    process.env.DATABASE_URL,
    "postgresql://postgres:isolated@127.0.0.1:56406/postgres",
  );
  const actor = {
    role: "ADMIN",
    email: "pilot@example.invalid",
    name: "Pilot",
    isObserver: false,
    operationsAdmin: false,
  };
  assert(!canAdjust({ ...actor, isObserver: true }));
  assert(!canAdjust({ ...actor, role: "FINANCE" }));
  const prefix = randomUUID();
  const studentId = prefix + "student",
    courseId = prefix + "course",
    campusId = prefix + "campus";
  const startAt = new Date("2096-12-18T03:00:00Z"),
    endAt = new Date("2096-12-18T04:00:00Z");
  await db.student.create({ data: { id: studentId, name: "Test Student" } });
  await db.course.create({
    data: {
      id: courseId,
      name: prefix,
      subjects: {
        create: ["English", "Math"].map((name) => ({
          id: prefix + name,
          name,
        })),
      },
    },
  });
  await db.campus.create({
    data: {
      id: campusId,
      name: "Test Campus",
      rooms: {
        create: ["R1", "R2"].map((name) => ({
          id: prefix + name,
          name,
          capacity: 2,
        })),
      },
    },
  });
  for (const name of ["Alpha", "Beta"]) {
    await db.teacher.create({
      data: {
        id: prefix + name,
        name,
        offlineSingapore: true,
        subjects: {
          connect: ["Math", "English"].map((x) => ({ id: prefix + x })),
        },
        dateAvailabilities: {
          create: { date: startAt, startMin: 0, endMin: 1439 },
        },
        courseRates: { create: { courseId, hourlyRateCents: 5000 } },
      },
    });
  }
  const original = await db.class.create({
    data: {
      courseId,
      campusId,
      roomId: prefix + "R1",
      teacherId: prefix + "Alpha",
      subjectId: prefix + "English",
      capacity: 1,
      oneOnOneStudentId: studentId,
      enrollments: { create: { studentId } },
    },
  });
  const lesson = await db.session.create({
    data: { classId: original.id, startAt, endAt, studentId },
  });
  const sibling = await db.session.create({
    data: {
      classId: original.id,
      startAt: new Date(+startAt + 86400000),
      endAt: new Date(+endAt + 86400000),
      studentId,
    },
  });
  const id = lesson.id;
  const opts = () => adjustmentOptions(id, studentId);
  const edit = async (mask: number) => {
    const { before, version } = await opts();
    return {
      version,
      studentId,
      campusId,
      teacherId:
        mask & 1
          ? prefix + (before.teacher === "Alpha" ? "Beta" : "Alpha")
          : before.teacherId,
      subjectId:
        mask & 2
          ? prefix + (before.subject === "Math" ? "English" : "Math")
          : before.subjectId,
      roomId:
        mask & 4
          ? prefix + (before.room === "R1" ? "R2" : "R1")
          : before.roomId,
      reason: "Test",
    };
  };
  const first = await edit(7);
  await assert.rejects(adjustLesson(id, first, actor), /课时包/);
  const pkg = await db.coursePackage.create({
    data: {
      studentId,
      courseId,
      type: "HOURS",
      remainingMinutes: 600,
      totalMinutes: 600,
      validFrom: new Date("2026-01-01"),
    },
  });
  await assert.rejects(
    adjustLesson(id, { ...first, subjectId: "bad" }, actor),
    /跨课程/,
  );
  await assert.rejects(
    adjustLesson(id, { ...first, teacherId: "bad" }, actor),
    /资格/,
  );
  const occupied = await db.session.create({
    data: {
      classId: original.id,
      startAt: new Date(+startAt + 60000),
      endAt,
      studentId,
    },
  });
  await assert.rejects(adjustLesson(id, first, actor), /学生有其他课次/);
  await assert.rejects(
    adjustLesson(id, await edit(4), actor),
    /老师有其他课次/,
  );
  await db.session.delete({ where: { id: occupied.id } });
  const reserve = await db.roomReservation.create({
    data: {
      startAt,
      endAt,
      roomId: first.roomId,
      organization: "School",
      responsibleUserId: "test",
    },
  });
  await assert.rejects(adjustLesson(id, first, actor), /预约/);
  await db.roomReservation.delete({ where: { id: reserve.id } });
  const att = await db.attendance.create({
    data: { studentId, sessionId: id, status: "EXCUSED" },
  });
  await assert.rejects(opts(), /考勤/);
  await db.attendance.delete({ where: { id: att.id } });
  // Force a late insert failure after the session update to prove transaction rollback.
  const rollbackPreview = await adjustLesson(id, first, actor);
  await db.$executeRawUnsafe(
    "ALTER TABLE \"AuditLog\" ADD CONSTRAINT fail_test_audit CHECK (action != 'LESSON_ADJUSTED') NOT VALID",
  );
  try {
    await assert.rejects(
      adjustLesson(
        id,
        { ...first, confirmation: rollbackPreview.confirmation },
        actor,
      ),
      /fail_test_audit/,
    );
    assert.deepEqual(await db.session.findUnique({ where: { id } }), lesson);
    assert.equal(await db.class.count({ where: { courseId } }), 1);
    assert.equal(
      await db.sessionTeacherChange.count({ where: { sessionId: id } }),
      0,
    );
  } finally {
    await db.$executeRawUnsafe(
      'ALTER TABLE "AuditLog" DROP CONSTRAINT fail_test_audit',
    );
  }
  // A shared class roster is not the participant list of each individual slot.
  const peer = await db.student.create({ data: { name: "Peer" } });
  const shared = await db.class.update({
    where: { id: original.id },
    data: {
      oneOnOneStudentId: null,
      enrollments: { create: { studentId: peer.id } },
    },
  });
  const peerLesson = await db.session.create({
    data: {
      classId: shared.id,
      studentId: peer.id,
      startAt: new Date(+startAt + 7200000),
      endAt: new Date(+endAt + 7200000),
    },
  });
  await opts();
  await assert.rejects(adjustmentOptions(id, peer.id), /学生归属/);
  await db.session.update({ where: { id }, data: { studentId: null } });
  await assert.rejects(opts(), /学生归属/);
  await db.session.update({ where: { id }, data: { studentId } });
  await db.class.update({
    where: { id: shared.id },
    data: { oneOnOneStudentId: peer.id },
  });
  await assert.rejects(opts(), /学生归属/);
  await db.class.update({
    where: { id: shared.id },
    data: { oneOnOneStudentId: null, capacity: 2 },
  });
  await assert.rejects(opts(), /一对一/);
  await db.class.update({ where: { id: shared.id }, data: { capacity: 1 } });
  const foreignMark = await db.attendance.create({
    data: { studentId: peer.id, sessionId: id, status: "UNMARKED" },
  });
  await assert.rejects(opts(), /考勤/);
  await db.attendance.delete({ where: { id: foreignMark.id } });
  for (let mask = 1; mask <= 7; mask++) {
    const input = await edit(mask);
    const check = await adjustLesson(id, input, actor);
    assert(check.confirmation);
    const save = () =>
      adjustLesson(id, { ...input, confirmation: check.confirmation }, actor);
    if (mask === 7) {
      const results = await Promise.allSettled([save(), save()]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    } else await save();
    await assert.rejects(save(), /变化/);
    const { before } = await opts();
    for (const k of ["subjectId", "teacherId", "roomId"] as const)
      assert.equal(before[k], input[k]);
    assert.deepEqual(
      await db.session.findUnique({ where: { id: sibling.id } }),
      sibling,
    );
    assert.deepEqual(
      await db.class.findUnique({ where: { id: original.id } }),
      shared,
    );
    assert.deepEqual(
      await db.session.findUnique({ where: { id: peerLesson.id } }),
      peerLesson,
    );
    assert.equal(
      await db.enrollment.count({ where: { classId: shared.id } }),
      2,
    );
    assert.deepEqual(
      await db.coursePackage.findUnique({ where: { id: pkg.id } }),
      pkg,
    );
    assert.equal(
      await db.packageTxn.count({ where: { packageId: pkg.id } }),
      0,
    );
  }
  assert.equal((await opts()).history.length, 7);
  const final = await edit(3);
  await db.teacher.update({
    where: { id: final.teacherId },
    data: { subjects: { disconnect: { id: prefix + "English" } } },
  });
  const published = await db.appSetting.create({
    data: {
      key: "teacher_payroll_publish_v1",
      value: JSON.stringify([{ teacherId: final.teacherId, month: "2097-01" }]),
    },
  });
  try {
    await assert.rejects(adjustLesson(id, final, actor), /工资已发布/);
  } finally {
    await db.appSetting.delete({ where: { key: published.key } });
  }
  const preview = await adjustLesson(id, final, actor);
  await adjustLesson(
    id,
    { ...final, confirmation: preview.confirmation },
    actor,
  );
  await db.attendance.create({
    data: { sessionId: id, studentId, status: "PRESENT" },
  });
  const salary = await loadTeacherPayrollDetail("2097-01", final.teacherId);
  assert.equal(
    salary?.sessionRows.find((r) => r.sessionId === id)?.amountCents,
    5000,
  );
  assert(
    !(
      await loadTeacherPayrollDetail("2097-01", prefix + "Alpha")
    )?.sessionRows.some((r) => r.sessionId === id),
  );
  console.log("PASS", studentId, sibling.id);
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
