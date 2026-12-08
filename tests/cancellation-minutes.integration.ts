import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma as db } from "../lib/prisma";
import {
  loadTeacherPayroll,
  loadTeacherPayrollDetail,
  loadTutorCostCutoffReport,
} from "../lib/teacher-payroll";
import { writeFileSync } from "node:fs";

async function run() {
  assert.equal(
    process.env.DATABASE_URL,
    "postgresql://postgres:isolated@127.0.0.1:56406/postgres",
  );
  const key = randomUUID();
  const user = async (role: "ADMIN" | "FINANCE", isObserver = false) => {
    const token = randomUUID();
    await db.user.create({
      data: {
        name: "Training",
        role,
        isObserver,
        email: token + "@example.invalid",
        passwordHash: "",
        passwordSalt: "",
        sessions: {
          create: { token, expiresAt: new Date(Date.now() + 3600000) },
        },
      },
    });
    return token;
  };
  const admin = await user("ADMIN"),
    finance = await user("FINANCE"),
    observer = await user("ADMIN", true);
  const studentId = (
    await db.student.create({ data: { name: "Training student" } })
  ).id;
  const course = await db.course.create({
    data: {
      name: "IGCSE " + key.slice(0, 5),
      subjects: { create: { name: "Physics" } },
    },
    include: { subjects: true },
  });
  const campus = await db.campus.create({ data: { name: "Training Centre" } });
  const startAt = new Date("2026-12-07T09:40:00Z");
  const teacherId = (
    await db.teacher.create({
      data: {
        name: "Training tutor",
        offlineSingapore: true,
        courseRates: { create: { courseId: course.id, hourlyRateCents: 6000 } },
        dateAvailabilities: {
          create: { date: startAt, startMin: 0, endMin: 1439 },
        },
      },
    })
  ).id;
  const cls = await db.class.create({
    data: {
      courseId: course.id,
      subjectId: course.subjects[0].id,
      teacherId,
      campusId: campus.id,
      capacity: 1,
      oneOnOneStudentId: studentId,
      enrollments: { create: { studentId } },
    },
  });
  const lesson = async (at: Date) =>
    db.session.create({
      data: {
        classId: cls.id,
        studentId,
        startAt: at,
        endAt: new Date(+at + 5400000),
      },
    });
  const a = await lesson(startAt),
    b = await lesson(new Date("2026-12-21T09:40Z"));
  const pkg = await db.coursePackage.create({
    data: {
      studentId,
      courseId: course.id,
      type: "HOURS",
      paid: true,
      validFrom: new Date("2026-01-01"),
      totalMinutes: 1440,
      remainingMinutes: 1440,
      txns: { create: { kind: "PURCHASE", deltaMinutes: 1440 } },
    },
  });
  const balance = async () => {
    const p = await db.coursePackage.findUniqueOrThrow({
      where: { id: pkg.id },
    });
    const net = await db.packageTxn.aggregate({
      where: { packageId: pkg.id },
      _sum: { deltaMinutes: true },
    });
    assert.equal(p.remainingMinutes, net._sum.deltaMinutes);
    return p.remainingMinutes;
  };
  const call = async (body: object, token = admin, action = "cancel") => {
    const r = await fetch(
      "http://127.0.0.1:39536/api/admin/students/" +
        studentId +
        "/sessions/" +
        action,
      {
        method: "POST",
        redirect: "manual",
        headers: {
          "content-type": "application/json",
          cookie: "ts_admin_session=" + token,
        },
        body: JSON.stringify(body),
      },
    );
    const data = await r.json().catch(() => ({}));
    return { ...data, http: r.status };
  };
  const base = {
    sessionId: a.id,
    charge: true,
    requestedBy: "PARENT",
    note: "Approved test cancellation",
  };
  const form = {
    ...base,
    studentMinutes: 60,
    tutorMinutes: 60,
    editCancelled: true,
    reviewed: true,
    note: "Approved test exception",
  };
  const preview = async (body: object) => {
    const r = await call({ ...body, mode: "preview" });
    assert(r.confirmation, JSON.stringify(r));
    return { ...body, confirmation: r.confirmation };
  };
  const save = async (body: object) => {
    const r = await call(await preview(body));
    assert(r.ok, JSON.stringify(r));
  };
  const payroll = async (minutes: number) => {
    for (const scope of ["all", "completed"]) {
      const d = await loadTeacherPayrollDetail("2026-12", teacherId, scope);
      const r = d?.sessionRows.find((row) => row.sessionId === a.id);
      assert.equal(r?.totalMinutes ?? 0, minutes);
      assert.equal(r?.amountCents ?? 0, minutes * 100);
      const sum = (
        await loadTeacherPayroll("2026-12", scope)
      )?.summaryRows.find((row) => row.teacherId === teacherId);
      assert.equal(sum?.totalMinutes ?? 0, minutes);
      assert.equal(sum?.totalAmountCents ?? 0, minutes * 100);
    }
  };
  const legacy = await call(base);
  assert.equal(legacy.deductedMinutes, 90, JSON.stringify(legacy));
  assert.equal(await balance(), 1350);
  await payroll(90);
  if (process.env.UI_FIXTURE) {
    writeFileSync(
      "/tmp/sgt536-fixture.json",
      JSON.stringify({
        studentId,
        teacherId,
        admin,
        finance,
        sessionId: a.id,
        second: b.id,
        packageId: pkg.id,
      }),
      { mode: 0o600 },
    );
    return;
  }
  for (const token of [finance, observer])
    assert.notEqual(
      (await call({ ...form, mode: "preview" }, token)).http,
      200,
    );
  for (const change of [
    { studentMinutes: -1 },
    { studentMinutes: 60.5 },
    { tutorMinutes: 91 },
    { note: "" },
    { reviewed: false },
    { requestedBy: "TEACHER" },
    { charge: false },
    { studentMinutes: 0 },
  ]) {
    const res = await call({ ...form, ...change, mode: "preview" });
    assert([400, 409].includes(res.http), JSON.stringify(res));
  }
  const first = await preview(form);
  assert.equal(await balance(), 1350);
  assert.equal((await call({ ...first, tutorMinutes: 30 })).http, 409);
  const races = await Promise.all([call(first), call(first)]);
  assert.equal(races.filter((r) => r.ok).length, 1, JSON.stringify(races));
  assert.equal(await balance(), 1380);
  await payroll(60);
  const original = await db.session.findUniqueOrThrow({ where: { id: a.id } });
  assert.deepEqual(original, a);
  const att = await db.attendance.findFirstOrThrow({
    where: { sessionId: a.id },
  });
  assert.equal(att.cancellationReason, base.note);
  assert.equal(att.deductedMinutes, 60);
  assert.equal(
    await db.auditLog.count({
      where: { entityId: a.id, action: "CANCELLATION_MINUTES_SET" },
    }),
    1,
  );
  assert.equal((await call(base)).http, 409);
  const publish = await db.appSetting.create({
    data: {
      key: "teacher_payroll_publish_v1",
      value: JSON.stringify([{ month: "2026-12", teacherId }]),
    },
  });
  try {
    assert.equal(
      (await call({ ...form, tutorMinutes: 30, mode: "preview" })).http,
      409,
    );
    assert.notEqual(
      (await call({ sessionId: a.id }, admin, "restore")).http,
      200,
    );
  } finally {
    await db.appSetting.delete({ where: { key: publish.key } });
  }
  await save({ ...form, tutorMinutes: 0 });
  await payroll(0);
  assert.equal(await balance(), 1380);
  await save({ ...form, studentMinutes: 0, charge: false, tutorMinutes: 45 });
  await payroll(45);
  assert.equal(await balance(), 1440);
  await save({ ...form, studentMinutes: 30, tutorMinutes: 90 });
  await payroll(90);
  assert.equal(await balance(), 1410);
  const restored = await call({ sessionId: a.id }, admin, "restore");
  assert.equal(
    restored.refundMinutes ?? restored.refundedMinutes,
    30,
    JSON.stringify(restored),
  );
  assert.equal(await balance(), 1440);
  await save({
    ...form,
    sessionId: b.id,
    editCancelled: false,
    tutorMinutes: 45,
  });
  const cut = (await loadTutorCostCutoffReport("2026-12"))?.detailRows.find(
    (row) => row.sessionId === b.id,
  );
  assert.equal(cut?.totalMinutes, 45);
  assert.equal(cut?.amountCents, 4500);
  await db.packageTxn.create({
    data: { kind: "GIFT", deltaMinutes: 30, packageId: pkg.id },
  });
  const credit = await call({
    ...form,
    sessionId: b.id,
    studentMinutes: 15,
    mode: "preview",
  });
  assert.match(credit.message, /Gift/);
  console.log(
    "PASS cancellation preview, roles, duplicate submit, payroll lock, 90→60, 60/0, 0/45, 30/90, restore, cutoff, gift",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
