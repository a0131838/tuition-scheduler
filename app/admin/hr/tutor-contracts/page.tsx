import Link from "next/link";
import { requireHrManager } from "@/lib/hr-access";
import { prisma } from "@/lib/prisma";
import {
  contractListSelect,
  getDraft,
  listTutorSources,
  openStatuses,
} from "@/lib/tutor-contracts/service";
import { STATUS } from "@/lib/tutor-contracts/terms";
import { createDraftsAction, issueAction } from "./actions";
import { Notice } from "./Agreement";
import styles from "./contract.module.css";

export default async function TutorContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const actor = await requireHrManager();
  const [sources, rows, notice] = await Promise.all([
    listTutorSources(),
    prisma.tutorContract.findMany({
      select: contractListSelect,
      orderBy: { updatedAt: "desc" },
    }),
    searchParams,
  ]);
  const open = new Set(
    rows
      .filter((row) => openStatuses.includes(row.status))
      .map((row) => row.teacherId),
  );
  return (
    <main className={styles.shell}>
      <header>
        <Link href="/admin/hr">← HR Workspace / 人事工作台</Link>
        <p><Link href="/admin/hr/tutor-contracts/tracking">Track renewals / 查看续签进度 →</Link></p>
        <h1>Tutor recontracting / 导师续签</h1>
        <p className={styles.lead}>
          Review subjects and contractual hourly fees, then publish the
          agreement to each tutor’s account. Tutors sign first and Jasmine
          countersigns.
        </p>
      </header>
      <Notice {...notice} />
      <section className={`${styles.panel} ${styles.table}`}>
        <h2>Contracts / 合同状态</h2>
        {rows.length ? (
          <form action={issueAction} className={styles.stack}>
            <table>
              <thead>
                <tr>
                  <th>Issue / 发签</th>
                  <th>Tutor / 导师</th>
                  <th>Status / 状态</th>
                  <th>Expiry / 到期日</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.status === "DRAFT" && !actor.isObserver ? (
                        <input
                          type="checkbox"
                          name="contract"
                          value={`${row.id}:${row.revision}`}
                          aria-label={`Issue ${getDraft(row.draft).tutor}`}
                        />
                      ) : null}
                    </td>
                    <td>
                      <Link href={`/admin/hr/tutor-contracts/${row.id}`}>
                        {getDraft(row.draft).tutor}
                      </Link>
                    </td>
                    <td>{STATUS[row.status as keyof typeof STATUS]}</td>
                    <td>{row.expiryDate || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!actor.isObserver && rows.some((row) => row.status === "DRAFT") ? (
              <>
                <label>
                  <input type="checkbox" name="reviewed" value="yes" required />
                  I reviewed the selected PDFs, rates, registered company
                  details and contractor eligibility. /
                  已核对所选合同、费率、注册资料及承包者资格。
                </label>
                <button>
                  Publish selected to My Contracts / 向选中导师发签
                </button>
              </>
            ) : null}
          </form>
        ) : (
          <p className={styles.small}>
            No agreements prepared yet / 暂无合同。
          </p>
        )}
      </section>
      <section className={`${styles.panel} ${styles.table}`}>
        <h2>
          Current teaching roster and configured rates / 当前老师名单和系统费率
        </h2>
        <form action={createDraftsAction} className={styles.stack}>
          <table>
            <thead>
              <tr>
                <th>Draft / 草稿</th>
                <th>Tutor / 导师</th>
                <th>Teaching subjects / 授课科目</th>
                <th>Configured rates / 系统费率</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id}>
                  <td>
                    {!source.issue &&
                    !open.has(source.id) &&
                    !actor.isObserver ? (
                      <input
                        name="teacher"
                        type="checkbox"
                        value={source.id}
                        aria-label={`Prepare ${source.name}`}
                      />
                    ) : null}
                  </td>
                  <td>
                    {source.name}
                    {source.code ? ` · ${source.code}` : ""}
                    <div className={styles.small}>{source.user}</div>
                    <div className={styles.small}>
                      {source.issue ||
                        (open.has(source.id)
                          ? "Open agreement exists / 已有处理中合同"
                          : "")}
                    </div>
                  </td>
                  <td>{source.subjects.join(", ") || "Review / 待核对"}</td>
                  <td>
                    {source.rates.length
                      ? source.rates.map((r, i) => (
                          <div key={i}>
                            {[r.subject, r.course, r.level, r.mode]
                              .filter(Boolean)
                              .join(" · ")}{" "}
                            · {r.currency} {r.amount}/h
                            {Number(r.amount) <= 0 ? " · Review / 待核对" : ""}
                          </div>
                        ))
                      : "No documented rate. Enter the agreed amounts in the draft. / 暂无系统费率，可在草稿手填。"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!actor.isObserver ? (
            <button>
              Create drafts for selected tutors / 为选中导师生成草稿
            </button>
          ) : null}
        </form>
      </section>
    </main>
  );
}
