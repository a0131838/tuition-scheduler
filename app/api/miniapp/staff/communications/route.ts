import { bad, ok } from "@/app/api/miniapp/_lib";
import { requireMiniappStaff } from "@/app/api/miniapp/staff/_lib";
import {
  listParentCommunicationTasks,
  syncParentCommunicationCenter,
} from "@/lib/parent-communication-center";
import { canManageMiniappSchedulingCoordination } from "@/lib/miniapp-staff-session";

export async function GET(req: Request) {
  const auth = await requireMiniappStaff(req);
  if (!auth.ok) return auth.response;
  if (!canManageMiniappSchedulingCoordination(auth.user))
    return bad("Communication center permission required", 403);
  const url = new URL(req.url);
  const result = await listParentCommunicationTasks({
    status: String(url.searchParams.get("status") ?? "OPEN"),
    kind: String(url.searchParams.get("kind") ?? "ALL"),
    limit: 300,
    taskId: url.searchParams.get("taskId") || undefined,
    actorId: auth.user.id,
    noticeQueue: url.searchParams.get("noticeQueue") === "1",
  });
  // Released clients display unknown status values verbatim. Never advertise a send action for retired versions.
  const tasks =
    url.searchParams.get("taskId") &&
    url.searchParams.get("kind") === "COURSE_CHANGE"
      ? result.tasks.filter(
          (row) =>
            !row.rescheduleNotice ||
            !["WAIVED", "INVALIDATED", "SUPERSEDED", "COMPLETED"].includes(
              row.status,
            ),
        )
      : result.tasks;
  return ok({
    ...result,
    tasks: tasks.map((row) => {
      if (row.status === "INVALIDATED") return { ...row, status: "已自动失效" };
      if (row.status === "NOTICE_REVIEW")
        return {
          ...row,
          status: "待核查",
          title:
            row.title +
            (row.rescheduleNotice?.past ? "" : "（请在网页端记录核查结果）"),
        };
      if (
        row.rescheduleNotice?.past &&
        ["CLAIMED", "READY_TO_SEND"].includes(row.status)
      )
        return { ...row, status: "已到课时，待核查" };
      return row;
    }),
  });
}

export async function POST(req: Request) {
  const auth = await requireMiniappStaff(req);
  if (!auth.ok) return auth.response;
  if (!canManageMiniappSchedulingCoordination(auth.user))
    return bad("Communication center permission required", 403);
  const result = await syncParentCommunicationCenter({
    id: auth.user.id,
    email: auth.user.email,
    name: auth.user.name,
    role: auth.user.role,
  });
  return ok(result);
}
