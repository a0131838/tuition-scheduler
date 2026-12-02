import Link from "next/link";
import { requireTeacher } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { contractListSelect, getDraft } from "@/lib/tutor-contracts/service";
import { STATUS } from "@/lib/tutor-contracts/terms";
import styles from "@/app/admin/hr/tutor-contracts/contract.module.css";

export default async function MyContracts() {
  const actor = await requireTeacher();
  const rows = actor.teacherId
    ? await prisma.tutorContract.findMany({
        where: {
          tutorUserId: actor.id,
          teacherId: actor.teacherId,
          status: { not: "DRAFT" },
          snapshotHash: { not: null },
        },
        select: contractListSelect,
        orderBy: { updatedAt: "desc" },
      })
    : [];
  return (
    <main className={styles.shell}>
      <header>
        <h1>My Contracts / 我的合同</h1>
        <p className={styles.lead}>
          Review your agreement and teaching rates, sign, or request a
          correction. / 查看个人合同和费率、签字或退回核对。
        </p>
      </header>
      {rows.length ? (
        rows.map((row) => (
          <section key={row.id} className={styles.panel}>
            <h2>{getDraft(row.draft).tutor}</h2>
            <p>
              {STATUS[row.status as keyof typeof STATUS]}
              {row.expiryDate ? ` · ${row.expiryDate}` : ""}
            </p>
            <Link
              className={styles.button}
              href={`/teacher/contracts/${row.id}`}
            >
              Open agreement / 打开合同
            </Link>
          </section>
        ))
      ) : (
        <p>
          No agreements have been issued to your account. /
          当前账号暂无已发合同。
        </p>
      )}
    </main>
  );
}
