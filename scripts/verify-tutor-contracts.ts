/** End-to-end contract checks against the dedicated local test database. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { prisma } from "../lib/prisma";
import {
  canTutorRead,
  contractDetailSelect,
  createTutorDrafts,
  editTutorDraft,
  getDraft,
  issueTutorContracts,
  respondTutorContract,
} from "../lib/tutor-contracts/service";
import { singaporeTerm } from "../lib/tutor-contracts/terms";

async function main() {
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.pathname, "/sgt_tutor_contracts_20261125");
  assert.equal(
    process.env.SGT_TUTOR_COMPANY_SIGNER_EMAIL,
    "jasmine@example.test",
  );
  const suffix = randomUUID().slice(0, 8);
  const makeTeacher = (name: string) =>
    prisma.teacher.create({ data: { name } });
  const [first, second, third, excluded] = await Promise.all([
    makeTeacher("Demo Tutor One"),
    makeTeacher("Demo Tutor Two"),
    makeTeacher("Demo Tutor Pending"),
    makeTeacher("Jessika Demo"),
  ]);
  const account = async (
    email: string,
    name: string,
    role: "ADMIN" | "TEACHER",
    teacherId?: string,
  ) =>
    prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        email,
        name,
        role,
        teacherId,
        passwordHash: "test-only",
        passwordSalt: "test-only",
      },
    });
  const manager = await account(
    "manager@example.test",
    "Test HR Manager",
    "ADMIN",
  );
  const jasmine = await account("jasmine@example.test", "Jasmine", "ADMIN");
  const u1 = await account(
    `tutor-one-${suffix}@example.test`,
    first.name,
    "TEACHER",
    first.id,
  );
  const u2 = await account(
    `tutor-two-${suffix}@example.test`,
    second.name,
    "TEACHER",
    second.id,
  );
  const u3 = await account(
    `tutor-three-${suffix}@example.test`,
    third.name,
    "TEACHER",
    third.id,
  );
  await account(
    `exclude-${suffix}@example.test`,
    excluded.name,
    "TEACHER",
    excluded.id,
  );
  const course = await prisma.course.create({ data: { name: "Demo STEM" } });
  const subject = await prisma.subject.create({
    data: { courseId: course.id, name: "Mathematics" },
  });
  for (const teacher of [first, second, third]) {
    await prisma.teacher.update({
      where: { id: teacher.id },
      data: { subjects: { connect: { id: subject.id } } },
    });
    await prisma.teacherCourseRate.create({
      data: {
        teacherId: teacher.id,
        courseId: course.id,
        subjectId: subject.id,
        subjectKey: subject.id,
        hourlyRateCents: 6500,
      },
    });
  }
  const payrollBefore = await prisma.teacherCourseRate.findMany({
    orderBy: { id: "asc" },
  });
  const otherCounts = await Promise.all([
    prisma.studentContract.count(),
    prisma.hrDocument.count(),
    prisma.hrPayslip.count(),
  ]);
  await assert.rejects(createTutorDrafts(u1.id, [first.id]), /permission/);
  await assert.rejects(
    createTutorDrafts(manager.id, [excluded.id]),
    /Excluded/,
  );
  const counts = await Promise.all([
    createTutorDrafts(manager.id, [first.id]),
    createTutorDrafts(manager.id, [first.id]),
  ]);
  assert.equal(
    counts.reduce((a, b) => a + b, 0),
    1,
  );
  assert.equal(await createTutorDrafts(manager.id, [second.id, third.id]), 2);
  const fetch = async (teacherId: string) =>
    prisma.tutorContract.findFirstOrThrow({
      where: { teacherId },
      select: contractDetailSelect,
    });
  let one = await fetch(first.id),
    two = await fetch(second.id),
    three = await fetch(third.id);
  assert.equal(canTutorRead(one, u1), false);
  const draft = getDraft(two.draft),
    form = new FormData();
  for (const [k, v] of Object.entries(draft))
    if (typeof v === "string") form.set(k, v);
  for (const rate of [
    ...draft.rates.map((r) => ({ ...r, amount: "70.50" })),
    {
      course: "Demo STEM",
      subject: "Physics",
      level: "Senior",
      mode: "Group",
      currency: "SGD",
      amount: "92.25",
    },
  ])
    for (const [k, v] of Object.entries(rate)) form.append(k, v);
  await editTutorDraft(manager.id, two.id, two.revision, form);
  two = await fetch(second.id);
  const picks = [one, two, three].map(({ id, revision }) => ({ id, revision }));
  await assert.rejects(issueTutorContracts(manager.id, picks), /reason/);
  assert.equal((await fetch(first.id)).status, "DRAFT");
  form.set("overrideNote", "Confirmed individualized rates for demo.");
  await editTutorDraft(manager.id, two.id, two.revision, form);
  two = await fetch(second.id);
  const thirdDraft = getDraft(three.draft);
  const thirdForm = new FormData();
  for (const [key, value] of Object.entries(thirdDraft))
    if (typeof value === "string") thirdForm.set(key, value);
  for (const rate of [
    ...thirdDraft.rates.map((r) => ({ ...r, amount: "70.50" })),
    {
      course: "Demo STEM",
      subject: "Physics",
      level: "Senior",
      mode: "Group",
      currency: "SGD",
      amount: "92.25",
    },
  ])
    for (const [key, value] of Object.entries(rate))
      thirdForm.append(key, value);
  thirdForm.set("overrideNote", "Approved manual and adjusted demo rates.");
  await editTutorDraft(manager.id, three.id, three.revision, thirdForm);
  three = await fetch(third.id);
  await issueTutorContracts(
    manager.id,
    [one, two, three].map(({ id, revision }) => ({ id, revision })),
  );
  one = await fetch(first.id);
  two = await fetch(second.id);
  three = await fetch(third.id);
  assert.equal(canTutorRead(one, u1), true);
  assert.equal(canTutorRead(one, u2), false);
  const sign = (hash: string | null, name: string) => {
    const f = new FormData();
    f.set("hash", hash ?? "");
    f.set("signature", name);
    f.set("consent", "yes");
    return f;
  };
  await assert.rejects(
    respondTutorContract(
      jasmine.id,
      one.id,
      one.revision,
      "company-sign",
      sign(one.snapshotHash, "Jasmine Tsai"),
    ),
    /after the tutor/,
  );
  await assert.rejects(
    respondTutorContract(
      u2.id,
      one.id,
      one.revision,
      "tutor-sign",
      sign(one.snapshotHash, u1.name),
    ),
    /unavailable/,
  );
  await assert.rejects(
    respondTutorContract(
      u1.id,
      one.id,
      one.revision,
      "tutor-sign",
      sign("old revision", u1.name),
    ),
    /version|declaration|current agreement/,
  );
  const submissions = await Promise.allSettled(
    [1, 2].map(() =>
      respondTutorContract(
        u1.id,
        one.id,
        one.revision,
        "tutor-sign",
        sign(one.snapshotHash, u1.name),
      ),
    ),
  );
  assert.equal(submissions.filter((r) => r.status === "fulfilled").length, 1);
  one = await fetch(first.id);
  assert.equal(one.status, "TUTOR_SIGNED");
  assert.equal(one.effectiveDate, null);
  assert.equal(one.expiryDate, null);
  assert.equal(one.companySignedAt, null);
  await assert.rejects(
    respondTutorContract(
      manager.id,
      one.id,
      one.revision,
      "company-sign",
      sign(one.snapshotHash, "Jasmine Tsai"),
    ),
    /designated/,
  );
  await respondTutorContract(
    jasmine.id,
    one.id,
    one.revision,
    "company-sign",
    sign(one.snapshotHash, "Jasmine Tsai"),
  );
  const archive = await prisma.tutorContract.findUniqueOrThrow({
    where: { id: one.id },
  });
  assert.equal(archive.status, "COMPLETE");
  assert.ok(archive.companySignedAt && archive.finalPdf);
  assert.equal(
    archive.pdfHash,
    createHash("sha256").update(archive.finalPdf).digest("hex"),
  );
  assert.equal(Buffer.from(archive.finalPdf).subarray(0, 4).toString(), "%PDF");
  writeFileSync("/tmp/sgt-tutor-signed-demo.pdf", archive.finalPdf);
  assert.equal(
    archive.effectiveDate,
    singaporeTerm(archive.companySignedAt).effectiveDate,
  );
  assert.deepEqual(singaporeTerm(new Date("2028-02-28T16:03:00Z")), {
    effectiveDate: "2028-02-29",
    expiryDate: "2029-02-28",
  });
  const why = new FormData();
  why.set("reason", "Please check group rate");
  await respondTutorContract(u2.id, two.id, two.revision, "return", why);
  assert.equal((await fetch(second.id)).status, "RETURNED");
  assert.equal(await createTutorDrafts(manager.id, [second.id]), 1);
  assert.deepEqual(
    await prisma.teacherCourseRate.findMany({ orderBy: { id: "asc" } }),
    payrollBefore,
  );
  assert.deepEqual(
    await Promise.all([
      prisma.studentContract.count(),
      prisma.hrDocument.count(),
      prisma.hrPayslip.count(),
    ]),
    otherCounts,
  );

  const sessionFor = async (userId: string) => {
    const token = "tutor-local-" + randomUUID();
    await prisma.authSession.create({
      data: { token, userId, expiresAt: new Date(Date.now() + 3600000) },
    });
    return token;
  };
  writeFileSync(
    "/tmp/sgt-tutor-workspace-fixtures.json",
    JSON.stringify({
      tutor: await sessionFor(u3.id),
      other: await sessionFor(u2.id),
      signer: await sessionFor(jasmine.id),
      manager: await sessionFor(manager.id),
      contractId: three.id,
      finalId: one.id,
      tutorName: u3.name,
    }),
    { mode: 0o600 },
  );
  console.log(
    "PASS: exclusions, duplicate draft protection, editable rate validation, batch rollback, private access, signing order, revision and duplicate protection, PDF archive, return and unchanged source payroll.",
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
