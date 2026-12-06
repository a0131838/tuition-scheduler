"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Lang } from "@/lib/i18n";
import styles from "./student-workspace.module.css";

type Entry = {
  id: string;
  day: string;
  time: string;
  subject: string;
  teacher: string;
  place: string;
  course: string;
  status:
    | "planned"
    | "done"
    | "cancelled"
    | "pending"
    | "absent"
    | "late"
    | "appointment";
  actions?: ReactNode;
};
export function WorkspaceNavigation({
  title,
  focus,
}: {
  title: string;
  focus: string;
}) {
  useEffect(() => {
    const old = document.title;
    document.title = title + " · SGT";
    function followHash() {
      const hash = window.location.hash.slice(1);
      if (
        ![
          "packages",
          "enrollments",
          "edit-student",
          "attendance",
          "upcoming-sessions",
          "quick-schedule",
          "calendar-tools",
          "scheduling-coordination",
          "first-purchase-setup",
        ].includes(hash)
      )
        return;
      if (document.getElementById(hash)) return;
      const url = new URL(location.href);
      if (hash === focus) return;
      url.searchParams.set("focus", hash);
      url.searchParams.delete("quickOpen");
      location.replace(url.href);
    }
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => {
      document.title = old;
      window.removeEventListener("hashchange", followHash);
    };
  }, [title, focus]);
  return null;
}

