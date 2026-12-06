"use client";
import { useRef, useState } from "react";
import type { adjustmentOptions } from "@/lib/lesson-adjustment";
type Options = Awaited<ReturnType<typeof adjustmentOptions>>;
type Choice = Pick<
  Options["before"],
  "subjectId" | "teacherId" | "campusId" | "roomId"
>;
type Preview = {
  confirmation: string;
  before: Options["before"];
  after: Options["before"];
};
export default function AdjustLesson({
  id,
  studentId,
}: {
  id: string;
  studentId: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<Options>();
  const [choice, setChoice] = useState<Choice>({
    subjectId: "",
    teacherId: "",
    campusId: "",
    roomId: "",
  });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [saved, setSaved] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  async function request(mode: "options" | "preview" | "save") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        "/api/admin/sessions/" + encodeURIComponent(id) + "/adjust",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            studentId,
            ...choice,
            version: options?.version,
            reason: reason.trim(),
            confirmation: preview?.confirmation,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "请刷新重试");
        return;
      }
      if (mode === "options") {
        setOptions(data);
        const { subjectId, teacherId, campusId, roomId } = data.before;
        setChoice({ subjectId, teacherId, campusId, roomId });
      } else if (mode === "preview") setPreview(data);
      else if (data.saved) setSaved(true);
    } catch {
      if (mode === "save") setUncertain(true);
      else setError("连接中断，请重新打开窗口");
    } finally {
      setBusy(false);
    }
  }
  const campus = options?.campuses.find((c) => c.id === choice.campusId);
  const teachers = (subject: string) =>
    options?.teachers.filter(
      (t) =>
        t.subjectCourseId === subject ||
        t.subjects.some((s) => s.id === subject),
    ) ?? [];
  function select(
    title: string,
    value: string,
    items: { id: string; name: string }[],
    change: (id: string) => void,
    empty = "请选择",
  ) {
    return (
      <label style={{ display: "grid", gap: 4 }}>
        {title}
        <select
          style={{ padding: 8, width: "100%" }}
          value={value}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">{empty}</option>
          {items.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOptions(undefined);
          setPreview(undefined);
          setReason("");
          dialog.current?.showModal();
          void request("options");
        }}
      >
        Edit lesson / 调整课次
      </button>{" "}
      <dialog
        ref={dialog}
        aria-label="调整本次课次"
        onCancel={(e) => {
          if (busy || saved || uncertain) e.preventDefault();
        }}
        style={{
          width: "min(460px,90vw)",
          border: "1px solid #cbd5e1",
          borderRadius: 12,
          padding: 22,
          color: "#193342",
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        <strong style={{ fontSize: 18 }}>仅调整本节课 / Edit one lesson</strong>
        <p>{options?.label}</p>
        {saved || uncertain ? (
          <>
            <p>
              {saved
                ? "已保存，请通知相关老师和家长，并重新下载课表。"
                : "连接中断，保存结果待核对。请刷新后查看调整记录，避免重复提交。"}
            </p>
            <button type="button" onClick={() => location.reload()}>
              刷新课表 / Refresh
            </button>
          </>
        ) : (
          <>
            {options && (
              <fieldset
                disabled={busy}
                style={{
                  display: "grid",
                  gap: 12,
                  border: 0,
                  padding: 0,
                  margin: 0,
                }}
              >
                {preview ? (
                  <>
                    <table style={{ width: "100%", textAlign: "left" }}>
                      <thead>
                        <tr>
                          <th>项目</th>
                          <th>原安排</th>
                          <th>新安排</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(
                          ["subject", "teacher", "campus", "room"] as const
                        ).map((k, i) => (
                          <tr key={k}>
                            <td>{["科目", "老师", "校区", "教室"][i]}</td>
                            <td>{preview.before[k] || "—"}</td>
                            <td
                              style={{
                                fontWeight:
                                  preview.before[k] === preview.after[k]
                                    ? 400
                                    : 700,
                              }}
                            >
                              {preview.after[k] || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div>原因 · {reason}</div>
                    <div>已通过排课和课时包检查。保存后请通知老师和家长。</div>
                    <button
                      type="button"
                      onClick={() => {
                        setPreview(undefined);
                        setError("");
                      }}
                    >
                      返回修改
                    </button>
                    <button type="button" onClick={() => request("save")}>
                      确认调整 / Save
                    </button>
                  </>
                ) : (
                  <>
                    {select(
                      "科目 / Subject",
                      choice.subjectId,
                      options.subjects,
                      (subjectId) =>
                        setChoice({
                          ...choice,
                          subjectId,
                          teacherId: teachers(subjectId).some(
                            (t) => t.id === choice.teacherId,
                          )
                            ? choice.teacherId
                            : "",
                        }),
                    )}
                    {select(
                      "老师 / Teacher",
                      choice.teacherId,
                      teachers(choice.subjectId),
                      (teacherId) => setChoice({ ...choice, teacherId }),
                    )}
                    {select(
                      "校区 / Campus",
                      choice.campusId,
                      options.campuses,
                      (campusId) =>
                        setChoice({ ...choice, campusId, roomId: "" }),
                    )}
                    {select(
                      "教室 / Room",
                      choice.roomId,
                      campus?.rooms ?? [],
                      (roomId) => setChoice({ ...choice, roomId }),
                      campus?.requiresRoom ? "请选择" : "无教室",
                    )}
                    <label>
                      调整原因 / Reason
                      <input
                        style={{
                          width: "100%",
                          padding: 8,
                          boxSizing: "border-box",
                        }}
                        maxLength={300}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    {options.history.length > 0 && (
                      <details>
                        <summary>最近调整记录</summary>
                        {options.history.map((h, i) => (
                          <p key={i}>
                            {h.time} · {h.actor}
                            <br />
                            {h.summary}
                          </p>
                        ))}
                      </details>
                    )}
                    <button
                      type="button"
                      disabled={
                        !choice.teacherId ||
                        !choice.subjectId ||
                        !choice.campusId ||
                        (!choice.roomId && campus?.requiresRoom) ||
                        !reason.trim()
                      }
                      onClick={() => request("preview")}
                    >
                      检查并预览 / Preview
                    </button>
                  </>
                )}
              </fieldset>
            )}
            {busy && <p>处理中…</p>}
            {error && (
              <p role="alert" style={{ color: "#ad2515" }}>
                {error}
              </p>
            )}
            <button
              type="button"
              style={{ marginTop: 12 }}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              关闭 / Close
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
