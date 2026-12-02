import { createHash } from "node:crypto";
import { Prisma, type TutorContract } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireHrWriteActor } from "@/lib/hr-write-access";
import {
  buildSnapshot,
  CONSENT,
  excludedTutorName,
  readDraft,
  signatureName,
  SIGNATORY,
  singaporeTerm,
  validateForIssue,
  type Draft,
  type Rate,
  type Snapshot,
} from "./terms";
import { renderTutorAgreement } from "./pdf";

export const openStatuses = ["DRAFT", "SENT", "TUTOR_SIGNED"];

const sourceSelect = {
  id: true,
  name: true,
  tutorCode: true,
  users: {
    select: { id: true, email: true, name: true, role: true, isObserver: true },
  },
  subjects: { select: { name: true } },
  subjectCourse: { select: { name: true } },
  employmentTerms: {
    select: { employmentType: true, effectiveFrom: true, effectiveTo: true },
  },
  employeeProfile: { select: { employmentType: true, employmentStatus: true } },
  courseRates: {
    orderBy: { id: "asc" },
    include: {
      course: { select: { name: true } },
      subject: { select: { name: true } },
      level: { select: { name: true } },
    },
  },
} satisfies Prisma.TeacherSelect;

type Source = Prisma.TeacherGetPayload<{ select: typeof sourceSelect }>;
type Tx = Prisma.TransactionClient;

function checkSource(teacher: Source, now = new Date()) {
  const user = teacher.users.find(
    (u) => ["TEACHER", "ADMIN"].includes(u.role) && !u.isObserver,
  );
  const fullTime =
    teacher.employmentTerms.some(
      (term) =>
        term.employmentType === "FULL_TIME" &&
        term.effectiveFrom <= now &&
        (!term.effectiveTo || term.effectiveTo > now),
    ) ||
    (teacher.employeeProfile?.employmentType === "FULL_TIME" &&
      teacher.employeeProfile.employmentStatus === "ACTIVE");
  const excludedEmails = new Set([
    signingEmail(),
    "jasmine@123.com",
    "sym.sweyeemon@gmail.com",
    "sharilynang@123.com",
  ]);
  const named =
    [teacher.name, ...teacher.users.map((u) => u.name)].some(
      excludedTutorName,
    ) || teacher.users.some((u) => excludedEmails.has(u.email.toLowerCase()));
  const issue =
    named || fullTime
      ? "Excluded from contractor renewal / 不在本批承包续签范围"
      : !user
        ? "No eligible linked login / 缺少已关联的老师登录账号"
        : "";
  return { user, issue };
}

function sourceRates(teacher: Source): Rate[] {
  return teacher.courseRates.map((r) => ({
    course: r.course.name,
    subject:
      r.subject?.name ?? (r.subjectKey || "All subjects for this course"),
    level: r.level?.name ?? r.levelKey,
    mode:
      r.teachingMode === "ONE_ON_ONE"
        ? "One-to-one"
        : r.teachingMode === "GROUP"
          ? "Group"
          : r.teachingMode,
    currency: r.currencyCode,
    amount: (r.hourlyRateCents / 100).toFixed(2),
  }));
}

export async function listTutorSources() {
  const teachers = await prisma.teacher.findMany({
    select: sourceSelect,
    orderBy: { name: "asc" },
  });
  return teachers.map((teacher) => {
    const { user, issue } = checkSource(teacher);
    const rates = sourceRates(teacher);
    return {
      id: teacher.id,
      name: teacher.name,
      code: teacher.tutorCode,
      user: user?.email ?? null,
      issue,
      subjects: [
        ...new Set([
          ...teacher.subjects.map((s) => s.name),
          ...(teacher.subjectCourse ? [teacher.subjectCourse.name] : []),
        ]),
      ],
      rates,
    };
  });
}

export const contractListSelect = {
  id: true,
  teacherId: true,
  status: true,
  revision: true,
  draft: true,
  updatedAt: true,
  expiryDate: true,
} satisfies Prisma.TutorContractSelect;

export const contractDetailSelect = {
  ...contractListSelect,
  tutorUserId: true,
  signerUserId: true,
  snapshot: true,
  snapshotHash: true,
  tutorSignedAt: true,
  tutorSignedName: true,
  companySignedAt: true,
  companySignedName: true,
  effectiveDate: true,
  events: true,
} satisfies Prisma.TutorContractSelect;

type Detail = Prisma.TutorContractGetPayload<{
  select: typeof contractDetailSelect;
}>;
export const getDraft = (value: Prisma.JsonValue) => value as unknown as Draft;
export const getSnapshot = (value: Prisma.JsonValue) =>
  value as unknown as Snapshot;
const json = (value: unknown) => value as Prisma.InputJsonValue;
const signingEmail = () =>
  (process.env.SGT_TUTOR_COMPANY_SIGNER_EMAIL || "jasmine@123.com")
    .trim()
    .toLowerCase();
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const event = (
  action: string,
  userId: string,
  at = new Date(),
  details = {},
) => ({ action, userId, at: at.toISOString(), ...details });