export default function StudentPlanner({
  lang,
  studentId,
  month,
  today,
  days,
  entries,
  previous,
  next,
  current,
  upcoming,
  download,
  createHref,
}: {
  lang: Lang;
  studentId: string;
  month: string;
  today: string;
  days: { date: string; inMonth: boolean }[];
  entries: Entry[];
  previous: string;
  next: string;
  current: string;
  upcoming: string;
  download: ReactNode;
  createHref: string;
}) {
  const tr = (en: string, zh: string) =>
    lang === "EN" ? en : lang === "ZH" ? zh : zh + " / " + en;
  const [list, setList] = useState(false);
  const [status, setStatus] = useState("");
  const [teacher, setTeacher] = useState("");
  const [subject, setSubject] = useState("");
  const [selected, setSelected] = useState("");
  const panel = useRef<HTMLDialogElement>(null);
  const exportPanel = useRef<HTMLDialogElement>(null);
  const active = entries.find((x) => x.id === selected);
  const viewKey = "sgt.student.schedule.view";
  useEffect(() => {
    try {
      const view = localStorage.getItem(viewKey);
      setList(
        view
          ? view === "list"
          : window.matchMedia("(max-width: 760px)").matches,
      );
    } catch {}
  }, []);
  useEffect(() => {
    if (!active) panel.current?.close();
  }, [active]);
  function switchView(value: boolean) {
    setList(value);
    try {
      localStorage.setItem(viewKey, value ? "list" : "calendar");
    } catch {}
  }
  const labels = {
    planned: tr("Scheduled", "待上课"),
    done: tr("Present", "已出席"),
    late: tr("Late", "迟到"),
    absent: tr("Absent", "缺席"),
    pending: tr("Unmarked", "待点名"),
    cancelled: tr("Cancelled", "已取消"),
    appointment: tr("Appointment", "预约"),
  };
  const visible = entries.filter(
    (e) =>
      (!status || status === e.status) &&
      (!teacher || teacher === e.teacher) &&
      (!subject || subject === e.subject),
  );
  function entry(e: Entry) {
    return (
      <button
        type="button"
        key={e.id}
        data-lesson={e.id}
        data-state={e.status}
        className={styles.event}
        onClick={() => {
          setSelected(e.id);
          panel.current?.showModal();
        }}
      >
        {list && <strong>{e.day.slice(5)}</strong>}
        <b>{e.time}</b>
        <strong>{e.subject}</strong>
        <span>{e.teacher}</span>
        <span>{e.place}</span>
        <small>{labels[e.status]}</small>
      </button>
    );
  }
  const week =
    lang === "EN"
      ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
      : ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const filter = (
    label: string,
    value: string,
    update: (value: string) => void,
    values: string[],
  ) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => update(e.target.value)}
    >
      <option value="">{label}</option>
      {[...new Set(values.filter(Boolean))].map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  );
  return (
    <section
      id="calendar-tools"
      className={styles.planner}
      data-student={studentId}
    >
      <div className={styles.toolbar}>
        <div className={styles.row}>
          <a aria-label={tr("Previous month", "上月")} href={previous}>
            ‹
          </a>
          <strong>{month}</strong>
          <a aria-label={tr("Next month", "下月")} href={next}>
            ›
          </a>
          <a href={current}>{tr("Today", "今天")}</a>
        </div>
        <div className={styles.row}>
          <button aria-pressed={!list} onClick={() => switchView(false)}>
            {tr("Calendar", "月历")}
          </button>
          <button aria-pressed={list} onClick={() => switchView(true)}>
            {tr("List", "列表")}
          </button>
          <a href={upcoming}>{tr("Next 60 days", "未来60天")}</a>
          <button onClick={() => exportPanel.current?.showModal()}>
            {tr("Download PDF", "下载课表")}
          </button>
        </div>
      </div>
      <dialog className={styles.export} ref={exportPanel}>
        <button
          style={{ float: "right" }}
          aria-label={tr("Close", "关闭")}
          onClick={() => exportPanel.current?.close()}
        >
          ×
        </button>
        <h3>{tr("Download timetable", "下载课表")}</h3>
        {download}
      </dialog>
      <div className={styles.filters}>
        <select
          aria-label={tr("Status", "状态")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">{tr("All statuses", "全部状态")}</option>
          {Object.entries(labels).map(([key, value]) => (
            <option key={key} value={key}>
              {value}
            </option>
          ))}
        </select>
        {filter(
          tr("All teachers", "全部老师"),
          teacher,
          setTeacher,
          entries.map((e) => e.teacher),
        )}
        {filter(
          tr("All subjects", "全部科目"),
          subject,
          setSubject,
          entries.map((e) => e.subject),
        )}
        <span>
          {tr(visible.length + " entries", "共 " + visible.length + " 条")}
        </span>
        {(status || teacher || subject) && (
          <button
            onClick={() => {
              setTeacher("");
              setStatus("");
              setSubject("");
            }}
          >
            {tr("Reset", "重置")}
          </button>
        )}
      </div>
      {list ? (
        <div className={styles.list}>
          {visible.length ? (
            visible.map(entry)
          ) : (
            <p>
              {tr("No matching lessons this month", "本月暂无符合条件的课程")}
            </p>
          )}
        </div>
      ) : (
        <div className={styles.scroll}>
          <div className={styles.grid}>
            {week.map((w) => (
              <div className={styles.week} key={w}>
                {w}
              </div>
            ))}
            {days.map((d) => (
              <div
                key={d.date}
                className={styles.cell}
                data-out={!d.inMonth}
                data-today={d.date === today}
              >
                {d.inMonth ? (
                  <a
                    title={tr("Schedule", "排课") + " " + d.date}
                    href={
                      createHref +
                      "&quickStartAt=" +
                      d.date +
                      "T16%3A00#quick-schedule"
                    }
                  >
                    <b>{Number(d.date.slice(-2))}</b>
                    <span>＋</span>
                  </a>
                ) : (
                  Number(d.date.slice(-2))
                )}
                {visible.filter((e) => e.day === d.date).map(entry)}
              </div>
            ))}
          </div>
        </div>
      )}
      <dialog
        className={styles.drawer}
        ref={panel}
        onClose={(event) => {
          if (event.target === event.currentTarget) setSelected("");
        }}
        aria-label={tr("Lesson", "课次详情")}
      >
        {active && (
          <div key={active.id} data-session-ui={active.id}>
            <div className={styles.toolbar}>
              <strong>{labels[active.status]}</strong>
              <button
                aria-label={tr("Close", "关闭")}
                onClick={() => panel.current?.close()}
              >
                ×
              </button>
            </div>
            <h2>{active.subject}</h2>
            <p>{active.course}</p>
            <dl>
              {[
                [tr("Date", "日期"), active.day],
                [tr("Time", "时间"), active.time],
                [tr("Teacher", "老师"), active.teacher],
                [tr("Location", "地点"), active.place],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v || "—"}</dd>
                </div>
              ))}
            </dl>
            <div className={styles.actions}>{active.actions}</div>
          </div>
        )}
      </dialog>
    </section>
  );
}
