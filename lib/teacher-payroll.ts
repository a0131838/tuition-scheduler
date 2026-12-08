import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit-log";
import {
  loadPayrollEmploymentContext,
  resolvePayrollPaymentTreatment,
  type PayrollPaymentTreatment,
} from "@/lib/teacher-employment-payroll";

const BIZ_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const PAYROLL_RATE_FALLBACK_KEY = "teacher_payroll_rates_v1";
const PAYROLL_PUBLISH_FALLBACK_KEY = "teacher_payroll_publish_v1";

export const PAYROLL_CURRENCY_CODES = ["SGD", "CNY", "USD", "HKD", "THB", "CAD"] as const;
export type PayrollCurrencyCode = (typeof PAYROLL_CURRENCY_CODES)[number];
const DEFAULT_PAYROLL_CURRENCY: PayrollCurrencyCode = "SGD";
export const PAYROLL_TEACHING_MODES = ["ONE_ON_ONE", "GROUP"] as const;
export type PayrollTeachingMode = (typeof PAYROLL_TEACHING_MODES)[number];
const DEFAULT_PAYROLL_TEACHING_MODE: PayrollTeachingMode = "ONE_ON_ONE";

export type PayrollRange = {
  start: Date;
  end: Date;
};

export type PayrollCurrencyTotal = {
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
};

export type PayrollBreakdownRow = {
  teacherId: string;
  teacherName: string;
  courseId: string;
  courseName: string;
  subjectId: string | null;
  subjectName: string | null;
  levelId: string | null;
  levelName: string | null;
  teachingMode: PayrollTeachingMode;
  sessionCount: number;
  totalMinutes: number;
  totalHours: number;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
  chargedExcusedSessions: number;
  includedInSalarySessions: number;
  separatelyPayableSessions: number;
  usedRateFallback: boolean;
};

export type PayrollTeacherSummary = {
  teacherId: string;
  teacherName: string;
  totalSessions: number;
  totalMinutes: number;
  totalHours: number;
  totalAmountCents: number;
  currencyTotals: PayrollCurrencyTotal[];
  completedSessions: number;
  pendingSessions: number;
  chargedExcusedSessions: number;
  includedInSalarySessions: number;
};

export type PayrollRateEditorRow = {
  teacherId: string;
  teacherName: string;
  courseId: string;
  courseName: string;
  subjectId: string | null;
  subjectName: string | null;
  levelId: string | null;
  levelName: string | null;
  teachingMode: PayrollTeachingMode;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
  matchedSessions: number;
  matchedHours: number;
  matchedPayableSessions: number;
  usesFallbackRate: boolean;
};

export type PayrollTeacherDetailComboRow = {
  courseId: string;
  courseName: string;
  subjectId: string | null;
  subjectName: string | null;
  levelId: string | null;
  levelName: string | null;
  teachingMode: PayrollTeachingMode;
  sessionCount: number;
  totalMinutes: number;
  totalHours: number;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
  chargedExcusedSessions: number;
  includedInSalarySessions: number;
  usedRateFallback: boolean;
};

export type PayrollTeacherDetailSessionRow = {
  sessionId: string;
  startAt: Date;
  endAt: Date;
  studentName: string;
  studentSessionCount: number;
  courseName: string;
  subjectName: string | null;
  levelName: string | null;
  teachingMode: PayrollTeachingMode;
  totalMinutes: number;
  totalHours: number;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
  contractualAmountCents: number;
  paymentTreatment: PayrollPaymentTreatment;
  isCompleted: boolean;
  isChargedExcused: boolean;
  cancellationTutorMinutes?: number | null;
  pendingReason: PayrollPendingReason | null;
  usedRateFallback: boolean;
};

export type TutorCostCutoffSummaryRow = {
  teacherId: string;
  teacherName: string;
  sessionCount: number;
  totalMinutes: number;
  totalHours: number;
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
  includedInSalarySessions: number;
};

export type TutorCostCutoffDetailRow = {
  sessionId: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  teacherId: string;
  teacherName: string;
  studentName: string;
  courseName: string;
  subjectName: string | null;
  levelName: string | null;
  teachingMode: PayrollTeachingMode;
  totalMinutes: number;
  totalHours: number;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
  amountCents: number;
  contractualAmountCents: number;
  paymentTreatment: PayrollPaymentTreatment;
  usedRateFallback: boolean;
};

export type PayrollPendingReason =
  | "ATTENDANCE_MISSING"
  | "ATTENDANCE_UNMARKED"
  | "FEEDBACK_MISSING"
  | "ATTENDANCE_AND_FEEDBACK_MISSING";

type PayrollRateItem = {
  teacherId: string;
  courseId: string;
  subjectId: string | null;
  levelId: string | null;
  teachingMode: PayrollTeachingMode;
  hourlyRateCents: number;
  currencyCode: PayrollCurrencyCode;
};

export type PayrollScope = "all" | "completed";

export type PayrollPublishItem = {
  teacherId: string;
  month: string;
  scope: PayrollScope;
  sentAt: string;
  confirmedAt: string | null;
  managerApprovedBy: string[];
  managerApprovedAt: string | null;
  financePaidAt: string | null;
  financePaidBy: string | null;
  financeConfirmedAt: string | null;
  financeRejectedAt: string | null;
  financeRejectedBy: string | null;
  financeRejectReason: string | null;
};

export function parseMonth(s?: string | null) {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  return { year, month };
}

export function monthKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function bizMidnightUtc(year: number, month1to12: number, day: number) {
  return new Date(Date.UTC(year, month1to12 - 1, day, 0, 0, 0, 0) - BIZ_UTC_OFFSET_MS);
}

export function toPayrollRange(month: string): PayrollRange | null {
  const parsed = parseMonth(month);
  if (!parsed) return null;
  const prevYear = parsed.month === 1 ? parsed.year - 1 : parsed.year;
  const prevMonth = parsed.month === 1 ? 12 : parsed.month - 1;
  const start = bizMidnightUtc(prevYear, prevMonth, 15);
  const end = bizMidnightUtc(parsed.year, parsed.month, 15);
  return { start, end };
}

export function toTutorCostCutoffRange(month: string): PayrollRange | null {
  const parsed = parseMonth(month);
  if (!parsed) return null;
  return {
    start: bizMidnightUtc(parsed.year, parsed.month, 15),
    end: bizMidnightUtc(parsed.year, parsed.month + 1, 1),
  };
}

function normalizePayrollScope(scope?: string | null): PayrollScope {
  return scope === "completed" ? "completed" : "all";
}

export function normalizePayrollCurrencyCode(value?: string | null): PayrollCurrencyCode {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase();
  return (PAYROLL_CURRENCY_CODES as readonly string[]).includes(normalized)
    ? (normalized as PayrollCurrencyCode)
    : DEFAULT_PAYROLL_CURRENCY;
}

export function normalizePayrollTeachingMode(value?: string | null): PayrollTeachingMode {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase();
  return (PAYROLL_TEACHING_MODES as readonly string[]).includes(normalized)
    ? (normalized as PayrollTeachingMode)
    : DEFAULT_PAYROLL_TEACHING_MODE;
}

function upsertCurrencyTotal(
  totalsMap: Map<PayrollCurrencyCode, number>,
  currencyCode: PayrollCurrencyCode,
  amountCents: number
) {
  totalsMap.set(currencyCode, (totalsMap.get(currencyCode) ?? 0) + amountCents);
}

