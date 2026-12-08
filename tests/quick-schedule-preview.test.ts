import test from "node:test";
import assert from "node:assert/strict";
import { reviewedWeeks, validSelection } from "../lib/quick-schedule-preview";

const rows = [1, 2, 3, 4].map(index => ({
  index, startAt: "2026-12-15T10:00:00Z", endAt: "2026-12-15T11:30:00Z", ok: index !== 4,
}));

test("skip limits confirmation to the available weeks, reject blocks partial batches", () => {
  assert.deepEqual(reviewedWeeks(rows, 4, "skip"), { available: [1, 2, 3], conflicts: 1, allowed: true });
  assert.equal(reviewedWeeks(rows, 4, "reject")?.allowed, false);
  assert.equal(reviewedWeeks(rows.slice(0, 1), 1, "reject")?.allowed, true);
  assert.equal(reviewedWeeks(rows.map(r => ({ ...r, ok: false })), 4, "skip")?.allowed, false);
});
test("missing or malformed rows cannot enable confirmation", () => {
  assert.equal(reviewedWeeks(rows, 3, "skip"), null);
  assert.equal(reviewedWeeks([], 0, "skip"), null);
  assert.equal(reviewedWeeks([rows[1]], 1, "skip"), null);
  assert.equal(reviewedWeeks([{ ...rows[0], endAt: "invalid" }], 1, "skip"), null);
});
test("reject cannot be turned into skip and selected weeks are ordered and unique", () => {
  assert.ok(validSelection([1, 3], 4, "skip"));
  assert.ok(validSelection([1, 2], 2, "reject"));
  assert.ok(!validSelection([1], 2, "reject"));
  for (const value of [null, [], [0], [1.5], [1, 1], [3, 2], [5], ["1"]]) {
    assert.equal(validSelection(value, 4, "skip"), false);
  }
});
