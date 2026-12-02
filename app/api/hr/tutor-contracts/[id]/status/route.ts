import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canTutorRead } from "@/lib/tutor-contracts/service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const headers = { "cache-control": "private, no-store" };
  const actor = await getCurrentUser();
  if (!actor) return new Response(null, { status: 401, headers });

  const { id } = await params;
  const row = await prisma.tutorContract.findUnique({
    where: { id },
    select: {
      tutorUserId: true,
      teacherId: true,
      status: true,
      snapshotHash: true,
    },
  });
  if (!row || !canTutorRead(row, actor)) {
    return new Response(null, { status: 404, headers });
  }

  return Response.json({ status: row.status }, { headers });
}
