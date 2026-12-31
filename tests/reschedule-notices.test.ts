import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../lib/prisma";
import { attachRescheduleEvidence, getRescheduleInbox, noticeTiming, RESCHEDULE_NOTICE_PREFIX, updateSessionTimeWithNotice } from "../lib/reschedule-notices";
import {deleteEmptySessionInTransaction,deleteEmptySession} from "../lib/session-deletion";
import {reconcileNotices} from "../lib/reschedule-reconciliation";
import { listParentCommunicationTasks, updateParentCommunicationTask } from "../lib/parent-communication-center";

test("reminder thresholds, near-class telephone follow-up and an already-started class are distinct", () => {
  const createdAt = new Date("2026-11-09T04:00:00Z");
  const row = {
    taskKey: RESCHEDULE_NOTICE_PREFIX + "test",
    templateVariables: { beforeStart: "2026-11-09T09:00:00Z", beforeEnd: "2026-11-09T10:00:00Z", afterStart: "2026-11-09T09:30:00Z", afterEnd: "2026-11-09T10:30:00Z" },
    createdAt, manualSentAt: null, ownerUserId: "eva", status: "READY_TO_SEND", claimedAt: null,
  };
  const at = (time: string) => new Date(`2026-11-09T${time}Z`);
  assert.equal(noticeTiming(row, at("04:04:59"))?.overdue, false);
  assert.equal(noticeTiming(row, at("04:05:00"))?.overdue, true);
  assert.equal(noticeTiming(row, at("04:09:59"))?.handoffDue, false);
  assert.equal(noticeTiming(row, at("04:10:00"))?.handoffDue, true);
  assert.equal(noticeTiming({ ...row, claimedAt: at("04:10:00") }, at("04:10:01"))?.handoffDue, false);
  const sent = { ...row, status: "WAITING_PARENT", manualSentAt: at("04:02:00") };
  assert.equal(noticeTiming(sent, at("04:16:59"))?.callDue, false);
  assert.equal(noticeTiming(sent, at("04:17:00"))?.callDue, true);
  assert.equal(noticeTiming(row, at("09:12:00"))?.callDue, true);
  assert.equal(noticeTiming(row, at("09:30:00"))?.past, true);
  assert.equal(noticeTiming(row, at("09:30:00"))?.callDue, false);
  assert.equal(noticeTiming({ ...row, status: "SUPERSEDED" }, at("09:30:00"))?.overdue, false);
});

const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const isolated = database?.hostname === "127.0.0.1" && database.port === "55439" && database.pathname === "/sgt_reschedule_notice_test";