async function saveChange(
  tx: Tx,
  row: Detail,
  expected: number,
  entry: object,
  data: Prisma.TutorContractUpdateManyMutationInput,
) {
  if (row.revision !== expected)
    throw new Error(
      "This contract changed. Reload and review the latest version.",
    );
  const result = await tx.tutorContract.updateMany({
    where: { id: row.id, status: row.status, revision: expected },
    data: {
      ...data,
      revision: { increment: 1 },
      events: json([...(Array.isArray(row.events) ? row.events : []), entry]),
    },
  });
  if (result.count !== 1)
    throw new Error(
      "This contract changed. Reload and review the latest version.",
    );
}

async function getRow(tx: Tx, id: string) {
  const row = await tx.tutorContract.findUnique({
    where: { id },
    select: contractDetailSelect,
  });
  if (!row) throw new Error("Contract unavailable.");
  return row;
}

function prefill(teacher: Source, email: string): Draft {
  const rates = sourceRates(teacher);
  return {
    tutor: teacher.name,
    tutorEmail: email,
    tutorMobile: "",
    tutorAddress: "",
    identityReference: "",
    company: "GT Educational Institute Pte Ltd",
    registration: "202303312G",
    address: "150 Orchard Road, Orchard Plaza, 08-15/16, S238841",
    companyEmail: "contact@reshapegreatthinkers.com",
    signerEmail: signingEmail(),
    rates,
    sourceRates: rates,
    overrideNote: "",
    subjects: [
      ...new Set([
        ...teacher.subjects.map((s) => s.name),
        ...(teacher.subjectCourse ? [teacher.subjectCourse.name] : []),
      ]),
    ],
  };
}

