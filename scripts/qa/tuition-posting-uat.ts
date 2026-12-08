import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { finalizeStudentContractSignature } from "../../lib/student-contract";
import { buildStudentContractSnapshot } from "../../lib/student-contract-template";
import { saveStudentContractInvoiceChoice } from "../../lib/student-contract-invoice-choice";
import {
  getNextParentInvoiceNo,
  createParentInvoice,
  listParentBillingForPackage,
} from "../../lib/student-parent-billing";

async function main() {
  for (const key of ["DATABASE_URL", "DIRECT_DATABASE_URL"]) {
    const u = new URL(process.env[key] || "");
    assert.equal(u.hostname, "127.0.0.1");
    assert.equal(u.port, "56406");
    assert.equal(u.pathname, "/postgres");
  }
  const course = await prisma.course.create({
      data: { name: "University " + randomUUID().slice(0, 5) },
    }),
    template = await prisma.contractTemplate.create({
      data: {
        name: "Isolated signature fixture",
        slug: randomUUID(),
        version: 1,
        bodyHtml: "Fixture",
      },
    });
  const make = async (renewal = true) => {
    const student = await prisma.student.create({
      data: { name: `Training student` },
    });
    const pkg = await prisma.coursePackage.create({
      data: {
        studentId: student.id,
        courseId: course.id,
        type: "HOURS",
        totalMinutes: 300,
        remainingMinutes: 210,
        validFrom: new Date("2026-01-01"),
      },
    });
    await prisma.packageTxn.createMany({
      data: [
        {
          packageId: pkg.id,
          kind: "PURCHASE",
          deltaMinutes: 300,
          note: "Initial purchase",
        },
        {
          packageId: pkg.id,
          kind: "DEDUCT",
          deltaMinutes: -90,
          sessionId: randomUUID(),
        },
      ],
    });
    const parentInfo = {
      parentFullNameEn: "Isolated Parent",
      phone: "00000000",
      email: "fixture@example.invalid",
      relationshipToStudent: "Parent",
      isLegalGuardian: true,
    };
    const businessInfo = {
      courseName: course.name,
      packageType: "HOURS",
      totalMinutes: 300,
      feeAmount: 940,
      billTo: student.name,
      agreementDateIso: "2026-09-29",
    };
    const { snapshot } = buildStudentContractSnapshot({
      studentId: student.id,
      studentName: student.name,
      packageId: pkg.id,
      businessInfo,
      parentInfo,
      agreementDate: businessInfo.agreementDateIso,
      contractMode: "TUITION_AGREEMENT",
    });
    const contract = await prisma.studentContract.create({
      data: {
        studentId: student.id,
        packageId: pkg.id,
        templateId: template.id,
        intakeToken: randomUUID(),
        signToken: randomUUID(),
        signExpiresAt: new Date(Date.now() + 86400000),
        status: "READY_TO_SIGN",
        flowType: renewal ? "RENEWAL" : "NEW_PURCHASE",
        contractSnapshotJson: snapshot as unknown as Prisma.InputJsonValue,
        businessInfoJson: businessInfo,
        parentInfoJson: parentInfo,
      },
    });
    if (renewal)
      await saveStudentContractInvoiceChoice({
        contractId: contract.id,
        packageId: pkg.id,
        mode: "CREATE_NEW",
        selectedBy: "uat@example.invalid",
      });
    const current = await prisma.studentContract.findUniqueOrThrow({
      where: { id: contract.id },
    });
    const input = { token: contract.signToken!, signerName: "Isolated Parent" };
    const prepared = {
      contractId: contract.id,
      expectedUpdatedAt: current.updatedAt.toISOString(),
      signedAt: new Date(),
      signatureImagePath: "/uploads/contract-signatures/isolated.png",
      signedPdfPath: "/uploads/contracts/isolated.pdf",
    };
    return { student, pkg, contract: current, input, prepared };
  };
  const invoice = async (f: Awaited<ReturnType<typeof make>>, initial = true) =>
    createParentInvoice({
      packageId: f.pkg.id,
      studentId: f.student.id,
      invoiceNo: await getNextParentInvoiceNo("2026-12-03"),
      issueDate: "2026-12-03",
      dueDate: "2026-12-03",
      billTo: "Training",
      quantity: 1,
      description: "Course package invoice for training",
      amount: 940,
      gstAmount: 0,
      totalAmount: 940,
      paymentTerms: "Immediate",
      note: initial
        ? "Auto-created with package creation. Waiting for manager approval."
        : "Manual invoice",
      createdBy: "training@example.invalid",
    });
  const finish = (f: Awaited<ReturnType<typeof make>>) =>
    prisma.$transaction(
      (tx) => finalizeStudentContractSignature(tx, f.input, f.prepared),
      { isolationLevel: "Serializable", timeout: 15000 },
    );
  const balance = async (id: string) =>
    (await prisma.coursePackage.findUniqueOrThrow({ where: { id } }))
      .remainingMinutes;
  const { packageEvidence, signingPlan } = await import(
    "../../lib/tuition-posting"
  );
  const first = await make(false),
    inv = await invoice(first);
  assert((await packageEvidence(prisma, first.pkg.id)).first);
  assert.equal((await signingPlan(prisma, first.contract, 300, 940))?.add, 0);
  await assert.rejects(signingPlan(prisma, first.contract, 301, 940));
  await assert.rejects(signingPlan(prisma, first.contract, 300, 900));
  await finish(first);
  await finish(first);
  assert.equal(await balance(first.pkg.id), 210);
  assert.equal(
    (await listParentBillingForPackage(first.pkg.id)).invoices.length,
    1,
  );
  assert.equal(
    (
      await prisma.tuitionPosting.findUniqueOrThrow({
        where: { invoiceId: inv.id },
      })
    ).basis,
    "INITIAL",
  );
  const dup = await make(),
    old = await invoice(dup);
  await assert.rejects(finish(dup), /Initial purchase/);
  await assert.rejects(
    signingPlan(prisma, dup.contract, 300, 940, old.id),
    /Initial purchase/,
  );
  assert.equal(await balance(dup.pkg.id), 210);
  const normal = await make();
  await prisma.packageTxn.updateMany({
    where: { packageId: normal.pkg.id, kind: "PURCHASE" },
    data: { note: "Legacy opening" },
  });
  const race = await Promise.allSettled([finish(normal), finish(normal)]);
  assert(
    race.some((x) => x.status === "fulfilled"),
    String((race[0] as any).reason),
  );
  await finish(normal);
  assert.equal(await balance(normal.pkg.id), 510);
  assert.equal(
    await prisma.tuitionPosting.count({ where: { packageId: normal.pkg.id } }),
    1,
  );
  const manual = await make(),
    manualInvoice = await invoice(manual, false);
  const item = await prisma.packageTxn.findFirstOrThrow({
    where: { packageId: manual.pkg.id, kind: "PURCHASE" },
  });
  await prisma.packageTxn.update({
    where: { id: item.id },
    data: { note: "Top-up" },
  });
  await assert.rejects(finish(manual), /manual top-up/);
  await saveStudentContractInvoiceChoice({
    contractId: manual.contract.id,
    packageId: manual.pkg.id,
    mode: "LINK_EXISTING",
    invoiceId: manualInvoice.id,
    postedTxnId: item.id,
    confirmationNote: "Reviewed original purchase",
    selectedBy: "uat@example.invalid",
  });
  manual.prepared.expectedUpdatedAt = (
    await prisma.studentContract.findUniqueOrThrow({
      where: { id: manual.contract.id },
    })
  ).updatedAt.toISOString();
  await finish(manual);
  assert.equal(await balance(manual.pkg.id), 210);
  const corrected = await make(),
    ci = await invoice(corrected);
  await prisma.studentContract.update({
    where: { id: corrected.contract.id },
    data: {
      signedAt: new Date(),
      status: "INVOICE_CREATED",
      invoiceId: ci.id,
      invoiceNo: ci.invoiceNo,
    },
  });
  const extra = await prisma.packageTxn.create({
    data: {
      packageId: corrected.pkg.id,
      kind: "PURCHASE",
      deltaMinutes: 300,
      deltaAmount: 940,
      note:
        "Renewal contract top-up | student-contract-renewal-topup:" +
        corrected.contract.id,
    },
  });
  await prisma.coursePackage.update({
    where: { id: corrected.pkg.id },
    data: { totalMinutes: 600, remainingMinutes: 510 },
  });
  const { tuitionAudit } = await import("../../lib/tuition-audit");
  assert(
    (await tuitionAudit()).some(
      (r) =>
        r.id === corrected.pkg.id &&
        r.flags.some((x) => x.includes("double credit")),
    ),
  );
  const { readPackageCorrection } = await import(
    "../../lib/package-correction-evidence"
  );
  const { applyEntitlementCorrection } = await import(
    "../../lib/package-entitlement-correction"
  );
  const actor = await prisma.user.upsert({
    where: { email: "zhaohongwei0880@gmail.com" },
    update: {},
    create: {
      email: "zhaohongwei0880@gmail.com",
      role: "ADMIN",
      name: "Training owner",
      passwordHash: "",
      passwordSalt: "",
    },
  });
  const d = (await readPackageCorrection(corrected.pkg.id))!;
  const arg = {
    packageId: corrected.pkg.id,
    sourceTxnId: extra.id,
    requestKey: randomUUID(),
    fingerprint: d.fingerprint,
    target: "5",
    acknowledged: true,
    reason: "Reverse duplicate renewal credit",
    evidence: "Original invoice 5 hours. Duplicate posting only.",
  };
  const result = await applyEntitlementCorrection(actor, arg);
  assert.equal((await applyEntitlementCorrection(actor, arg)).id, result.id);
  assert.equal(await balance(corrected.pkg.id), 210);
  assert(!(await tuitionAudit()).some((r) => r.id === corrected.pkg.id));
  const { listStudentPackageMonthEndBalances } = await import(
    "../../lib/student-package-month-end-balance"
  );
  const rec = (await listStudentPackageMonthEndBalances("2026-12")).find(
    (r) => r.packageId === corrected.pkg.id,
  )!;
  assert.deepEqual(
    [
      rec.totalPurchasedMinutes,
      rec.usedMinutes,
      rec.correctedMinutes,
      rec.remainingMinutes,
    ],
    [300, 90, 300, 210],
  );
  const { prepaidFamilyReport } = await import(
    "../../lib/prepaid-family-report"
  );
  const pp = (await prepaidFamilyReport("2026-12-08")).find(
    (r) => r.id === corrected.pkg.id,
  )!;
  assert.deepEqual(
    [pp.minutes, pp.prepaidCents, pp.issues],
    [210, null, ["receipt"]],
  );
  if (process.env.UI_FIXTURE) {
    const sample = await make(false);
    await invoice(sample);
    const token = randomUUID();
    await prisma.authSession.create({
      data: {
        userId: actor.id,
        token,
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    writeFileSync(
      "/tmp/537ui.json",
      JSON.stringify({
        token,
        packageId: sample.pkg.id,
        corrected: corrected.pkg.id,
        correction: result.id,
      }),
      { mode: 0o600 },
    );
  }
  console.log(
    "PASS first purchase, used 90, invoice reuse, manual credit, renewal race, correction, audit and both reports",
  );
}
main().finally(() => prisma.$disconnect());
