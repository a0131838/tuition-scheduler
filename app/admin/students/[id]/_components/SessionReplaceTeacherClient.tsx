"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import NoticeBanner from "@/app/admin/_components/NoticeBanner";
import { restoreStudentDetailHashAfterRefresh } from "./studentDetailHash";

type TeacherOption = { id: string; name: string };

export default function SessionReplaceTeacherClient({
  studentId,
  sessionId,
  teachers,
  labels,
  returnHash,
  initialTeacherId,
  currentTeacher,
  ticketExecutionContext,
}: {
  studentId: string;
  sessionId: string;
  teachers: TeacherOption[];
  labels: {
    changeTeacher: string;
    selectTeacher: string;
    reasonOptional: string;
    replaceTeacher: string;
    ok: string;
    error: string;
  };
  returnHash?: string;
  initialTeacherId?: string;
  currentTeacher?: string;
  ticketExecutionContext?: {
    ticketId: string;
    actionId: string;
    returnHref: string;
  } | null;
}) {
  const router = useRouter();
  const [newTeacherId, setNewTeacherId] = useState(initialTeacherId || "");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const [busy, setBusy] = useState(false);
  const selected = teachers.find((teacher) => teacher.id === newTeacherId);
  async function submit() {
    if (busy || !selected) return;
    setBusy(true);
    try {
      await replace();
    } catch {
      setErr("未确认保存结果，请刷新课表核对 / Refresh to verify the teacher.");
    } finally {
      setBusy(false);
    }
  }
  async function replace() {
    setErr("");
    setMsg("");
    if (!newTeacherId) return;

    const res = await fetch(
      `/api/admin/students/${encodeURIComponent(studentId)}/sessions/replace-teacher`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          newTeacherId,
          reason,
          ticketId: ticketExecutionContext?.ticketId,
          ticketActionId: ticketExecutionContext?.actionId,
        }),
      },
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      setErr(String(data?.message ?? "Replace teacher failed"));
      return;
    }
    setMsg("OK");
    setNewTeacherId("");
    setReason("");
    if (ticketExecutionContext?.returnHref) {
      router.push(ticketExecutionContext.returnHref);
      return;
    }
    if (currentTeacher) {
      // Reload the saved schedule, including the header and teacher filters.
      window.location.reload();
      return;
    }
    restoreStudentDetailHashAfterRefresh(returnHash);
    router.refresh();
  }

  return (
    <details>
      <summary style={{ cursor: "pointer" }}>{labels.changeTeacher}</summary>
      {err ? (
        <NoticeBanner type="error" title={labels.error} message={err} />
      ) : null}
      {msg ? (
        <NoticeBanner type="success" title={labels.ok} message={msg} />
      ) : null}
      <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
        <select
          aria-label={labels.selectTeacher}
          disabled={busy}
          value={newTeacherId}
          onChange={(e) => {
            setNewTeacherId(e.target.value);
            setMsg("");
            setErr("");
          }}
          style={{ minWidth: 200 }}
        >
          <option value="" disabled>
            {labels.selectTeacher}
          </option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {currentTeacher && selected && (
          <strong>
            {currentTeacher} → {selected.name}
          </strong>
        )}
        {currentTeacher && !teachers.length && (
          <span>暂无其他可教本科目的老师 / No other qualified teachers</span>
        )}
        <input
          disabled={busy}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={labels.reasonOptional}
        />
        <button type="button" onClick={submit} disabled={busy || !selected}>
          {labels.replaceTeacher}
        </button>
      </div>
    </details>
  );
}