function currencyTotalsFromMap(totalsMap: Map<PayrollCurrencyCode, number>): PayrollCurrencyTotal[] {
  return Array.from(totalsMap.entries())
    .map(([currencyCode, amountCents]) => ({ currencyCode, amountCents }))
    .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
}

export function formatCurrencyTotals(totals: PayrollCurrencyTotal[]) {
  if (totals.length === 0) return `${DEFAULT_PAYROLL_CURRENCY} 0.00`;
  return totals.map((item) => formatMoneyCents(item.amountCents, item.currencyCode)).join(" / ");
}

function payrollPublishKey(teacherId: string, month: string, scope: PayrollScope) {
  return `${teacherId}__${month}__${scope}`;
}

function comboKey(
  teacherId: string,
  courseId: string,
  subjectId: string | null,
  levelId: string | null,
  teachingMode: PayrollTeachingMode
) {
  return `${teacherId}__${courseId}__${subjectId ?? ""}__${levelId ?? ""}__${teachingMode}`;
}

function comboCurrencyKey(
  teacherId: string,
  courseId: string,
  subjectId: string | null,
  levelId: string | null,
  teachingMode: PayrollTeachingMode,
  currencyCode: PayrollCurrencyCode
) {
  return `${comboKey(teacherId, courseId, subjectId, levelId, teachingMode)}__${currencyCode}`;
}

function toHours(totalMinutes: number) {
  return Number((totalMinutes / 60).toFixed(2));
}

function derivePayrollTeachingMode(capacity: number | null | undefined): PayrollTeachingMode {
  return Number(capacity ?? 0) > 1 ? "GROUP" : "ONE_ON_ONE";
}

function resolveRate(
  rateMap: Map<string, { hourlyRateCents: number; currencyCode: PayrollCurrencyCode }>,
  teacherId: string,
  courseId: string,
  subjectId: string | null,
  levelId: string | null,
  teachingMode: PayrollTeachingMode
) {
  const lookups: Array<{ subjectId: string | null; levelId: string | null; teachingMode: PayrollTeachingMode }> = [
    { subjectId, levelId, teachingMode },
  ];
  if (levelId) {
    lookups.push({ subjectId, levelId: null, teachingMode });
  }
  if (subjectId || levelId) {
    lookups.push({ subjectId: null, levelId: null, teachingMode });
  }
  if (teachingMode === "GROUP") {
    lookups.push({ subjectId, levelId, teachingMode: "ONE_ON_ONE" });
    if (levelId) {
      lookups.push({ subjectId, levelId: null, teachingMode: "ONE_ON_ONE" });
    }
    if (subjectId || levelId) {
      lookups.push({ subjectId: null, levelId: null, teachingMode: "ONE_ON_ONE" });
    }
  }

  for (const lookup of lookups) {
    const exact = rateMap.get(comboKey(teacherId, courseId, lookup.subjectId, lookup.levelId, lookup.teachingMode));
    if (exact) {
      return {
        hourlyRateCents: exact.hourlyRateCents,
        currencyCode: exact.currencyCode,
        usedFallback: teachingMode === "GROUP" && lookup.teachingMode === "ONE_ON_ONE",
      };
    }
  }

  return { hourlyRateCents: 0, currencyCode: DEFAULT_PAYROLL_CURRENCY, usedFallback: false };
}

function isMissingRateTableError(err: unknown) {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return err.code === "P2021" || err.code === "P2022";
}

function parseFallbackRateItems(raw: string | null): PayrollRateItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PayrollRateItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const x = item as Record<string, unknown>;
      const teacherId = typeof x.teacherId === "string" ? x.teacherId : "";
      const courseId = typeof x.courseId === "string" ? x.courseId : "";
      const subjectId = typeof x.subjectId === "string" && x.subjectId.trim() ? x.subjectId : null;
      const levelId = typeof x.levelId === "string" && x.levelId.trim() ? x.levelId : null;
      const teachingMode = normalizePayrollTeachingMode(typeof x.teachingMode === "string" ? x.teachingMode : null);
      const hourlyRateCents = Number(x.hourlyRateCents);
      const currencyCode = normalizePayrollCurrencyCode(typeof x.currencyCode === "string" ? x.currencyCode : null);
      if (!teacherId || !courseId || !Number.isFinite(hourlyRateCents) || hourlyRateCents < 0) continue;
      out.push({
        teacherId,
        courseId,
        subjectId,
        levelId,
        teachingMode,
        hourlyRateCents: Math.round(hourlyRateCents),
        currencyCode,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function loadFallbackRateItems() {
  const row = await prisma.appSetting.findUnique({
    where: { key: PAYROLL_RATE_FALLBACK_KEY },
    select: { value: true },
  });
  return parseFallbackRateItems(row?.value ?? null);
}

function parsePayrollPublishItems(raw: string | null): PayrollPublishItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PayrollPublishItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const x = item as Record<string, unknown>;
      const teacherId = typeof x.teacherId === "string" ? x.teacherId : "";
      const month = typeof x.month === "string" ? x.month : "";
      const scope = normalizePayrollScope(typeof x.scope === "string" ? x.scope : "all");
      const sentAt = typeof x.sentAt === "string" ? x.sentAt : "";
      const confirmedAt = typeof x.confirmedAt === "string" && x.confirmedAt.trim() ? x.confirmedAt : null;
      const managerApprovedBy = Array.isArray(x.managerApprovedBy)
        ? x.managerApprovedBy.map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean)
        : [];
      const managerApprovedAt = typeof x.managerApprovedAt === "string" && x.managerApprovedAt.trim() ? x.managerApprovedAt : null;
      const financePaidAt = typeof x.financePaidAt === "string" && x.financePaidAt.trim() ? x.financePaidAt : null;
      const financePaidBy = typeof x.financePaidBy === "string" && x.financePaidBy.trim() ? x.financePaidBy : null;
      const financeConfirmedAt =
        typeof x.financeConfirmedAt === "string" && x.financeConfirmedAt.trim() ? x.financeConfirmedAt : null;
      const financeRejectedAt =
        typeof x.financeRejectedAt === "string" && x.financeRejectedAt.trim() ? x.financeRejectedAt : null;
      const financeRejectedBy =
        typeof x.financeRejectedBy === "string" && x.financeRejectedBy.trim() ? x.financeRejectedBy.trim().toLowerCase() : null;
      const financeRejectReason =
        typeof x.financeRejectReason === "string" && x.financeRejectReason.trim() ? x.financeRejectReason.trim() : null;
      if (!teacherId || !parseMonth(month) || !sentAt) continue;
      out.push({
        teacherId,
        month,
        scope,
        sentAt,
        confirmedAt,
        managerApprovedBy,
        managerApprovedAt,
        financePaidAt,
        financePaidBy,
        financeConfirmedAt,
        financeRejectedAt,
        financeRejectedBy,
        financeRejectReason,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function loadPayrollPublishItems() {
  const row = await prisma.appSetting.findUnique({
    where: { key: PAYROLL_PUBLISH_FALLBACK_KEY },
    select: { value: true },
  });
  return parsePayrollPublishItems(row?.value ?? null);
}

export async function listTeacherPayrollPublishItems() {
  return loadPayrollPublishItems();
}

async function savePayrollPublishItems(items: PayrollPublishItem[]) {
  await prisma.appSetting.upsert({
    where: { key: PAYROLL_PUBLISH_FALLBACK_KEY },
    update: { value: JSON.stringify(items) },
    create: {
      key: PAYROLL_PUBLISH_FALLBACK_KEY,
      value: JSON.stringify(items),
    },
  });
}

export async function markTeacherPayrollSent(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  actorEmail?: string | null;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month)) return false;
  const actorEmail = (input.actorEmail ?? "").trim().toLowerCase();
  const canOverridePaid = actorEmail === "zhaohongwei0880@gmail.com";

  const now = new Date().toISOString();
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (existing) {
    if (existing.financePaidAt && !canOverridePaid) return false;
    existing.sentAt = now;
  } else {
    items.push({
      teacherId: input.teacherId,
      month: input.month,
      scope,
      sentAt: now,
      confirmedAt: null,
      managerApprovedBy: [],
      managerApprovedAt: null,
      financePaidAt: null,
      financePaidBy: null,
      financeConfirmedAt: null,
      financeRejectedAt: null,
      financeRejectedBy: null,
      financeRejectReason: null,
    });
  }
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.actorEmail, role: "ADMIN" },
    module: "TEACHER_PAYROLL",
    action: "SEND",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function revokeTeacherPayrollSent(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  actorEmail?: string | null;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month)) return false;
  const actorEmail = (input.actorEmail ?? "").trim().toLowerCase();
  const canOverridePaid = actorEmail === "zhaohongwei0880@gmail.com";

  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const items = await loadPayrollPublishItems();
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (existing.financePaidAt && !canOverridePaid) return false;
  const next = items.filter((x) => payrollPublishKey(x.teacherId, x.month, x.scope) !== key);
  await savePayrollPublishItems(next);
  await logAudit({
    actor: { email: input.actorEmail, role: "ADMIN" },
    module: "TEACHER_PAYROLL",
    action: "REVOKE_SEND",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function confirmTeacherPayroll(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  actorEmail?: string | null;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month)) return false;

  const now = new Date().toISOString();
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  existing.confirmedAt = now;
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.actorEmail, role: "TEACHER" },
    module: "TEACHER_PAYROLL",
    action: "TEACHER_CONFIRM",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function managerApproveTeacherPayroll(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  approverEmail: string;
  allManagerApproverEmails: string[];
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month) || !input.approverEmail) return false;
  const normalizedApprover = input.approverEmail.trim().toLowerCase();

  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (!existing.confirmedAt) return false;

  existing.managerApprovedBy = Array.from(new Set([...(existing.managerApprovedBy ?? []), normalizedApprover]));
  const allManagers = Array.from(new Set((input.allManagerApproverEmails ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean)));
  if (allManagers.length > 0 && allManagers.every((x) => existing.managerApprovedBy.includes(x))) {
    existing.managerApprovedAt = new Date().toISOString();
  }
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.approverEmail, role: "ADMIN" },
    module: "TEACHER_PAYROLL",
    action: "MANAGER_APPROVE",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope, approvedBy: input.approverEmail },
  });
  return true;
}

