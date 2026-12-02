import Link from "next/link";
import QRCode from "qrcode";
import PhoneSigning from "../PhoneSigning";
import { notFound } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  canTutorRead,
  contractDetailSelect,
  getDraft,
  getSnapshot,
} from "@/lib/tutor-contracts/service";
import { STATUS } from "@/lib/tutor-contracts/terms";
import {
  Agreement,
  Notice,
  SignatureForm,
} from "@/app/admin/hr/tutor-contracts/Agreement";
import { tutorResponseAction } from "@/app/admin/hr/tutor-contracts/actions";
import styles from "@/app/admin/hr/tutor-contracts/contract.module.css";

export default async function MyContract({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string; device?: string }>;
}) {
  const actor = await requireTeacher();
  const { id } = await params;
  const [row, notice] = await Promise.all([
    prisma.tutorContract.findUnique({
      where: { id },
      select: contractDetailSelect,
    }),
    searchParams,
  ]);
  if (!row || !canTutorRead(row, actor) || !row.snapshotHash) notFound();
  const draft = getDraft(row.draft);
  const pending = row.status === "SENT" && !actor.isObserver;
  const phonePath = `/teacher/contracts/${id}/mobile`;
  const qr =
    pending && notice.device !== "phone"
      ? await QRCode.toDataURL(
          new URL(
            phonePath,
            process.env.NEXT_PUBLIC_APP_URL || "https://sgtmanage.com",
          ).href,
          {
            width: 448,
            errorCorrectionLevel: "M",
          },
        )
      : null;
  return (
    <main className={styles.shell}>
      <header>
        <Link href="/teacher/contracts">← My Contracts / 我的合同</Link>
        <h1>{draft.tutor}</h1>
        <p>
          {STATUS[row.status as keyof typeof STATUS]}
          {row.expiryDate ? ` · ${row.effectiveDate} – ${row.expiryDate}` : ""}
        </p>
      </header>
      <Notice {...notice} />
      <a className={styles.button} href={`/api/hr/tutor-contracts/${id}`}>
        {row.status === "COMPLETE"
          ? "Download signed agreement / 下载签署件"
          : "Open agreement PDF / 查看合同 PDF"}
      </a>
      {qr ? <PhoneSigning id={id} qr={qr} phonePath={phonePath} /> : null}
      {pending && notice.device === "phone" ? (
        <a href="#tutor-signature">Go to signature / 前往签署</a>
      ) : null}
      <Agreement snapshot={getSnapshot(row.snapshot)} open />
      {pending ? (
        <>
          <SignatureForm
            action={tutorResponseAction.bind(null, id, "tutor-sign")}
            expectedName={draft.tutor}
            revision={row.revision}
            hash={row.snapshotHash}
          />
          <details className={styles.panel}>
            <summary>Request a correction / 退回核对</summary>
            <form
              className={styles.stack}
              action={tutorResponseAction.bind(null, id, "return")}
            >
              <input type="hidden" name="revision" value={row.revision} />
              <label>
                What should be checked? / 请写明要核对什么
                <textarea name="reason" required rows={3} maxLength={1000} />
              </label>
              <button>Return to HR / 退回 HR</button>
            </form>
          </details>
        </>
      ) : null}
    </main>
  );
}
