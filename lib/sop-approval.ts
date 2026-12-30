import type { Prisma } from "@prisma/client";
import { isOwnerManager, managerEmailsFromEnv } from "./auth";
import { prisma } from "./prisma";

type Actor = {
  id: string;
  email: string;
  role: import("./staff-roles").SystemUserRole;
  isObserver: boolean;
};
type Store = Pick<Prisma.TransactionClient, "appSetting" | "managerAcl">;
const initialApprover = "12b028ee-b8ac-4e33-baaa-50ca0927e7eb";
export const grantPrefix = "SOP_APPROVER:";
const lockPrefix = "SOP_OWNER_TOPIC:";
export const topicOf = (id: string, topic?: string | null) =>
  topic || "MATERIAL:" + id;

export function granted(user: Actor, override?: string | null) {
  return (
    user.role === "ADMIN" &&
    !user.isObserver &&
    (override == null ? user.id === initialApprover : override === "GRANT")
  );
}
export async function eligibleManager(db: Store, user: Actor) {
  if (user.role !== "ADMIN" || user.isObserver) return false;
  const acl = await db.managerAcl.findMany({
    where: { isActive: true },
    select: { email: true },
  });
  const emails = new Set([
    ...managerEmailsFromEnv(),
    ...acl.map((a) => a.email.trim().toLowerCase()),
  ]);
  return !emails.size || emails.has(user.email.toLowerCase());
}
export async function canApproveMaterials(user: Actor, db: Store = prisma) {
  if (user.isObserver || user.role !== "ADMIN") return false;
  if (isOwnerManager(user)) return true;
  const setting = await db.appSetting.findUnique({
    where: { key: grantPrefix + user.id },
  });
  return granted(user, setting?.value) && (await eligibleManager(db, user));
}
export async function reservedTopics(topics: string[], db: Store = prisma) {
  if (!topics.length) return new Set<string>();
  const rows = await db.appSetting.findMany({
    where: { key: { in: topics.map((t) => lockPrefix + t) }, value: "OWNER" },
    select: { key: true },
  });
  return new Set(rows.map((r) => r.key.slice(lockPrefix.length)));
}
export async function requireMaterialApproval(
  db: Store,
  user: Actor,
  topic: string,
) {
  if (
    !(await canApproveMaterials(user, db)) ||
    (!isOwnerManager(user) && (await reservedTopics([topic], db)).has(topic))
  )
    throw Error(
      "Approval unavailable. Check the assigned approver. / 无审批权限，请核对指定审批人",
    );
  return true;
}
export async function setApprovalPolicy(
  actorId: string,
  input: { kind: "access" | "topic"; id: string; mode: string },
) {
  return prisma.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      if (!actor || actor.isObserver || !isOwnerManager(actor))
        throw Error("System owner only / 仅系统负责人可操作");
      let key: string;
      if (input.kind === "access") {
        const target = await tx.user.findUnique({ where: { id: input.id } });
        if (
          !target ||
          isOwnerManager(target) ||
          !["GRANT", "REVOKE"].includes(input.mode) ||
          (input.mode === "GRANT" && !(await eligibleManager(tx, target)))
        )
          throw Error("Select an admin manager / 请选择管理员主管账号");
        key = grantPrefix + target.id;
      } else {
        if (!["OWNER", "TEAM"].includes(input.mode))
          throw Error("Invalid mode");
        const review = await tx.sopReview.findUnique({
          where: { key: "MATERIAL:" + input.id },
        });
        if (!review)
          throw Error("Material review missing / 未找到资料复核记录");
        key = lockPrefix + topicOf(input.id, review.topicKey);
      }
      const before = await tx.appSetting.findUnique({ where: { key } });
      await tx.appSetting.upsert({
        where: { key },
        create: { key, value: input.mode },
        update: { value: input.mode },
      });
      await tx.auditLog.create({
        data: {
          actorEmail: actor.email,
          actorName: actor.name,
          actorRole: actor.role,
          module: "training",
          action: "SOP_APPROVAL_" + input.mode,
          entityType: "AppSetting",
          entityId: key,
          meta: { previous: before?.value ?? "DEFAULT", next: input.mode },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
}