export async function financeMarkTeacherPayrollPaid(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  financeEmail: string;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month) || !input.financeEmail) return false;
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (!existing.managerApprovedAt) return false;
  if (!existing.financeConfirmedAt) return false;
  existing.financePaidAt = new Date().toISOString();
  existing.financePaidBy = input.financeEmail.trim().toLowerCase();
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.financeEmail, role: "FINANCE" },
    module: "TEACHER_PAYROLL",
    action: "FINANCE_MARK_PAID",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function financeConfirmTeacherPayroll(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  financeEmail?: string | null;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month)) return false;
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (!existing.managerApprovedAt) return false;
  const hadLegacyPaidWithoutConfirm = Boolean(existing.financePaidAt) && !existing.financeConfirmedAt;
  existing.financeConfirmedAt = new Date().toISOString();
  if (hadLegacyPaidWithoutConfirm) {
    existing.financePaidAt = null;
    existing.financePaidBy = null;
  }
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.financeEmail, role: "FINANCE" },
    module: "TEACHER_PAYROLL",
    action: "FINANCE_CONFIRM",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function financeFinalizeTeacherPayroll(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  financeEmail: string;
  allManagerApproverEmails?: string[];
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month) || !input.financeEmail) return false;
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (!existing.managerApprovedAt) {
    const requiredManagers = Array.from(
      new Set((input.allManagerApproverEmails ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))
    );
    const approvedManagers = Array.from(new Set((existing.managerApprovedBy ?? []).map((x) => x.trim().toLowerCase())));
    const allManagersApproved =
      requiredManagers.length > 0 && requiredManagers.every((x) => approvedManagers.includes(x));
    if (!allManagersApproved) return false;
    existing.managerApprovedAt = new Date().toISOString();
  }
  const now = new Date().toISOString();
  existing.financePaidAt = existing.financePaidAt ?? now;
  existing.financePaidBy = input.financeEmail.trim().toLowerCase();
  existing.financeConfirmedAt = now;
  existing.financeRejectedAt = null;
  existing.financeRejectedBy = null;
  existing.financeRejectReason = null;
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.financeEmail, role: "FINANCE" },
    module: "TEACHER_PAYROLL",
    action: "FINANCE_FINALIZE",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope },
  });
  return true;
}

export async function financeRejectTeacherPayroll(input: {
  teacherId: string;
  month: string;
  scope?: string | null;
  financeEmail: string;
  reason: string;
}) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month) || !input.financeEmail || !input.reason.trim()) return false;
  const items = await loadPayrollPublishItems();
  const key = payrollPublishKey(input.teacherId, input.month, scope);
  const existing = items.find((x) => payrollPublishKey(x.teacherId, x.month, x.scope) === key);
  if (!existing) return false;
  if (!existing.managerApprovedAt) return false;
  existing.financePaidAt = null;
  existing.financePaidBy = null;
  existing.financeConfirmedAt = null;
  existing.financeRejectedAt = new Date().toISOString();
  existing.financeRejectedBy = input.financeEmail.trim().toLowerCase();
  existing.financeRejectReason = input.reason.trim();
  await savePayrollPublishItems(items);
  await logAudit({
    actor: { email: input.financeEmail, role: "FINANCE" },
    module: "TEACHER_PAYROLL",
    action: "FINANCE_REJECT",
    entityType: "TeacherPayroll",
    entityId: `${input.teacherId}:${input.month}:${scope}`,
    meta: { teacherId: input.teacherId, month: input.month, scope, reason: input.reason.trim() },
  });
  return true;
}

export async function getTeacherPayrollPublishStatus(month: string, scopeInput?: string | null) {
  const scope = normalizePayrollScope(scopeInput);
  if (!parseMonth(month)) return new Map<string, PayrollPublishItem>();
  const items = await loadPayrollPublishItems();
  const out = new Map<string, PayrollPublishItem>();
  for (const item of items) {
    if (item.month !== month) continue;
    if (item.scope !== scope) continue;
    out.set(item.teacherId, item);
  }
  return out;
}