test("isolated schedule transaction creates one task per household, restricts handoff and invalidates old confirmation", { skip: !isolated }, async () => {
  try {
    const staff = (name: string) => prisma.user.create({ data: { name, email: `${name.toLowerCase()}@notice.test`, role: name === "Emily" ? "CS" : "ADMIN", passwordHash: "disabled", passwordSalt: "disabled" } });
    const [eva, emily, jasmine, teacher, course, campus, first, sibling, cancelled, parent] = await Promise.all([
      staff("Eva"), staff("Emily"), staff("Jasmine"),
      prisma.teacher.create({ data: { name: "Notice Test Teacher" } }),
      prisma.course.create({ data: { name: "Notice Test Course" } }),
      prisma.campus.create({ data: { name: "Notice Test Campus", requiresRoom: false } }),
      prisma.student.create({ data: { name: "Notice Test First" } }),
      prisma.student.create({ data: { name: "Notice Test Sibling" } }),
      prisma.student.create({ data: { name: "Notice Test Cancelled" } }),
      prisma.parentAccount.create({ data: { name: "Notice Test Parent" } }),
    ] as const);
    const cls = await prisma.class.create({ data: {
      capacity: 3, teacherId: teacher.id, courseId: course.id, campusId: campus.id,
      enrollments: { create: [first, sibling, cancelled].map(student => ({ studentId: student.id })) },
    } });
    await prisma.parentStudentLink.createMany({ data: [first, sibling].map(student => ({ studentId: student.id, parentId: parent.id, isPrimary: true, wechatGroupName: "TEST GROUP" })) });
    const future = Date.now() + 48 * 60 * 60_000;
    const interval = (offset: number) => ({ startAt: new Date(future + offset * 60_000), endAt: new Date(future + (offset + 90) * 60_000) });
    const session = await prisma.session.create({ data: { classId: cls.id, ...interval(0) } });
    await prisma.attendance.create({ data: { studentId: cancelled.id, sessionId: session.id, status: "EXCUSED" } });
    const change = (before: ReturnType<typeof interval>, after: ReturnType<typeof interval>) => prisma.$transaction(tx => updateSessionTimeWithNotice(tx, { sessionId: session.id, before, after, actor: eva }));
    const planning = await change(interval(0), interval(15));
    const planningId = planning.noticeIds[0];
    const waive = (actor: typeof eva, confirmed = true) => updateParentCommunicationTask({
      id: planningId, actor, action: "waive_planning", data: { oldTimeNotCommunicated: confirmed },
    });
    await assert.rejects(waive(emily), /请先接手/);
    await assert.rejects(waive(jasmine), /Eva 或 Emily/);
    await assert.rejects(waive(eva, false), /请先确认/);
    const closed = await Promise.all([waive(eva), waive(eva)]);
    for (const row of closed) {
      assert.equal(row.status, "WAIVED");
      assert.equal(row.manualSentAt, null);
      assert.equal(row.evidenceUrl, null);
      assert.ok(row.completedAt);
    }
    assert.equal(await prisma.auditLog.count({ where: { entityId: planningId, action: "WAIVE_PLANNING_RESCHEDULE" } }), 1);
    assert.equal((await getRescheduleInbox(eva.id)).mine, 0);
    const result = await change(interval(15), interval(60));
    await assert.rejects(waive(eva), /不是当前改课版本/);
    assert.equal(result.noticeIds.length, 1);
    const id = result.noticeIds[0];
    const task = await prisma.parentCommunicationTask.findUniqueOrThrow({ where: { id } });
    assert.equal(task.ownerUserId, eva.id);
    assert.match(task.messageText, /Notice Test Sibling/);
    assert.doesNotMatch(task.messageText, /Notice Test Cancelled/);
    assert.deepEqual((await change(interval(60), interval(60))).noticeIds, []);
    const act = (who: typeof eva, action: string, data = {}, taskId = id) => updateParentCommunicationTask({ id: taskId, actor: who, action, data });
    await assert.rejects(act(jasmine, "claim"), /Eva 或 Emily/);
    await assert.rejects(act(emily, "claim"), /仍由另一位教务/);
    await assert.rejects(act(eva, "transfer", { ownerUserId: jasmine.id }), /另一位负责改课通知/);
    const late = new Date(Date.now() - 11 * 60_000);
    await prisma.parentCommunicationTask.update({ where: { id }, data: { createdAt: late, dueAt: new Date(+late + 5 * 60_000) } });
    assert.equal((await getRescheduleInbox(eva.id)).overdue, 1);
    assert.equal((await getRescheduleInbox(emily.id)).takeover, 1);
    assert.equal((await getRescheduleInbox(jasmine.id)).takeover, 0);
    await act(emily, "claim");
    await assert.rejects(act(eva, "claim"), /仍由另一位教务/);
    await assert.rejects(act(emily, "manual_sent"), /截图/);
    await assert.rejects(attachRescheduleEvidence(task, eva.id, "test/wrong.jpg"), /当前负责人/);
    await attachRescheduleEvidence(task, emily.id, "test/evidence.jpg");
    await assert.rejects(act(emily, "waive_planning", { oldTimeNotCommunicated: true }), /已有发送记录/);
    const sent = await act(emily, "manual_sent");
    await assert.rejects(act(emily, "waive_planning", { oldTimeNotCommunicated: true }), /已有发送记录/);
    assert.equal(sent.status, "WAITING_PARENT");
    assert.equal(sent.completedAt, null);
    assert.equal((await getRescheduleInbox(emily.id)).waiting, 1);
    await assert.rejects(act(emily, "parent_confirmed"), /渠道/);
    assert.equal((await act(emily, "parent_confirmed", { channel: "PHONE", note: "Test parent confirmed the new time" })).status, "COMPLETED");
    const latest = await change(interval(60), interval(120));
    assert.equal(latest.noticeIds.length, 1);
    await assert.rejects(act(eva, "waive_planning", { oldTimeNotCommunicated: true }, latest.noticeIds[0]), /已有发送记录/);
    assert.equal((await prisma.parentCommunicationTask.findUniqueOrThrow({ where: { id } })).status, "SUPERSEDED");
    await assert.rejects(act(emily, "copy"), /不是当前改课版本/);
    await assert.rejects(change(interval(60), interval(180)), /请刷新/);
    assert.equal(await prisma.parentCommunicationTask.count({ where: { sessionId: session.id } }), 3);
    await assert.rejects(prisma.$transaction(async tx => {
      await updateSessionTimeWithNotice(tx, { sessionId: session.id, before: interval(120), after: interval(180), actor: eva });
      throw new Error("simulate original write rollback");
    }), /simulate/);
    assert.equal((await prisma.session.findUniqueOrThrow({ where: { id: session.id } })).startAt.toISOString(), interval(120).startAt.toISOString());
    assert.equal(await prisma.parentCommunicationTask.count({ where: { sessionId: session.id } }), 3);
    assert.equal((await prisma.attendance.findUniqueOrThrow({ where: { sessionId_studentId: { sessionId: session.id, studentId: cancelled.id } } })).deductedMinutes, 0);

    const createNotice=async(offset:number)=>{
      const lesson=await prisma.session.create({data:{classId:cls.id,studentId:first.id,...interval(offset)}});
      const changeTo=(from:number,to:number)=>prisma.$transaction(tx=>updateSessionTimeWithNotice(tx,{sessionId:lesson.id,before:interval(from),after:interval(to),actor:eva}));
      const changed=await changeTo(offset,offset+1);
      return {sessionId:lesson.id,actor:eva,noticeId:changed.noticeIds[0],changeTo};
    };
    const get=(id:string)=>prisma.parentCommunicationTask.findUniqueOrThrow({where:{id}});
    const list=(status:string)=>listParentCommunicationTasks({status,kind:"COURSE_CHANGE",actorId:eva.id});
    const internal=await createNotice(200);
    await assert.rejects(prisma.$transaction(async tx=>{
      await deleteEmptySessionInTransaction(tx,internal);throw Error("rollback delete");
    }),/rollback delete/);
    assert.equal((await get(internal.noticeId)).status,"READY_TO_SEND");
    await deleteEmptySession(internal);
    assert.equal((await get(internal.noticeId)).status,"INVALIDATED");
    assert.equal((await list("OPEN")).tasks.some(r=>r.id===internal.noticeId),false);
    assert.equal((await list("AUTO_CLOSED")).tasks.find(r=>r.id===internal.noticeId)?.rescheduleNotice?.canWaivePlanning,false);
    await assert.rejects(act(eva,"waive_planning",{oldTimeNotCommunicated:true},internal.noticeId),/已自动失效/);
    const delivered=await createNotice(300);
    await attachRescheduleEvidence(await get(delivered.noticeId),eva.id,"test/receipt.jpg");
    await act(eva,"manual_sent",{},delivered.noticeId);
    await deleteEmptySession(delivered);
    const check=(await list("EXCEPTIONS")).tasks.find(r=>r.id===delivered.noticeId);
    assert.equal(check?.status,"NOTICE_REVIEW");
    assert.equal(await prisma.parentCommunicationTask.count({where:{sessionId:delivered.sessionId,status:"INVALIDATED"}}),1);
    assert.equal(check?.rescheduleNotice?.canWaivePlanning,false);
    assert.equal(check?.evidenceUrl,"test/receipt.jpg");
    await assert.rejects(act(eva,"copy",{},delivered.noticeId),/不是当前/);
    await assert.rejects(act(emily,"resolve_exception",{note:"not my task"},delivered.noticeId),/请先接手/);
    await act(eva,"resolve_exception",{note:"Verified cancellation by phone"},delivered.noticeId);
    assert.equal((await get(delivered.noticeId)).status,"COMPLETED");
    const reset=await createNotice(400);
    assert.deepEqual((await reset.changeTo(401,400)).noticeIds,[]);
    assert.equal((await get(reset.noticeId)).status,"SUPERSEDED");
    const copied=await createNotice(500);
    await act(eva,"copy",{},copied.noticeId);
    assert.equal((await copied.changeTo(501,500)).noticeIds.length,1);
    const confirmedLesson=await createNotice(540);
    await attachRescheduleEvidence(await get(confirmedLesson.noticeId),eva.id,"test/confirmed.jpg");
    await act(eva,"manual_sent",{},confirmedLesson.noticeId);
    await act(eva,"parent_confirmed",{channel:"PHONE",note:"confirmed"},confirmedLesson.noticeId);
    await deleteEmptySession(confirmedLesson);
    assert.equal((await get(confirmedLesson.noticeId)).status,"COMPLETED");
    assert.equal(await prisma.parentCommunicationTask.count({where:{sessionId:confirmedLesson.sessionId,status:"NOTICE_REVIEW"}}),1);
    const past=await createNotice(-8000);
    assert.equal((await list("TO_SEND")).tasks.some(r=>r.id===past.noticeId),false);
    assert.equal((await list("EXCEPTIONS")).tasks.find(r=>r.id===past.noticeId)?.rescheduleNotice?.past,true);
    await assert.rejects(act(eva,"copy",{},past.noticeId),/开课时间/);
    const orphan=await createNotice(600);
    await prisma.session.delete({where:{id:orphan.sessionId}});
    await prisma.auditLog.create({data:{actorEmail:eva.email,module:"SCHEDULING",action:"SESSION_DELETED",entityType:"Session",entityId:orphan.sessionId}});
    assert.equal((await reconcileNotices()).invalidated,2);
    assert.equal((await get(orphan.noticeId)).status,"READY_TO_SEND");
    assert.equal((await reconcileNotices(true)).invalidated,2);
    assert.equal((await reconcileNotices(true)).invalidated,0);
    assert.equal(await prisma.auditLog.count({where:{entityId:orphan.noticeId,action:"INVALIDATE_RESCHEDULE_NOTICE"}}),1);
  } finally {
    await prisma.$disconnect();
  }
});
