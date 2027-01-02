import test from "node:test";
import assert from "node:assert/strict";
import { scheduleTotals, resolveSessionStudentsForMonthlySchedule } from "../app/admin/reports/monthly-schedule/_lib";

const lesson = (minutes: number) => ({
  startAt: new Date("2027-01-01T09:00:00+08:00"),
  endAt: new Date(Date.parse("2027-01-01T09:00:00+08:00") + minutes * 60_000),
});

test("empty schedule and mixed durations including overlapping sessions", () => {
  assert.deepEqual(scheduleTotals([]), { count: 0, hours: 0 });
  assert.deepEqual(scheduleTotals([lesson(45), lesson(90), lesson(60)]), { count: 3, hours: 3.25 });
});

test("sum before rounding and count lessons beyond six calendar previews", () => {
  assert.deepEqual(scheduleTotals(Array.from({ length: 9 }, () => lesson(20))), { count: 9, hours: 3 });
  assert.equal(scheduleTotals([lesson(50)]).hours, 0.83);
  assert.equal(scheduleTotals([lesson(-10), lesson(60)]).hours, 1);
});

test("count a group once and omit hidden one-to-one and fully excused groups", () => {
  const enrollments = ["a", "b", "c"].map((studentId) => ({ studentId, student: { name: studentId } }));
  const excused = enrollments.map(({ studentId }) => ({ studentId, status: "EXCUSED" }));
  const group = { ...lesson(90), class: { capacity: 3, enrollments } };
  const sessions = [
    { ...group, attendances: excused.slice(0, 1) },
    { ...group, attendances: excused },
    { ...lesson(45), class: { capacity: 1 }, studentId: "a", attendances: excused },
  ];
  const visible = sessions.filter((s) => !resolveSessionStudentsForMonthlySchedule(s).hidden);
  assert.deepEqual(scheduleTotals(visible), { count: 1, hours: 1.5 });
});