export async function getTeacherPayrollPublishForTeacher(input: { teacherId: string; month: string; scope?: string | null }) {
  const scope = normalizePayrollScope(input.scope);
  if (!input.teacherId || !parseMonth(input.month)) return null;
  const items = await loadPayrollPublishItems();
  return (
    items.find((x) => x.teacherId === input.teacherId && x.month === input.month && x.scope === scope) ?? null
  );
}

async function saveFallbackRateItem(nextItem: PayrollRateItem) {
  const normalizedItem = {
    ...nextItem,
    teachingMode: normalizePayrollTeachingMode(nextItem.teachingMode),
    currencyCode: normalizePayrollCurrencyCode(nextItem.currencyCode),
  };
  const items = await loadFallbackRateItems();
  const key = comboKey(
    normalizedItem.teacherId,
    normalizedItem.courseId,
    normalizedItem.subjectId,
    normalizedItem.levelId,
    normalizedItem.teachingMode
  );
  const deduped = items.filter(
    (item) => comboKey(item.teacherId, item.courseId, item.subjectId, item.levelId, item.teachingMode) !== key
  );
  deduped.push(normalizedItem);
  await prisma.appSetting.upsert({
    where: { key: PAYROLL_RATE_FALLBACK_KEY },
    update: { value: JSON.stringify(deduped) },
    create: {
      key: PAYROLL_RATE_FALLBACK_KEY,
      value: JSON.stringify(deduped),
    },
  });
}

export async function upsertTeacherPayrollRate(input: PayrollRateItem) {
  const subjectKey = input.subjectId ?? "";
  const levelKey = input.levelId ?? "";
  const currencyCode = normalizePayrollCurrencyCode(input.currencyCode);
  const teachingMode = normalizePayrollTeachingMode(input.teachingMode);
  try {
    await prisma.teacherCourseRate.upsert({
      where: {
        teacherId_courseId_subjectKey_levelKey_teachingMode: {
          teacherId: input.teacherId,
          courseId: input.courseId,
          subjectKey,
          levelKey,
          teachingMode,
        },
      },
      update: { hourlyRateCents: input.hourlyRateCents, currencyCode, teachingMode },
      create: {
        teacherId: input.teacherId,
        courseId: input.courseId,
        subjectId: input.subjectId,
        levelId: input.levelId,
        subjectKey,
        levelKey,
        teachingMode,
        hourlyRateCents: input.hourlyRateCents,
        currencyCode,
      },
    });
    return;
  } catch (err) {
    if (!isMissingRateTableError(err)) throw err;
  }
  await saveFallbackRateItem(input);
}

