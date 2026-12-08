import type { Prisma } from "@prisma/client";
import {
  verifiedCorrectionMovements,
  type CorrectionProof,
  type CorrectionTxn,
} from "./package-correction-policy";
type Movement = CorrectionTxn & { deltaAmount: number | null };
export async function correctionIndex(
  db: Prisma.TransactionClient,
  cutoff: Date,
) {
  const corrections = await db.packageEntitlementCorrection.findMany({
    where: { createdAt: { lte: cutoff } },
    select: {
      id: true,
      packageId: true,
      requestHash: true,
      sourceTxnId: true,
      adjustmentTxnId: true,
      sourceUnits: true,
      unit: true,
      deltaUnits: true,
      beforeTotal: true,
      afterTotal: true,
      beforeBalance: true,
      afterBalance: true,
    },
  });
  const audits = corrections.length
    ? await db.auditLog.findMany({
        where: {
          entityType: "PackageEntitlementCorrection",
          action: "APPLY_ENTITLEMENT_CORRECTION",
          module: "PACKAGE_LEDGER",
          entityId: { in: corrections.map((c) => c.id) },
        },
        select: { entityId: true, meta: true },
      })
    : [];
  const map = new Map<string, CorrectionProof[]>();
  for (const c of corrections) {
    const list = map.get(c.packageId) ?? [];
    list.push({
      ...c,
      audited: audits.some(
        (a) =>
          a.entityId === c.id &&
          (a.meta as { requestHash?: string } | null)?.requestHash ===
            c.requestHash,
      ),
    });
    map.set(c.packageId, list);
  }
  return map;
}
// Project a correction onto its original batch only for reports. Never rewrite history.
export function effectivePurchases<T extends Movement>(
  rows: T[],
  proofs: CorrectionProof[] = [],
  unit = "MINUTES",
) {
  if (!proofs.length) return { rows, corrected: 0, invalid: false };
  const v = verifiedCorrectionMovements(unit, rows, proofs);
  if (v.invalid) return { rows, corrected: 0, invalid: true };
  const result: T[] = [];
  for (const t of rows) {
    if (v.valid.has(t.id)) continue;
    const change = proofs
      .filter((c) => c.sourceTxnId === t.id)
      .reduce((n, c) => n + c.deltaUnits, 0);
    if (!change) result.push(t);
    else if (t.deltaMinutes + change > 0)
      result.push({
        ...t,
        deltaMinutes: t.deltaMinutes + change,
        deltaAmount: null,
      });
  }
  return { rows: result, corrected: -v.cancelled, invalid: false };
}
