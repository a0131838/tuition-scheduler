import type { Lang } from "@/lib/i18n";
import { choose, type scheduleTotals, type teacherScheduleTotals } from "./_lib";

type Props = {
  lang: Lang;
  month: string;
  params: URLSearchParams;
  rows: ReturnType<typeof teacherScheduleTotals>;
  totals: ReturnType<typeof scheduleTotals>;
  withoutSessions: { id: string; name: string }[];
};

export default function TeacherSummary({ lang, month, params, rows, totals, withoutSessions }: Props) {
  const title = choose(lang, "By teacher", "按老师汇总");
  const selected = params.get("teacherId");
  const maxHours = rows[0]?.hours ?? 0;
  function href(id?: string) {
    const query = new URLSearchParams(params);
    if (id) query.set("teacherId", id);
    else query.delete("teacherId");
    return `/admin/reports/monthly-schedule?${query}#${id ? "monthly-schedule-calendar" : "monthly-teacher-summary"}`;
  }

  return (
    <details id="monthly-teacher-summary" open style={{ border: "1px solid #dbeafe", borderRadius: 12, marginBottom: 16, scrollMarginTop: 100, background: "#fff" }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, padding: "12px 14px", color: "#1e3a8a" }}>
        {title} · {month}
      </summary>
      {selected && (
        <a href={href()} style={{ margin: "0 14px 10px" }}>{choose(lang, "Show all teachers", "查看全部老师")}</a>
      )}
      {rows.length ? (
        <table aria-label={title} cellPadding={8} style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: 14, fontVariantNumeric: "tabular-nums" }}>
          <thead style={{ color: "#475569", background: "#f8fafc", fontSize: 12 }}>
            <tr>
              <th scope="col" align="left" style={{ width: "38%", paddingLeft: 14 }}>{choose(lang, "Teacher", "老师")}</th>
              <th scope="col" align="right" style={{ width: "23%" }}>{choose(lang, "Sessions", "课次数")}</th>
              <th scope="col" align="right" style={{ paddingRight: 14 }} aria-sort="descending">{choose(lang, "Total hours", "总小时数")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} style={{ borderTop: "1px solid #eef2f7" }}>
                <th scope="row" align="left" style={{ paddingLeft: 14, overflowWrap: "anywhere" }}>
                  <a href={href(row.id)} style={{ display: "inline", border: 0, padding: 0, background: "none", boxShadow: "none", fontSize: 14, color: "#1d4ed8", textDecoration: "underline", textUnderlineOffset: 3 }}>
                    {row.name}
                  </a>
                </th>
                <td align="right">{row.count}</td>
                <td style={{ paddingRight: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
                    <div aria-hidden="true" style={{ background: "#eff6ff", maxWidth: 180, flex: 1, borderRadius: 4 }}>
                      <div style={{ width: `${maxHours ? 100 * row.hours / maxHours : 0}%`, height: 6, borderRadius: 4, background: "#6095ef" }} />
                    </div>
                    <b style={{ minWidth: "6ch", textAlign: "right" }}>{row.hours}</b>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot style={{ background: "#eff6ff", color: "#1e3a8a", fontWeight: 700 }}>
            <tr>
              <th scope="row" align="left" style={{ paddingLeft: 14 }}>{choose(lang, "Total", "合计")}</th>
              <td align="right">{totals.count}</td>
              <td align="right" style={{ paddingRight: 14 }}>{totals.hours}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <div style={{ padding: "0 14px 12px", color: "#475569" }}>{choose(lang, "No sessions for these filters.", "当前筛选条件下没有课次。")}</div>
      )}
      {withoutSessions.length > 0 && (
        <details style={{ padding: "10px 14px", color: "#475569", fontSize: 13 }}>
          <summary style={{ cursor: "pointer" }}>
            {choose(lang, "No sessions in this view", "当前范围内无课的老师")} ({withoutSessions.length})
          </summary>
          <div style={{ marginTop: 8, lineHeight: 1.8, overflowWrap: "anywhere" }}>
            {withoutSessions.map((teacher) => teacher.name).join(" · ")}
          </div>
        </details>
      )}
    </details>
  );
}
