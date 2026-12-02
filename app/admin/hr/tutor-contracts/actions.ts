"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { requireHrManager } from "@/lib/hr-access";
import {
  createTutorDrafts,
  editTutorDraft,
  issueTutorContracts,
  respondTutorContract,
} from "@/lib/tutor-contracts/service";

const base = "/admin/hr/tutor-contracts";
const detailPath = (id: string) => `${base}/${encodeURIComponent(id)}`;
const value = (form: FormData, field: string) => String(form.get(field) ?? "");
const message = (error: unknown) =>
  error instanceof Error &&
  !error.message.includes("prisma.") &&
  !(error instanceof Prisma.PrismaClientKnownRequestError) &&
  !(error instanceof Prisma.PrismaClientValidationError)
    ? error.message
    : "The operation could not be completed. Reload and try again.";

export async function createDraftsAction(form: FormData) {
  const actor = await requireHrManager();
  let url: string;
  try {
    const count = await createTutorDrafts(
      actor.id,
      form.getAll("teacher").map(String),
    );
    url = `${base}?message=${encodeURIComponent(`Created ${count} draft(s).`)}`;
  } catch (error) {
    url = `${base}?error=${encodeURIComponent(message(error))}`;
  }
  redirect(url);
}

export async function editDraftAction(id: string, form: FormData) {
  const actor = await requireHrManager();
  let url: string;
  try {
    await editTutorDraft(actor.id, id, Number(value(form, "revision")), form);
    url = `${detailPath(id)}?message=Draft+saved`;
  } catch (error) {
    url = `${detailPath(id)}?error=${encodeURIComponent(message(error))}`;
  }
  redirect(url);
}

export async function issueAction(form: FormData) {
  const actor = await requireHrManager();
  let url: string;
  try {
    if (form.get("reviewed") !== "yes")
      throw new Error(
        "Confirm that the selected contracts and signing details have been reviewed.",
      );
    const selected = form.getAll("contract").map((item) => {
      const [id, revision] = String(item).split(":");
      return { id, revision: Number(revision) };
    });
    await issueTutorContracts(actor.id, selected);
    url = `${base}?message=${encodeURIComponent(`Published ${selected.length} contract(s) to My Contracts.`)}`;
  } catch (error) {
    url = `${base}?error=${encodeURIComponent(message(error))}`;
  }
  redirect(url);
}

export async function managerResponseAction(
  id: string,
  action: "withdraw" | "company-sign",
  form: FormData,
) {
  const actor = await requireHrManager();
  let url: string;
  try {
    await respondTutorContract(
      actor.id,
      id,
      Number(value(form, "revision")),
      action,
      form,
    );
    url = `${detailPath(id)}?message=Contract+updated`;
  } catch (error) {
    url = `${detailPath(id)}?error=${encodeURIComponent(message(error))}`;
  }
  redirect(url);
}

export async function tutorResponseAction(
  id: string,
  action: "tutor-sign" | "return",
  form: FormData,
) {
  const actor = await getCurrentUser();
  if (!actor) redirect("/admin/login");
  const target = `/teacher/contracts/${encodeURIComponent(id)}`;
  let url: string;
  try {
    await respondTutorContract(
      actor.id,
      id,
      Number(value(form, "revision")),
      action,
      form,
    );
    url = `${target}?message=Contract+updated`;
  } catch (error) {
    url = `${target}?error=${encodeURIComponent(message(error))}`;
  }
  redirect(url);
}
