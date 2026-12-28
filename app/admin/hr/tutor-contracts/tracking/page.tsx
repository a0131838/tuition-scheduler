import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canManageHr } from "@/lib/hr-access";
import { prisma } from "@/lib/prisma";
import { getDraft, listTutorSources } from "@/lib/tutor-contracts/service";
import { groupByTutor, isRenewalReviewer, trackingPath } from "@/lib/tutor-contracts/tracking";
import styles from "../contract.module.css";
import css from "./tracking.module.css";

const stages: Record<string, string> = {
  NONE: "Not created / 未生成",
  DRAFT: "Draft / 草稿未发签",
  SENT: "Awaiting tutor / 待老师签",
  TUTOR_SIGNED: "Awaiting company / 待公司签",
  COMPLETE: "Signed / 已完成",
  VOID: "Withdrawn / 撤回未重建",
  RETURNED: "Returned / 退回待核对",
};

export default async function Tracking({ searchParams }: {
  searchParams: Promise<{ stage?: string; q?: string }>
}) {
  const actor = await getCurrentUser();
  if (!actor || (!isRenewalReviewer(actor) && !(await canManageHr(actor)))) notFound();
  const [sources, rows, params] = await Promise.all([
    listTutorSources(),
    prisma.tutorContract.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, teacherId: true, status: true, draft: true, events: true,
        expiryDate: true, createdAt: true, tutorSignedAt: true, companySignedAt: true },
    }),
    searchParams,
  ]);
  const history = groupByTutor(rows);
  const q = String(params.q ?? "").trim().slice(0, 100);
  const stage = Object.hasOwn(stages, params.stage ?? "") ? params.stage : "";
  const tutors = sources.filter(s => !s.issue || history.has(s.id))
    .filter(s => [s.name, s.code, s.user?.split("@")[0]].join(" ").toLowerCase().replace(/\s/g,"")
      .includes(q.toLowerCase().replace(/\s/g,"")))
    .map(s => {
      const contracts = history.get(s.id) ?? [];
      return { ...s, contracts, status: contracts[0]?.status ?? "NONE" };
    });
  const date = (d: Date | null) => d?.toLocaleDateString("en-GB", { timeZone: "Asia/Singapore" }) ?? "—";
  function record(row: typeof rows[number]) {
    const events = Array.isArray(row.events) ? row.events : [];
    const reason = [...events].reverse().find(e => e && typeof e === "object" &&
      !Array.isArray(e) && e.reason) as { reason?: string } | undefined;
    return <div key={row.id} className={css.record}>
      <strong>{stages[row.status]} · {date(row.createdAt)}</strong>
      <div>Tutor signed / 老师签署 {date(row.tutorSignedAt)} · Company / 公司签署 {date(row.companySignedAt)}</div>
      <div>Expiry / 到期 {row.expiryDate || "—"}</div>
      {["VOID","RETURNED"].includes(row.status) && <div>Reason / 原因 · {reason?.reason || "—"}</div>}
      <details><summary>Hourly rates / 合同课酬</summary>
        {getDraft(row.draft).rates.map((r,i) => <div key={i}>
          {[r.subject,r.course,r.level,r.mode].filter(Boolean).join(" · ")} · {r.currency} {r.amount}/h
        </div>)}
      </details>
      {row.status === "COMPLETE" && <a href={`/api/hr/tutor-contracts/${row.id}`}>Download signed PDF / 下载已签合同</a>}
    </div>;
  }
  return <main className={styles.shell}>
    <header>
      <Link href={isRenewalReviewer(actor) ? "/admin/finance/workbench" : "/admin/hr/tutor-contracts"}>← Back / 返回</Link>
      <h1>Tutor Recontracting / 导师续签跟进</h1>
      <p className={styles.lead}>Read only · Latest record per tutor / 只读，按每位导师最新创建的合同统计</p>
    </header>
    <form className={css.search}>
      <input name="q" defaultValue={q} aria-label="Tutor / 导师" placeholder="Name or tutor code / 姓名或编号" />
      <button className={styles.button}>Search / 查询</button>
    </form>
    <nav className={css.filters}>
      {Object.entries({ "": "All / 全部", ...stages }).map(([key,label]) =>
        <Link key={key} aria-current={stage === key ? "page" : undefined}
          href={trackingPath + "?" + new URLSearchParams({ stage: key, q })}>
          {label}<b>{tutors.filter(t => !key || t.status === key).length}</b>
        </Link>)}
    </nav>
    {!tutors.some(t => !stage || t.status === stage) && <p>No results / 暂无记录</p>}
    {tutors.filter(t => !stage || t.status === stage).map(t =>
      <section key={t.id} className={styles.panel}>
        <h2>{t.name} · {t.code}</h2>
        {t.contracts.length ? record(t.contracts[0]) : stages.NONE}
        {t.contracts.length > 1 && <details><summary>Earlier agreements / 历史合同 ({t.contracts.length-1})</summary>
          {t.contracts.slice(1).map(record)}</details>}
      </section>)}
  </main>;
}
