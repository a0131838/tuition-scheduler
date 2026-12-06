import { requireAdmin } from "@/lib/auth";
import {
  adjustLesson,
  adjustmentOptions,
  AdjustmentError,
  canAdjust,
} from "@/lib/lesson-adjustment";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await requireAdmin();
  if (!canAdjust(actor))
    return Response.json({ error: "无权限" }, { status: 403 });
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  const body = await req.json().catch(() => null);
  const { id } = await params;
  if (
    !body ||
    typeof body.studentId !== "string" ||
    !body.studentId ||
    !["options", "preview", "save"].includes(body.mode) ||
    (body.mode === "save" && !body.confirmation)
  )
    return Response.json({ error: "请求无效" }, { status: 400 });
  try {
    const result =
      body.mode === "options"
        ? await adjustmentOptions(id, body.studentId)
        : await adjustLesson(
            id,
            {
              ...body,
              confirmation:
                body.mode === "save" ? body.confirmation : undefined,
            },
            actor,
          );
    return Response.json(result);
  } catch (e) {
    if (e instanceof AdjustmentError)
      return Response.json({ error: e.message }, { status: 409 });
    console.error(
      "Lesson adjustment failed",
      id,
      (e as { code?: string }).code,
    );
    return Response.json(
      { error: "操作冲突或服务异常，请刷新课表核对后再试" },
      { status: 409 },
    );
  }
}
