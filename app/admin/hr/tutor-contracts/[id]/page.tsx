import Link from "next/link";
import { notFound } from "next/navigation";
import { requireHrManager } from "@/lib/hr-access";
import { prisma } from "@/lib/prisma";
import {
  contractDetailSelect,
  getDraft,
  getSnapshot,
  openStatuses,
} from "@/lib/tutor-contracts/service";
import { buildSnapshot, SIGNATORY, STATUS } from "@/lib/tutor-contracts/terms";
import { Agreement, Notice, SignatureForm } from "../Agreement";
import DraftEditor from "../DraftEditor";
import { editDraftAction, managerResponseAction } from "../actions";
import styles from "../contract.module.css";

export default async function ContractAdminDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const actor = await requireHrManager();
  const { id } = await params;
  const [row, notice] = await Promise.all([
    prisma.tutorContract.findUnique({
      where: { id },
      select: contractDetailSelect,
    }),
    searchParams,
  ]);
  if (!row) notFound();
  const draft = getDraft(row.draft),
    snapshot = row.snapshot ? getSnapshot(row.snapshot) : buildSnapshot(draft);
  const writable = !actor.isObserver;
  const canCountersign =
    writable && row.status === "TUTOR_SIGNED" && actor.id === row.signerUserId;
  const events = (Array.isArray(row.events) ? row.events : []) as Array<{
    action: string;
    at: string;
    reason?: string;
  }>;
  return (
    <main className={styles.shell}>
      <header>
        <Link href="/admin/hr/tutor-contracts">
          ← Tutor recontracting / 导师续签
        </Link>
        <h1>{draft.tutor}</h1>
        <p>
          {STATUS[row.status as keyof typeof STATUS]}
          {row.expiryDate ? ` · ${row.effectiveDate} – ${row.expiryDate}` : ""}
        </p>
      </header>
      <Notice {...notice} />
      {row.status === "DRAFT" && writable ? (
        <section className={styles.panel}>
          <details>
            <summary>
              System source rates and subjects / 系统原费率及科目
            </summary>
            <p>
              Approved subjects on teacher profile / 老师档案科目 ·{" "}
              {draft.subjects.join(", ") || "Review / 待核对"}
            </p>
            {draft.sourceRates.map((r, i) => (
              <p key={i}>
                {[r.subject, r.course, r.level, r.mode]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · {r.currency} {r.amount}/h
              </p>
            ))}
            <p className={styles.small}>
              Review any missing teaching scope, including group rates. /
              请核对缺失的授课范围及小班费率。
            </p>
          </details>
          <DraftEditor
            key={row.revision}
            draft={draft}
            revision={row.revision}
            action={editDraftAction.bind(null, id)}
          />
        </section>
      ) : null}
      <div className={styles.actions}>
        <a className={styles.button} href={`/api/hr/tutor-contracts/${id}`}>
          {row.status === "COMPLETE"
            ? "Download signed agreement / 下载签署件"
            : "Open agreement PDF / 查看合同 PDF"}
        </a>
      </div>
      <Agreement snapshot={snapshot} />
      {canCountersign && row.snapshotHash ? (
        <SignatureForm
          action={managerResponseAction.bind(null, id, "company-sign")}
          expectedName={SIGNATORY}
          revision={row.revision}
          hash={row.snapshotHash}
          company
        />
      ) : null}
      {writable && openStatuses.includes(row.status) ? (
        <details className={styles.panel}>
          <summary>Withdraw agreement / 撤回合同</summary>
          <form
            className={styles.stack}
            action={managerResponseAction.bind(null, id, "withdraw")}
          >
            <input type="hidden" name="revision" value={row.revision} />
            <label>
              Reason / 撤回原因
              <textarea name="reason" required rows={2} maxLength={1000} />
            </label>
            <button>Withdraw this version / 撤回此版本</button>
          </form>
        </details>
      ) : null}
      <section className={styles.panel}>
        <h2>Activity / 签署记录</h2>
        <ul>
          {events.map((e, i) => (
            <li key={i}>
              {e.action} ·{" "}
              {new Date(e.at).toLocaleString("en-SG", {
                timeZone: "Asia/Singapore",
              })}
              {e.reason ? ` · ${e.reason}` : ""}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
