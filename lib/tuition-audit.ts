import { prisma } from "./prisma";
import { listAllParentBilling } from "./student-parent-billing";
import { correctionIndex, effectivePurchases } from "./tuition-report";
import { packageModeFromNote } from "./package-mode";
import { autoInitial } from "./tuition-posting";
export async function tuitionAudit() {
  const [packages, billing, proofs, links] = await Promise.all([
    prisma.coursePackage.findMany({
      where: { type: "HOURS", settlementMode: null },
      select: {
        id: true,
        totalMinutes: true,
        student: { select: { name: true } },
        course: { select: { name: true } },
        note: true,
        txns: {
          where: { kind: { in: ["PURCHASE", "ADJUST"] } },
          select: {
            id: true,
            kind: true,
            note: true,
            deltaAmount: true,
            deltaMinutes: true,
            sessionId: true,
          },
        },
        contracts: {
          where: {
            contractMode: "TUITION_AGREEMENT",
            voidedAt: null,
            OR: [{ signedAt: { not: null } }, { status: "RENEWAL_CONFIRMED" }],
          },
          select: {
            id: true,
            flowType: true,
            invoiceId: true,
            businessInfoJson: true,
            renewalOrder: {
              select: { creditMinutes: true, activatedAt: true },
            },
          },
        },
      },
    }),
    listAllParentBilling(),
    correctionIndex(prisma, new Date()),
    prisma.tuitionPosting.findMany(),
  ]);
  const byInvoice = new Map(billing.invoices.map((i) => [i.id, i]));
  const invoiced = new Set(billing.invoices.map((i) => i.packageId));
  const counts = new Map<string, number>();
  for (const p of packages)
    for (const c of p.contracts)
      if (c.invoiceId)
        counts.set(c.invoiceId, 1 + (counts.get(c.invoiceId) ?? 0));
  const result = [];
  for (const p of packages) {
    if (packageModeFromNote(p.note) !== "HOURS_MINUTES") continue;
    const flags = new Set<string>();
    const effective = effectivePurchases(p.txns, proofs.get(p.id));
    const buys = effective.rows.filter(
      (t) => t.kind === "PURCHASE" && t.deltaMinutes > 0,
    );
    const total = buys.reduce((n, t) => n + t.deltaMinutes, 0);
    const terms = p.contracts.map(
      (c) =>
        Number(
          (c.businessInfoJson as { totalMinutes?: number } | null)
            ?.totalMinutes ?? 0,
        ) -
        (c.renewalOrder?.activatedAt ? (c.renewalOrder.creditMinutes ?? 0) : 0),
    );
    if (effective.invalid || effective.rows.some((t) => t.kind === "ADJUST"))
      flags.add("调整依据待核 / Verify adjustment");
    if (
      total !== p.totalMinutes ||
      (p.contracts.length &&
        terms.every((t) => t > 0) &&
        terms.reduce((a, b) => a + b, 0) !== total)
    )
      flags.add("合同与购入量待核 / Compare totals");
    if (total && !invoiced.has(p.id) && !p.contracts.length)
      flags.add("缺购买凭据 / Missing documents");
    for (const c of p.contracts) {
      const inv = c.invoiceId ? byInvoice.get(c.invoiceId) : null;
      if (!inv || inv.packageId !== p.id)
        flags.add("签约发票待核 / Check invoice");
      if (c.invoiceId && (counts.get(c.invoiceId) ?? 0) > 1)
        flags.add("重复关联发票 / Reused invoice");
      const post = links.find((l) => l.contractId === c.id);
      const match = buys.filter(
        (t) =>
          post?.purchaseIds.includes(t.id) ||
          t.note?.includes("student-contract-renewal-topup:" + c.id),
      );
      const initial = buys.some((t) => t.note?.startsWith("Initial purchase"));
      if (
        c.flowType === "RENEWAL" &&
        inv &&
        autoInitial(inv) &&
        initial &&
        match.length
      )
        flags.add("首购疑似重复续费 / Possible double credit");
      if (
        !buys.length ||
        (c.flowType === "RENEWAL" &&
          !match.length &&
          !(inv && autoInitial(inv) && initial && effective.corrected))
      )
        flags.add("已签未匹配购入 / Check missing credit");
      if (
        post &&
        (post.invoiceId !== c.invoiceId ||
          post.packageId !== p.id ||
          post.purchaseIds.some((id) => !p.txns.some((t) => t.id === id)))
      )
        flags.add("入账关联待核 / Check allocation");
    }
    if (flags.size)
      result.push({
        id: p.id,
        name: p.student.name,
        course: p.course.name,
        flags: [...flags],
        total,
      });
  }
  return result.sort((a, b) => b.flags.length - a.flags.length);
}