export async function loadTeacherPayroll(month: string, scopeInput?: string | null) {
  const scope = normalizePayrollScope(scopeInput);
  const range = toPayrollRange(month);
  if (!range) return null;

  const sessions = await prisma.session.findMany({
    where: {
      startAt: { gte: range.start, lt: range.end },
    },
    include: {
      teacher: { select: { id: true, name: true } },
      class: {
        select: {
          teacher: { select: { id: true, name: true } },
          capacity: true,
          oneOnOneStudentId: true,
          enrollments: { select: { studentId: true } },
          course: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true } },
          level: { select: { id: true, name: true } },
        },
      },
      attendances: { select: { studentId: true, status: true, cancellationTutorMinutes:true, excusedCharge: true, deductedMinutes: true, deductedCount: true } },
      feedbacks: { select: { teacherId: true, content: true } },
    },
    orderBy: { startAt: "asc" },
    take: 10000,
  });

  const teacherIds = new Set<string>();
  for (const s of sessions) {
    const effectiveTeacher = s.teacher ?? s.class.teacher;
    if (effectiveTeacher?.id) teacherIds.add(effectiveTeacher.id);
  }

  let rates: Array<{
    teacherId: string;
    courseId: string;
    subjectId: string | null;
    levelId: string | null;
    teachingMode: string;
    hourlyRateCents: number;
    currencyCode: string;
    teacher: { id: string; name: string };
    course: { id: string; name: string };
    subject: { id: string; name: string } | null;
    level: { id: string; name: string } | null;
  }> = [];
  let loadedFromTable = true;

  try {
    rates = await prisma.teacherCourseRate.findMany({
      where: {
        teacherId: { in: Array.from(teacherIds) },
      },
      include: {
        // teachingMode defaults old rows to ONE_ON_ONE via schema/migration
        teacher: { select: { id: true, name: true } },
        course: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true } },
        level: { select: { id: true, name: true } },
      },
      orderBy: [{ teacher: { name: "asc" } }, { course: { name: "asc" } }],
    });
  } catch (err) {
    if (!isMissingRateTableError(err)) throw err;
    loadedFromTable = false;
    const fallbackRates = await loadFallbackRateItems();

    const teacherMap = new Map<string, { id: string; name: string }>();
    const courseMap = new Map<string, { id: string; name: string }>();
    const subjectMap = new Map<string, { id: string; name: string }>();
    const levelMap = new Map<string, { id: string; name: string }>();

    for (const s of sessions) {
      const effectiveTeacher = s.teacher ?? s.class.teacher;
      if (effectiveTeacher) teacherMap.set(effectiveTeacher.id, effectiveTeacher);
      courseMap.set(s.class.course.id, s.class.course);
      if (s.class.subject) subjectMap.set(s.class.subject.id, s.class.subject);
      if (s.class.level) levelMap.set(s.class.level.id, s.class.level);
    }

    rates = fallbackRates
      .map((r) => {
        const teacher = teacherMap.get(r.teacherId);
        const course = courseMap.get(r.courseId);
        if (!teacher || !course) return null;
        return {
          teacherId: r.teacherId,
          courseId: r.courseId,
          subjectId: r.subjectId,
          levelId: r.levelId,
          teachingMode: r.teachingMode,
          hourlyRateCents: r.hourlyRateCents,
          currencyCode: r.currencyCode,
          teacher,
          course,
          subject: r.subjectId ? subjectMap.get(r.subjectId) ?? null : null,
          level: r.levelId ? levelMap.get(r.levelId) ?? null : null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }

  const rateMap = new Map<string, { hourlyRateCents: number; currencyCode: PayrollCurrencyCode }>();
  for (const r of rates) {
    rateMap.set(comboKey(r.teacherId, r.courseId, r.subjectId, r.levelId, normalizePayrollTeachingMode(r.teachingMode)), {
      hourlyRateCents: r.hourlyRateCents,
      currencyCode: normalizePayrollCurrencyCode(r.currencyCode),
    });
  }
  const employmentContext = await loadPayrollEmploymentContext({
    teacherIds: Array.from(teacherIds),
    range,
  });

  const breakdownByCombo = new Map<string, PayrollBreakdownRow>();
  const teacherTotals = new Map<string, PayrollTeacherSummary>();

  for (const s of sessions) {
    if (isFullyCancelledSessionForPayroll(s)) continue;
    const effectiveTeacher = s.teacher ?? s.class.teacher;
    if (!effectiveTeacher) continue;
    const completed = isSessionCompleted(
      {
        teacherId: s.teacherId ?? null,
        class: { teacherId: s.class.teacher.id },
        attendances: s.attendances,
        feedbacks: s.feedbacks,
      },
      effectiveTeacher.id
    );
    if (scope === "completed" && !completed) continue;
    const chargedExcused = hasChargedExcusedAttendance(s);

    const totalMinutes = cancellationPayMinutes(s);
    if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) continue;

    const courseId = s.class.course.id;
    const courseName = s.class.course.name;
    const subjectId = s.class.subject?.id ?? null;
    const subjectName = s.class.subject?.name ?? null;
    const levelId = s.class.level?.id ?? null;
    const levelName = s.class.level?.name ?? null;
    const teachingMode = derivePayrollTeachingMode(s.class.capacity);
    const resolvedRate = resolveRate(rateMap, effectiveTeacher.id, courseId, subjectId, levelId, teachingMode);
    const hourlyRateCents = resolvedRate.hourlyRateCents;
    const currencyCode = resolvedRate.currencyCode;
    const contractualAmountCents = Math.round((totalMinutes * hourlyRateCents) / 60);
    const paymentTreatment = resolvePayrollPaymentTreatment({
      teacherId: effectiveTeacher.id,
      sessionId: s.id,
      startAt: s.startAt,
      context: employmentContext,
    });
    const includedInSalary = paymentTreatment.payMode === "INCLUDED_IN_SALARY";
    const amountCents = includedInSalary ? 0 : contractualAmountCents;

    const key = comboCurrencyKey(effectiveTeacher.id, courseId, subjectId, levelId, teachingMode, currencyCode);
    const prev = breakdownByCombo.get(key);
    if (prev) {
      prev.sessionCount += 1;
      prev.totalMinutes += totalMinutes;
      prev.totalHours = toHours(prev.totalMinutes);
      prev.amountCents += amountCents;
      if (chargedExcused) prev.chargedExcusedSessions += 1;
      if (includedInSalary) prev.includedInSalarySessions += 1;
      else prev.separatelyPayableSessions += 1;
      if (resolvedRate.usedFallback) prev.usedRateFallback = true;
    } else {
      breakdownByCombo.set(key, {
        teacherId: effectiveTeacher.id,
        teacherName: effectiveTeacher.name,
        courseId,
        courseName,
        subjectId,
        subjectName,
        levelId,
        levelName,
        teachingMode,
        sessionCount: 1,
        totalMinutes,
        totalHours: toHours(totalMinutes),
        hourlyRateCents,
        currencyCode,
        amountCents,
        chargedExcusedSessions: chargedExcused ? 1 : 0,
        includedInSalarySessions: includedInSalary ? 1 : 0,
        separatelyPayableSessions: includedInSalary ? 0 : 1,
        usedRateFallback: resolvedRate.usedFallback,
      });
    }

    const teacherPrev = teacherTotals.get(effectiveTeacher.id);
    if (teacherPrev) {
      teacherPrev.totalSessions += 1;
      teacherPrev.totalMinutes += totalMinutes;
      teacherPrev.totalHours = toHours(teacherPrev.totalMinutes);
      teacherPrev.totalAmountCents += amountCents;
      const teacherCurrencyMap = new Map(teacherPrev.currencyTotals.map((item) => [item.currencyCode, item.amountCents]));
      upsertCurrencyTotal(teacherCurrencyMap, currencyCode, amountCents);
      teacherPrev.currencyTotals = currencyTotalsFromMap(teacherCurrencyMap);
      if (completed) teacherPrev.completedSessions += 1;
      else teacherPrev.pendingSessions += 1;
      if (chargedExcused) teacherPrev.chargedExcusedSessions += 1;
      if (includedInSalary) teacherPrev.includedInSalarySessions += 1;
    } else {
      const teacherCurrencyMap = new Map<PayrollCurrencyCode, number>();
      upsertCurrencyTotal(teacherCurrencyMap, currencyCode, amountCents);
      teacherTotals.set(effectiveTeacher.id, {
        teacherId: effectiveTeacher.id,
        teacherName: effectiveTeacher.name,
        totalSessions: 1,
        totalMinutes,
        totalHours: toHours(totalMinutes),
        totalAmountCents: amountCents,
        currencyTotals: currencyTotalsFromMap(teacherCurrencyMap),
        completedSessions: completed ? 1 : 0,
        pendingSessions: completed ? 0 : 1,
        chargedExcusedSessions: chargedExcused ? 1 : 0,
        includedInSalarySessions: includedInSalary ? 1 : 0,
      });
    }
  }

  const breakdownRows = Array.from(breakdownByCombo.values()).sort((a, b) => {
    if (a.teacherName !== b.teacherName) return a.teacherName.localeCompare(b.teacherName);
    if (a.courseName !== b.courseName) return a.courseName.localeCompare(b.courseName);
    const aSubject = a.subjectName ?? "";
    const bSubject = b.subjectName ?? "";
    if (aSubject !== bSubject) return aSubject.localeCompare(bSubject);
    if (a.teachingMode !== b.teachingMode) return a.teachingMode.localeCompare(b.teachingMode);
    return (a.levelName ?? "").localeCompare(b.levelName ?? "");
  });

  const summaryRows = Array.from(teacherTotals.values()).sort((a, b) => a.teacherName.localeCompare(b.teacherName));

  const rateEditorMap = new Map<string, PayrollRateEditorRow>();
  for (const row of breakdownRows) {
    rateEditorMap.set(comboKey(row.teacherId, row.courseId, row.subjectId, row.levelId, row.teachingMode), {
      teacherId: row.teacherId,
      teacherName: row.teacherName,
      courseId: row.courseId,
      courseName: row.courseName,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      levelId: row.levelId,
      levelName: row.levelName,
      teachingMode: row.teachingMode,
      hourlyRateCents: row.hourlyRateCents,
      currencyCode: row.currencyCode,
      matchedSessions: row.sessionCount,
      matchedHours: row.totalHours,
      matchedPayableSessions: row.separatelyPayableSessions,
      usesFallbackRate: row.usedRateFallback,
    });
  }

  for (const r of rates) {
    const teachingMode = normalizePayrollTeachingMode(r.teachingMode);
    const key = comboKey(r.teacherId, r.courseId, r.subjectId, r.levelId, teachingMode);
    if (!rateEditorMap.has(key)) {
      rateEditorMap.set(key, {
        teacherId: r.teacherId,
        teacherName: r.teacher.name,
        courseId: r.courseId,
        courseName: r.course.name,
        subjectId: r.subjectId,
        subjectName: r.subject?.name ?? null,
        levelId: r.levelId,
        levelName: r.level?.name ?? null,
        teachingMode,
        hourlyRateCents: r.hourlyRateCents,
        currencyCode: normalizePayrollCurrencyCode(r.currencyCode),
        matchedSessions: 0,
        matchedHours: 0,
        matchedPayableSessions: 0,
        usesFallbackRate: false,
      });
    }
  }

  const rateEditorRows = Array.from(rateEditorMap.values()).sort((a, b) => {
    if (a.teacherName !== b.teacherName) return a.teacherName.localeCompare(b.teacherName);
    if (a.courseName !== b.courseName) return a.courseName.localeCompare(b.courseName);
    const aSubject = a.subjectName ?? "";
    const bSubject = b.subjectName ?? "";
    if (aSubject !== bSubject) return aSubject.localeCompare(bSubject);
    if (a.teachingMode !== b.teachingMode) return a.teachingMode.localeCompare(b.teachingMode);
    return (a.levelName ?? "").localeCompare(b.levelName ?? "");
  });

  const grandTotalAmountCents = summaryRows.reduce((acc, row) => acc + row.totalAmountCents, 0);
  const grandCurrencyMap = new Map<PayrollCurrencyCode, number>();
  for (const row of summaryRows) {
    for (const item of row.currencyTotals) {
      upsertCurrencyTotal(grandCurrencyMap, item.currencyCode, item.amountCents);
    }
  }
  const grandTotalHours = Number(summaryRows.reduce((acc, row) => acc + row.totalHours, 0).toFixed(2));

  return {
    range,
    breakdownRows,
    summaryRows,
    rateEditorRows,
    grandTotalAmountCents,
    grandCurrencyTotals: currencyTotalsFromMap(grandCurrencyMap),
    grandTotalHours,
    scope,
    usingRateFallback: !loadedFromTable,
  };
}

function formatBusinessDate(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function formatBusinessTime(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Singapore",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

export async function loadTutorCostCutoffReport(month: string) {
  const range = toTutorCostCutoffRange(month);
  if (!range) return null;

  const sessions = await prisma.session.findMany({
    where: {
      startAt: { gte: range.start, lt: range.end },
    },
    include: {
      teacher: { select: { id: true, name: true } },
      student: { select: { name: true } },
      class: {
        select: {
          teacher: { select: { id: true, name: true } },
          teacherId: true,
          capacity: true,
          oneOnOneStudentId: true,
          oneOnOneStudent: { select: { name: true } },
          enrollments: { include: { student: { select: { name: true } } } },
          course: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true } },
          level: { select: { id: true, name: true } },
        },
      },
      attendances: { select: { studentId: true, status: true, cancellationTutorMinutes:true, excusedCharge: true, deductedMinutes: true, deductedCount: true } },
      feedbacks: { select: { teacherId: true, content: true } },
    },
    orderBy: { startAt: "asc" },
    take: 20000,
  });

  const teacherIds = new Set<string>();
  for (const session of sessions) {
    const teacher = session.teacher ?? session.class.teacher;
    if (teacher?.id) teacherIds.add(teacher.id);
  }

  let rates: Array<{
    teacherId: string;
    courseId: string;
    subjectId: string | null;
    levelId: string | null;
    teachingMode: string;
    hourlyRateCents: number;
    currencyCode: string;
  }> = [];
  let loadedFromTable = true;
  try {
    rates = await prisma.teacherCourseRate.findMany({
      where: { teacherId: { in: Array.from(teacherIds) } },
      select: {
        teacherId: true,
        courseId: true,
        subjectId: true,
        levelId: true,
        teachingMode: true,
        hourlyRateCents: true,
        currencyCode: true,
      },
    });
  } catch (err) {
    if (!isMissingRateTableError(err)) throw err;
    loadedFromTable = false;
    const fallbackRates = await loadFallbackRateItems();
    rates = fallbackRates.filter((r) => teacherIds.has(r.teacherId));
  }

  const rateMap = new Map<string, { hourlyRateCents: number; currencyCode: PayrollCurrencyCode }>();
  for (const rate of rates) {
    rateMap.set(comboKey(rate.teacherId, rate.courseId, rate.subjectId, rate.levelId, normalizePayrollTeachingMode(rate.teachingMode)), {
      hourlyRateCents: rate.hourlyRateCents,
      currencyCode: normalizePayrollCurrencyCode(rate.currencyCode),
    });
  }
  const employmentContext = await loadPayrollEmploymentContext({
    teacherIds: Array.from(teacherIds),
    range,
  });

  const detailRows: TutorCostCutoffDetailRow[] = [];
  const summaryMap = new Map<string, TutorCostCutoffSummaryRow>();
  const grandCurrencyMap = new Map<PayrollCurrencyCode, number>();
  let totalMinutes = 0;

  for (const session of sessions) {
    if (isFullyCancelledSessionForPayroll(session)) continue;
    const effectiveTeacher = session.teacher ?? session.class.teacher;
    if (!effectiveTeacher) continue;
    const completion = getSessionCompletionState(
      {
        teacherId: session.teacherId ?? null,
        class: {
          teacherId: session.class.teacherId,
          capacity: session.class.capacity,
          oneOnOneStudentId: session.class.oneOnOneStudentId,
          enrollments: session.class.enrollments,
        },
        attendances: session.attendances,
        feedbacks: session.feedbacks,
      },
      effectiveTeacher.id,
    );
    if (!completion.completed) continue;

    const minutes = cancellationPayMinutes(session);
    if (!minutes) continue;

    const courseId = session.class.course.id;
    const courseName = session.class.course.name;
    const subjectId = session.class.subject?.id ?? null;
    const subjectName = session.class.subject?.name ?? null;
    const levelId = session.class.level?.id ?? null;
    const levelName = session.class.level?.name ?? null;
    const teachingMode = derivePayrollTeachingMode(session.class.capacity);
    const resolvedRate = resolveRate(rateMap, effectiveTeacher.id, courseId, subjectId, levelId, teachingMode);
    const hourlyRateCents = resolvedRate.hourlyRateCents;
    const currencyCode = resolvedRate.currencyCode;
    const contractualAmountCents = Math.round((minutes * hourlyRateCents) / 60);
    const paymentTreatment = resolvePayrollPaymentTreatment({
      teacherId: effectiveTeacher.id,
      sessionId: session.id,
      startAt: session.startAt,
      context: employmentContext,
    });
    const includedInSalary = paymentTreatment.payMode === "INCLUDED_IN_SALARY";
    const amountCents = includedInSalary ? 0 : contractualAmountCents;

    detailRows.push({
      sessionId: session.id,
      sessionDate: formatBusinessDate(session.startAt),
      startTime: formatBusinessTime(session.startAt),
      endTime: formatBusinessTime(session.endAt),
      teacherId: effectiveTeacher.id,
      teacherName: effectiveTeacher.name,
      studentName: resolveSessionStudentName(session),
      courseName,
      subjectName,
      levelName,
      teachingMode,
      totalMinutes: minutes,
      totalHours: toHours(minutes),
      hourlyRateCents,
      currencyCode,
      amountCents,
      contractualAmountCents,
      paymentTreatment,
      usedRateFallback: resolvedRate.usedFallback,
    });

    const summaryKey = `${effectiveTeacher.id}__${currencyCode}`;
    const prev = summaryMap.get(summaryKey);
    if (prev) {
      prev.sessionCount += 1;
      prev.totalMinutes += minutes;
      prev.totalHours = toHours(prev.totalMinutes);
      prev.amountCents += amountCents;
      if (includedInSalary) prev.includedInSalarySessions += 1;
    } else {
      summaryMap.set(summaryKey, {
        teacherId: effectiveTeacher.id,
        teacherName: effectiveTeacher.name,
        sessionCount: 1,
        totalMinutes: minutes,
        totalHours: toHours(minutes),
        currencyCode,
        amountCents,
        includedInSalarySessions: includedInSalary ? 1 : 0,
      });
    }
    totalMinutes += minutes;
    upsertCurrencyTotal(grandCurrencyMap, currencyCode, amountCents);
  }

  const summaryRows = Array.from(summaryMap.values()).sort((a, b) => {
    if (a.teacherName !== b.teacherName) return a.teacherName.localeCompare(b.teacherName);
    return a.currencyCode.localeCompare(b.currencyCode);
  });

  return {
    month,
    range,
    periodLabel: `${formatBusinessDate(range.start)} to ${formatBusinessDate(new Date(range.end.getTime() - 1))}`,
    summaryRows,
    detailRows,
    totalSessions: detailRows.length,
    totalMinutes,
    totalHours: toHours(totalMinutes),
    grandCurrencyTotals: currencyTotalsFromMap(grandCurrencyMap),
    usingRateFallback: !loadedFromTable,
  };
}

function resolveSessionStudentName(session: {
  student?: { name: string } | null;
  class: {
    oneOnOneStudent?: { name: string } | null;
    enrollments?: Array<{ student: { name: string } }>;
  };
}) {
  if (session.student?.name) return session.student.name;
  if (session.class.oneOnOneStudent?.name) return session.class.oneOnOneStudent.name;
  const names = (session.class.enrollments ?? []).map((e) => e.student.name).filter(Boolean);
  if (names.length === 0) return "-";
  if (names.length === 1) return names[0];
  return names.join(", ");
}

function cancellationPayMinutes(session: {
  startAt:Date; endAt:Date;
  attendances: Array<{status:string; cancellationTutorMinutes?:number|null}>;
}) {
  const booked = Math.max(0, Math.round((session.endAt.getTime() - session.startAt.getTime()) / 60000));
  const row=session.attendances.find(a=>a.status==="EXCUSED" && a.cancellationTutorMinutes!=null);
  return row?.cancellationTutorMinutes ?? booked;
}

function hasChargedExcusedAttendance(session: {
  attendances: Array<{ status: string; cancellationTutorMinutes?: number | null; excusedCharge?: boolean | null; deductedMinutes?: number | null; deductedCount?: number | null }>;
}) {
  return (session.attendances ?? []).some(
    (a) =>
      a.status === "EXCUSED" &&
      (Boolean(a.excusedCharge) || Number(a.deductedMinutes ?? 0) > 0 || Number(a.deductedCount ?? 0) > 0)
  );
}

function isFullyCancelledSessionForPayroll(session: {
  studentId?: string | null;
  class: {
    capacity?: number | null;
    oneOnOneStudentId?: string | null;
    enrollments?: Array<{ studentId?: string | null }>;
  };
  attendances: Array<{ studentId?: string | null; status: string; cancellationTutorMinutes?: number | null; excusedCharge?: boolean | null; deductedMinutes?: number | null; deductedCount?: number | null }>;
}) {
  const custom=session.attendances.find(a=>a.status==="EXCUSED" && a.cancellationTutorMinutes!=null);
  if(custom) return custom.cancellationTutorMinutes===0;
  const cancelledSet = new Set(
    (session.attendances ?? [])
      .filter((a) => a.status === "EXCUSED")
      .map((a) => a.studentId)
      .filter(Boolean) as string[]
  );
  if (cancelledSet.size === 0) return false;

  if (session.class?.capacity === 1) {
    const sid =
      session.studentId ??
      session.class?.oneOnOneStudentId ??
      session.class?.enrollments?.[0]?.studentId ??
      null;
    return !!sid && cancelledSet.has(sid) && !hasChargedExcusedAttendance(session);
  }

  const expected = (session.class?.enrollments ?? [])
    .map((e) => e.studentId)
    .filter(Boolean) as string[];
  if (expected.length === 0) return false;
  const fullyCancelled = expected.every((sid) => cancelledSet.has(sid));
  if (!fullyCancelled) return false;
  // Keep "cancelled but charged" sessions in payroll/settlement flows.
  return !hasChargedExcusedAttendance(session);
}

function isSessionCompleted(
  session: {
    studentId?: string | null;
    teacherId: string | null;
    class: { teacherId: string; capacity?: number | null; oneOnOneStudentId?: string | null; enrollments?: Array<{ studentId?: string | null }> };
    attendances: Array<{ studentId?: string | null; status: string; cancellationTutorMinutes?: number | null; excusedCharge?: boolean | null; deductedMinutes?: number | null; deductedCount?: number | null }>;
    feedbacks: Array<{ teacherId: string; content: string }>;
  },
  teacherId: string
) {
  const state = getSessionCompletionState(session, teacherId);
  return state.completed;
}

export function getSessionCompletionState(
  session: {
    studentId?: string | null;
    teacherId: string | null;
    class: { teacherId: string; capacity?: number | null; oneOnOneStudentId?: string | null; enrollments?: Array<{ studentId?: string | null }> };
    attendances: Array<{ studentId?: string | null; status: string; cancellationTutorMinutes?: number | null; excusedCharge?: boolean | null; deductedMinutes?: number | null; deductedCount?: number | null }>;
    feedbacks: Array<{ teacherId: string; content: string }>;
  },
  teacherId: string
): { completed: boolean; pendingReason: PayrollPendingReason | null } {
  if (isFullyCancelledSessionForPayroll(session)) return { completed: false, pendingReason: "ATTENDANCE_MISSING" };
  const hasAttendanceRows = session.attendances.length > 0;
  const allMarked = session.attendances.every((a) => a.status !== "UNMARKED");
  const effectiveTeacherId = session.teacherId ?? session.class.teacherId;
  const feedbackTeacherId = effectiveTeacherId || teacherId;
  const hasFeedback = session.feedbacks.some((f) => f.teacherId === feedbackTeacherId && String(f.content ?? "").trim().length > 0);
  const attendanceReady = hasAttendanceRows && allMarked;
  // A charged cancellation is itself the auditable payable event. Requiring a
  // normal lesson feedback for a lesson that did not take place would leave
  // payroll permanently pending and force staff to create false feedback.
  if (attendanceReady && (hasChargedExcusedAttendance(session) || session.attendances.some(a=>a.status==="EXCUSED" && (a.cancellationTutorMinutes??0)>0))) {
    return { completed: true, pendingReason: null };
  }
  const completed = attendanceReady && hasFeedback;
  if (completed) return { completed: true, pendingReason: null };
  if (!attendanceReady && !hasFeedback) {
    return { completed: false, pendingReason: "ATTENDANCE_AND_FEEDBACK_MISSING" };
  }
  if (!attendanceReady) {
    if (!hasAttendanceRows) return { completed: false, pendingReason: "ATTENDANCE_MISSING" };
    return { completed: false, pendingReason: "ATTENDANCE_UNMARKED" };
  }
  return { completed: false, pendingReason: "FEEDBACK_MISSING" };
}

export async function loadTeacherPayrollDetail(month: string, teacherId: string, scopeInput?: string | null) {
  const scope = normalizePayrollScope(scopeInput);
  const range = toPayrollRange(month);
  if (!range) return null;

  const teacher = await prisma.teacher.findUnique({
    where: { id: teacherId },
    select: { id: true, name: true },
  });
  if (!teacher) return null;

  const sessions = await prisma.session.findMany({
    where: {
      startAt: { gte: range.start, lt: range.end },
      OR: [{ teacherId }, { teacherId: null, class: { teacherId } }],
    },
    include: {
      student: { select: { name: true } },
      class: {
        select: {
          teacherId: true,
          capacity: true,
          oneOnOneStudentId: true,
          oneOnOneStudent: { select: { name: true } },
          enrollments: { include: { student: { select: { name: true } } } },
          course: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true } },
          level: { select: { id: true, name: true } },
        },
      },
      attendances: { select: { studentId: true, status: true, cancellationTutorMinutes:true, excusedCharge: true, deductedMinutes: true, deductedCount: true } },
      feedbacks: { select: { teacherId: true, content: true } },
    },
    orderBy: { startAt: "asc" },
    take: 10000,
  });

  let rates: Array<{
    teacherId: string;
    courseId: string;
    subjectId: string | null;
    levelId: string | null;
    teachingMode: string;
    hourlyRateCents: number;
    currencyCode: string;
  }> = [];
  let loadedFromTable = true;
  try {
    rates = await prisma.teacherCourseRate.findMany({
      where: { teacherId },
      select: {
        teacherId: true,
        courseId: true,
        subjectId: true,
        levelId: true,
        teachingMode: true,
        hourlyRateCents: true,
        currencyCode: true,
      },
    });
  } catch (err) {
    if (!isMissingRateTableError(err)) throw err;
    loadedFromTable = false;
    rates = (await loadFallbackRateItems()).filter((r) => r.teacherId === teacherId);
  }

  const rateMap = new Map<string, { hourlyRateCents: number; currencyCode: PayrollCurrencyCode }>();
  for (const r of rates) {
    rateMap.set(comboKey(r.teacherId, r.courseId, r.subjectId, r.levelId, normalizePayrollTeachingMode(r.teachingMode)), {
      hourlyRateCents: r.hourlyRateCents,
      currencyCode: normalizePayrollCurrencyCode(r.currencyCode),
    });
  }
  const employmentContext = await loadPayrollEmploymentContext({ teacherIds: [teacherId], range });

  const comboMap = new Map<string, PayrollTeacherDetailComboRow>();
  const sessionRows: PayrollTeacherDetailSessionRow[] = [];
  let totalMinutes = 0;
  let totalAmountCents = 0;
  const totalCurrencyMap = new Map<PayrollCurrencyCode, number>();

  for (const s of sessions) {
    if (isFullyCancelledSessionForPayroll(s)) continue;
    const effectiveTeacherId = s.teacherId ?? s.class.teacherId;
    if (effectiveTeacherId !== teacherId) continue;
    const completion = getSessionCompletionState(s, teacherId);
    const completed = completion.completed;
    if (scope === "completed" && !completed) continue;
    const chargedExcused = hasChargedExcusedAttendance(s);

    const minutes = cancellationPayMinutes(s);
    if (!minutes) continue;

    const courseId = s.class.course.id;
    const courseName = s.class.course.name;
    const subjectId = s.class.subject?.id ?? null;
    const subjectName = s.class.subject?.name ?? null;
    const levelId = s.class.level?.id ?? null;
    const levelName = s.class.level?.name ?? null;
    const teachingMode = derivePayrollTeachingMode(s.class.capacity);
    const resolvedRate = resolveRate(rateMap, teacherId, courseId, subjectId, levelId, teachingMode);
    const hourlyRateCents = resolvedRate.hourlyRateCents;
    const currencyCode = resolvedRate.currencyCode;
    const contractualAmountCents = Math.round((minutes * hourlyRateCents) / 60);
    const paymentTreatment = resolvePayrollPaymentTreatment({
      teacherId,
      sessionId: s.id,
      startAt: s.startAt,
      context: employmentContext,
    });
    const includedInSalary = paymentTreatment.payMode === "INCLUDED_IN_SALARY";
    const amountCents = includedInSalary ? 0 : contractualAmountCents;

    const key = comboCurrencyKey(teacherId, courseId, subjectId, levelId, teachingMode, currencyCode);
    const prev = comboMap.get(key);
    if (prev) {
      prev.sessionCount += 1;
      prev.totalMinutes += minutes;
      prev.totalHours = toHours(prev.totalMinutes);
      prev.amountCents += amountCents;
      if (chargedExcused) prev.chargedExcusedSessions += 1;
      if (includedInSalary) prev.includedInSalarySessions += 1;
      if (resolvedRate.usedFallback) prev.usedRateFallback = true;
    } else {
      comboMap.set(key, {
        courseId,
        courseName,
        subjectId,
        subjectName,
        levelId,
        levelName,
        teachingMode,
        sessionCount: 1,
        totalMinutes: minutes,
        totalHours: toHours(minutes),
        hourlyRateCents,
        currencyCode,
        amountCents,
        chargedExcusedSessions: chargedExcused ? 1 : 0,
        includedInSalarySessions: includedInSalary ? 1 : 0,
        usedRateFallback: resolvedRate.usedFallback,
      });
    }

    sessionRows.push({
      sessionId: s.id,
      startAt: s.startAt,
      endAt: s.endAt,
      studentName: resolveSessionStudentName(s),
      studentSessionCount: 0,
      courseName,
      subjectName,
      levelName,
      teachingMode,
      totalMinutes: minutes,
      totalHours: toHours(minutes),
      hourlyRateCents,
      currencyCode,
      amountCents,
      contractualAmountCents,
      paymentTreatment,
      isCompleted: completed,
      isChargedExcused: chargedExcused,
      cancellationTutorMinutes:s.attendances.find(a=>a.status==="EXCUSED")?.cancellationTutorMinutes,
      pendingReason: completion.pendingReason,
      usedRateFallback: resolvedRate.usedFallback,
    });

    totalMinutes += minutes;
    totalAmountCents += amountCents;
    upsertCurrencyTotal(totalCurrencyMap, currencyCode, amountCents);
  }

  const studentSessionCountMap = new Map<string, number>();
  for (const row of sessionRows) {
    studentSessionCountMap.set(row.studentName, (studentSessionCountMap.get(row.studentName) ?? 0) + 1);
  }
  for (const row of sessionRows) {
    row.studentSessionCount = studentSessionCountMap.get(row.studentName) ?? 0;
  }

  const comboRows = Array.from(comboMap.values()).sort((a, b) => {
    if (a.courseName !== b.courseName) return a.courseName.localeCompare(b.courseName);
    const aSubject = a.subjectName ?? "";
    const bSubject = b.subjectName ?? "";
    if (aSubject !== bSubject) return aSubject.localeCompare(bSubject);
    if (a.teachingMode !== b.teachingMode) return a.teachingMode.localeCompare(b.teachingMode);
    return (a.levelName ?? "").localeCompare(b.levelName ?? "");
  });

  return {
    teacher,
    range,
    comboRows,
    sessionRows,
    totalSessions: sessionRows.length,
    totalMinutes,
    totalHours: toHours(totalMinutes),
    totalAmountCents,
    totalCurrencyTotals: currencyTotalsFromMap(totalCurrencyMap),
    scope,
    usingRateFallback: !loadedFromTable,
  };
}

export function formatMoneyCents(cents: number, currencyCode: PayrollCurrencyCode = DEFAULT_PAYROLL_CURRENCY) {
  return `${currencyCode} ${(cents / 100).toFixed(2)}`;
}

export function formatTeachingModeLabel(teachingMode: PayrollTeachingMode) {
  return teachingMode === "GROUP" ? "GROUP" : "1-ON-1";
}

export function formatComboLabel(
  courseName: string,
  subjectName: string | null,
  levelName: string | null,
  teachingMode?: PayrollTeachingMode
) {
  const parts = [courseName, subjectName, levelName].filter(Boolean);
  if (teachingMode) parts.push(formatTeachingModeLabel(teachingMode));
  return parts.join(" / ");
}
