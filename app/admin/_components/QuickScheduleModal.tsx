"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { reviewedWeeks, type PreviewRow } from "@/lib/quick-schedule-preview";
import NoticeBanner from "@/app/admin/_components/NoticeBanner";
import StudentPackageBalanceCard from "@/app/admin/_components/StudentPackageBalanceCard";
import { campusRequiresRoom } from "@/lib/campus";
import DateTimeSplitInput from "@/app/_components/DateTimeSplitInput";
import { formatBusinessDateTime } from "@/lib/date-only";
import { normalizeStudentDetailHash, restoreStudentDetailHashAfterRefresh } from "../students/[id]/_components/studentDetailHash";

type CourseOption = { id: string; name: string };

type SubjectOption = {
  id: string;
  name: string;
  courseName: string;
  courseId: string;
};

type LevelOption = {
  id: string;
  name: string;
  subjectId: string;
  subjectName: string;
  courseName: string;
};

type CampusOption = {
  id: string;
  name: string;
  isOnline: boolean;
  requiresRoom: boolean;
};

type RoomOption = {
  id: string;
  name: string;
  campusId: string;
};

type Labels = {
  title: string;
  open: string;
  mode: string;
  modeCreate: string;
  modeReschedule: string;
  course: string;
  subject: string;
  level: string;
  campus: string;
  room: string;
  roomOptional: string;
  start: string;
  duration: string;
  find: string;
  close: string;
  teacher: string;
  status: string;
  action: string;
  available: string;
  preview: string;
  previewTitle: string;
  repeatWeeks: string;
  onConflict: string;
  rejectImmediately: string;
  skipConflicts: string;
  noTeachers: string;
  chooseHint: string;
  schedule: string;
  roomRequiredOffline: string;
  targetSession: string;
  targetScope: string;
  newStart: string;
  newDuration: string;
  thisSessionOnly: string;
  futureSessions: string;
};

type SessionOption = {
  id: string;
  classId: string;
  label: string;
  startAt: string;
  durationMin: number;
};

type TicketExecutionContext = {
  ticketId: string;
  actionId: string;
  actionType: "CREATE_SESSION" | "RESCHEDULE_SESSION";
  sourceSessionId?: string;
  returnHref: string;
};

