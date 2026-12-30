import assert from "node:assert/strict";
import test from "node:test";
import {
  canApproveMaterials,
  requireMaterialApproval,
  granted,
  topicOf,
} from "../lib/sop-approval";
import { teacherTrainingMaterialTransitionAllowed as allowed } from "../lib/teacher-training-materials";

const manager = {
  id: "12b028ee-b8ac-4e33-baaa-50ca0927e7eb",
  role: "ADMIN" as const,
  email: "review@example.test",
  isObserver: false,
};
function store(grant: string | null, locked = false, active = true) {
  return {
    managerAcl: {
      findMany: async () => [
        { email: active ? manager.email : "other@example.test" },
      ],
    },
    appSetting: {
      findUnique: async () => (grant ? { value: grant } : null),
      findMany: async () =>
        locked ? [{ key: "SOP_OWNER_TOPIC:ops:one" }] : [],
    },
  } as unknown as Parameters<typeof requireMaterialApproval>[0];
}
test("Only the designated manager has initial delegated approval", async () => {
  assert.equal(await canApproveMaterials(manager, store(null)), true);
  assert.equal(
    await canApproveMaterials({ ...manager, id: "another" }, store(null)),
    false,
  );
  assert.equal(
    await canApproveMaterials({ ...manager, id: "another" }, store("GRANT")),
    true,
  );
  assert.equal(await canApproveMaterials(manager, store("REVOKE")), false);
  assert.equal(
    await canApproveMaterials(manager, store("GRANT", false, false)),
    false,
  );
  assert.equal(granted({ ...manager, isObserver: true }, "GRANT"), false);
  for (const role of ["TEACHER", "FINANCE", "SALES", "STUDENT", "CS"] as const)
    assert.equal(granted({ ...manager, role }, "GRANT"), false);
});
test("Owner reservation applies across versions of the same topic", async () => {
  assert.equal(topicOf("a", "ops:one"), topicOf("b", "ops:one"));
  assert.notEqual(topicOf("a"), topicOf("b"));
  await assert.rejects(
    requireMaterialApproval(store(null, true), manager, "ops:one"),
    /Approval unavailable/,
  );
  await assert.rejects(
    requireMaterialApproval(store("REVOKE"), manager, "ops:one"),
    /Approval unavailable/,
  );
  assert(await requireMaterialApproval(store(null), manager, "ops:one"));
});
test("Approval needs a submission and archival needs publication", () => {
  for (const decision of ["PUBLISH", "REVISION", "ARCHIVE"] as const)
    for (const state of [
      "DRAFT",
      "SUBMITTED",
      "NEEDS_REVISION",
      "PUBLISHED",
      "ARCHIVED",
    ] as const) {
      assert.equal(allowed({ state, decision, approver: false }), false);
      assert.equal(
        allowed({ state, decision, approver: true }),
        state === (decision === "ARCHIVE" ? "PUBLISHED" : "SUBMITTED"),
      );
    }
});
