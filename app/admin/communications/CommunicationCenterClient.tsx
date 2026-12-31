"use client";

import { useEffect, useRef, useState } from "react";

type Task = {
  id: string; kind: string; status: string; priority: string; title: string; messageText: string;
  studentId: string | null; teacherId: string | null; feedbackId: string | null;
  ownerUserId: string | null; ownerName: string | null; wechatGroupName: string | null;
  dueAt: string | null; createdAt: string; copiedAt: string | null; manualSentAt: string | null;
  note: string | null; evidenceUrl: string | null; correctionOfTaskId: string | null;
  templateCode: string | null; templateVersion: number | null;
  dateLabel: string | null; shortDateLabel: string | null;
  student: { name: string; school: string | null; grade: string | null } | null;
  teacher: { name: string } | null;
  feedback: { pendingHomeworkUploadCount: number; attachments: { id: string; name: string; viewUrl: string; visibilityText?: string; visibleToThisFamily: boolean }[]; updatedAt: string; content: string; parentContent: string | null; homework: string | null; previousHomeworkDone: boolean | null; previousHomeworkNotAssigned?: boolean; reviewStatus: string; reviewNote: string | null; publishedAt: string | null; sections: Record<string, string>; completeness: { complete: boolean; completed: number; total: number; missing: string[] } } | null;
  history: Array<{ action: string; actorName: string | null; actorEmail: string; actorRole: string | null; createdAt: string }>;
  automaticNotification: { status: string; total: number; counts: Record<string, number>; reviewNeeded?: boolean; scope?: string; note?: string };
  correction: { type: string; typeLabel: string; previousLines: string[]; currentLines: string[]; noReplacement: boolean; reason: string; originalSentAt: string | null; originalSentByName: string | null; originalGroupName: string | null; changedAt: string; changedByName: string | null } | null;
  rescheduleNotice: { stale:boolean; reviewOnly:boolean; overdue: boolean; handoffDue: boolean; callDue: boolean; past: boolean; canWaivePlanning: boolean; isOwner: boolean; canTakeOver: boolean; peer: { id: string; name: string } | null } | null;
};

const statusLabels: Record<string, string> = {
  OPEN: "全部待处理", PENDING_REVIEW: "待审核反馈", READY_TO_SEND: "待发微信群", CLAIMED: "处理中",
  RETURNED: "已退回老师", ATTENTION: "待补发", COMPLETED: "已人工发送", WAITING_PARENT: "已发群 · 待接送人确认", WAIVED: "无需发送", SUPERSEDED: "已由新版替代 / Superseded", ALL: "全部记录",
};
const changeLabels: Record<string,string> = {
  OPEN:"全部待处理", TO_SEND:"待发送", WAITING_PARENT:"待家长确认", EXCEPTIONS:"异常待核查",
  COMPLETED:"已完成", WAIVED:"无需补发", AUTO_CLOSED:"已自动失效", ALL:"全部记录",
};
function changeStatus(row:Task){
 if(row.rescheduleNotice?.reviewOnly||row.rescheduleNotice?.stale||row.rescheduleNotice?.past)return "异常待核查";
 if(row.status==="INVALIDATED")return "已自动失效";
 return changeLabels[row.status]||statusLabels[row.status]||row.status;
}
const kindLabels: Record<string, string> = {
  ALL: "全部类型", FEEDBACK: "课后反馈", COURSE_REMINDER_PARENT: "家长课程提醒",
  COURSE_REMINDER_TEACHER: "老师课程提醒", COURSE_CHANGE: "课程变更补发", MONTHLY_SCHEDULING: "下月排课确认",
};
const statuses = ["OPEN", "PENDING_REVIEW", "READY_TO_SEND", "ATTENTION", "WAITING_PARENT", "RETURNED", "COMPLETED", "ALL"];
const kinds = ["FEEDBACK", "MONTHLY_SCHEDULING", "COURSE_REMINDER_PARENT", "COURSE_REMINDER_TEACHER", "COURSE_CHANGE"];
const feedbackSectionLabels = [["lessonFocus", "本节课重点"], ["currentFinding", "当前发现"], ["classPerformance", "课堂表现"], ["nextPlan", "下一步计划"], ["parentNote", "家长需要知道"]] as const;

