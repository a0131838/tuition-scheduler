import assert from "node:assert/strict";
import test from "node:test";
import { canDownloadAsReviewer, groupByTutor } from "../lib/tutor-contracts/tracking";

test("Reviewer can only retrieve completed PDFs", () => {
  const actor = { id: "515dc1c7-3960-4c26-953a-5a34743735fe", role: "FINANCE", isObserver: false };
  for (const status of ["VOID","DRAFT","SENT","TUTOR_SIGNED","RETURNED","COMPLETE"]) {
    assert.equal(canDownloadAsReviewer(actor, status), status === "COMPLETE");
    assert.equal(canDownloadAsReviewer({...actor,id:"other"},status), false);
    assert.equal(canDownloadAsReviewer({...actor,isObserver:true},status), false);
  }
});
test("New draft replaces withdrawn status without losing earlier records", () => {
  const grouped = groupByTutor([{teacherId:"A",status:"DRAFT"}, {teacherId:"B",status:"VOID"}, {teacherId:"A",status:"VOID"}]);
  assert.equal(grouped.size,2);
  assert.deepEqual(grouped.get("A")?.map(row=>row.status),["DRAFT","VOID"]);
  assert.equal(grouped.get("B")?.[0].status,"VOID");
});
