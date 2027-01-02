import { getLang } from "@/lib/i18n";
import { requireAdmin } from "@/lib/auth";
import {
  buildCalendarDays,
  choose,
  fmtHHMM,
  fmtYMD,
  loadMonthlyScheduleData,
  monthKey,
  parseMonth,
  resolveSessionStudentsForMonthlySchedule,
  scheduleTotals,
  teacherScheduleTotals,
} from "./_lib";
import TeacherSummary from "./TeacherSummary";
import ClassTypeBadge from "@/app/_components/ClassTypeBadge";
import { getMonthlySchedulingCampaign } from "@/lib/monthly-scheduling";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type CalendarItem = {
  id: string;
  startAt: Date;
  endAt: Date;
  teacher: { id: string; name: string };
  courseText: string;
  capacity: number;
  placeText: string;
  students: string[];
  classId: string;
};

export default async function MonthlyScheduleReportPage({
  searchParams,
}: {
  searchParams?: Promise<{ month?: string; teacherId?: string; campusId?: string }>;
}) {
  await requireAdmin();
  const lang = await getLang();
  const sp = await searchParams;
  const month = sp?.month ?? monthKey(new Date());
  const teacherId = sp?.teacherId ?? "";
  const campusId = sp?.campusId ?? "";
  const [data, monthlySchedulingCampaign] = await Promise.all([
    loadMonthlyScheduleData({ month, teacherId, campusId }),
    getMonthlySchedulingCampaign(month),
  ]);

  if (!data) {
    return (
      <div>
        <h2>{choose(lang, "Monthly Schedule Calendar", "月课表总览")}</h2>
        <div style={{ color: "#b00" }}>
          {choose(lang, "Invalid month format. Use YYYY-MM.", "月份格式错误，请使用 YYYY-MM。")}
        </div>
      </div>
    );
  }

  const { range, teachers, campuses, sessions } = data;
  const parsedMonth = parseMonth(month);
  const monthDate = parsedMonth ? new Date(parsedMonth.year, parsedMonth.month - 1, 1) : new Date(range.start);
  const prevMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1);
  const nextMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1);
  const calendarDays = buildCalendarDays(monthDate);

  const itemsByDay = new Map<string, CalendarItem[]>();
  const studentSet = new Set<string>();

  for (const s of sessions) {
    const resolved = resolveSessionStudentsForMonthlySchedule(s);
    if (resolved.hidden) continue;

    const dateKey = fmtYMD(new Date(s.startAt));
    const students = resolved.students;

    for (const studentName of students) studentSet.add(studentName);

    const courseText = [s.class.course.name, s.class.subject?.name, s.class.level?.name].filter(Boolean).join(" / ");
    const item: CalendarItem = {
      id: s.id,
      startAt: s.startAt,
      endAt: s.endAt,
      teacher: s.teacher ?? s.class.teacher,
      courseText,
      capacity: s.class.capacity,
      placeText: `${s.class.campus.name}${s.class.room ? ` / ${s.class.room.name}` : ""}`,
      students,
      classId: s.classId,
    };

    if (!itemsByDay.has(dateKey)) itemsByDay.set(dateKey, []);
    itemsByDay.get(dateKey)!.push(item);
  }

  const visible = Array.from(itemsByDay.values()).flat();
  const totals = scheduleTotals(visible);
  const teacherRows = teacherScheduleTotals(visible);
  const scheduledIds = new Set(teacherRows.map((row) => row.id));
  const withoutSessions = teachers.filter((t) => (!teacherId || t.id === teacherId) && !scheduledIds.has(t.id));
  const hoursLabel = choose(lang, "Total hours", "总小时数");
  const baseParams = new URLSearchParams();
  baseParams.set("month", month);
  if (teacherId) baseParams.set("teacherId", teacherId);
  if (campusId) baseParams.set("campusId", campusId);

  const csvHref = `/admin/reports/monthly-schedule/export/csv?${baseParams.toString()}`;
  const pdfHref = `/admin/reports/monthly-schedule/export/pdf?${baseParams.toString()}`;

  const prevParams = new URLSearchParams(baseParams);
  prevParams.set("month", monthKey(prevMonth));
  const nextParams = new URLSearchParams(baseParams);
  nextParams.set("month", monthKey(nextMonth));

  return (
    <div>
      <div
        style={{
          border: "1px solid #dbeafe",
          background: "linear-gradient(135deg, #eff6ff 0%, #fff 100%)",
          borderRadius: 16,
          padding: 16,
          marginBottom: 14,
          display: "grid",
          gap: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#2563eb", marginBottom: 4 }}>Monthly Schedule / 月课表总览</div>
          <h2>{choose(lang, "Monthly Schedule Calendar", "月课表总览")}</h2>
          <div style={{ color: "#475569", marginTop: 6 }}>
            {choose(
              lang,
              "Pick the month and optional teacher/campus first, then use the calendar for scan-and-compare work.",
              "先选月份和可选的老师/校区，再用月历做整体扫读和对比。"
            )}
          </div>
        </div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
          <div style={{ border: "1px solid #bfdbfe", borderRadius: 12, background: "#fff", padding: 12 }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>{choose(lang, "Sessions", "课次数")}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{totals.count}</div>
            <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid #dbeafe", fontSize: 12, color: "#475569" }}>
              {hoursLabel}
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: "#1d4ed8" }}>{totals.hours}</div>
          </div>
          <div style={{ border: "1px solid #f6c77a", borderRadius: 12, background: "#fffaf0", padding: 12 }}>
            <div style={{ fontSize: 12, color: "#7c4a05" }}>{choose(lang, "Confirmed demand not scheduled", "已确认但未排课")}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{monthlySchedulingCampaign?.items.filter((row) => ["SUBMITTED", "NEEDS_CLARIFICATION", "MATCHED", "TEACHER_EXCEPTION"].includes(row.status) && row.intent !== "PAUSE").length ?? 0}</div>
            <a href={`/admin/monthly-scheduling?month=${month}`} style={{ fontSize: 12 }}>{choose(lang, "Open confirmation desk", "打开排课确认")}</a>
          </div>
          <div style={{ border: "1px solid #b7e2c8", borderRadius: 12, background: "#f2fbf5", padding: 12 }}>
            <div style={{ fontSize: 12, color: "#17663a" }}>{choose(lang, "Scheduling items completed", "排课确认已完成")}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{monthlySchedulingCampaign?.items.filter((row) => row.status === "SCHEDULED").length ?? 0}</div>
          </div>
          <div style={{ border: "1px solid #bfdbfe", borderRadius: 12, background: "#fff", padding: 12 }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>{choose(lang, "Teachers", "老师数")}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{teacherRows.length}</div>
          </div>
          <div style={{ border: "1px solid #bfdbfe", borderRadius: 12, background: "#fff", padding: 12 }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>{choose(lang, "Students", "学生数")}</div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{studentSet.size}</div>
          </div>
        </div>
      </div>
      <div style={{ marginBottom: 10, color: "#666" }}>
        {choose(
          lang,
          "Overview of all sessions in this month across all teachers and students.",
          "展示本月全部老师与学生的课程总览。"
        )}
      </div>

      <div
        style={{
          position: "sticky",
          top: 12,
          zIndex: 5,
          border: "1px solid #dbeafe",
          background: "rgba(255,255,255,0.96)",
          backdropFilter: "blur(8px)",
          borderRadius: 14,
          padding: 10,
          marginBottom: 14,
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <a href="#monthly-schedule-filters">{choose(lang, "Filters", "筛选")}</a>
        <a href="#monthly-teacher-summary">{choose(lang, "By teacher", "按老师汇总")}</a>
        <a href="#monthly-schedule-calendar">{choose(lang, "Calendar", "月历")}</a>
      </div>

      <div id="monthly-schedule-filters" style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 12, background: "#fafafa", marginBottom: 10, scrollMarginTop: 96 }}>
        <form method="GET" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label>
            {choose(lang, "Month", "月份")}:
            <input name="month" type="month" defaultValue={month} style={{ marginLeft: 6 }} />
          </label>
          <label>
            {choose(lang, "Teacher", "老师")}:
            <select name="teacherId" defaultValue={teacherId} style={{ marginLeft: 6 }}>
              <option value="">{choose(lang, "All", "全部")}</option>
              {teachers.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {choose(lang, "Campus", "校区")}:
            <select name="campusId" defaultValue={campusId} style={{ marginLeft: 6 }}>
              <option value="">{choose(lang, "All", "全部")}</option>
              {campuses.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" data-apply-submit="1">{choose(lang, "Apply", "应用")}</button>
          <a href={csvHref}>{choose(lang, "Export CSV", "导出CSV")}</a>
          <a href={pdfHref}>{choose(lang, "Export PDF", "导出PDF")}</a>
        </form>
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
        <a href={`/admin/reports/monthly-schedule?${prevParams.toString()}`}>
          &lt;&lt; {choose(lang, "Prev Month", "上月")}
        </a>
        <b>{month}</b>
        <a href={`/admin/reports/monthly-schedule?${nextParams.toString()}`}>
          {choose(lang, "Next Month", "下月")} &gt;&gt;
        </a>
      </div>

      <div style={{ marginBottom: 12, color: "#444" }}>
        {choose(lang, "Sessions", "课次数")}: <b>{totals.count}</b> | {hoursLabel}: <b>{totals.hours}</b> |{" "}
        {choose(lang, "Teachers", "老师数")}: <b>{teacherRows.length}</b> |{" "}
        {choose(lang, "Students", "学生数")}: <b>{studentSet.size}</b>
      </div>

      <TeacherSummary
        lang={lang}
        month={month}
        params={baseParams}
        rows={teacherRows}
        totals={totals}
        withoutSessions={withoutSessions}
      />

      <table id="monthly-schedule-calendar" cellPadding={6} style={{ borderCollapse: "collapse", width: "100%", scrollMarginTop: 96 }}>
        <thead>
          <tr style={{ background: "#f5f5f5" }}>
            {WEEKDAYS.map((wd) => (
              <th key={wd} align="left">
                {wd}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }).map((_, rowIdx) => (
            <tr key={`row-${rowIdx}`}>
              {calendarDays.slice(rowIdx * 7, rowIdx * 7 + 7).map((d) => {
                const key = fmtYMD(d.date);
                const dayItems = itemsByDay.get(key) ?? [];
                const topItems = dayItems.slice(0, 6);
                const extraItems = dayItems.slice(6);
                return (
                  <td
                    key={key}
                    style={{
                      border: "1px solid #eee",
                      verticalAlign: "top",
                      height: 170,
                      width: `${100 / 7}%`,
                      background: d.inMonth ? "#fff" : "#fafafa",
                    }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, justifyContent: "space-between", marginBottom: 6 }}>
                      <b style={{ color: d.inMonth ? "#222" : "#aaa" }}>{d.date.getDate()}</b>
                      <span style={{ fontSize: 12, color: "#666" }}>
                        {dayItems.length} {choose(lang, "Sessions", "课次")}
                        {dayItems.length > 0 && (
                          <span style={{ whiteSpace: "nowrap" }}> · {scheduleTotals(dayItems).hours}{lang === "ZH" ? " 小时" : "h"}</span>
                        )}
                      </span>
                    </div>
                    <div style={{ display: "grid", gap: 6 }}>
                      {topItems.map((it) => (
                        <a
                          key={it.id}
                          href={`/admin/classes/${it.classId}/sessions`}
                          style={{
                            display: "block",
                            fontSize: 12,
                            lineHeight: 1.25,
                            padding: 6,
                            border: "1px solid #e8e8e8",
                            borderRadius: 6,
                            background: "#fcfcfc",
                            color: "#222",
                          }}
                        >
                          <div style={{ fontWeight: 700 }}>
                            {fmtHHMM(new Date(it.startAt))}-{fmtHHMM(new Date(it.endAt))}
                          </div>
                          <div>{it.teacher.name}</div>
                          <div style={{ color: "#444", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <ClassTypeBadge capacity={it.capacity} compact />
                            <span>{it.courseText}</span>
                          </div>
                          <div style={{ color: "#666" }}>{it.placeText}</div>
                          <div style={{ color: "#0a7" }}>
                            {choose(lang, "Students", "学生")}: {it.students.length > 0 ? it.students.join(", ") : "-"}
                          </div>
                        </a>
                      ))}
                      {extraItems.length > 0 && (
                        <details>
                          <summary style={{ fontSize: 12, color: "#666", cursor: "pointer" }}>
                            +{extraItems.length} {choose(lang, "more sessions", "更多课次")}
                          </summary>
                          <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                            {extraItems.map((it) => (
                              <a
                                key={it.id}
                                href={`/admin/classes/${it.classId}/sessions`}
                                style={{
                                  display: "block",
                                  fontSize: 12,
                                  lineHeight: 1.25,
                                  padding: 6,
                                  border: "1px solid #e8e8e8",
                                  borderRadius: 6,
                                  background: "#fcfcfc",
                                  color: "#222",
                                }}
                              >
                                <div style={{ fontWeight: 700 }}>
                                  {fmtHHMM(new Date(it.startAt))}-{fmtHHMM(new Date(it.endAt))}
                                </div>
                                <div>{it.teacher.name}</div>
                                <div style={{ color: "#444", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                                  <ClassTypeBadge capacity={it.capacity} compact />
                                  <span>{it.courseText}</span>
                                </div>
                                <div style={{ color: "#666" }}>{it.placeText}</div>
                                <div style={{ color: "#0a7" }}>
                                  {choose(lang, "Students", "学生")}: {it.students.length > 0 ? it.students.join(", ") : "-"}
                                </div>
                              </a>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
