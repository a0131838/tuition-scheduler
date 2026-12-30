import Link from "next/link";
import { isOwnerManager, type getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  canApproveMaterials,
  reservedTopics,
  topicOf,
} from "@/lib/sop-approval";
import {
  TRAINING_CATEGORIES,
  OPERATIONS_SOP_CATEGORY,
  teacherTrainingMaterialState,
} from "@/lib/teacher-training-materials";

export default async function SopPending({
  user,
}: {
  user: Awaited<ReturnType<typeof getCurrentUser>>;
}) {
  if (!user || !(await canApproveMaterials(user))) return null;
  const rows = await prisma.sharedDocument.findMany({
    where: {
      status: "ACTIVE",
      category: { name: { in: TRAINING_CATEGORIES } },
    },
    select: {
      id: true,
      category: { select: { name: true } },
      audits: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { action: true },
      },
    },
  });
  const pending = rows.filter(
    (r) =>
      teacherTrainingMaterialState(r.audits.map((a) => a.action)) ===
      "SUBMITTED",
  );
  if (!pending.length) return null;
  const reviews = await prisma.sopReview.findMany({
    where: { key: { in: pending.map((r) => "MATERIAL:" + r.id) } },
    select: { key: true, topicKey: true, status: true },
  });
  const topics = new Map(reviews.map((r) => [r.key.slice(9), r]));
  const locked = await reservedTopics(
    pending.map((r) => topicOf(r.id, topics.get(r.id)?.topicKey)),
  );
  const actionable = pending.filter(
    (r) =>
      topics.get(r.id)?.status !== "WITHDRAWN" &&
      (isOwnerManager(user) ||
        !locked.has(topicOf(r.id, topics.get(r.id)?.topicKey))),
  );
  if (!actionable.length) return null;
  return (
    <aside
      style={{
        marginBlock: 14,
        background: "#fff8e6",
        borderLeft: "4px solid #b45309",
        padding: 14,
      }}
    >
      <strong>SOP approvals / 待我审批 · {actionable.length}</strong>
      {TRAINING_CATEGORIES.map((c) => {
        const n = actionable.filter((r) => r.category.name === c).length;
        return n ? (
          <Link
            style={{ display: "inline-block", marginInlineStart: 16 }}
            key={c}
            href={
              "/training/materials?category=" +
              encodeURIComponent(c) +
              "&pending=1"
            }
          >
            {c === OPERATIONS_SOP_CATEGORY
              ? "Operational SOP / 运营"
              : "Teacher materials / 教学"}{" "}
            ({n}) →
          </Link>
        ) : null;
      })}
    </aside>
  );
}
