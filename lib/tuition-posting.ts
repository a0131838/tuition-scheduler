import type { Prisma } from "@prisma/client";
import { packageModeFromNote } from "./package-mode";
import {
  listParentBillingForPackage,
  type ParentInvoiceItem,
} from "./student-parent-billing";
import { getStudentContractInvoiceChoice } from "./student-contract-invoice-choice";

type Db = Prisma.TransactionClient;
type Row = {
  id: string;
  packageId: string;
  studentId: string;
  flowType: string;
  contractMode: string;
  invoiceId: string | null;
  createdAt: Date;
};
const initial = (t: { note: string | null }) =>
  /^Initial purchase(?:$| batch | \|)/.test(t.note ?? "");
export const autoInitial = (i: { note: string | null }) =>
  i.note?.startsWith("Auto-created with package creation.") === true;
const reject = (s: string): never => {
  throw Error(s + " / 请核对购入流水、发票与合同，暂停发放课时");
};
const sum = (xs: { deltaMinutes: number }[]) =>
  xs.reduce((n, x) => n + x.deltaMinutes, 0);
export async function packageEvidence(db: Db, packageId: string) {
  const [pkg, txns, prior, posts, billing] = await Promise.all([
    db.coursePackage.findUniqueOrThrow({
      where: { id: packageId },
      select: {
        studentId: true,
        type: true,
        note: true,
        totalMinutes: true,
        remainingMinutes: true,
        settlementMode: true,
        _count: { select: { sharedStudents: true } },
      },
    }),
    db.packageTxn.findMany({
      where: { packageId, kind: "PURCHASE", deltaMinutes: { gt: 0 } },
      select: {
        id: true,
        note: true,
        deltaMinutes: true,
        deltaAmount: true,
        createdAt: true,
        correctionSources: { select: { id: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.studentContract.findMany({
      where: {
        packageId,
        voidedAt: null,
        OR: [{ signedAt: { not: null } }, { status: "RENEWAL_CONFIRMED" }],
      },
      select: { id: true, invoiceId: true, signedAt: true },
    }),
    db.tuitionPosting.findMany({ where: { packageId } }),
    listParentBillingForPackage(packageId, db),
  ]);
  const ordinary =
    pkg.type === "HOURS" &&
    packageModeFromNote(pkg.note) === "HOURS_MINUTES" &&
    !pkg.settlementMode &&
    !pkg._count.sharedStudents;
  const initialOnly =
    ordinary &&
    !prior.length &&
    !posts.length &&
    txns.length > 0 &&
    txns.every((t) => initial(t) && !t.correctionSources.length) &&
    sum(txns) === pkg.totalMinutes;
  const first =
    initialOnly &&
    billing.invoices.length === 1 &&
    autoInitial(billing.invoices[0]) &&
    billing.invoices[0].studentId === pkg.studentId;
  const initialInvoicePending =
    initialOnly &&
    billing.invoices.some(
      (i) =>
        autoInitial(i) ||
        txns.some(
          (t) => Math.abs(+t.createdAt - Date.parse(i.createdAt)) < 600000,
        ),
    );
  const manual = txns.filter(
    (t) =>
      /^Top-up(?:$| batch | \|)/.test(t.note ?? "") &&
      !t.correctionSources.length &&
      !posts.some((p) => p.purchaseIds.includes(t.id)) &&
      !prior.some((c) => c.signedAt && c.signedAt >= t.createdAt),
  );
  return {
    ordinary,
    pkg,
    txns,
    prior,
    posts,
    invoices: billing.invoices,
    first,
    initialInvoicePending,
    manual,
    initialOnly,
  };
}

export async function checkInvoice(
  db: Db,
  row: Pick<Row, "id" | "packageId" | "studentId">,
  inv: ParentInvoiceItem,
  fee: number,
) {
  if (
    inv.packageId !== row.packageId ||
    inv.studentId !== row.studentId ||
    Math.round(inv.totalAmount * 100) !== Math.round(fee * 100) ||
    Math.round((inv.amount + inv.gstAmount) * 100) !== Math.round(fee * 100)
  )
    reject("Invoice owner or amount differs");
  const [linked, posted, order, exception] = await Promise.all([
    db.studentContract.findFirst({
      where: {
        invoiceId: inv.id,
        id: { not: row.id },
        OR: [{ status: { not: "VOID" } }, { signedAt: { not: null } }],
      },
    }),
    db.tuitionPosting.findUnique({ where: { invoiceId: inv.id } }),
    db.renewalOrder.findFirst({
      where: {
        invoiceId: inv.id,
        contractId: { not: row.id },
        cancelledAt: null,
      },
    }),
    db.renewalSignatureException.findFirst({
      where: {
        invoiceId: inv.id,
        contractId: { not: row.id },
        status: { not: "REJECTED" },
      },
    }),
  ]);
  if (linked || order || exception || (posted && posted.contractId !== row.id))
    reject("Invoice already allocated");
}
export async function signingPlan(
  db: Db,
  row: Row,
  minutes: number,
  fee: number,
  override?: string,
) {
  if (row.contractMode !== "TUITION_AGREEMENT") return null;
  const e = await packageEvidence(db, row.packageId);
  if (!e.ordinary) return null;
  if (
    !Number.isSafeInteger(minutes) ||
    minutes <= 0 ||
    row.studentId !== e.pkg.studentId
  )
    reject("Invalid minutes or student");
  const renewal = row.flowType === "RENEWAL";
  const choice = renewal
    ? await getStudentContractInvoiceChoice(row.id, db)
    : null;
  const iid =
    override ??
    row.invoiceId ??
    choice?.invoiceId ??
    (!renewal && e.invoices.length === 1 ? e.invoices[0].id : null);
  if (
    !iid &&
    ((!renewal && e.invoices.length > 1) ||
      (renewal && choice?.mode !== "CREATE_NEW"))
  )
    reject("Invoice choice required");
  const inv = e.invoices.find((i) => i.id === iid);
  if (iid && !inv) reject("Invoice missing");
  if (inv) await checkInvoice(db, row, inv, fee);
  const posted = e.posts.find((x) => x.contractId === row.id);
  const marked = e.txns.filter((t) =>
    t.note
      ?.split("|")
      .map((x) => x.trim())
      .includes("student-contract-renewal-topup:" + row.id),
  );
  if (posted || marked.length) {
    if (
      !iid ||
      (posted && (posted.invoiceId !== iid || posted.minutes !== minutes)) ||
      (!posted && row.invoiceId !== iid)
    )
      reject("Prior activation differs");
    const rows = posted
      ? e.txns.filter((t) => posted.purchaseIds.includes(t.id))
      : marked;
    if (sum(rows) !== minutes || rows.some((t) => t.correctionSources.length))
      reject("Prior credit differs");
    return { basis: "ACTIVATED", ids: rows.map((t) => t.id), add: 0, iid };
  }
  if (
    e.posts.some((p) => p.contractId !== row.id && p.createdAt >= row.createdAt)
  )
    reject("Another sale posted since this draft. Reconcile before signing");
  if (!renewal) {
    if (!e.initialOnly || sum(e.txns) !== minutes)
      reject("First purchase must match the original purchase batches");
    return { basis: "INITIAL", ids: e.txns.map((t) => t.id), add: 0, iid };
  }
  if (e.initialInvoicePending || (inv && autoInitial(inv)))
    reject(
      "Initial purchase already credited. Use first purchase / 首购已入账，请使用首购补签",
    );
  if (choice?.postedTxnId) {
    if (e.manual.length !== 1) reject("Ambiguous manual purchases");
    const t = e.manual.find((t) => t.id === choice.postedTxnId);
    if (
      !inv ||
      !t ||
      t.deltaMinutes !== minutes ||
      (t.deltaAmount != null &&
        Math.round(t.deltaAmount * 100) !== Math.round(fee * 100)) ||
      !choice.confirmationNote ||
      choice.confirmationNote.length < 6
    )
      return reject("Verify the exact manual top-up, invoice and reason");
    return { basis: "MANUAL", ids: [t.id], add: 0, iid };
  }
  if (e.manual.length)
    reject("Review manual top-up first / 请先关联已入账的手工充值");
  if (
    inv &&
    e.txns.some(
      (t) =>
        initial(t) &&
        Math.abs(+t.createdAt - Date.parse(inv.createdAt)) < 600000,
    ) &&
    !e.prior.length
  )
    reject("Possible initial invoice");
  return { basis: "RENEWAL", ids: [] as string[], add: minutes, iid };
}
export async function recordPosting(
  db: Db,
  row: Pick<Row, "id" | "packageId" | "studentId">,
  invoiceId: string,
  plan: Awaited<ReturnType<typeof signingPlan>>,
  minutes: number,
) {
  if (!plan) return;
  const prior = await db.tuitionPosting.findUnique({
    where: { contractId: row.id },
  });
  if (prior) {
    if (prior.invoiceId !== invoiceId || prior.minutes !== minutes)
      reject("Posting changed");
    return;
  }
  const ids = plan.ids.length
    ? plan.ids
    : (
        await db.packageTxn.findMany({
          where: {
            packageId: row.packageId,
            kind: "PURCHASE",
            note: { contains: "student-contract-renewal-topup:" + row.id },
          },
          select: { id: true },
        })
      ).map((t) => t.id);
  if (
    !ids.length ||
    (await db.tuitionPosting.findFirst({
      where: { purchaseIds: { hasSome: ids } },
    }))
  )
    reject("Purchase already linked or missing");
  await db.tuitionPosting.create({
    data: {
      contractId: row.id,
      invoiceId,
      packageId: row.packageId,
      studentId: row.studentId,
      minutes,
      basis: plan.basis,
      purchaseIds: ids,
    },
  });
}