export async function createTutorDrafts(actorId: string, ids: string[]) {
  if (!ids.length || ids.length > 50)
    throw new Error("Select 1 to 50 tutors per batch.");
  return prisma.$transaction(
    async (tx) => {
      await requireHrWriteActor(tx, actorId, true);
      const teachers = await tx.teacher.findMany({
        where: { id: { in: [...new Set(ids)] } },
        select: sourceSelect,
      });
      if (teachers.length !== new Set(ids).size)
        throw new Error("A selected teacher record is unavailable.");
      let created = 0;
      for (const teacher of teachers.sort((a, b) => a.id.localeCompare(b.id))) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${teacher.id}),1125)::text`;
        const { user, issue } = checkSource(teacher);
        if (!user || issue) throw new Error(`${teacher.name}: ${issue}`);
        if (
          await tx.tutorContract.findFirst({
            where: { teacherId: teacher.id, status: { in: openStatuses } },
            select: { id: true },
          })
        )
          continue;
        await tx.tutorContract.create({
          data: {
            teacherId: teacher.id,
            tutorUserId: user.id,
            draft: json(prefill(teacher, user.email)),
            events: json([event("DRAFT_CREATED", actorId)]),
          },
        });
        created++;
      }
      return created;
    },
    { timeout: 30000 },
  );
}

export async function editTutorDraft(
  actorId: string,
  id: string,
  revision: number,
  form: FormData,
) {
  return prisma.$transaction(async (tx) => {
    await requireHrWriteActor(tx, actorId, true);
    const row = await getRow(tx, id);
    if (row.status !== "DRAFT")
      throw new Error(
        "Only drafts can be edited. Withdraw an issued contract and create a replacement.",
      );
    await saveChange(tx, row, revision, event("DRAFT_SAVED", actorId), {
      draft: json(readDraft(form, getDraft(row.draft))),
    });
  });
}

export async function issueTutorContracts(
  actorId: string,
  selected: { id: string; revision: number }[],
) {
  if (!selected.length || selected.length > 50)
    throw new Error("Select 1 to 50 reviewed drafts.");
  await prisma.$transaction(
    async (tx) => {
      await requireHrWriteActor(tx, actorId, true);
      for (const pick of [...selected].sort((a, b) =>
        a.id.localeCompare(b.id),
      )) {
        const row = await getRow(tx, pick.id);
        const draft = getDraft(row.draft);
        try {
          if (row.status !== "DRAFT")
            throw new Error("Only reviewed drafts can be issued.");
          validateForIssue(draft);
          const teacher = await tx.teacher.findUnique({
            where: { id: row.teacherId },
            select: sourceSelect,
          });
          if (!teacher) throw new Error("Teacher profile unavailable.");
          const { user, issue } = checkSource(teacher);
          if (issue || user?.id !== row.tutorUserId)
            throw new Error(
              "The linked teacher account or eligibility changed.",
            );
          const serializeRates = (rows: Rate[]) =>
            JSON.stringify(
              rows.map((r) => [
                r.course,
                r.subject,
                r.level,
                r.mode,
                r.currency,
                r.amount,
              ]),
            );
          if (
            serializeRates(sourceRates(teacher)) !==
            serializeRates(draft.sourceRates)
          ) {
            throw new Error(
              "System rates changed after prefill. Withdraw and regenerate the draft to review current rates.",
            );
          }
          const signer = await tx.user.findUnique({
            where: { email: draft.signerEmail },
          });
          if (
            !signer ||
            signer.id === row.tutorUserId ||
            draft.signerEmail !== signingEmail()
          ) {
            throw new Error(
              "Use the configured Jasmine management signing account.",
            );
          }
          await requireHrWriteActor(tx, signer.id, true);
          const snapshot = buildSnapshot(draft);
          const snapshotHash = digest(
            JSON.stringify([snapshot.version, snapshot.paragraphs]),
          );
          await saveChange(
            tx,
            row,
            pick.revision,
            event("ISSUED", actorId, new Date(), {
              snapshotHash,
              signerUserId: signer.id,
            }),
            {
              status: "SENT",
              snapshot: json(snapshot),
              snapshotHash,
              signerUserId: signer.id,
            },
          );
        } catch (e) {
          throw new Error(
            `${draft.tutor}: ${e instanceof Error ? e.message : "Contract could not be issued."}`,
          );
        }
      }
    },
    { timeout: 30000 },
  );
}

export async function respondTutorContract(
  actorId: string,
  id: string,
  revision: number,
  action: string,
  form: FormData,
) {
  await prisma.$transaction(
    async (tx) => {
      const management = action === "company-sign" || action === "withdraw";
      const actor = await requireHrWriteActor(tx, actorId, management);
      const row = await getRow(tx, id);
      if (action === "withdraw") {
        const reason = String(form.get("reason") ?? "")
          .trim()
          .slice(0, 1000);
        if (!openStatuses.includes(row.status) || !reason)
          throw new Error(
            "An open contract and a withdrawal reason are required.",
          );
        await saveChange(
          tx,
          row,
          revision,
          event("WITHDRAWN", actorId, new Date(), { reason }),
          { status: "VOID" },
        );
        return;
      }
      if (
        action !== "company-sign" &&
        (actor.id !== row.tutorUserId ||
          actor.teacherId !== row.teacherId ||
          !["ADMIN", "TEACHER"].includes(actor.role))
      )
        throw new Error("Contract unavailable.");
      if (action === "return") {
        const reason = String(form.get("reason") ?? "")
          .trim()
          .slice(0, 1000);
        if (row.status !== "SENT" || !reason)
          throw new Error(
            "Enter a reason for returning the pending agreement.",
          );
        await saveChange(
          tx,
          row,
          revision,
          event("RETURNED", actorId, new Date(), { reason }),
          { status: "RETURNED" },
        );
        return;
      }
      if (
        (action !== "tutor-sign" && action !== "company-sign") ||
        form.get("consent") !== "yes" ||
        !row.snapshot ||
        !row.snapshotHash ||
        form.get("hash") !== row.snapshotHash
      ) {
        throw new Error(
          "Open the current agreement and accept the electronic signing declaration.",
        );
      }
      const now = new Date();
      const draft = getDraft(row.draft);
      const snapshot = getSnapshot(row.snapshot);
      if (
        digest(JSON.stringify([snapshot.version, snapshot.paragraphs])) !==
        row.snapshotHash
      )
        throw new Error("Agreement version could not be verified.");
      if (action === "tutor-sign") {
        if (row.status !== "SENT")
          throw new Error("This version is not awaiting your signature.");
        const name = signatureName(form.get("signature"), draft.tutor);
        await saveChange(
          tx,
          row,
          revision,
          event("TUTOR_SIGNED", actorId, now, {
            consent: CONSENT,
            snapshotHash: row.snapshotHash,
          }),
          { status: "TUTOR_SIGNED", tutorSignedAt: now, tutorSignedName: name },
        );
        return;
      }
      if (
        row.status !== "TUTOR_SIGNED" ||
        !row.tutorSignedAt ||
        !row.tutorSignedName ||
        row.signerUserId !== actor.id ||
        actor.email.toLowerCase() !== draft.signerEmail
      ) {
        throw new Error(
          "Only the designated Jasmine account can countersign after the tutor signs.",
        );
      }
      const companyName = signatureName(form.get("signature"), SIGNATORY);
      const term = singaporeTerm(now);
      const pdf = await renderTutorAgreement(snapshot, {
        id: row.id,
        hash: row.snapshotHash,
        tutorName: row.tutorSignedName,
        tutorAt: row.tutorSignedAt,
        companyName,
        companyAt: now,
        ...term,
      });
      const pdfHash = digest(pdf);
      await saveChange(
        tx,
        row,
        revision,
        event("COMPANY_SIGNED", actorId, now, {
          consent: CONSENT,
          snapshotHash: row.snapshotHash,
          pdfHash,
        }),
        {
          status: "COMPLETE",
          companySignedAt: now,
          companySignedName: companyName,
          finalPdf: pdf,
          pdfHash,
          ...term,
        },
      );
    },
    { timeout: 30000 },
  );
}

export function canTutorRead(
  row: Pick<
    TutorContract,
    "tutorUserId" | "teacherId" | "status" | "snapshotHash"
  >,
  actor: { id: string; teacherId?: string | null; role: string },
) {
  return (
    ["ADMIN", "TEACHER"].includes(actor.role) &&
    row.tutorUserId === actor.id &&
    row.teacherId === actor.teacherId &&
    row.status !== "DRAFT" &&
    Boolean(row.snapshotHash)
  );
}
