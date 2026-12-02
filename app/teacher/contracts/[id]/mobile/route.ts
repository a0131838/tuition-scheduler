import { getCurrentUser } from "@/lib/auth";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
    return new Response(null, { status: 404 });
  }
  const destination = `/teacher/contracts/${id}?device=phone`;
  const actor = await getCurrentUser();
  return new Response(null, {
    status: 303,
    headers: {
      location: actor
        ? destination
        : `/admin/login?next=${encodeURIComponent(destination)}`,
      "cache-control": "private, no-store",
    },
  });
}