export default function QuickScheduleModal({
  studentId,
  month,
  quickSubjectId,
  quickLevelId,
  quickStartAt,
  quickDurationMin,
  quickCampusId,
  quickRoomId,
  quickTeacherId,
  subjects,
  levels,
  campuses,
  rooms,
  candidates,
  sessionOptions,
  scheduleUrl,
  labels,
  openOnLoad,
  warning,
  returnHash,
  quickMode,
  quickSessionId,
  ticketExecutionContext,
  transferSourceSessionId,
  studentName,
  workspaceLang,
  familiarTeachers,
}: {
  workspaceLang?: "ZH" | "EN" | "BILINGUAL";
  familiarTeachers?: string[];
  studentId: string;
  month: string;
  quickSubjectId: string;
  quickLevelId: string;
  quickStartAt: string;
  quickDurationMin: number;
  quickCampusId: string;
  quickRoomId: string;
  quickTeacherId: string;
  subjects: SubjectOption[];
  levels: LevelOption[];
  campuses: CampusOption[];
  rooms: RoomOption[];
  candidates: { id: string; name: string; ok: boolean; reason?: string; statusLabel?: string; warning?: boolean }[];
  sessionOptions: SessionOption[];
  scheduleUrl: string;
  labels: Labels;
  openOnLoad: boolean;
  warning?: string;
  returnHash?: string;
  quickMode?: "create" | "reschedule";
  quickSessionId?: string;
  ticketExecutionContext?: TicketExecutionContext | null;
  transferSourceSessionId?: string;
  studentName?: string;
}) {
  const tr = (en:string, zh:string) => workspaceLang === "EN" ? en : workspaceLang === "ZH" ? zh : zh+" / "+en;
  const [showUnavailable,setShowUnavailable] = useState(false);

  const [previewKey,setPreviewKey] = useState("");
  const guided = Boolean(workspaceLang && !transferSourceSessionId);
  const [completed, setCompleted] = useState("");
  const pending = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [checking, setChecking] = useState("");
  const dirty = useRef(false);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const repeatParam = Number(searchParams.get("quickWeeks"));
  const initialRepeat = Boolean(workspaceLang && !transferSourceSessionId && !ticketExecutionContext && Number.isInteger(repeatParam) && repeatParam >= 1 && repeatParam <= 16);
  const [recurring, setRecurring] = useState(initialRepeat);
  const [isFinding, startFinding] = useTransition();
  const [isScheduling, setIsScheduling] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [scheduleErr, setScheduleErr] = useState("");
  const [cancelledSessionId, setCancelledSessionId] = useState("");
  const [scheduleMsg, setScheduleMsg] = useState("");
  const [formWarn, setFormWarn] = useState("");
  const sectionHash = useMemo(() => normalizeStudentDetailHash(returnHash, "#quick-schedule"), [returnHash]);
  const courses = useMemo<CourseOption[]>(() => {
    const map = new Map<string, string>();
    for (const s of subjects) map.set(s.courseId, s.courseName);
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [subjects]);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState(quickSubjectId || "");
  const [levelId, setLevelId] = useState(quickLevelId || "");
  const [campusId, setCampusId] = useState(quickCampusId || "");
  const [roomId, setRoomId] = useState(quickRoomId || "");
  const [startAt, setStartAt] = useState(quickStartAt || "");
  const [durationMin, setDurationMin] = useState(String(quickDurationMin || 60));
  const [mode, setMode] = useState<"create" | "reschedule">(quickMode === "reschedule" ? "reschedule" : "create");
  const [repeatWeeks, setRepeatWeeks] = useState(initialRepeat ? String(repeatParam) : "1");
  const [onConflict, setOnConflict] = useState<"reject" | "skip">(initialRepeat && searchParams.get("quickConflict")==="skip" ? "skip" : "reject");
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [dialogOpen,setDialogOpen] = useState(Boolean(openOnLoad));
  const staleTarget = Boolean(workspaceLang && quickSessionId && !sessionOptions.some(s=>s.id===quickSessionId));
  const [selectedSessionId, setSelectedSessionId] = useState(
    quickSessionId && sessionOptions.some((item) => item.id === quickSessionId)
      ? quickSessionId
      : staleTarget ? "" : sessionOptions[0]?.id ?? ""
  );
  const [rescheduleScope, setRescheduleScope] = useState<"single" | "future">("single");
  const slotKey = JSON.stringify([studentId,ticketExecutionContext?.ticketId,ticketExecutionContext?.actionId,recurring,subjectId,levelId,campusId,roomId,startAt,durationMin,repeatWeeks,onConflict]);
  const matchesSearch = subjectId===quickSubjectId && levelId===quickLevelId && campusId===quickCampusId && roomId===quickRoomId && startAt===quickStartAt && Number(durationMin)===quickDurationMin;
  const finish = startAt && Number(durationMin)>0 ? new Date(new Date(startAt).getTime()+Number(durationMin)*60000) : null;
  const baseHref = useMemo(() => {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (workspaceLang) params.set("focus","calendar-tools");
    if (searchParams.get("layout")==="classic") params.set("layout","classic");
    for (const key of ["source","studentsBack"]) if(searchParams.get(key)) params.set(key,searchParams.get(key)!);
    const q = params.toString();
    return `${q ? `/admin/students/${studentId}?${q}` : `/admin/students/${studentId}`}${sectionHash}`;
  }, [studentId, month, sectionHash, workspaceLang, searchParams]);
  const resetFormState = () => {
    const firstCourseId = courses[0]?.id ?? "";
    const firstSubjectId = subjects.find((s) => !firstCourseId || s.courseId === firstCourseId)?.id ?? "";
    setCourseId(firstCourseId);
    setSubjectId(firstSubjectId);
    setLevelId("");
    setCampusId("");
    setRoomId("");
    setStartAt("");
    setDurationMin("60");
    setRecurring(false);
    setShowUnavailable(false);
    setPreviewKey("");
    dirty.current=false;
    setRepeatWeeks("1");
    setOnConflict("reject");
    setPreviewRows([]);
    setMode("create");
    setSelectedSessionId(sessionOptions[0]?.id ?? "");
    setRescheduleScope("single");
  };
  const closeAndClear = () => {
    if (completed) { window.location.replace(baseHref); return; }
    if (isScheduling || (workspaceLang && dirty.current && !confirm(tr("Discard this draft?", "放弃尚未保存的排课内容？")))) return;
    dialogRef.current?.close();
    if (ticketExecutionContext?.returnHref) {
      router.push(ticketExecutionContext.returnHref);
      return;
    }
    resetFormState();
    setScheduleErr("");
    setScheduleMsg("");
    startFinding(() => {
      router.replace(baseHref);
    });
  };

  function scheduleWithTeacher(teacherId: string) {
    if (!canSchedule || isScheduling || pending.current || isFinding) return;
    if (guided && (!matchesSearch || teacherId !== reviewedTeacher?.id || !review?.allowed)) return;
    pending.current = true;
    setPreviewKey("");
    setCancelledSessionId("");
    setScheduleErr("");
    setScheduleMsg("");
    setPreviewRows([]);
    setIsScheduling(true);
    (async () => {
      try {
        const res = await fetch(scheduleUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            teacherId,
            subjectId,
            levelId,
            campusId,
            roomId,
            startAt,
            durationMin: Number(durationMin),
            mode: "create",
            reviewedWeeks: guided ? review?.available : undefined,
            repeatWeeks: Number(repeatWeeks),
            onConflict,
            ticketId: ticketExecutionContext?.ticketId,
            ticketActionId: ticketExecutionContext?.actionId,
            transferSourceSessionId,
          }),
        });
        const raw = await res.text();
        let data: any = null;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch {
          data = null;
        }
        if (!res.ok || !data?.ok) {
          if (data?.code === "CANCELLED_SESSION") setCancelledSessionId(String(data.sessionId));
          const detail = String(data?.detail ?? "").trim();
          const message =
            String(data?.message ?? "").trim() ||
            (raw ? raw.slice(0, 240) : "") ||
            `Schedule failed (HTTP ${res.status})`;
          setScheduleErr(detail ? `${message}: ${detail}` : message);
          return;
        }
        if (Number(data.created) === 0 || Number(data.skipped) > 0) {
          setPreviewRows(Array.isArray(data.rows) ? data.rows : []);
          if (guided && Number(data.created) > 0) {
            dirty.current = false;
            setCompleted(tr("Scheduled " + data.created + ", skipped " + data.skipped, "已排 " + data.created + " 节，跳过 " + data.skipped + " 节"));
            return;
          }
          setScheduleErr(`Created ${data.created ?? 0}, skipped ${data.skipped ?? 0} / 已排 ${data.created ?? 0} 节，跳过 ${data.skipped ?? 0} 节`);
          if (!guided) router.refresh();
          return;
        }
        setScheduleMsg(`OK (${data?.created ?? 0}/${data?.total ?? Number(repeatWeeks)})`);
        dialogRef.current?.close();
        if (ticketExecutionContext?.returnHref) {
          router.push(ticketExecutionContext.returnHref);
          return;
        }
        const params = new URLSearchParams(searchParams?.toString() ?? "");
        params.delete("err");
        for (const key of ["quickOpen", "quickWeeks", "quickConflict", "quickMode", "ticketSessionId"]) params.delete(key);
        params.delete("quickTeacherId");
        params.delete("quickCourseId");
        params.delete("quickSubjectId");
        params.delete("quickLevelId");
        params.delete("quickCampusId");
        params.delete("quickRoomId");
        params.delete("quickStartAt");
        params.delete("quickDurationMin");
        params.delete("transferSourceSessionId");
        params.set("msg", "Scheduled");
        const target = `${params.toString() ? `${pathname}?${params.toString()}` : pathname}${sectionHash}`;
        if (workspaceLang) { window.location.replace(target); return; }
        router.replace(target, { scroll: false });
        restoreStudentDetailHashAfterRefresh(sectionHash);
        router.refresh();
      } catch {
        setScheduleErr(tr("Connection lost. Check the calendar before retrying.", "连接中断，请先核对课表，避免重复排课。"));
      } finally {
        pending.current = false;
        setIsScheduling(false);
      }
    })();
  }

  function previewWithTeacher(teacherId: string) {
    if (!canSchedule || isScheduling || pending.current || isFinding || (guided && !matchesSearch)) return;
    pending.current = true;
    setChecking(teacherId);
    setPreviewKey("");
    setCancelledSessionId("");
    setScheduleErr("");
    setScheduleMsg("");
    setPreviewRows([]);
    setIsScheduling(true);
    (async () => {
      try {
        const res = await fetch(scheduleUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            teacherId,
            subjectId,
            levelId,
            campusId,
            roomId,
            startAt,
            durationMin: Number(durationMin),
            mode: "preview",
            repeatWeeks: Number(repeatWeeks),
            onConflict,
            ticketId: ticketExecutionContext?.ticketId,
            ticketActionId: ticketExecutionContext?.actionId,
            transferSourceSessionId,
          }),
        });
        const data = (await res.json().catch(() => null)) as any;
        if (!res.ok || !data?.ok) {
          if (data?.code === "CANCELLED_SESSION") setCancelledSessionId(String(data.sessionId));
          setScheduleErr(String(data?.message ?? `Preview failed (HTTP ${res.status})`));
          return;
        }
        if (guided && (data.mode !== "preview" || !Array.isArray(data.rows) ||
          !reviewedWeeks(data.rows, Number(repeatWeeks), onConflict))) {
          setScheduleErr(tr("Incomplete results. Check again.", "检查结果不完整，请重新检查。"));
          return;
        }
        setPreviewKey(teacherId+slotKey);
        setPreviewRows(Array.isArray(data?.rows) ? data.rows : []);
        setScheduleMsg("");
      } catch {
        setScheduleErr(tr("Check failed. Please retry.", "检查失败，请重试。"));
      } finally {
        pending.current = false;
        setChecking("");
        setIsScheduling(false);
      }
    })();
  }

  async function rescheduleSession() {
    if (staleTarget || !selectedSessionId || !startAt || !durationMin) return;
    const selected = sessionOptions.find((x) => x.id === selectedSessionId);
    if (!selected) return;
    setScheduleErr("");
    setScheduleMsg("");
    setIsScheduling(true);
    try {
      const res = await fetch(`/api/admin/classes/${encodeURIComponent(selected.classId)}/sessions/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: selectedSessionId,
          startAt,
          durationMin: Number(durationMin),
          scope: rescheduleScope,
          ticketId: ticketExecutionContext?.ticketId,
          ticketActionId: ticketExecutionContext?.actionId,
        }),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.ok) {
        setScheduleErr(String(data?.message ?? `Reschedule failed (HTTP ${res.status})`));
        return;
      }
      setScheduleMsg(`OK (${data?.rescheduled ?? 0})`);
      dialogRef.current?.close();
      if (ticketExecutionContext?.returnHref) {
        router.push(ticketExecutionContext.returnHref);
        return;
      }
      if (Array.isArray(data.noticeIds) && data.noticeIds.length) {
        const query = new URLSearchParams({ kind: "COURSE_CHANGE" });
        if (data.noticeIds.length === 1) query.set("taskId", data.noticeIds[0]);
        router.push(`/admin/communications?${query}`);
        return;
      }
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      for (const key of ["quickOpen","quickWeeks","quickConflict","quickMode","ticketSessionId","quickStartAt","quickDurationMin"]) params.delete(key);
      if(workspaceLang) params.set("focus","calendar-tools");
      params.set("msg", "Rescheduled");
      const target = `${params.toString() ? `${pathname}?${params.toString()}` : pathname}${sectionHash}`;
      if (workspaceLang) { window.location.replace(target); return; }
      router.replace(target, { scroll: false });
      restoreStudentDetailHashAfterRefresh(sectionHash);
      router.refresh();
    } catch {
      setScheduleErr("Reschedule failed: network or server error");
    } finally {
      setIsScheduling(false);
    }
  }
  const selectedCampus = useMemo(() => {
    if (!campusId) return null;
    return campuses.find((c) => c.id === campusId) ?? null;
  }, [campusId, campuses]);
  const roomRequired = useMemo(() => campusRequiresRoom(selectedCampus), [selectedCampus]);

  const canSchedule = useMemo(() => {
    return Boolean(subjectId && campusId && (roomId || !roomRequired) && startAt && durationMin);
  }, [subjectId, campusId, roomId, roomRequired, startAt, durationMin]);
  const selectedCourseId = useMemo(() => {
    if (subjectId) return subjects.find((s) => s.id === subjectId)?.courseId ?? courseId;
    return courseId;
  }, [courseId, subjectId, subjects]);

  const levelOptions = useMemo(() => {
    if (!subjectId) return levels;
    return levels.filter((l) => l.subjectId === subjectId);
  }, [levels, subjectId]);

  const roomOptions = useMemo(() => {
    if (!campusId) return rooms;
    return rooms.filter((r) => r.campusId === campusId);
  }, [rooms, campusId]);
  const orderedCandidates = useMemo(() => {
    if (transferSourceSessionId) return candidates.filter((c) => c.id === quickTeacherId);
    if (workspaceLang) {
      const priority = (id:string) => id===quickTeacherId ? 2 : familiarTeachers?.includes(id) ? 1 : 0;
      return [...candidates].sort((a,b)=>Number(b.ok)-Number(a.ok)||priority(b.id)-priority(a.id)||a.name.localeCompare(b.name));
    }
    if (!quickTeacherId) return candidates;
    return [...candidates].sort((a, b) => {
      const aPriority = a.id === quickTeacherId ? 0 : 1;
      const bPriority = b.id === quickTeacherId ? 0 : 1;
      if (aPriority !== bPriority) return aPriority - bPriority;
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [candidates, quickTeacherId, transferSourceSessionId, workspaceLang, familiarTeachers]);
  const reviewedTeacher = orderedCandidates.find(c => c.ok && previewKey === c.id + slotKey);
  const review = reviewedTeacher && matchesSearch ? reviewedWeeks(previewRows, Number(repeatWeeks), onConflict) : null;
  const count = review?.available.length ?? 0;
  const minutes = count * Number(durationMin);
  useEffect(() => {
    if (guided && (scheduleErr || previewRows.length)) feedback.current?.scrollIntoView({ block: "start" });
  }, [guided, scheduleErr, previewRows]);

  useEffect(() => {
    if (openOnLoad) {
      setDialogOpen(true);
      dialogRef.current?.showModal();
    }
  }, [openOnLoad]);

  useEffect(() => {
    setPreviewRows([]);
    setPreviewKey("");
    setScheduleErr("");
  }, [slotKey,mode]);
  useEffect(() => { setCancelledSessionId(""); }, [subjectId, levelId, campusId, roomId, startAt, durationMin, mode]);

  useEffect(() => {
    if (sessionOptions.length === 0 || staleTarget) {
      setSelectedSessionId("");
      return;
    }
    if (!sessionOptions.some((s) => s.id === selectedSessionId)) {
      setSelectedSessionId(sessionOptions[0]!.id);
    }
  }, [sessionOptions, selectedSessionId, staleTarget]);

  useEffect(() => {
    setMode(quickMode === "reschedule" ? "reschedule" : "create");
    if (ticketExecutionContext) setOnConflict("reject");
    if (quickSessionId && sessionOptions.some((session) => session.id === quickSessionId)) {
      setSelectedSessionId(quickSessionId);
    }
  }, [quickMode, quickSessionId, sessionOptions, ticketExecutionContext]);

  useEffect(() => {
    if (!courseId) return;
    const options = subjects.filter((s) => s.courseId === courseId);
    if (options.length === 0) {
      setSubjectId("");
      return;
    }
    const existsInCourse = options.some((s) => s.id === subjectId);
    if (!existsInCourse) {
      setSubjectId(options[0]!.id);
    }
  }, [courseId, subjects, subjectId]);

  useEffect(() => {
    if (levelId && !levelOptions.some((l) => l.id === levelId)) {
      setLevelId("");
    }
  }, [levelId, levelOptions]);

  useEffect(() => {
    setSubjectId(quickSubjectId || "");
    setLevelId(quickLevelId || "");
    setCampusId(quickCampusId || "");
    setRoomId(quickRoomId || "");
    setStartAt(quickStartAt || "");
    setDurationMin(String(quickDurationMin || 60));
    const quickCourseId = subjects.find((s) => s.id === quickSubjectId)?.courseId;
    const first = subjects.find((s) => s.courseId === (quickCourseId ?? courses[0]?.id ?? ""));
    setCourseId(first?.courseId ?? quickCourseId ?? courses[0]?.id ?? "");
  }, [quickSubjectId, quickLevelId, quickCampusId, quickRoomId, quickStartAt, quickDurationMin, subjects, courses]);

  function submitFind(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isScheduling || pending.current) return;
    setPreviewKey("");
    setPreviewRows([]);
    setFormWarn("");
    if (campusId && roomRequired && !roomId) {
      setFormWarn(labels.roomRequiredOffline);
      return;
    }
    const params = new URLSearchParams();
    params.set("month", month);
    params.set("quickOpen", "1");
    if (transferSourceSessionId) params.set("transferSourceSessionId", transferSourceSessionId);
    if (quickTeacherId) params.set("quickTeacherId", quickTeacherId);
    if (courseId) params.set("quickCourseId", courseId);
    if (subjectId) params.set("quickSubjectId", subjectId);
    if (levelId) params.set("quickLevelId", levelId);
    if (campusId) params.set("quickCampusId", campusId);
    if (roomId) params.set("quickRoomId", roomId);
    if (startAt) params.set("quickStartAt", startAt);
    if (durationMin) params.set("quickDurationMin", durationMin);
    if (workspaceLang) params.set("focus","calendar-tools");
    for(const key of ["layout","source","studentsBack"]) if(searchParams.get(key)) params.set(key,searchParams.get(key)!);
    params.set("quickMode", mode);
    if (quickSessionId) params.set("ticketSessionId", quickSessionId);
    if (ticketExecutionContext) {
      params.set("ticketId", ticketExecutionContext.ticketId);
      params.set("ticketActionId", ticketExecutionContext.actionId);
      params.set("ticketActionType", ticketExecutionContext.actionType);
      if (ticketExecutionContext.sourceSessionId) params.set("ticketSessionId", ticketExecutionContext.sourceSessionId);
      params.set("ticketReturn", ticketExecutionContext.returnHref);
    }
    if (workspaceLang && recurring && !transferSourceSessionId) {
      params.set("quickWeeks", repeatWeeks);
      params.set("quickConflict", onConflict);
    }
    const target = `/admin/students/${encodeURIComponent(studentId)}?${params.toString()}`;
    if (workspaceLang) {
      // Resolve the complete search and its form state in a single page request.
      if (window.location.search === "?" + params.toString()) window.location.reload();
      else window.location.replace(target + sectionHash);
      return;
    }
    startFinding(() => {
      router.replace(target, { scroll: false });
      restoreStudentDetailHashAfterRefresh(sectionHash);
      router.refresh();
    });
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
      <button type="button" onClick={() => { setDialogOpen(true); dialogRef.current?.showModal(); }}>
        {labels.open}
      </button>
      <dialog
        ref={dialogRef}
        className="student-quick-schedule-dialog"
        style={{ padding: 16, borderRadius: 8, border: "1px solid #ddd", maxWidth: "calc(100vw - 32px)", maxHeight: "90vh", overflow: "auto" }}
        onCancel={event=>{ event.preventDefault(); closeAndClear(); }}
        onClose={() => {
          setDialogOpen(false);
          setScheduleErr("");
          setScheduleMsg("");
          setFormWarn("");
          setCancelledSessionId("");
          resetFormState();
        }}
      >
        <style>{`
          @media (max-width: 640px) {
            .student-quick-schedule-dialog { box-sizing: border-box; width: calc(100vw - 32px); }
            .student-quick-schedule-dialog form > label { min-width: 0; }
            .student-quick-schedule-dialog select { min-width: 0 !important; max-width: 100%; width: 100%; margin-left: 0 !important; }
          }
        `}</style>
        <h3 style={{ marginTop: 0 }}>{labels.title}</h3>
        {studentName ? <p style={{ fontWeight: 700 }}>{studentName}{transferSourceSessionId ? " · Transfer / 接课" : ""}</p> : null}
        <form inert={isScheduling || Boolean(completed)} hidden={Boolean(completed)} onChange={()=>{dirty.current=true}} onSubmit={event=>{if(mode==="reschedule"){event.preventDefault();return} submitFind(event)}} style={{ display: completed ? "none" : "grid", gap: 10 }}>
          <label>
            {labels.mode}:
            <select
              value={mode}
              disabled={Boolean(transferSourceSessionId)}
              onChange={(e) => {
                setMode(e.target.value === "reschedule" ? "reschedule" : "create");
                setScheduleErr("");
                setScheduleMsg("");
                setPreviewRows([]);
              }}
              style={{ marginLeft: 6, minWidth: 220 }}
            >
              <option value="create">{labels.modeCreate}</option>
              <option value="reschedule">{labels.modeReschedule}</option>
            </select>
          </label>
          {mode === "create" ? (
            <>
              <label>
                {labels.course}:
                <select
                  name="quickCourseId"
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  style={{ marginLeft: 6, minWidth: 260 }}
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {labels.subject}:
                <select
                  name="quickSubjectId"
                  value={subjectId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSubjectId(next);
                    if (levelId && !levels.some((l) => l.id === levelId && l.subjectId === next)) {
                      setLevelId("");
                    }
                  }}
                  style={{ marginLeft: 6, minWidth: 260 }}
                >
                  <option value="">{labels.subject}</option>
                  {subjects
                    .filter((s) => !courseId || s.courseId === courseId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.courseName} - {s.name}
                      </option>
                    ))}
                </select>
              </label>
              {(!workspaceLang || levelOptions.length>0) && <label>
                {labels.level}:
                <select
                  name="quickLevelId"
                  value={levelId}
                  onChange={(e) => setLevelId(e.target.value)}
                  style={{ marginLeft: 6, minWidth: 260 }}
                >
                  <option value="">{labels.level}</option>
                  {levelOptions.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.courseName} - {l.subjectName} - {l.name}
                    </option>
                  ))}
                </select>
              </label>}
              {selectedCourseId && (dialogOpen || !workspaceLang) ? (
                <StudentPackageBalanceCard
                  studentId={studentId}
                  courseId={selectedCourseId}
                  startAt={startAt}
                  durationMin={Number(durationMin || 60)}
                  kind="oneOnOne"
                />
              ) : null}
              <label>
                {labels.campus}:
                <select
                  name="quickCampusId"
                  value={campusId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setCampusId(next);
                    setFormWarn("");
                    if (next && roomId && !rooms.some((r) => r.id === roomId && r.campusId === next)) {
                      setRoomId("");
                    }
                  }}
                  style={{ marginLeft: 6, minWidth: 220 }}
                >
                  <option value="">{labels.campus}</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {(!workspaceLang || (campusId && (roomRequired || roomOptions.length>0 || roomId))) && <label>
                {labels.room}:
                <select
                  name="quickRoomId"
                  value={roomId}
                  onChange={(e) => {
                    setRoomId(e.target.value);
                    setFormWarn("");
                  }}
                  style={{ marginLeft: 6, minWidth: 220 }}
                >
                  <option value="">{roomRequired ? labels.room : `${labels.room} (${labels.roomOptional})`}</option>
                  {roomOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>}
            </>
          ) : (
            <label>
              {labels.targetSession}:
              <select disabled={staleTarget} value={selectedSessionId} onChange={(e) => setSelectedSessionId(e.target.value)} style={{ marginLeft: 6, minWidth: 420 }}>
                {staleTarget ? <option value="">{tr("Lesson unavailable, reopen calendar","此课已不可改期，请返回课表")}</option> : sessionOptions.length === 0 ? (
                  <option value="">-</option>
                ) : (
                  sessionOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))
                )}
              </select>
            </label>
          )}
          <label>
            {mode === "create" ? labels.start : labels.newStart}:
            <DateTimeSplitInput
              value={startAt}
              onChange={setStartAt}
              wrapperStyle={{ marginLeft: 6 }}
            />
          </label>
          {mode === "create" && startAt && new Date(startAt).getTime() < Date.now() ? <div style={{ color: "#92400e", background: "#fffbeb", padding: 10, borderRadius: 8 }}>{"Past lesson: check the original lesson before creating another. / 补录历史课：请先查原课次；已有课程直接打开补反馈，勿另建或重复扣课。"}</div> : null}
          <label>
            {mode === "create" ? labels.duration : labels.newDuration}:
            <input
              type="number"
              min={15}
              step={15}
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
              style={{ marginLeft: 6, width: 120 }}
            />
          </label>
          {workspaceLang && <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8}}>
            {[60,90,120].map(value=><button type="button" key={value} aria-pressed={Number(durationMin)===value} onClick={()=>{dirty.current=true;setDurationMin(String(value))}}>{value} {tr("min","分")}</button>)}
            {finish && Number.isFinite(+finish) && <strong>{tr("Ends","结束")} {formatBusinessDateTime(finish)}</strong>}
            {Number(durationMin)<30 && <span style={{color:"#a04b0b"}}>{tr("Check short duration","请确认短课时长")}</span>}
          </div>}
          {workspaceLang && mode==="create" && !transferSourceSessionId && <label><span><input type="checkbox" checked={recurring} onChange={e=>{setRecurring(e.target.checked);setRepeatWeeks("1");setOnConflict("reject")}}/> {tr("Repeat weekly","连续排课")}</span></label>}
          {mode === "create" ? (
            (!workspaceLang || recurring) && <>
              <label>
                {labels.repeatWeeks}:
                <input type="number" min={1} max={16} value={repeatWeeks} disabled={Boolean(transferSourceSessionId)} onChange={(e) => setRepeatWeeks(e.target.value)} style={{ marginLeft: 6, width: 120 }} />
              </label>
              <label>
                {labels.onConflict}:
                <select value={onConflict} disabled={Boolean(transferSourceSessionId)} onChange={(e) => setOnConflict(e.target.value === "skip" ? "skip" : "reject")} style={{ marginLeft: 6, minWidth: 220 }}>
                  <option value="reject">{labels.rejectImmediately}</option>
                  {!ticketExecutionContext ? <option value="skip">{labels.skipConflicts}</option> : null}
                </select>
              </label>
            </>
          ) : (
            <label>
              {labels.targetScope}:
              <select value={rescheduleScope} onChange={(e) => setRescheduleScope(e.target.value === "future" ? "future" : "single")} style={{ marginLeft: 6, minWidth: 220 }}>
                <option value="single">{labels.thisSessionOnly}</option>
                <option value="future">{labels.futureSessions}</option>
              </select>
            </label>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => {
                closeAndClear();
              }}
            >
              {labels.close}
            </button>
            {mode === "create" ? (
              <button type="submit" disabled={isFinding}>
                {isFinding ? `${labels.find}...` : labels.find}
              </button>
            ) : (
              <button type="button" disabled={isScheduling || staleTarget || !selectedSessionId || !startAt} onClick={rescheduleSession}>
                {isScheduling ? `${labels.modeReschedule}...` : labels.modeReschedule}
              </button>
            )}
          </div>
        </form>
        <div ref={feedback} aria-live="polite" style={{ marginTop: 12, scrollMarginTop: 12 }}>
          {completed && <NoticeBanner type="success" title={labels.status} message={completed} />}
          {warning ? <NoticeBanner type="warn" title={labels.status} message={warning} /> : null}
          {!warning && formWarn ? <NoticeBanner type="warn" title={labels.status} message={formWarn} /> : null}
          {scheduleErr ? <NoticeBanner type="error" title={labels.status} message={scheduleErr} /> : null}
          {cancelledSessionId ? <button type="button" disabled={isScheduling} onClick={async () => {
            if (!window.confirm("Restore the original cancelled lesson? / 确认恢复原来已取消的课程？")) return;
            setIsScheduling(true);
            try {
              const res = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/sessions/restore`, {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: cancelledSessionId }),
              });
              const data = await res.json();
              if (!res.ok || !data.ok) { setScheduleErr(data.message || "Restore failed / 恢复失败"); return; }
              setCancelledSessionId("");
              dialogRef.current?.close();
              const restoredParams = new URLSearchParams({ month, focus: "calendar-tools", msg: "Lesson restored / 已恢复原课" });
              if (searchParams.get("layout")==="classic") restoredParams.set("layout","classic");
              window.location.replace(`/admin/students/${encodeURIComponent(studentId)}?${restoredParams}#calendar-tools`);
            } catch { setScheduleErr("Restore failed / 恢复失败"); }
            finally { setIsScheduling(false); }
          }}>Restore original lesson / 恢复原课</button> : null}
          {!warning && !formWarn && !scheduleErr && scheduleMsg ? (
            <NoticeBanner type="success" title={labels.status} message={scheduleMsg} />
          ) : null}

          {guided && isScheduling && mode === "create" && (
            <p role="status">{checking ? tr("Checking dates…", "正在逐节检查…") : tr("Scheduling…", "正在提交排课…")}</p>
          )}
          {mode === "create" && previewRows.length > 0 && (!guided || !previewKey || review) ? (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>
                {guided ? (review ? tr("Review before confirming", "核对排课 · 尚未提交") : tr("Scheduling result", "排课结果")) : labels.previewTitle}
                {reviewedTeacher && " · " + reviewedTeacher.name}
              </div>
              {guided && review && <div style={{ color: "#115e59", marginBottom: 8 }}>
                {tr(count + " of " + repeatWeeks + " available, " + review.conflicts + (review.conflicts === 1 ? " conflict" : " conflicts"),
                  "共 " + repeatWeeks + " 节，可排 " + count + " 节，冲突 " + review.conflicts + " 节")}
                {review.allowed && " · " + (minutes % 3 === 0 ? tr("Planned duration: " + minutes / 60 + " h", "预计排课 " + minutes / 60 + " 小时") : tr("Planned duration: " + minutes + " min", "预计排课 " + minutes + " 分钟"))}
              </div>}
              <table cellPadding={8} style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr style={{ background: "#f5f5f5" }}>
                    <th align="left">#</th>
                    <th align="left">{labels.start}</th>
                    <th align="left">{labels.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((r) => (
                    <tr key={r.index} style={{ borderTop: "1px solid #eee" }}>
                      <td>{r.index}</td>
                      <td>{formatBusinessDateTime(new Date(r.startAt))}</td>
                      <td style={{ color: r.ok ? "#0a7" : "#b00" }}>{r.ok ? (guided && !previewKey ? tr("Scheduled", "已排课") : labels.available) : r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {guided && review && reviewedTeacher && (
                <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                  {!review.allowed ? <strong style={{ color: "#9a3412" }}>
                    {count === 0 ? tr("No available dates. Change the time or teacher.", "没有可排日期，请调整时间或更换老师。")
                      : tr("Reject on conflict is selected. Resolve conflicts before scheduling.", "已选遇冲突全部拒绝，请调整排课条件后重新检查。")}
                  </strong> : <>
                    {review.conflicts > 0 && <strong style={{ color: "#92400e" }}>{tr("Only available dates will be scheduled.", "将跳过冲突日期，只提交上方可排的课次。")}</strong>}
                    <button type="button" disabled={isScheduling || isFinding} style={{ background: "#08665c", color: "white" }}
                      onClick={() => scheduleWithTeacher(reviewedTeacher.id)}>
                      {tr("Confirm scheduling (" + count + ")", "确认排课（" + count + " 节）")} · {reviewedTeacher.name}
                    </button>
                  </>}
                </div>
              )}
            </div>
          ) : null}

          {completed ? <button type="button" onClick={closeAndClear}>{tr("Back to calendar", "返回课表")}</button> : <>
          {guided && matchesSearch && mode === "create" && orderedCandidates.some(c => c.ok) &&
            <p style={{ fontSize: 13, color: "#475569" }}>{tr("Check each date first. Lessons are created only after confirmation.", "先检查每节课的时间和冲突，确认后才会排入课表。")}</p>}
          {workspaceLang && matchesSearch && mode==="create" && orderedCandidates.some(c=>!c.ok) && <button type="button" onClick={()=>setShowUnavailable(!showUnavailable)}>{showUnavailable?tr("Hide unavailable","收起不可用老师"):tr("Show unavailable","查看不可用老师")} ({orderedCandidates.filter(c=>!c.ok).length})</button>}
          {mode === "create" && subjectId && campusId && (roomId || !roomRequired) && startAt && (!workspaceLang || matchesSearch) ? (
            orderedCandidates.length === 0 || (workspaceLang && !showUnavailable && !orderedCandidates.some(c=>c.ok)) ? (
              <div style={{ color: "#999" }}>{labels.noTeachers}</div>
            ) : (
              <table cellPadding={8} style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr style={{ background: "#f5f5f5" }}>
                    <th align="left">{labels.teacher}</th>
                    <th align="left">{labels.status}</th>
                    <th align="left">{labels.action}</th>
                  </tr>
                </thead>
                <tbody>
                  {orderedCandidates.filter(c=>!workspaceLang||c.ok||showUnavailable).map((c) => (
                    <tr key={c.id} style={{ borderTop: "1px solid #eee" }}>
                      <td>
                        <div style={{ display: "grid", gap: 4 }}>
                          <div>{c.name}</div>
                          {quickTeacherId && c.id === quickTeacherId ? (
                            <div style={{ fontSize: 12, color: "#1d4ed8", fontWeight: 700 }}>Suggested from coordination</div>
                          ) : null}
                        </div>
                      </td>
                      <td style={{ color: c.warning ? "#b45309" : c.ok ? "#0a7" : "#b00", fontWeight: c.ok ? 600 : 400 }}>
                        {c.ok ? c.statusLabel ?? labels.available : c.reason}
                      </td>
                      <td>
                        {c.ok && guided ? (
                          <button type="button" disabled={isScheduling || isFinding} onClick={() => previewWithTeacher(c.id)}
                            style={{ background: "#08665c", color: "white", whiteSpace: "normal", height: "auto" }}>
                            {checking === c.id ? tr("Checking…", "检查中…") : tr("Check & schedule", "检查并排课")}
                          </button>
                        ) : c.ok ? (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button type="button" onClick={() => previewWithTeacher(c.id)} disabled={isScheduling}>
                              {isScheduling ? `${labels.preview}...` : labels.preview}
                            </button>
                            <button type="button" onClick={() => scheduleWithTeacher(c.id)} disabled={isScheduling || isFinding}>
                              {isScheduling ? `${labels.schedule}...` : labels.schedule}
                            </button>
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : mode === "create" ? (
            <div style={{ color: "#999" }}>{labels.chooseHint}</div>
          ) : null}
          </>}
        </div>
      </dialog>
    </div>
  );
}
