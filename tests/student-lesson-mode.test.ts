import assert from "node:assert/strict";
import test from "node:test";
import { filterByMode, lessonModeSummary, parseMode } from "../lib/student-lesson-mode";

const now = new Date("2026-12-15T00:00:00Z");
function lesson(day: number, isOnline: boolean) {
  return { startAt: new Date(+now + day * 86400000), class: { campus: { isOnline, name: isOnline ? "Remote" : "School" } } };
}

test("future campuses supersede attendance and mixed shows the first lesson of each kind", () => {
  const next = [lesson(1, false), lesson(2, false)];
  const past = lesson(-135, true);
  const result = lessonModeSummary(next, past, now);
  assert.equal(result.mode, "offline");
  assert.equal(result.historical, false);
  const both = lessonModeSummary([...next, lesson(5, true)], past, now);
  assert.equal(both.mode, "mixed");
  assert.deepEqual(both.evidence.map(e => e.campus), ["School", "Remote"]);
  assert.equal(lessonModeSummary([lesson(2, true)], undefined, now).mode, "online");
});

test("no evidence stays pending and stale history is marked after 90 days", () => {
  assert.equal(lessonModeSummary([], undefined, now).mode, "pending");
  const result = lessonModeSummary([], lesson(-90, true), now);
  assert.equal(result.mode, "online");
  assert.equal(result.historical, false);
  assert.equal(lessonModeSummary([], lesson(-91, false), now).historical, true);
});

test("counts are calculated before selecting a mode and mixed is unique in the total", () => {
  const rows = (["online", "mixed", "pending", "offline"] as const).map(mode => ({ id: mode, mode }));
  assert.deepEqual(filterByMode(rows, "online"), {
    counts: { "": 4, mixed: 1, online: 2, offline: 2, pending: 1 }, ids: ["online", "mixed"],
  });
  assert.deepEqual(filterByMode(rows, "offline").ids, ["mixed", "offline"]);
  assert.deepEqual(filterByMode(rows, "mixed").ids, ["mixed"]);
  assert.deepEqual(filterByMode(rows, "pending").ids, ["pending"]);
  assert.equal(filterByMode(rows, parseMode("other")).ids.length, 4);
  assert.deepEqual(filterByMode([], "online").ids, []);
});
