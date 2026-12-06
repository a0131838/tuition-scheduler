import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma as db } from "../lib/prisma";
import {
  studentTimeConflict,
  checkStudentMoves,
} from "../lib/student-time-guard";

async function run() {
  assert.equal(
    process.env.DATABASE_URL,
    "postgresql://postgres:isolated@127.0.0.1:56406/postgres",
  );
  const token = randomUUID();
  const user = await db.user.create({
    data: {
      name: "Test",
      email: token + "@example.invalid",
      passwordHash: "",
      passwordSalt: "",
      sessions: { create: { token, expiresAt: new Date(Date.now() + 600000) } },
    },
  });
  const student = await db.student.create({ data: { name: "Test Student" } });
  const studentId = student.id;
  const course = await db.course.create({
    data: { name: token, subjects: { create: { name: "English" } } },
    include: { subjects: true },
  });
  const campus = await db.campus.create({
    data: { name: "Classin", isOnline: true, requiresRoom: false },
  });
  const pkg = await db.coursePackage.create({
    data: {
      courseId: course.id,
      studentId,
      type: "HOURS",
      remainingMinutes: 900,
      totalMinutes: 900,
      validFrom: new Date("2026-01-01"),
    },
  });
  const at = (day: number, time: string) =>
    new Date("2096-12-" + day + "T" + time + ":00+08:00");
  const slot = (day: number, start: string, end: string) => ({
    startAt: at(day, start),
    endAt: at(day, end),
  });
  async function makeClass(name: string, capacity = 1) {
    const teacher = await db.teacher.create({
      data: {
        name,
        teachingOnline: true,
        subjects: { connect: { id: course.subjects[0].id } },
        dateAvailabilities: {
          create: [14, 15, 16, 17, 18].map((day) => ({
            date: at(day, "12:00"),
            startMin: 0,
            endMin: 1440,
          })),
        },
      },
    });
    return db.class.create({
      data: {
        courseId: course.id,
        subjectId: course.subjects[0].id,
        campusId: campus.id,
        teacherId: teacher.id,
        capacity,
        enrollments: { create: { studentId } },
      },
    });
  }
  const a = await makeClass("A"),
    b = await makeClass("B"),
    group = await makeClass("Group", 4);
  const existing = await db.session.create({
    data: { classId: b.id, studentId, ...slot(14, "16:10", "17:40") },
  });
  const original = await db.session.create({
    data: { classId: a.id, studentId, ...slot(15, "16:10", "17:40") },
  });
  const future = await db.session.create({
    data: { classId: a.id, studentId, ...slot(16, "16:10", "17:40") },
  });
  async function post(path: string, body: object) {
    const res = await fetch("http://127.0.0.1:39532/api/admin/" + path, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        cookie: "ts_admin_session=" + token,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    assert(
      [200, 201, 409].includes(res.status),
      res.status + " " + text.slice(0, 200),
    );
    return { status: res.status, text };
  }
  const move = (
    day: number,
    time: string,
    durationMin = 90,
    scope = "single",
  ) =>
    post("classes/" + a.id + "/sessions/reschedule", {
      sessionId: original.id,
      startAt: at(day, time),
      durationMin,
      scope,
    });
  for (const [time, duration, minutes] of [
    ["16:00", 90, 80],
    ["16:10", 90, 90],
    ["17:39", 60, 1],
    ["16:30", 30, 30],
    ["16:00", 120, 90],
  ] as const) {
    const r = await move(14, time, duration);
    assert.equal(r.status, 409, r.text);
    assert(r.text.includes("重叠 " + minutes + " 分钟"), r.text);
  }
  assert.equal((await move(14, "16:00", 90, "future")).status, 409);
  assert.deepEqual(
    await db.session.findUnique({ where: { id: future.id } }),
    future,
  );
  assert.deepEqual(
    await db.session.findUnique({ where: { id: original.id } }),
    original,
  );
  assert.equal(
    await db.parentCommunicationTask.count({
      where: { sessionId: original.id },
    }),
    0,
  );
  assert.equal(
    (
      await post("classes/" + group.id + "/sessions", {
        startAt: at(14, "16:00"),
        durationMin: 90,
      })
    ).status,
    409,
  );
  const g = await db.session.create({
    data: { classId: group.id, ...slot(18, "10:00", "11:00") },
  });
  assert.match(
    (await checkStudentMoves(db, group.id, [
      { session: g, ...slot(14, "16:00", "17:30") },
    ])) ?? "",
    /冲突/,
  );
  assert.match(
    (await checkStudentMoves(db, a.id, [
      { session: original, ...slot(17, "10:00", "11:00") },
      { session: future, ...slot(17, "10:30", "11:30") },
    ])) ?? "",
    /批次/,
  );
  const cancelled = await db.attendance.create({
    data: { sessionId: existing.id, studentId, status: "EXCUSED" },
  });
  assert.equal(await studentTimeConflict(db, [studentId], existing), null);
  await db.attendance.delete({ where: { id: cancelled.id } });
  await db.appointment.create({
    data: {
      studentId,
      teacherId: b.teacherId,
      mode: "ONLINE",
      ...slot(17, "11:00", "12:00"),
    },
  });
  assert.match((await move(17, "11:00")).text, /预约/);
  const lastConflict = await move(16, "11:00", 60, "future");
  assert.equal(lastConflict.status, 409);
  assert.match(lastConflict.text, /预约/);
  assert.deepEqual(
    await db.session.findUnique({ where: { id: original.id } }),
    original,
  );
  assert.deepEqual(
    await db.session.findUnique({ where: { id: future.id } }),
    future,
  );
  assert.equal(
    (
      await post("appointments", {
        teacherId: a.teacherId,
        studentId,
        startAt: "2096-12-14T16:00",
        durationMin: 90,
      })
    ).status,
    409,
  );
  assert.equal(await db.appointment.count({ where: { studentId } }), 1);
  assert.equal((await move(14, "17:40")).status, 200);
  assert.equal((await move(14, "17:45")).status, 200);
  assert.equal((await move(14, "14:40")).status, 200);
  const race = await Promise.all([
    move(17, "15:00"),
    post("classes/" + b.id + "/sessions", {
      studentId,
      startAt: at(17, "15:10"),
      durationMin: 90,
    }),
  ]);
  assert.deepEqual(
    race.map((r) => r.status).sort(),
    race[0].status === 200 ? [200, 409] : [201, 409],
    JSON.stringify(race),
  );
  assert.equal(
    await db.session.count({
      where: {
        studentId,
        startAt: { gte: at(17, "15:00"), lt: at(17, "16:00") },
      },
    }),
    1,
  );
  assert.deepEqual(
    await db.coursePackage.findUnique({ where: { id: pkg.id } }),
    pkg,
  );
  assert.equal(await db.packageTxn.count({ where: { packageId: pkg.id } }), 0);
  await db.authSession.deleteMany({ where: { userId: user.id } });
  console.log(
    "PASS overlap boundaries, self, batch, group, cancellation, appointment, notices, concurrent create/move, balance",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