const button: React.CSSProperties = { border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", padding: "8px 11px", fontWeight: 750, cursor: "pointer" };
const primary: React.CSSProperties = { ...button, background: "#ea580c", color: "#fff", borderColor: "#ea580c" };

export default function CommunicationCenterClient({ currentUser, initialKind, initialTaskId }: { currentUser: { id: string; name: string; role: string }; initialKind: string; initialTaskId: string }) {
  const [rows, setRows] = useState<Task[]>([]);
  const [kindSummary, setKindSummary] = useState<Record<string, number>>({});
  const [staff, setStaff] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [status, setStatus] = useState("OPEN");
  const [kind, setKind] = useState(initialKind);
  const [focusTaskId, setFocusTaskId] = useState(initialTaskId);
  const [studentSearch, setStudentSearch] = useState("");
  const [dateSearch, setDateSearch] = useState("");
  const [homeworkSearch, setHomeworkSearch] = useState({ student: "", date: "" });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [failure,setFailure]=useState<{id:string;reason:string}|null>(null);
  const [saved,setSaved]=useState("");
  const loadVersion=useRef(0);
  function fail(row:Task,error:unknown){
    const reason=error instanceof Error?error.message:"操作未成功，请刷新核对。";
    setMessage("操作失败："+reason);
    setFailure({id:row.id,reason});
  }
  useEffect(()=>{
    if(!saved)return;
    const timer=window.setTimeout(()=>setSaved(""),4000);
    return ()=>window.clearTimeout(timer);
  },[saved]);
  const [drafts, setDrafts] = useState<Record<string, { parentContent: string; group: string; note: string }>>({});
  const initialized = useRef(false);

  async function load(sync = false) {
    const version=++loadVersion.current;
    setLoading(true); setMessage("");
    try {
      if (sync) {
        const syncRes = await fetch("/api/admin/communications", { method: "POST" });
        const syncData = await syncRes.json();
        if (!syncRes.ok || syncData.ok === false) throw new Error(syncData.message || "同步失败");
      }
      const query = new URLSearchParams({ status: focusTaskId ? (kind==="COURSE_CHANGE"?"OPEN":"ALL") : status, kind, limit: "300" });
      if (focusTaskId) query.set("taskId", focusTaskId);
      if (kind === "FEEDBACK") {
        if (homeworkSearch.student) query.set("homeworkStudent", homeworkSearch.student);
        if (homeworkSearch.date) query.set("homeworkDate", homeworkSearch.date);
      }
      const res = await fetch("/api/admin/communications?" + query, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.message || "加载失败");
      if(version!==loadVersion.current)return;
      setRows(data.tasks || []); setKindSummary(data.kindSummary || {}); setStaff(data.staff || []);
      setDrafts((previous) => {
        const next = { ...previous };
        for (const row of data.tasks || []) next[row.id] = next[row.id] || { parentContent: row.feedback?.parentContent || row.feedback?.content || "", group: row.wechatGroupName || "", note: row.note || "" };
        return next;
      });
    } catch (error: any) { if(version===loadVersion.current)setMessage("加载失败："+(error?.message || "请刷新")); }
    finally { if(version===loadVersion.current)setLoading(false); }
  }

  useEffect(() => {
    const first = !initialized.current;
    initialized.current = true;
    load(first && kind !== "COURSE_CHANGE");
  }, [status, kind, focusTaskId, homeworkSearch]);

  useEffect(() => {
    if (kind !== "COURSE_CHANGE" || loading) return;
    const timer = window.setTimeout(() => { if (!document.hidden) void load(false); }, 30000);
    const onFocus = () => { if (!document.hidden) void load(false); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", onFocus); };
  }, [kind, loading, status, focusTaskId]);

  async function act(row: Task, action: string, data: Record<string, unknown> = {}) {
    ++loadVersion.current;setFailure(null);setSaved("");setLoading(true); setMessage("");
    try {
      const res = await fetch(`/api/admin/communications/${row.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, data: {...data, ...(["publish_feedback", "return_feedback"].includes(action) ? {expectedFeedbackUpdatedAt: row.feedback?.updatedAt} : {})} }) });
      const result = await res.json();
      if (!res.ok || result.ok === false) throw new Error(result.message || "操作失败");
      const closed=row.rescheduleNotice&&["WAIVED","COMPLETED"].includes(result.task?.status);
      if(closed){
        setSaved(action==="waive_planning"?"已标记无需补发，可在「无需补发」查看。":"已保存跟进结果。");
        if(status==="OPEN"||focusTaskId)setRows(prev=>prev.filter(r=>r.id!==row.id));
      }
      if(closed&&focusTaskId){
        setFocusTaskId(""); setStatus("OPEN");
        const url=new URL(window.location.href);url.searchParams.delete("taskId");window.history.replaceState(null,"",url);
      }else await load(false);
      if(!closed)setMessage(action === "manual_sent" ? "已记录微信群/微信人工发送。" : "操作已保存并记录日志。");
    } catch (error: any) { fail(row,error); }
    finally { setLoading(false); }
  }

  async function copy(row: Task) {
    if (row.rescheduleNotice) {
      try {
        const res = await fetch(`/api/admin/communications/${row.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "copy" }) });
        const data = await res.json();
        if (!res.ok || data.ok === false || !data.task?.messageText) throw new Error(data.message || "当前通知不可复制");
        await navigator.clipboard.writeText(data.task.messageText);
        setMessage("已复制最新版，请到原家长群发送。");
      } catch (error: any) { fail(row,error); }
      return;
    }
    await navigator.clipboard.writeText(row.messageText);
    await act(row, "copy");
  }

  async function copyHomeworkInstructions(row: Task) {
    try {
      await navigator.clipboard.writeText(`您好，${row.student?.name || "孩子"}${row.dateLabel ? `在 ${row.dateLabel} 的` : "本节课的"}作业电子版已发布。请打开 SGT 家长小程序，在「课后反馈」找到对应课程，点击「作业电子版」查看或保存。`);
      setMessage("家长查看指引已复制，可发到该学生的家长群。");
    } catch {
      setMessage("复制失败，请在员工小程序中转发本节课后反馈卡片。");
    }
  }

  async function uploadEvidence(row: Task, file: File | null) {
    if (!file) return;
    setLoading(true); setMessage("");
    try {
      const form = new FormData(); form.set("file", file);
      const res = await fetch(`/api/admin/communications/${row.id}/evidence`, { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.message || "上传失败");
      await load(false); setMessage("发送截图已上传并记录日志。");
    } catch (error: any) { fail(row,error); }
    finally { setLoading(false); }
  }

  function updateDraft(id: string, patch: Partial<{ parentContent: string; group: string; note: string }>) {
    setDrafts((previous) => ({ ...previous, [id]: { ...(previous[id] || { parentContent: "", group: "", note: "" }), ...patch } }));
  }

  return (
    <main style={{ display: "grid", gap: 18, maxWidth: 1280 }}>
      <header style={{ borderBottom: "1px solid #e2e8f0", paddingBottom: 16, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "#c2410c", fontSize: 12, fontWeight: 900 }}>ACADEMIC COMMUNICATION DESK / 教务沟通台</div>
          <h1 style={{ margin: "5px 0", fontSize: 28 }}>沟通与提醒工作台</h1>
          <div style={{ color: "#64748b", fontSize: 13 }}>先选择审核反馈、发给家长、发给老师或课程变更补发，再处理对应任务。</div>
          <div style={{ color: "#475569", fontSize: 12, marginTop: 5 }}>老师可从员工小程序或<a href="/teacher" target="_blank" rel="noreferrer" style={{ color: "#c2410c", fontWeight: 800, margin: "0 4px" }}>网页版老师端</a>查看课程；家长和学生从家长小程序查看。</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "start" }}><a href="/admin/communications/templates" style={{ ...button, textDecoration: "none", color: "#0f172a" }}>家长话术模板</a><button style={primary} disabled={loading} onClick={() => load(true)}>{loading ? "同步中…" : "同步反馈与明日提醒"}</button></div>
      </header>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 1, background: "#e2e8f0", border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden" }}>
        {[
          ["审核反馈", kindSummary.FEEDBACK || 0], ["下月排课", kindSummary.MONTHLY_SCHEDULING || 0], ["发给家长", kindSummary.COURSE_REMINDER_PARENT || 0],
          ["发给老师", kindSummary.COURSE_REMINDER_TEACHER || 0], ["课程变更补发", kindSummary.COURSE_CHANGE || 0],
        ].map(([label, value]) => <div key={String(label)} style={{ background: "#fff", padding: 14 }}><div style={{ color: "#64748b", fontSize: 12 }}>{label}</div><div style={{ fontSize: 26, fontWeight: 850, marginTop: 4 }}>{value}</div></div>)}
      </section>

      <section style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {kinds.map((item) => <button key={item} style={{ ...button, background: kind === item ? "#ea580c" : "#fff", color: kind === item ? "#fff" : "#0f172a", borderColor: kind === item ? "#ea580c" : "#cbd5e1" }} onClick={() => { setFocusTaskId(""); setStatus("OPEN");setFailure(null);setKind(item); }}>{kindLabels[item]} ({kindSummary[item] || 0})</button>)}
      </section>
      <section style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {focusTaskId ? <button style={button} onClick={() => setFocusTaskId("")}>查看全部改课通知</button> : null}
        {(kind==="COURSE_CHANGE"?Object.keys(changeLabels):statuses).map((item) => <button key={item} style={{ ...button, background: status === item ? "#0f172a" : "#fff", color: status === item ? "#fff" : "#0f172a" }} onClick={() => { setFocusTaskId(""); setStatus(item); }}>{kind==="COURSE_CHANGE"?changeLabels[item]:statusLabels[item]}</button>)}
      </section>
      {kind === "FEEDBACK" ? <form style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }} onSubmit={event => {
        event.preventDefault();
        setFocusTaskId("");
        setStatus("ALL");
        setHomeworkSearch({ student: studentSearch.trim(), date: dateSearch });
      }}>
        <label>学生 <input value={studentSearch} onChange={event => setStudentSearch(event.target.value)} placeholder="输入学生姓名" /></label>
        <label>上课日期 <input type="date" value={dateSearch} onChange={event => setDateSearch(event.target.value)} /></label>
        <button style={button} disabled={loading} type="submit">查找反馈和作业</button>
        {homeworkSearch.student || homeworkSearch.date ? <button style={button} type="button" onClick={() => {
          setStudentSearch(""); setDateSearch(""); setHomeworkSearch({ student: "", date: "" });
        }}>清除搜索</button> : null}
      </form> : null}
      {saved&&<div role="status" style={{position:"fixed",bottom:22,left:"50%",transform:"translateX(-50%)",background:"#166534",color:"white",padding:"12px 16px",borderRadius:8,zIndex:80}}>{saved}</div>}
      {message ? <div style={{ color: message.includes("失败") ? "#b91c1c" : "#166534", fontWeight: 700 }}>{message}</div> : null}

      <section style={{ display: "grid", gap: 12 }}>
        {rows.length === 0 ? <div style={{ padding: 28, borderTop: "1px solid #e2e8f0", color: "#64748b" }}>当前筛选下没有任务。</div> : null}
        {rows.map((row) => {
          const draft = drafts[row.id] || { parentContent: "", group: "", note: "" };
          const isFeedback = row.kind === "FEEDBACK";
          return <article key={row.id} style={{ padding: "16px 0", borderTop: `3px solid ${row.status === "ATTENTION" ? "#dc2626" : row.status === "PENDING_REVIEW" ? "#f59e0b" : "#cbd5e1"}`, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div><div style={{ color: "#9a3412", fontSize: 12, fontWeight: 850 }}>{kindLabels[row.kind] || row.kind} · {row.kind==="COURSE_CHANGE"?changeStatus(row):statusLabels[row.status]||row.status}</div><div style={{ fontWeight: 850, fontSize: 17, marginTop: 4 }}>{row.title}</div><div style={{ color: "#334155", fontSize: 13, fontWeight: 750, marginTop: 4 }}>{row.dateLabel || "课程日期待确认"}</div><div style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}>负责人：{row.ownerName || "未领取"}</div><div style={{ color: row.automaticNotification.status === "FAILED" ? "#b91c1c" : "#475569", fontSize: 12, marginTop: 4 }}>自动提醒：{({ SENT: "已发送", PENDING: "待发送/待授权", PROCESSING: "发送中", FAILED: "发送失败", SKIPPED: "已失效", NOT_QUEUED: "未入队", NEEDS_REVIEW: "待核对 / Needs review" } as Record<string,string>)[row.automaticNotification.status] || row.automaticNotification.status} · 人工微信：{row.manualSentAt ? "已发送" : row.status === "WAIVED" ? "无需发送" : ["SUPERSEDED","INVALIDATED"].includes(row.status)?"已失效":row.status==="COMPLETED"?"已结束":"待处理"}</div>{row.automaticNotification.note ? <div style={{color:"#64748b",fontSize:12,marginTop:4}}>{row.automaticNotification.note}</div> : null}</div>
              {!row.rescheduleNotice ? <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                {row.ownerUserId !== currentUser.id && !row.manualSentAt ? <button style={button} onClick={() => act(row, "claim")}>领取任务</button> : null}
                {!row.manualSentAt ? <select value={row.ownerUserId || ""} onChange={(event) => event.target.value && act(row, "transfer", { ownerUserId: event.target.value })} style={button}><option value="">转交给…</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select> : null}
              </div> : null}
            </div>

            {isFeedback && row.feedback ? <details open={row.status === "PENDING_REVIEW" || row.status === "RETURNED"}>
              <summary style={{ cursor: "pointer", fontWeight: 800 }}>审核老师原文与家长展示版 / Review feedback</summary>
              <div style={{ marginTop: 10, padding: 12, borderRadius: 8, background: row.feedback.completeness.complete ? "#f0fdf4" : "#fef2f2", color: row.feedback.completeness.complete ? "#166534" : "#991b1b", fontWeight: 800 }}>反馈完整度 {row.feedback.completeness.completed}/{row.feedback.completeness.total}{row.feedback.completeness.missing.length ? ` · 缺少：${row.feedback.completeness.missing.join("、")}` : " · 内容完整，可以审核"}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 1, marginTop: 10, background: "#e2e8f0", border: "1px solid #e2e8f0" }}>{feedbackSectionLabels.map(([key, label]) => <div key={key} style={{ padding: 12, background: "#fff" }}><div style={{ color: "#64748b", fontSize: 12, fontWeight: 800 }}>{label}</div><div style={{ marginTop: 5, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{row.feedback?.sections?.[key] || "未填写"}</div></div>)}<div style={{ padding: 12, background: "#fff" }}><div style={{ color: "#64748b", fontSize: 12, fontWeight: 800 }}>本次作业</div><div style={{ marginTop: 5, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{row.feedback.homework || "未填写"}</div></div><div style={{ padding: 12, background: "#fff" }}><div style={{ color: "#64748b", fontSize: 12, fontWeight: 800 }}>上次作业完成情况</div><div style={{ marginTop: 5 }}>{row.feedback.previousHomeworkNotAssigned ? "上次未布置或首次课" : row.feedback.previousHomeworkDone === true ? "已完成" : row.feedback.previousHomeworkDone === false ? "未完成" : "未填写"}</div></div></div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 12, marginTop: 10 }}>
                <label style={{ display: "grid", gap: 5, fontSize: 12, color: "#64748b" }}>老师原文（只读） / Teacher original<textarea readOnly value={row.feedback.content} rows={11} style={{ padding: 10, border: "1px solid #cbd5e1", borderRadius: 8, background: "#f8fafc" }} /></label>
                <label style={{ display: "grid", gap: 5, fontSize: 12, color: "#64748b" }}>家长展示版 / Parent-facing version<textarea value={draft.parentContent} onChange={(event) => updateDraft(row.id, { parentContent: event.target.value })} rows={11} style={{ padding: 10, border: "1px solid #fdba74", borderRadius: 8 }} /></label>
              </div>
              {row.feedback.attachments.length || row.feedback.pendingHomeworkUploadCount ? (
                <section style={{ marginTop: 10, padding: 12, border: "1px solid #dbe4f0", borderRadius: 8 }}>
                  <strong>作业电子版 / Homework files</strong>
                  {row.feedback.pendingHomeworkUploadCount ? <p role="status">还有 {row.feedback.pendingHomeworkUploadCount} 个文件待老师上传。请补传后刷新并审核。</p> : null}
                  {row.feedback.attachments.length ? <ul>
                    {row.feedback.attachments.map(file => <li key={file.id} style={{ overflowWrap: "anywhere" }}>
                      <a href={file.viewUrl} target="_blank" rel="noreferrer">{file.name}</a>{" · "}
                      {file.visibleToThisFamily ? file.visibilityText + " · 此家长可见" : file.visibilityText === "仅员工可见" ? "仅员工可见" : "发给本班其他学生"}
                    </li>)}
                  </ul> : null}
                  {row.feedback.reviewStatus === "PUBLISHED" && row.feedback.attachments.some(file => file.visibleToThisFamily)
                    ? <button type="button" style={button} onClick={() => void copyHomeworkInstructions(row)}>复制家长查看指引</button> : null}
                </section>
              ) : null}
              {row.feedback.reviewNote ? <div style={{ color: "#b91c1c", marginTop: 8 }}>退回原因：{row.feedback.reviewNote}</div> : null}
              {row.feedback.reviewStatus !== "PUBLISHED" ? <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}><button style={primary} disabled={loading || row.feedback.pendingHomeworkUploadCount > 0} onClick={() => act(row, "publish_feedback", { parentContent: draft.parentContent })}>审核并发布到家长端</button><button style={button} onClick={() => { const note = window.prompt("请输入退回老师补充的原因 / Return reason"); if (note) act(row, "return_feedback", { note }); }}>退回老师补充</button></div> : <div style={{ color: "#166534", fontWeight: 750, marginTop: 8 }}>已发布到家长小程序 / Published to parent miniapp</div>}
            </details> : null}

            {row.kind === "COURSE_CHANGE" && row.correction ? <section style={{ display: "grid", gap: 10, padding: 14, background: "#fff7ed", borderLeft: "4px solid #ea580c", borderRadius: 8 }}>
              <div><strong>为什么要补发：</strong>{row.correction.reason}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 10 }}>
                <div style={{ padding: 12, background: "#f5f2ef", border: "1px solid #ddd7d1", borderRadius: 8 }}><strong>原安排 · 已失效</strong>{row.correction.previousLines.map((line) => <div key={line} style={{ marginTop: 6 }}>{line}</div>)}</div>
                <div style={{ padding: 12, background: row.correction.noReplacement ? "#fef2f2" : "#f0fdf4", border: `1px solid ${row.correction.noReplacement ? "#dc2626" : "#65a877"}`, borderRadius: 8 }}><strong>当前安排 · {row.correction.typeLabel}</strong>{row.correction.currentLines.map((line) => <div key={line} style={{ marginTop: 6 }}>{line}</div>)}{row.correction.noReplacement ? <div style={{ marginTop: 6, color: "#991b1b", fontWeight: 800 }}>课程已取消，暂无替代课程</div> : null}</div>
              </div>
              <div style={{ color: "#64748b", fontSize: 12 }}>原提醒：{row.correction.originalSentByName || "操作人未记录"} · {row.correction.originalSentAt ? new Date(row.correction.originalSentAt).toLocaleString("zh-SG") : "时间未记录"}；课程变更：{row.correction.changedByName || "系统检测"} · {new Date(row.correction.changedAt).toLocaleString("zh-SG")}</div>
              <div style={{ fontWeight: 800 }}>下一步：发到原微信会话，上传发送截图，再确认已发送。</div>
            </section> : null}

            {row.rescheduleNotice ? <div style={{ display: "grid", gap: 9 }}>
              {failure?.id===row.id&&<div role="alert" style={{color:"#991b1b",background:"#fff1f2",padding:12,borderLeft:"4px solid #b91c1c"}}>操作未完成 · {failure.reason}</div>}
              {row.rescheduleNotice.stale&&<strong>原课次不存在或时间不符，已暂停发送。请刷新核对。</strong>}
              {["WAIVED","NOTICE_REVIEW","INVALIDATED","COMPLETED"].includes(row.status)&&row.note&& <p>{row.note}</p>}
              {row.rescheduleNotice.canWaivePlanning && <button style={button} disabled={loading} onClick={() => {
                if (window.confirm("请确认：这次是内部排课调整，旧时间未通过家长群、私聊、电话或其他方式告知家长，家长也未按旧课表安排接送。确认后将关闭本条提醒。")) {
                  void act(row, "waive_planning", { oldTimeNotCommunicated: true });
                }
              }}>排课中调整，无需补发</button>}
              {row.rescheduleNotice.overdue ? <strong style={{ color: "#b91c1c" }}>已超过 5 分钟，尚未登记发群。</strong> : null}
              {row.rescheduleNotice.handoffDue ? <p>已超过 10 分钟，另一位当班教务可接手。</p> : null}
              {row.rescheduleNotice.callDue ? <strong>请电话确认实际接送人。</strong> : null}
              {row.status === "SUPERSEDED" ? <p>此版本已失效，请按最新课表核对。</p> : null}
              {row.rescheduleNotice.past&&!row.rescheduleNotice.reviewOnly&&!row.rescheduleNotice.stale ? <p>已到开课时间，请核对实际到课并记录结果。</p> : null}
              {["INVALIDATED","WAIVED","SUPERSEDED","COMPLETED"].includes(row.status)||row.rescheduleNotice.past&&!row.rescheduleNotice.reviewOnly
                ? <details><summary>原通知记录（仅供核查，勿转发）</summary><pre style={{whiteSpace:"pre-wrap",fontFamily:"inherit"}}>{row.messageText}</pre></details>
                : <pre style={{whiteSpace:"pre-wrap",margin:0,padding:12,background:"#f8fafc",fontFamily:"inherit"}}>{row.messageText}</pre>}
              {row.rescheduleNotice.canTakeOver ? <button style={primary} onClick={() => act(row, "claim")}>接手这条改课通知</button> : null}
              {row.rescheduleNotice.isOwner && !["COMPLETED", "SUPERSEDED", "WAIVED", "INVALIDATED"].includes(row.status) ? <>
                {row.rescheduleNotice.peer ? <button style={button} onClick={() => act(row, "transfer", { ownerUserId: row.rescheduleNotice?.peer?.id })}>转交 {row.rescheduleNotice.peer.name}</button> : null}
                {!row.manualSentAt && !row.rescheduleNotice.past && !row.rescheduleNotice.reviewOnly ? <>
                  <input value={draft.group} onChange={event => updateDraft(row.id, { group: event.target.value })} placeholder="原家长群名称" style={button} />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button style={primary} onClick={() => copy(row)}>复制最新版文案</button>
                    <label style={button}>上传发送截图<input type="file" accept="image/*" hidden onChange={event => uploadEvidence(row, event.target.files?.[0] || null)} /></label>
                    <button style={button} disabled={!row.evidenceUrl} onClick={() => act(row, "manual_sent", { wechatGroupName: draft.group })}>确认已发原家长群</button>
                  </div>
                  {row.evidenceUrl ? <span>已留存发送截图</span> : null}
                </> : null}
                {row.status === "WAITING_PARENT" ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{[["GROUP", "家长群"], ["DIRECT", "私聊"], ["PHONE", "电话"]].map(([channel, label]) =>
                  <button key={channel} style={button} onClick={() => { const note = window.prompt("请填写接送人及对本次新时间的确认内容"); if (note?.trim()) void act(row, "parent_confirmed", { channel, note }); }}>{label}已确认</button>
                )}</div> : null}
                {row.rescheduleNotice.past||row.rescheduleNotice.reviewOnly ? <button style={button} onClick={() => { const note = window.prompt(row.rescheduleNotice?.reviewOnly?"请填写家长是否知悉取消或新安排、核实渠道与结果":"请记录实际到课及家长跟进结果"); if (note?.trim()) void act(row, "resolve_exception", { note }); }}>记录异常处理结果</button> : null}
              </> : null}
            </div> : (row.status === "READY_TO_SEND" || row.status === "CLAIMED" || row.status === "ATTENTION" || row.status === "COMPLETED") ? <div style={{ display: "grid", gap: 9 }}>
              <div style={{ fontWeight: 800 }}>微信群/微信人工转发 / Manual WeChat forwarding</div>
              <pre style={{ whiteSpace: "pre-wrap", margin: 0, padding: 12, background: "#f8fafc", borderLeft: "4px solid #ea580c", fontFamily: "inherit", lineHeight: 1.65 }}>{row.messageText}</pre>
              {row.templateCode ? <div style={{ color: "#64748b", fontSize: 12 }}>固定话术：{row.templateCode} · V{row.templateVersion}</div> : <div style={{ color: "#92400e", fontSize: 12 }}>系统固定业务文案（历史记录未关联模板版本）</div>}
              <div style={{ display: "grid", gridTemplateColumns: "minmax(220px,1fr) minmax(260px,2fr)", gap: 8 }}>
                <input value={draft.group} onChange={(event) => updateDraft(row.id, { group: event.target.value })} placeholder={row.kind === "COURSE_REMINDER_TEACHER" || (row.kind === "COURSE_CHANGE" && row.teacherId && !row.studentId) ? "老师微信 / Teacher WeChat" : "家长群名称 / Parent group name"} style={{ padding: 9, border: "1px solid #cbd5e1", borderRadius: 8 }} />
                <input value={draft.note} onChange={(event) => updateDraft(row.id, { note: event.target.value })} placeholder="备注（可选）/ Note (optional)" style={{ padding: 9, border: "1px solid #cbd5e1", borderRadius: 8 }} />
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button style={button} onClick={() => copy(row)}>复制微信群文案</button>
                <a href={`/api/admin/communications/${row.id}/share-image`} download style={{ ...button, textDecoration: "none", color: "#0f172a" }}>下载转发图片</a>
                <label style={{ ...button, display: "inline-flex", alignItems: "center" }}>上传发送截图<input type="file" accept="image/*" hidden onChange={(event) => uploadEvidence(row, event.target.files?.[0] || null)} /></label>
                {!row.manualSentAt ? <button style={primary} onClick={() => row.kind === "COURSE_CHANGE" && !row.evidenceUrl ? setMessage("课程变更补发必须先上传微信发送截图。") : act(row, "manual_sent", { wechatGroupName: draft.group, note: draft.note, channel: row.kind === "COURSE_REMINDER_TEACHER" || (row.kind === "COURSE_CHANGE" && row.teacherId && !row.studentId) ? "WECHAT_DIRECT" : "WECHAT_GROUP" })}>确认已人工发送</button> : <span style={{ color: "#166534", fontWeight: 800, padding: 8 }}>已由 {row.ownerName || "教务"} 完成人工发送</span>}
                <button style={button} onClick={() => act(row, "retry_auto")}>重试自动提醒</button>
                {!row.manualSentAt ? <button style={button} onClick={() => { const note = window.prompt("请输入无需发送的原因 / Waive reason"); if (note) act(row, "waive", { note }); }}>无需发送</button> : null}
              </div>
              {row.evidenceUrl ? <div style={{ color: "#1d4ed8", fontSize: 12 }}>已上传发送截图 / Evidence attached</div> : null}
            </div> : null}
            {row.history?.length ? <details><summary style={{ cursor: "pointer", color: "#475569", fontWeight: 750 }}>查看操作记录 / View audit trail ({row.history.length})</summary><div style={{ display: "grid", gap: 5, marginTop: 8, fontSize: 12, color: "#475569" }}>{row.history.map((item, index) => <div key={`${item.createdAt}-${index}`}>{new Date(item.createdAt).toLocaleString("zh-SG")} · {item.actorName || item.actorEmail} · {item.action}</div>)}</div></details> : null}
          </article>;
        })}
      </section>
    </main>
  );
}
