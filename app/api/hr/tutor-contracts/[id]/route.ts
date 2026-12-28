import { canDownloadAsReviewer } from "@/lib/tutor-contracts/tracking";
import { getCurrentUser } from "@/lib/auth";
import { canManageHr } from "@/lib/hr-access";
import { prisma } from "@/lib/prisma";
import {
  canTutorRead,
  contractDetailSelect,
  getDraft,
  getSnapshot,
} from "@/lib/tutor-contracts/service";
import { buildSnapshot, STATUS } from "@/lib/tutor-contracts/terms";
import { renderTutorAgreement } from "@/lib/tutor-contracts/pdf";

export const runtime = "nodejs";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getCurrentUser();
  if (!actor) return new Response(null, { status: 401 });
  const { id } = await params;
  const row = await prisma.tutorContract.findUnique({
    where: { id },
    select: contractDetailSelect,
  });
  if (!row || (!canTutorRead(row, actor) && !canDownloadAsReviewer(actor, row.status) && !(await canManageHr(actor))))
    return new Response(null, { status: 404 });
  let bytes: Uint8Array;
  if (row.status === "COMPLETE") {
    const archive = await prisma.tutorContract.findUnique({
      where: { id },
      select: { finalPdf: true },
    });
    if (!archive?.finalPdf) return new Response(null, { status: 404 });
    bytes = archive.finalPdf;
  } else {
    const snapshot = row.snapshot
      ? getSnapshot(row.snapshot)
      : buildSnapshot(getDraft(row.draft));
    bytes = await renderTutorAgreement(snapshot, {
      id,
      previewStatus: STATUS[row.status as keyof typeof STATUS].split(" / ")[0],
      hash: row.snapshotHash,
      tutorName: row.tutorSignedName,
      tutorAt: row.tutorSignedAt,
    });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${row.status === "COMPLETE" ? "attachment" : "inline"}; filename="tutor-agreement-${row.id}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
