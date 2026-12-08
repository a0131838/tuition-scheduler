import PostingPreview from "./PostingPreview";
import {packageEvidence,autoInitial,signingPlan} from "@/lib/tuition-posting";
import InvoiceArchiveForm from '@/app/admin/_components/InvoiceArchiveForm';
import ContractVoidForm from '@/app/admin/_components/ContractVoidForm';
import {hasContractExecutionHistory} from '@/lib/student-contract-history';
import { StudentContractMode } from "@prisma/client";
import { getLang, t } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { loadRenewalPaymentOverview } from "@/lib/renewal-payment-overview";
import { redirect } from "next/navigation";
import WorkbenchStatusChip from "@/app/admin/_components/WorkbenchStatusChip";
import CopyTextButton from "@/app/admin/_components/CopyTextButton";
import {
  isEduTrustCourseContractReady,
  isEduTrustPackageHoursReady,
  studentContractModeLabel,
} from "@/lib/edutrust-student-record";
import {
  buildStudentContractIntakePath,
  buildStudentContractSignPath,
  createStudentContractDraft,
  deleteVoidStudentContractDraft,
  hasReusableStudentContractParentInfo,
  listStudentContractsForPackage,
  prepareStudentContractForSigning,
  refreshStudentContractIntakeLink,
  saveStudentContractBusinessDraft,
  studentContractFlowLabel,
  studentContractFlowLabelZh,
  studentContractStatusLabel,
  studentContractStatusLabelZh,
  voidStudentContract,
} from "@/lib/student-contract";
import { isPartnerSettlementPackage } from "@/lib/package-finance-gate";
import { hasNonVoidedAgreementLink } from "@/lib/invoice-deletion-safety";
import { careContractExclusionLabels, careContractStringArray } from "@/lib/care-contract-input";
import {
  deleteParentInvoice,
  listDeletedParentInvoicesForPackage,
  listParentBillingForPackage,
} from "@/lib/student-parent-billing";
import {
  findSimilarContractInvoices,
  getStudentContractInvoiceChoice,
  listStudentContractInvoiceOptions,
  saveStudentContractInvoiceChoice,
} from "@/lib/student-contract-invoice-choice";
import { annualCareEndDate, CARE_SCOPE_OPTIONS } from "@/lib/care-validation";
import { formatBusinessDateOnly } from "@/lib/date-only";
import {
  assertFullCarePricingPlanMatchesCourses,
  FULL_CARE_PRICING_PLANS,
  fullCareRequiresIbApTier,
  fullCarePricingPlan,
  fullCarePricingPlanLabel,
  FULL_CARE_PROGRAMS,
  validateFullCareSpecialDiscount,
} from "@/lib/full-care-pricing";
import styles from "./contract.module.css";

const DEFAULT_CARE_EXCLUSIONS = [
  "法定监护、24 小时现场看护 / Legal guardianship and 24-hour on-site care",
  "医疗或心理诊断与决定 / Medical or psychological diagnosis and decisions",
  "移民法律服务或签证结果保证 / Immigration legal advice or visa outcome guarantees",
  "无限次现场陪同、交通、住宿及第三方费用 / Unlimited on-site support, transport, accommodation, and third-party costs",
];

function normalizePackageBillingSource(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase() === "receipts" ? "receipts" : "";
}

function sanitizeReceiptsBack(value: string | null | undefined) {
  const normalized = String(value ?? "").trim();
  if (!normalized.startsWith("/admin/receipts-approvals")) return "/admin/receipts-approvals";
  return normalized.slice(0, 2000);
}

function normalizeContractWorkspace(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase() === "full-care" ? "full-care" : "standard";
}

function buildPackageBillingHref(
  packageId: string,
  options?: {
    sourceWorkflow?: string;
    receiptsBack?: string;
    msg?: string;
    err?: string;
  }
) {
  const params = new URLSearchParams();
  if (options?.sourceWorkflow === "receipts") {
    params.set("source", "receipts");
    params.set("receiptsBack", sanitizeReceiptsBack(options.receiptsBack));
  }
  if (options?.msg) params.set("msg", options.msg);
  if (options?.err) params.set("err", options.err);
  const query = params.toString();
  return `/admin/packages/${encodeURIComponent(packageId)}/billing${query ? `?${query}` : ""}`;
}

function buildPackageContractHref(
  packageId: string,
  options?: {
    sourceWorkflow?: string;
    receiptsBack?: string;
    msg?: string;
    err?: string;
    workspace?: string;
  }
) {
  const params = new URLSearchParams();
  if (options?.sourceWorkflow === "receipts") {
    params.set("source", "receipts");
    params.set("receiptsBack", sanitizeReceiptsBack(options.receiptsBack));
  }
  if (options?.msg) params.set("msg", options.msg);
  if (options?.err) params.set("err", options.err);
  if (normalizeContractWorkspace(options?.workspace) === "full-care") params.set("workspace", "full-care");
  const query = params.toString();
  return `/admin/packages/${encodeURIComponent(packageId)}/contract${query ? `?${query}` : ""}`;
}

function appBaseUrl() {
  return process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? "";
}

function contractTone(status: string): "neutral" | "warn" | "success" | "error" {
  switch (status) {
    case "INFO_PENDING":
    case "INTAKE_PENDING":
    case "INTAKE_SUBMITTED":
    case "CONTRACT_DRAFT":
      return "warn";
    case "READY_TO_SIGN":
    case "SIGNED":
    case "RENEWAL_CONFIRMED":
    case "INVOICE_CREATED":
      return "success";
    case "EXPIRED":
    case "VOID":
      return "error";
    default:
      return "neutral";
  }
}

function contractNeedsParentInfo(status: string) {
  return status === "INFO_PENDING" || status === "INTAKE_PENDING";
}

function contractCanEditDraft(status: string) {
  return (
    status === "INTAKE_SUBMITTED" ||
    status === "INFO_SUBMITTED" ||
    status === "CONTRACT_DRAFT" ||
    status === "READY_TO_SIGN" ||
    status === "EXPIRED"
  );
}

function contractIsOpenDraft(status: string) {
  return (
    status === "DRAFT" ||
    status === "INFO_PENDING" ||
    status === "INFO_SUBMITTED" ||
    status === "INTAKE_PENDING" ||
    status === "INTAKE_SUBMITTED" ||
    status === "CONTRACT_DRAFT" ||
    status === "READY_TO_SIGN"
  );
}

function contractIsTerminal(status: string) {
  return status === "RENEWAL_CONFIRMED" || status === "SIGNED" || status === "INVOICE_CREATED" || status === "VOID";
}

function contractCanDeleteVoidDraft(contract: Parameters<typeof hasContractExecutionHistory>[0] & {status:string}) {
  return contract.status === "VOID" && !hasContractExecutionHistory(contract);
}

async function deleteInvoiceAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin(), lang = await getLang();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const invoiceId = String(formData.get("invoiceId") ?? "").trim();
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  try {
    const expectedUpdatedAt=String(formData.get("expectedUpdatedAt")??"").trim();
    if(!expectedUpdatedAt)throw new Error("Reload the invoice before deleting / 请刷新发票后再删除");
    await deleteParentInvoice({invoiceId,packageId,actorEmail:admin.email,expectedUpdatedAt,reason:String(formData.get("reason")??"")});
  } catch (e) {
    const raw = e instanceof Error ? e.message.split(" / ") : [];
    const err = raw.length===2 ? t(lang,raw[0],raw[1]) : t(lang,"Unable to archive invoice. Reload and review its current state.","未能删除并留档发票，请刷新核对当前状态。");
    return buildPackageContractHref(packageId, {sourceWorkflow,receiptsBack,err});
  }
  return buildPackageContractHref(packageId, {sourceWorkflow,receiptsBack,msg:t(lang,"Invoice archived with its original evidence. No refund or lesson entitlement change.","发票已删除并保留原单据凭据；未退款，未改变课时权益。")});
}

async function createContractDraftAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const studentId = String(formData.get("studentId") ?? "").trim();
  const flowTypeRaw = String(formData.get("flowType") ?? "").trim();
  const contractModeRaw = String(formData.get("contractMode") ?? "").trim();
  const replacementFromContractId = String(formData.get("replacementFromContractId") ?? "").trim() || null;
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  const workspace = normalizeContractWorkspace(String(formData.get("workspace") ?? ""));
  if (!packageId || !studentId) {
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: "Missing contract target" }));
  }
  try {
    await createStudentContractDraft({
      packageId,
      studentId,
      createdByUserId: admin.id,
      flowType: flowTypeRaw === "RENEWAL" ? "RENEWAL" : "NEW_PURCHASE",
      contractMode:
        contractModeRaw === StudentContractMode.SSG_STANDARD_PEI_V4
          ? StudentContractMode.SSG_STANDARD_PEI_V4
          : contractModeRaw === StudentContractMode.FULL_CARE_AGREEMENT
            ? StudentContractMode.FULL_CARE_AGREEMENT
          : StudentContractMode.TUITION_AGREEMENT,
      replacementFromContractId,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Create contract draft failed";
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: msg }));
  }
  redirect(
    buildPackageContractHref(packageId, {
      sourceWorkflow,
      receiptsBack,
      workspace,
      msg: replacementFromContractId
        ? "Replacement contract draft created"
        : flowTypeRaw === "RENEWAL"
          ? "Renewal contract draft created"
          : "Parent info link created",
    })
  );
}

async function resendContractIntakeAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const contractId = String(formData.get("contractId") ?? "").trim();
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  const workspace = normalizeContractWorkspace(String(formData.get("workspace") ?? ""));
  if (!packageId || !contractId) {
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: "Missing contract id" }));
  }
  try {
    await refreshStudentContractIntakeLink({
      contractId,
      actorUserId: admin.id,
      actorLabel: admin.email,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Refresh intake link failed";
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: msg }));
  }
  redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, msg: "Parent info link refreshed" }));
}

async function prepareContractSignAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const contractId = String(formData.get("contractId") ?? "").trim();
  const studentId = String(formData.get("studentId") ?? "").trim();
  const flowType = String(formData.get("flowType") ?? "").trim();
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  const workspace = normalizeContractWorkspace(String(formData.get("workspace") ?? ""));
  if (!packageId || !contractId) {
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: "Missing contract id" }));
  }
  try {
    const contractIdentity = await prisma.studentContract.findUnique({
      where: { id: contractId },
      select: { packageId: true, contractMode: true, businessInfoJson: true },
    });
    if (!contractIdentity || contractIdentity.packageId !== packageId) throw new Error("Contract not found for this package");
    const existingBusinessInfo = contractIdentity.businessInfoJson && typeof contractIdentity.businessInfoJson === "object" && !Array.isArray(contractIdentity.businessInfoJson)
      ? contractIdentity.businessInfoJson as Record<string, unknown>
      : null;
    const careServiceIncluded = contractIdentity.contractMode === StudentContractMode.FULL_CARE_AGREEMENT || existingBusinessInfo?.careServiceIncluded === true;
    if (careServiceIncluded && workspace !== "full-care") throw new Error("Open this agreement in the separate Full Care contract workspace / 请到独立的全托管合同工作台处理这份合同");
    if (!careServiceIncluded && workspace === "full-care") throw new Error("This is an ordinary contract draft. Return to the ordinary contract workspace / 这是一份普通合同草稿，请返回普通合同工作台处理");
    const careEngagementId = String(formData.get("careEngagementId") ?? "").trim();
    const careEngagement = careServiceIncluded && studentId && careEngagementId
      ? await prisma.careEngagement.findFirst({
          where: { id: careEngagementId, studentId, programType: { in: ["PRE_U_ACADEMIC_CARE", "PRE_U_FULL_COORDINATION"] }, status: { in: ["DRAFT", "ACTIVE", "PAUSED"] } },
          select: { id: true, programType: true, startDate: true, endDate: true, scopeJson: true, exclusionsJson: true },
        })
      : null;
    if (careServiceIncluded && !careEngagement) {
      throw new Error("Create the student's Full Care project and confirm its scope before generating the contract");
    }
    const packageCourseData = careServiceIncluded
      ? await prisma.coursePackage.findUnique({
          where: { id: packageId },
          select: {
            totalMinutes: true,
            sharedStudents: { select: { studentId: true } },
            course: { select: { name: true } },
            sharedCourses: { select: { course: { select: { name: true } } } },
          },
        })
      : null;
    if (careServiceIncluded && !packageCourseData) throw new Error("Package not found");
    const packageCourseNames = packageCourseData
      ? [packageCourseData.course.name, ...packageCourseData.sharedCourses.map((row) => row.course.name)]
      : [];
    const pricingPlan = careServiceIncluded
      ? assertFullCarePricingPlanMatchesCourses(String(formData.get("carePricingPlan") ?? ""), packageCourseNames, careEngagement?.programType)
      : null;
    if (pricingPlan && packageCourseData?.sharedStudents.length) {
      throw new Error("A Full Care agreement must use a dedicated package for the named student. Shared lesson packages cannot include a student's annual care service. / 全程托管合同必须使用该学生的独立课包，不能把个人全年托管服务混入多人共享课包。");
    }
    if (pricingPlan && flowType !== "RENEWAL" && packageCourseData?.totalMinutes !== pricingPlan.hours * 60) {
      throw new Error(`The package must contain exactly ${pricingPlan.hours * 60} minutes for the selected ${pricingPlan.hours}-hour Full Care plan. / 当前课包总分钟必须与所选${pricingPlan.hours}小时方案完全一致。`);
    }
    const specialDiscount = pricingPlan
      ? validateFullCareSpecialDiscount(pricingPlan.totalFee, formData.get("specialDiscountAmount"), formData.get("specialDiscountReason"))
      : { amount: 0, reason: null };
    const serviceStart = careEngagement?.startDate ? formatBusinessDateOnly(careEngagement.startDate) : String(formData.get("careServiceStartDateIso") ?? "").trim();
    const serviceEnd = careEngagement?.endDate ? formatBusinessDateOnly(careEngagement.endDate) : String(formData.get("careServiceEndDateIso") ?? "").trim();
    const scopeIds = careContractStringArray(careEngagement?.scopeJson);
    const careScopeLabels = CARE_SCOPE_OPTIONS
      .filter((item) => scopeIds.includes(item.id))
      .map((item) => `${item.en} / ${item.zh}`);
    const configuredExclusions = careContractExclusionLabels(careEngagement?.exclusionsJson);
    await saveStudentContractBusinessDraft({
      contractId,
      actorUserId: admin.id,
      actorLabel: admin.email,
      businessInfo: {
        ...(pricingPlan ? {
          courseName: fullCarePricingPlanLabel(pricingPlan.value),
          packageType: `${pricingPlan.hours}-hour Full Care package / ${pricingPlan.hours}小时全程托管课包`,
          contractTypeLabel: "Full Care Service Agreement / 全程托管服务合同",
        } : {}),
        totalMinutes: pricingPlan ? pricingPlan.hours * 60 : Number(String(formData.get("totalMinutes") ?? "").trim() || 0),
        feeAmount: pricingPlan ? pricingPlan.totalFee - specialDiscount.amount : Number(String(formData.get("feeAmount") ?? "").trim() || 0),
        billTo: String(formData.get("billTo") ?? "").trim(),
        agreementDateIso: String(formData.get("agreementDateIso") ?? "").trim(),
        careServiceIncluded,
        careEngagementId: careEngagement?.id ?? null,
        careProgramType: careEngagement?.programType ?? null,
        carePricingPlan: pricingPlan?.value ?? null,
        carePricingVersion: pricingPlan?.pricingVersion ?? null,
        careCourseTier: pricingPlan?.tier ?? null,
        carePackageHours: pricingPlan?.hours ?? null,
        careProgramLabel: careEngagement ? `${FULL_CARE_PROGRAMS[careEngagement.programType as keyof typeof FULL_CARE_PROGRAMS]?.labelEn ?? careEngagement.programType} / ${FULL_CARE_PROGRAMS[careEngagement.programType as keyof typeof FULL_CARE_PROGRAMS]?.labelZh ?? careEngagement.programType}` : null,
        tuitionListFeeAmount: pricingPlan?.tuitionListFee ?? null,
        careListFeeAmount: pricingPlan?.careListFee ?? null,
        bundleDiscountRate: pricingPlan?.discountRate ?? null,
        bundleSavingsAmount: pricingPlan?.bundleSavings ?? null,
        specialDiscountAmount: specialDiscount.amount,
        specialDiscountReason: specialDiscount.reason,
        specialDiscountApprovedBy: specialDiscount.amount > 0 ? admin.email : null,
        tuitionFeeAmount: pricingPlan ? pricingPlan.tuitionFee - specialDiscount.amount : null,
        careServiceFeeAmount: pricingPlan?.careServiceFee ?? null,
        careServiceStartDateIso: serviceStart,
        careServiceEndDateIso: serviceEnd,
        careUpdateCadence: String(formData.get("careUpdateCadence") ?? "").trim(),
        careReportCadence: String(formData.get("careReportCadence") ?? "").trim(),
        careDeliveryChannel: String(formData.get("careDeliveryChannel") ?? "").trim(),
        careServiceHours: String(formData.get("careServiceHours") ?? "").trim(),
        careRoutineResponseTarget: String(formData.get("careRoutineResponseTarget") ?? "").trim(),
        careUrgentResponseTarget: String(formData.get("careUrgentResponseTarget") ?? "").trim(),
        careIncludedOnsiteSupport: String(formData.get("careIncludedOnsiteSupport") ?? "").trim(),
        careRefundRule: String(formData.get("careRefundRule") ?? "").trim(),
        careComplianceApprovalReference: String(formData.get("careComplianceApprovalReference") ?? "").trim(),
        careEmergencyAdvanceLimit: Number(String(formData.get("careEmergencyAdvanceLimit") ?? "").trim() || 0),
        careScopeLabels,
        careExclusionLabels: configuredExclusions.length ? configuredExclusions : DEFAULT_CARE_EXCLUSIONS,
      },
    });
    if (careEngagement && !careEngagement.endDate && serviceEnd) {
      await prisma.$transaction([
        prisma.careEngagement.update({ where: { id: careEngagement.id }, data: { endDate: new Date(`${serviceEnd}T00:00:00+08:00`) } }),
        prisma.auditLog.create({ data: {
          actorEmail: admin.email,
          actorName: admin.name,
          actorRole: admin.role,
          module: "CARE_MANAGEMENT",
          action: "LOCK_ANNUAL_SERVICE_END",
          entityType: "CareEngagement",
          entityId: careEngagement.id,
          meta: { serviceEnd, contractId },
        } }),
      ]);
    }
    if (flowType === "RENEWAL") {
      await saveStudentContractInvoiceChoice({
        contractId,
        packageId,
        mode: String(formData.get("invoiceChoiceMode") ?? "") === "LINK_EXISTING" ? "LINK_EXISTING" : "CREATE_NEW",
        invoiceId: String(formData.get("invoiceChoiceInvoiceId") ?? "").trim() || null,
        postedTxnId: String(formData.get("postedTxnId")??"").trim()||null,
        confirmationNote: String(formData.get("invoiceChoiceNote") ?? "").trim() || null,
        selectedBy: admin.email,
      });
    }
    await prepareStudentContractForSigning({
      contractId,
      actorUserId: admin.id,
      actorLabel: admin.email,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Prepare sign link failed";
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: msg }));
  }
  redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, msg: "Contract details saved and sign link is ready" }));
}

async function voidContractAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  const lang = await getLang();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const contractId = String(formData.get("contractId") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  const workspace = normalizeContractWorkspace(String(formData.get("workspace") ?? ""));
  if (!packageId || !contractId) {
    return buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: "Missing contract id" });
  }
  try {
    await voidStudentContract({
      contractId,
      packageId,
      expectedUpdatedAt: String(formData.get("expectedUpdatedAt") ?? ""),
      actorUserId: admin.id,
      actorLabel: admin.email,
      reason,
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message.split(" / ") : [];
    const msg = raw.length === 2 ? t(lang,raw[0],raw[1]) : t(lang,"Unable to void this contract. Reload and review its current state.","未能作废合同，请刷新并核对当前状态。");
    return buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: msg });
  }
  return buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, msg: t(lang,"Contract voided; invoice, receipts and purchased entitlement remain unchanged. Review them separately.","合同已作废；发票、收据及购入权益保持不变，请分别核对处理。") });
}

async function deleteVoidContractDraftAction(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  const packageId = String(formData.get("packageId") ?? "").trim();
  const contractId = String(formData.get("contractId") ?? "").trim();
  const sourceWorkflow = normalizePackageBillingSource(String(formData.get("source") ?? ""));
  const receiptsBack = sanitizeReceiptsBack(String(formData.get("receiptsBack") ?? ""));
  const workspace = normalizeContractWorkspace(String(formData.get("workspace") ?? ""));
  if (!packageId || !contractId) {
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: "Missing contract id" }));
  }
  try {
    await deleteVoidStudentContractDraft({
      contractId,
      actorUserId: admin.id,
      actorLabel: admin.email,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Delete void contract draft failed";
    redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, err: msg }));
  }
  redirect(buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace, msg: "Void draft deleted" }));
}

export default async function PackageContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ msg?: string; err?: string; source?: string; receiptsBack?: string; workspace?: string }>;
}) {
  await requireAdmin();
  const { id: packageId } = await params;
  const sp = await searchParams;
  const msg = sp?.msg ? decodeURIComponent(sp.msg) : "";
  const err = sp?.err ? decodeURIComponent(sp.err) : "";
  const sourceWorkflow = normalizePackageBillingSource(sp?.source);
  const receiptsBack = sanitizeReceiptsBack(sp?.receiptsBack);
  const contractWorkspace = normalizeContractWorkspace(sp?.workspace);
  const fullCareWorkspace = contractWorkspace === "full-care";
  const lang = await getLang();

  const [pkg, data, packageContracts, hasRenewalContractParentInfo, latestParentIntakeForPackage, deletedInvoiceHistory] = await Promise.all([
    prisma.coursePackage.findUnique({
      where: { id: packageId },
      include: {
        student: true,
        course: { include: { eduTrustProfile: true } },
        sharedCourses: { select: { course: { select: { name: true } } } },
      },
    }),
    listParentBillingForPackage(packageId),
    listStudentContractsForPackage(packageId),
    prisma.coursePackage
      .findUnique({ where: { id: packageId }, select: { studentId: true } })
      .then((row) => (row ? hasReusableStudentContractParentInfo(row.studentId) : false)),
    prisma.studentParentIntake.findFirst({
      where: { packageId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    listDeletedParentInvoicesForPackage(packageId),
  ]);

  if (!pkg) redirect("/admin/packages?err=Package+not+found");

  const [careEngagement, parentReportLinkCount] = await Promise.all([
    prisma.careEngagement.findFirst({
      where: { studentId: pkg.studentId, programType: { in: ["PRE_U_ACADEMIC_CARE", "PRE_U_FULL_COORDINATION"] }, status: { in: ["DRAFT", "ACTIVE", "PAUSED"] } },
      select: { id: true, programType: true, startDate: true, endDate: true, scopeJson: true, exclusionsJson: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.parentStudentLink.count({ where: { studentId: pkg.studentId, canViewReports: true } }),
  ]);

  const usesStudentContractFlow = !isPartnerSettlementPackage(pkg.settlementMode);
  const isFullCareContract = (contract: typeof packageContracts[number]) =>
    contract.contractMode === StudentContractMode.FULL_CARE_AGREEMENT || contract.businessInfo?.careServiceIncluded === true;
  const hasFullCareContract = packageContracts.some(isFullCareContract);
  const workspaceContracts = packageContracts.filter((contract) => fullCareWorkspace ? isFullCareContract(contract) : !isFullCareContract(contract));
  const otherOpenContract = packageContracts.find((contract) => contractIsOpenDraft(contract.status) && !workspaceContracts.some((visible) => visible.id === contract.id)) ?? null;
  const latestContract = workspaceContracts.find((contract) => contract.status !== "VOID") ?? null;
  const renewalOrder = latestContract ? await prisma.renewalOrder.findUnique({where:{contractId:latestContract.id}}) : null;
  const renewalException = latestContract ? await prisma.renewalSignatureException.findUnique({ where: { contractId: latestContract.id } }) : null;
  const renewalOverview = !fullCareWorkspace && latestContract && latestContract.status === "READY_TO_SIGN" && !renewalException
    ? await loadRenewalPaymentOverview({ contract: latestContract, billing: data, packageType: pkg.type, packageStatus: pkg.status, settlementMode: pkg.settlementMode })
    : null;
  const voidContracts = workspaceContracts.filter((contract) => contract.status === "VOID");
  const deletableVoidContracts = voidContracts.filter((contract) => contractCanDeleteVoidDraft(contract));
  const archivedVoidContracts = voidContracts.filter((contract) => !contractCanDeleteVoidDraft(contract));
  const latestArchivedVoidContract = archivedVoidContracts[0] ?? null;
  const invoiceMap = new Map(data.invoices.map((x) => [x.id, x]));
  const latestContractInvoice = latestContract?.invoiceId ? invoiceMap.get(latestContract.invoiceId) ?? null : null;
  const latestContractInvoiceReceipts = latestContractInvoice
    ? data.receipts.filter((receipt) => receipt.invoiceId === latestContractInvoice.id)
    : [];
  const canDeleteLatestContractInvoiceDraft = false;
  const baseUrl = appBaseUrl();
  const contractIntakePath = latestContract?.intakeToken ? buildStudentContractIntakePath(latestContract.intakeToken) : "";
  const contractSignPath = latestContract?.signToken ? buildStudentContractSignPath(latestContract.signToken) : "";
  const contractIntakeShare = contractIntakePath ? `${baseUrl}${contractIntakePath}` || contractIntakePath : "";
  const contractSignShare = contractSignPath ? `${baseUrl}${contractSignPath}` || contractSignPath : "";
  const contractBusinessInfo = latestContract?.businessInfo ?? null;
  const contractParentInfo = latestContract?.parentInfo ?? null;
  const packageCourseNames = [pkg.course.name, ...pkg.sharedCourses.map((row) => row.course.name)];
  const careAlreadyContracted = Boolean(careEngagement && packageContracts.some((contract) =>
    contract.status !== "VOID" && contract.businessInfo?.careEngagementId === careEngagement.id && contract.id !== latestContract?.id
  ));
  const requiresIbApPricing = fullCareRequiresIbApTier(packageCourseNames);
  const availableCarePricingPlans = careEngagement
    ? requiresIbApPricing
      ? FULL_CARE_PRICING_PLANS.filter((plan) => plan.tier === "IB_AP" && plan.programType === careEngagement.programType)
      : FULL_CARE_PRICING_PLANS.filter((plan) => plan.programType === careEngagement.programType)
    : FULL_CARE_PRICING_PLANS.filter((plan) => !requiresIbApPricing || plan.tier === "IB_AP");
  const storedCarePricingPlan = fullCarePricingPlan(contractBusinessInfo?.carePricingPlan);
  const selectedCarePricingPlan =
    storedCarePricingPlan && (!requiresIbApPricing || storedCarePricingPlan.tier === "IB_AP")
      ? storedCarePricingPlan
      : availableCarePricingPlans.find((plan) => plan.hours === storedCarePricingPlan?.hours) ?? availableCarePricingPlans[0];
  const latestContractInvoiceChoice =
    latestContract?.flowType === "RENEWAL"
      ? await getStudentContractInvoiceChoice(latestContract.id)
      : null;
  const latestContractInvoiceOptions =
    latestContract?.flowType === "RENEWAL"
      ? await listStudentContractInvoiceOptions(packageId)
      : [];
  const similarRenewalInvoices =
    latestContract?.flowType === "RENEWAL"
      ? findSimilarContractInvoices({
          invoices: data.invoices,
          receipts: data.receipts,
          amount: contractBusinessInfo?.feeAmount ?? null,
          issueDate: contractBusinessInfo?.agreementDateIso ?? null,
        })
      : [];
  const credit = await packageEvidence(prisma,packageId);
  let creditWarning="",savedImpact="";
  if(credit.ordinary&&latestContract?.status==="READY_TO_SIGN"&&latestContract.contractMode==="TUITION_AGREEMENT"){
    const row=await prisma.studentContract.findUniqueOrThrow({where:{id:latestContract.id}});
    const terms=(row.contractSnapshotJson as {package?:{totalMinutes?:number;feeAmount?:number}}|null)?.package;
    try{
      const impact=await signingPlan(prisma,row,Number(terms?.totalMinutes),Number(terms?.feeAmount));
      if(impact)savedImpact=`签署新增 / Add ${impact.add} min · 余额 / Balance ${pkg.remainingMinutes} → ${(pkg.remainingMinutes??0)+impact.add} min`;
    }catch(err){creditWarning=err instanceof Error?err.message:"Review required / 请核对";}
  }
  const likelyLegacyNoContract = !credit.first &&
    usesStudentContractFlow &&
    !latestContract &&
    Boolean(
      data.invoices.length > 0 ||
        data.receipts.length > 0 ||
        pkg.paid ||
        pkg.paidAt ||
        (pkg.totalMinutes ?? 0) > (pkg.remainingMinutes ?? 0)
    );
  const contractFromParentIntake =
    Boolean(latestContract && latestParentIntakeForPackage && latestParentIntakeForPackage.contractId === latestContract.id);
  const today = new Date().toISOString().slice(0, 10);
  const defaultCareEnd = formatBusinessDateOnly(annualCareEndDate(
    careEngagement?.startDate ?? new Date(`${today}T00:00:00+08:00`),
  ));
  const currentCareScopeIds = careContractStringArray(careEngagement?.scopeJson);
  const currentCareScopeLabels = CARE_SCOPE_OPTIONS
    .filter((item) => currentCareScopeIds.includes(item.id))
    .map((item) => lang === "EN" ? item.en : lang === "ZH" ? item.zh : `${item.en} / ${item.zh}`);
  const eduTrustProfile = pkg.course.eduTrustProfile;
  const canCreateSsgContract =
    Boolean(eduTrustProfile && isEduTrustCourseContractReady(eduTrustProfile)) &&
    isEduTrustPackageHoursReady({
      totalMinutes: pkg.totalMinutes,
      minTotalHours: eduTrustProfile?.minTotalHours ?? 50,
    });

  return (
    <div className={fullCareWorkspace ? styles.fullCareWorkspace : undefined}>
      <div className={styles.workspaceHeader}>
        <div>
          <div className={styles.workspaceEyebrow}>{fullCareWorkspace ? t(lang, "FULL CARE CONTRACTS", "全托管签约") : t(lang, "TUITION CONTRACTS", "普通课时签约")}</div>
          <h2>{fullCareWorkspace ? t(lang, "Full Care Contract Workspace", "全托管合同工作台") : t(lang, "Ordinary Contract Workspace", "普通合同工作台")}</h2>
          <p>{fullCareWorkspace
            ? t(lang, "One combined agreement for the selected annual tuition package and Full Care service. Ordinary top-ups and tuition-only renewals stay outside this workspace.", "这里只生成包含全年课时包与全托管服务的一份整合合同。普通加课和仅课时续费不在这里处理。")
            : t(lang, "Tuition-only purchases, top-ups and renewals. Full Care agreements are handled in their own workspace.", "这里只处理普通课时首购、加课和续费；全托管合同在独立工作台处理。")}</p>
        </div>
        <div className={styles.workspaceSwitch} aria-label={t(lang, "Contract workspace", "合同工作台切换")}>
          <a data-active={!fullCareWorkspace} href={buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack })}>{t(lang, "Ordinary contracts", "普通合同")}</a>
          {careEngagement || hasFullCareContract ? <a data-active={fullCareWorkspace} href={buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace: "full-care" })}>{t(lang, "Full Care contracts", "全托管合同")}</a> : null}
        </div>
      </div>
      <div style={{ marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <a href={buildPackageBillingHref(packageId, { sourceWorkflow, receiptsBack })}>← {t(lang, "Back to Package Billing", "返回课包账单")}</a>
        <span style={{ color: "#94a3b8" }}>·</span>
        <a href="/admin/packages">{t(lang, "Back to Packages", "返回课包列表")}</a>
        <span style={{ color: "#94a3b8" }}>·</span>
        <a href={`/admin/finance/documents?channel=PARENT&packageId=${encodeURIComponent(packageId)}`}>{t(lang, "Full invoices & receipts", "完整发票与收据")}</a>
        <span style={{ color: "#94a3b8" }}>·</span>
        <a href={`/admin/finance/deleted-invoices?channel=PARENT&packageId=${encodeURIComponent(packageId)}`}>{t(lang, "Deleted draft history", "已删除草稿历史")}</a>
        {!fullCareWorkspace && latestContract && (renewalOverview?.canOpenCash || renewalException) ? <><span style={{ color: "#94a3b8" }}>·</span><a href={`/admin/packages/${encodeURIComponent(packageId)}/contract/renewal-exception?contractId=${encodeURIComponent(latestContract.id)}`}>{t(lang, "Cash renewal exception · add hours before signing", "现金续费例外｜先加课时，后补签")}</a></> : null}
      </div>
      {err ? <div style={{ marginBottom: 12, color: "#b00" }}>{err}</div> : null}
      {msg ? <div style={{ marginBottom: 12, color: "#166534" }}>{msg}</div> : null}

      {!fullCareWorkspace && careEngagement ? (
        <div className={styles.separationNotice}>
          <div><strong>{t(lang, "Full Care is separated from ordinary contracts", "全托管合同已经与普通合同分开")}</strong><span>{t(lang, "Open the dedicated workspace to select the annual plan, service scope and service terms.", "全年方案、服务范围和服务条款只在全托管合同工作台填写。")}</span></div>
          <a href={buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack, workspace: "full-care" })}>{t(lang, "Open Full Care workspace", "进入全托管合同工作台")}</a>
        </div>
      ) : null}

      {fullCareWorkspace && !careEngagement && !latestContract ? <div className={styles.workspaceError}>{t(lang, "Create the student's Full Care project before preparing this agreement.", "请先建立该学生的全托管项目，再准备全托管合同。")}</div> : null}

      {!usesStudentContractFlow ? (
        <div style={{ border: "1px solid #dbe4f0", borderRadius: 14, background: "#f8fafc", padding: 16, display: "grid", gap: 10 }}>
          <div style={{ fontWeight: 800 }}>{t(lang, "Contract flow not used", "当前不使用合同流程")}</div>
          <div style={{ color: "#475569", fontSize: 14 }}>
            {t(lang, "Partner settlement packages stay outside the student contract workflow, so there is no separate contract workspace for this package.", "合作方课包不走学生合同流程，因此这个课包没有单独的合同工作台。")}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ border: "1px solid #dbeafe", borderRadius: 14, background: "#f8fbff", padding: 16, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ display: "grid", gap: 4 }}>
                <div style={{ fontWeight: 800 }}>{t(lang, "Contract flow", "合同流程")}</div>
                <div style={{ color: "#475569", fontSize: 13 }}>
                  {fullCareWorkspace
                    ? t(lang, "Only Full Care drafts and signed Full Care history appear here.", "这里只显示全托管草稿及已签全托管合同历史。")
                    : t(lang, "Only tuition-only drafts and ordinary signed history appear here.", "这里只显示普通课时合同草稿及普通合同历史。")}
                </div>
              </div>
              {latestContract ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <WorkbenchStatusChip
                    label={`${studentContractStatusLabel(latestContract.status)} / ${studentContractStatusLabelZh(latestContract.status)}`}
                    tone={contractTone(latestContract.status)}
                    strong={contractNeedsParentInfo(latestContract.status) || latestContract.status === "READY_TO_SIGN"}
                  />
                  <WorkbenchStatusChip
                    label={`${studentContractFlowLabel(latestContract.flowType)} / ${studentContractFlowLabelZh(latestContract.flowType)}`}
                    tone="neutral"
                  />
                  <WorkbenchStatusChip
                    label={contractBusinessInfo?.careServiceIncluded ? "Full Care Service Agreement / 全程托管服务合同" : studentContractModeLabel(latestContract.contractMode)}
                    tone={latestContract.contractMode === "SSG_STANDARD_PEI_V4" ? "success" : "neutral"}
                  />
                  {renewalException?.status === "ACTIVATED" ? <WorkbenchStatusChip label={latestContract.signedAt ? t(lang, "Finance exception · parent signed", "财务例外激活 · 家长已补签") : t(lang, "Finance exception activated · parent signature pending", "财务例外已激活 · 家长待补签")} tone={latestContract.signedAt ? "success" : "warn"} /> : null}
                </div>
              ) : (
                <WorkbenchStatusChip label={workspaceContracts.length ? t(lang,"No active contract; history retained","暂无有效合同，历史已保留") : t(lang,"No contract yet","尚无合同")} tone="neutral" />
              )}
            </div>

            {latestContract ? (
              <>
                {renewalOrder && !renewalOrder.cancelledAt ? <p style={{padding:14,background:"#ecfdf5"}}><a href={`/admin/renewals/orders?id=${renewalOrder.id}`}>{renewalOrder.activatedAt ? "Renewal active under signed master + parent confirmation / 已按原协议及家长确认激活" : "Continue in renewal order / 请到续费确认单继续处理"} →</a></p> : latestContract.flowType === "RENEWAL" && latestContract.status === "READY_TO_SIGN" ? <p><a href={`/admin/renewals/orders?contractId=${latestContract.id}`}>Check same-term renewal eligibility / 核对同条件续费资格 →</a></p> : null}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
                  <div style={{ border: "1px solid #dbeafe", borderRadius: 12, background: "#fff", padding: "12px 14px", display: "grid", gap: 8 }}>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{t(lang, "Current stage", "当前阶段")}</div>
                    <div style={{ fontWeight: 800 }}>
                      {studentContractStatusLabel(latestContract.status)} / {studentContractStatusLabelZh(latestContract.status)}
                    </div>
                    <div style={{ fontSize: 13, color: "#475569" }}>
                      {contractNeedsParentInfo(latestContract.status)
                        ? t(lang, "Waiting for the parent to submit their profile details.", "正在等待家长提交资料。")
                        : latestContract.status === "INTAKE_SUBMITTED"
                          ? t(lang, "Parent details are in. The school team should complete fee and hours before sending the formal contract.", "家长资料已到位，接下来请教务补充课时与费用，再发送正式合同。")
                          : latestContract.status === "CONTRACT_DRAFT"
                            ? t(lang, "Commercial details are editable here. Save changes, then generate the formal sign link.", "课时和费用可以在这里修改。保存后再生成正式签字链接。")
                            : latestContract.status === "READY_TO_SIGN"
                              ? t(lang, "The formal sign link is ready. If you change the draft below, the sign link will be regenerated.", "正式签字链接已准备好。如果修改下方合同内容，需要重新生成签字链接。")
                              : latestContract.status === "INVOICE_CREATED"
                                ? latestContract.flowType === "RENEWAL"
                                  ? t(lang, "Signed and linked to billing. Check the ledger for net hours after corrections.", "已签署并关联发票，更正后的有效课时以流水为准。")
                                  : t(lang,"Signed and linked to billing.","已签署并关联发票。")
                                : t(lang, "This contract is archived or closed. Create a new one only if a new contract version is truly needed.", "当前合同已经完成或关闭。只有确实需要新版本时，才重新创建。")}
                    </div>
                  </div>

                  {latestContract.flowType === "NEW_PURCHASE" || contractNeedsParentInfo(latestContract.status) ? (
                    <div style={{ border: "1px solid #dbeafe", borderRadius: 12, background: "#fff", padding: "12px 14px", display: "grid", gap: 8 }}>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {contractFromParentIntake ? t(lang, "Parent intake record", "家长资料记录") : t(lang, "Parent info link", "家长资料链接")}
                      </div>
                      <div style={{ fontWeight: 700 }}>
                        {contractFromParentIntake
                          ? t(lang, "Submitted before student creation", "已在建学生前提交")
                          : latestContract.intakeExpiresAt
                            ? t(lang, `Expires ${latestContract.intakeExpiresAt.toLocaleString("en-SG")}`, `有效至 ${latestContract.intakeExpiresAt.toLocaleString("zh-CN")}`)
                            : t(lang, "No expiry", "无过期时间")}
                      </div>
                      <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                        {contractNeedsParentInfo(latestContract.status)
                          ? t(lang, "Waiting for the parent to finish the profile form. Resend only if the link expires or the parent cannot find it.", "正在等待家长完成资料表。只有链接过期或家长找不到时才需要重发。")
                          : t(lang, "Parent details are already on file, so the school team can move on to lesson hours and fee details.", "家长资料已经在系统里，教务现在可以继续补课时和费用。")}
                      </div>
                      {!contractFromParentIntake && contractIntakePath ? (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <a href={contractIntakePath} target="_blank" rel="noreferrer">
                            {t(lang, "Open info link", "打开资料链接")}
                          </a>
                          <CopyTextButton
                            text={contractIntakeShare}
                            label={t(lang, "Copy info link", "复制资料链接")}
                            copiedLabel={t(lang, "Copied", "已复制")}
                            style={{ borderRadius: 999, border: "1px solid #cbd5e1", background: "#fff", padding: "6px 10px", fontWeight: 700 }}
                          />
                        </div>
                      ) : null}
                      {contractParentInfo ? (
                        <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                          {contractParentInfo.parentFullNameEn} · {contractParentInfo.phone} · {contractParentInfo.email}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div style={{ border: "1px solid #dbeafe", borderRadius: 12, background: "#fff", padding: "12px 14px", display: "grid", gap: 8 }}>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{t(lang, "Renewal contract mode", "续费合同模式")}</div>
                      <div style={{ fontWeight: 700 }}>{t(lang, "Parent profile reused", "复用家长资料")}</div>
                      <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                        {contractParentInfo
                          ? `${contractParentInfo.parentFullNameEn} · ${contractParentInfo.phone} · ${contractParentInfo.email}`
                          : t(lang, "This renewal contract reuses the latest signed parent profile on the student record.", "当前续费合同会复用该学生最近一次已确认的家长资料。")}
                        <br />
                        {latestContract.signedAt ? t(lang,"Signature complete. No repeat signature required.","已完成签署，无需重复签字。") : renewalException?.status === "ACTIVATED"
                          ? t(lang, "Finance has linked the current invoice and added these renewal hours after management approval and full cash verification. The parent's signature is still pending; signing later will not add hours again.", "财务已在本次管理审批和足额现金核验后关联发票、增加续费课时。家长仍待补签；之后签署不会再次增加课时。")
                          : t(lang, "After the parent signs, the system will auto-create or link the chosen invoice and add the renewal hours to this package.", "家长签字后，系统会按所选方式新建或关联发票，并把续费课时加入当前课包。")}
                      </div>
                    </div>
                  )}

                  <div style={{ border: "1px solid #dbeafe", borderRadius: 12, background: "#fff", padding: "12px 14px", display: "grid", gap: 8 }}>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{latestContract.signedAt ? t(lang,"Signed documents","已签文件") : t(lang, "Formal sign link", "正式签字链接")}</div>
                    <details open={!latestContract.signedAt}><summary>{latestContract.signedAt ? t(lang,"Original signing link (history)","原签署链接（历史）") : t(lang,"Signing progress","签署进度")}</summary>
                    <div style={{ fontWeight: 700 }}>
                      {latestContract.signToken
                        ? latestContract.signExpiresAt
                          ? t(lang, `Expires ${latestContract.signExpiresAt.toLocaleString("en-SG")}`, `有效至 ${latestContract.signExpiresAt.toLocaleString("zh-CN")}`)
                          : t(lang, "Ready to sign", "可签署")
                        : t(lang, "Not generated yet", "尚未生成")}
                    </div>
                    <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                      {latestContract.status === "READY_TO_SIGN"
                        ? latestContract.signViewedAt
                          ? t(
                              lang,
                              `Viewed by parent on ${latestContract.signViewedAt.toLocaleString("en-SG")}. Resend only if the link has expired or the business details changed.`,
                              `家长已于 ${latestContract.signViewedAt.toLocaleString("zh-CN")} 打开过签字链接。只有链接过期或商务信息变化时，才需要重发。`
                            )
                          : t(lang, "Waiting for the parent to open and sign the formal agreement.", "正在等待家长打开并签署正式合同。")
                        : latestContract.signToken
                          ? t(lang, "This contract version already has a formal sign link attached.", "这份合同版本已经带有正式签字链接。")
                          : t(lang, "Generate the formal sign link after the school checks lesson hours and fee details.", "教务确认课时和费用后，再生成正式签字链接。")}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {creditWarning?<strong role="alert" style={{color:"#9a3412"}}>{creditWarning}</strong>:savedImpact?<strong style={{color:"#065f46"}}>{savedImpact}</strong>:null}
                      {contractSignPath && !creditWarning ? (
                        <>
                          <a href={contractSignPath} target="_blank" rel="noreferrer">
                            {t(lang, "Open sign link", "打开签字链接")}
                          </a>
                          <CopyTextButton
                            text={contractSignShare}
                            label={t(lang, "Copy sign link", "复制签字链接")}
                            copiedLabel={t(lang, "Copied", "已复制")}
                            style={{ borderRadius: 999, border: "1px solid #cbd5e1", background: "#fff", padding: "6px 10px", fontWeight: 700 }}
                          />
                        </>
                      ) : null}
                    </div></details><div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                      {latestContract.contractSnapshot ? (
                        <a href={`/api/exports/student-contract/${encodeURIComponent(latestContract.id)}`} target="_blank" rel="noreferrer">
                          {t(lang, "Preview contract PDF", "预览合同 PDF")}
                        </a>
                      ) : null}
                      {latestContract.signedPdfPath ? (
                        <a href={`/api/exports/student-contract/${encodeURIComponent(latestContract.id)}?download=1`}>
                          {t(lang, "Download signed PDF", "下载已签署 PDF")}
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>

                {contractCanEditDraft(latestContract.status) && renewalException?.status !== "ACTIVATED" && (!renewalOrder || renewalOrder.cancelledAt) && contractParentInfo ? (
                  <div style={{ border: "1px solid #cbd5e1", borderRadius: 12, background: "#fff", padding: 14, display: "grid", gap: 12 }}>
                    <div style={{ display: "grid", gap: 4 }}>
                      <div style={{ fontWeight: 800 }}>{t(lang, "Contract draft details", "合同草稿信息")}</div>
                      <div style={{ color: "#475569", fontSize: 13 }}>
                        {t(lang, "Keep only the business fields here: lesson hours, fee amount, bill-to, and agreement date. Save once and the system will prepare the latest sign link for you.", "这里只保留教务需要补充的业务字段：课时、费用、开票对象和合同日期。保存一次，系统就会按最新内容生成签字链接。")}
                      </div>
                    </div>
                    <form action={prepareContractSignAction} style={{ display: "grid", gap: 12 }}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="contractId" value={latestContract.id} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="careEngagementId" value={careEngagement?.id ?? contractBusinessInfo?.careEngagementId ?? ""} />
                      <input type="hidden" name="flowType" value={latestContract.flowType} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <input type="hidden" name="workspace" value={contractWorkspace} />
                      {credit.ordinary&&latestContract.contractMode==="TUITION_AGREEMENT"&&<PostingPreview renewal={latestContract.flowType==="RENEWAL"} total={pkg.totalMinutes??0} balance={pkg.remainingMinutes??0} invoices={credit.invoices.map(i=>({id:i.id,number:i.invoiceNo,initial:autoInitial(i),amount:i.totalAmount,used:credit.prior.some(c=>c.invoiceId===i.id)||credit.posts.some(c=>c.invoiceId===i.id)}))} manual={credit.manual.map(t=>({id:t.id,date:formatBusinessDateOnly(t.createdAt),minutes:t.deltaMinutes}))} selected={latestContractInvoiceChoice?.postedTxnId}/>}
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
                        <label style={{ display: "grid", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Total minutes / 总课时分钟", "Total minutes / 总课时分钟")}</span>
                          <input name="totalMinutes" type="number" min={0} readOnly={fullCareWorkspace} defaultValue={contractBusinessInfo?.careServiceIncluded ? contractBusinessInfo.totalMinutes ?? selectedCarePricingPlan.hours * 60 : contractBusinessInfo?.totalMinutes ?? pkg.totalMinutes ?? ""} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #cbd5e1", background: fullCareWorkspace ? "#f8fafc" : "#fff" }} />
                        </label>
                        <label style={{ display: "grid", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Fee amount / 合同金额", "Fee amount / 合同金额")}</span>
                          <input name="feeAmount" type="number" min={0} step="0.01" readOnly={fullCareWorkspace} defaultValue={contractBusinessInfo?.careServiceIncluded ? contractBusinessInfo.feeAmount ?? selectedCarePricingPlan.totalFee : contractBusinessInfo?.feeAmount ?? pkg.paidAmount ?? ""} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #cbd5e1", background: fullCareWorkspace ? "#f8fafc" : "#fff" }} />
                        </label>
                        <label style={{ display: "grid", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Bill to / 开票对象", "Bill to / 开票对象")}</span>
                          <input name="billTo" defaultValue={contractBusinessInfo?.billTo ?? pkg.student.name} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #cbd5e1" }} />
                        </label>
                        <label style={{ display: "grid", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Agreement date / 合同日期", "Agreement date / 合同日期")}</span>
                          <input name="agreementDateIso" type="date" defaultValue={contractBusinessInfo?.agreementDateIso ?? today} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #cbd5e1" }} />
                        </label>
                      </div>
                      {fullCareWorkspace ? (
                        <div className={styles.careAgreementPanel}>
                          <div style={{ display: "grid", gap: 4 }}>
                            <input name="careServiceIncluded" type="hidden" value="on" />
                            <div className={styles.careAgreementTitle}>{t(lang, "Full Care agreement details", "全托管合同信息")}</div>
                            <div style={{ color: "#166534", fontSize: 13, lineHeight: 1.55 }}>
                              {t(lang, "The parent signs one Full Care Service Agreement. The service is not named after the student's current course; only the standard or IB/AP tuition price tier is selected.", "家长签署一份《全程托管服务合同》。合同不以学生当前课程命名，只选择标准课程或 IB/AP 课程价格档。")}
                            </div>
                            {careAlreadyContracted ? (
                              <div style={{ color: "#9a3412", fontSize: 13, lineHeight: 1.55 }}>
                                {t(lang, "This care year already has another Full Care agreement. Do not use this draft for an in-year tuition top-up; return to the ordinary contract workspace instead.", "本托管年度已经有另一份全托管合同。本年度追加课时不要使用这份草稿，请返回普通合同工作台，只处理课时续费。")}
                              </div>
                            ) : null}
                          </div>

                          <div style={{ borderTop: "1px solid #bbf7d0", paddingTop: 12, display: "grid", gap: 8 }}>
                            <div style={{ fontWeight: 800 }}>Full Care / 全程托管</div>
                            <div style={{ color: "#475569", fontSize: 13 }}>{t(lang, "Signed scope snapshot", "签署时冻结的服务范围")}</div>
                            <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                              {currentCareScopeLabels.length ? currentCareScopeLabels.map((label) => (
                                <span key={label} style={{ border: "1px solid #86efac", background: "#fff", color: "#166534", borderRadius: 999, padding: "5px 9px", fontSize: 12, fontWeight: 700 }}>{label}</span>
                              )) : <span style={{ color: "#b45309", fontSize: 13 }}>{t(lang, "Complete the project scope before generating the sign link.", "请先在全托管项目中完成服务范围，再生成签字链接。")}</span>}
                            </div>
                          </div>

                          <div className={styles.careFormGrid}>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Full Care price plan", "全程托管价格方案")}</span>
                              <select name="carePricingPlan" defaultValue={selectedCarePricingPlan.value} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac", background: "#fff" }}>
                                {availableCarePricingPlans.map((plan) => (
                                  <option key={plan.value} value={plan.value}>{plan.labelEn} / {plan.labelZh} — 原价 S${plan.listFee.toLocaleString("en-SG")}，优惠 {Math.round(plan.discountRate * 100)}%，实付 S${plan.totalFee.toLocaleString("en-SG")}</option>
                                ))}
                              </select>
                              {requiresIbApPricing ? (
                                <span style={{ color: "#9a3412", fontSize: 12, lineHeight: 1.5 }}>
                                  {t(
                                    lang,
                                    `IB/AP detected in this package (${packageCourseNames.filter((name) => fullCareRequiresIbApTier([name])).join(", ")}). Standard plans are blocked.`,
                                    `系统检测到该课包含 IB/AP 课程（${packageCourseNames.filter((name) => fullCareRequiresIbApTier([name])).join("、")}），标准档已被禁止。`
                                  )}
                                </span>
                              ) : null}
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Management special discount (SGD)", "管理层特别优惠（新币）")}</span>
                              <input name="specialDiscountAmount" type="number" min={0} step="0.01" defaultValue={contractBusinessInfo?.specialDiscountAmount ?? 0} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #f59e0b", background: "#fffbeb" }} />
                              <span style={{ color: "#92400e", fontSize: 12 }}>{t(lang, "Admin-only, maximum 15% of the published bundle price.", "仅管理员可使用，最高为公布整包成交价的15%。")}</span>
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Special discount reason", "特别优惠原因")}</span>
                              <input name="specialDiscountReason" defaultValue={contractBusinessInfo?.specialDiscountReason ?? ""} placeholder={t(lang, "Required when discount is used", "使用优惠时必填")} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #f59e0b", background: "#fffbeb" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Service start / 服务开始", "Service start / 服务开始")}</span>
                              <input name="careServiceStartDateIso" type="date" defaultValue={contractBusinessInfo?.careServiceStartDateIso ?? (careEngagement?.startDate ? formatBusinessDateOnly(careEngagement.startDate) : today)} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Service end / 服务结束", "Service end / 服务结束")}</span>
                              <input name="careServiceEndDateIso" type="date" defaultValue={contractBusinessInfo?.careServiceEndDateIso ?? (careEngagement?.endDate ? formatBusinessDateOnly(careEngagement.endDate) : defaultCareEnd)} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Routine update cadence", "常规更新节奏")}</span>
                              <input name="careUpdateCadence" defaultValue={contractBusinessInfo?.careUpdateCadence ?? "Weekly service review / 每周服务复核"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Formal report cadence", "正式报告节奏")}</span>
                              <input name="careReportCadence" defaultValue={contractBusinessInfo?.careReportCadence ?? "Monthly formal report / 每月正式报告"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Parent delivery channel", "家长交付渠道")}</span>
                              <input name="careDeliveryChannel" defaultValue={contractBusinessInfo?.careDeliveryChannel ?? "Parent miniapp and designated company WeChat / 家长小程序及公司指定微信"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Emergency advance ceiling", "紧急代垫上限")}</span>
                              <input name="careEmergencyAdvanceLimit" type="number" min={0} step="0.01" defaultValue={contractBusinessInfo?.careEmergencyAdvanceLimit ?? 300} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Service hours", "服务时间")}</span>
                              <input name="careServiceHours" required defaultValue={contractBusinessInfo?.careServiceHours ?? "Monday-Friday 09:00-18:00 Singapore time, excluding public holidays / 新加坡时间周一至周五09:00-18:00，公共假期除外"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Routine response target", "常规响应目标")}</span>
                              <input name="careRoutineResponseTarget" required defaultValue={contractBusinessInfo?.careRoutineResponseTarget ?? "Within 1 business day / 1个工作日内"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Urgent response target", "紧急响应目标")}</span>
                              <input name="careUrgentResponseTarget" required defaultValue={contractBusinessInfo?.careUrgentResponseTarget ?? "Remote acknowledgement within 2 hours during service hours / 服务时间内2小时远程响应"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Included on-site support", "包含现场支持额度")}</span>
                              <input name="careIncludedOnsiteSupport" required defaultValue={contractBusinessInfo?.careIncludedOnsiteSupport ?? "0 hours / 0 visits unless separately written here / 除本栏另行填写外为0小时、0次"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Refund rule", "退款核算规则")}</span>
                              <textarea name="careRefundRule" required rows={3} defaultValue={contractBusinessInfo?.careRefundRule ?? "Unused tuition is calculated at the effective contracted hourly rate; Full Care service fee is earned monthly in 12 equal service periods; completed/current-period work and approved third-party costs are deducted; changing package size recalculates the applicable bundle discount. / 未使用课时按合同实际成交课时单价核算；托管费按12个服务月分期确认；扣除已完成或当期托管工作及已批准第三方成本；变更课包数量时重新核算适用整包折扣。"} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #86efac", resize: "vertical" }} />
                            </label>
                            <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Legal / tax / PDPA approval reference", "法务、税务及PDPA审批依据")}</span>
                              <input name="careComplianceApprovalReference" required defaultValue={contractBusinessInfo?.careComplianceApprovalReference ?? ""} placeholder={t(lang, "Required: approval date, approver and document/version reference", "必填：审批日期、审批人及文件/版本编号")} style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #f59e0b", background: "#fffbeb" }} />
                              <span style={{ color: "#92400e", fontSize: 12 }}>{t(lang, "The signing link is blocked until this evidence is recorded.", "未记录该审批依据前，系统不会生成签字链接。")}</span>
                            </label>
                          </div>
                          <div style={{ borderTop: "1px solid #bbf7d0", paddingTop: 12, color: "#166534", fontSize: 13, lineHeight: 1.6 }}>
                            {t(lang, "The selected care project locks the care type. 100h is full price; 200h discounts the whole bundle by 5%; 300h by 8%. Any management special discount is separately approved and audited.", "托管类型由当前托管项目锁定。100小时原价；200小时整包优惠5%；300小时整包优惠8%。管理层特别优惠单独审批并留痕。")}
                          </div>
                        </div>
                      ) : null}
                      {latestContract.flowType === "RENEWAL" ? (
                        <div style={{ border: "1px solid #fed7aa", borderRadius: 12, background: "#fff7ed", padding: 12, display: "grid", gap: 10 }}>
                          <div style={{ display: "grid", gap: 4 }}>
                            <div style={{ fontWeight: 800, color: "#9a3412" }}>{t(lang, "Renewal invoice decision", "续费发票处理方式")}</div>
                            <div style={{ color: "#9a3412", fontSize: 13, lineHeight: 1.5 }}>
                              {t(lang, "Choose before sending the sign link. This prevents a renewal contract from silently creating a duplicate invoice when finance has already issued one.", "发送签字链接前必须选择，避免财务已提前开票时，续费合同签署后又静默生成重复发票。")}
                            </div>
                          </div>
                          {similarRenewalInvoices.length > 0 ? (
                            <div style={{ border: "1px solid #fdba74", borderRadius: 10, background: "#fffbeb", padding: 10, color: "#92400e", fontSize: 13, lineHeight: 1.5 }}>
                              {t(lang, `Similar invoice exists (${similarRenewalInvoices.map((invoice) => invoice.invoiceNo).join(", ")}). Add a confirmation note if you still create a new invoice.`, `已存在类似发票（${similarRenewalInvoices.map((invoice) => invoice.invoiceNo).join(", ")}）。如果仍要新开发票，请填写确认备注。`)}
                            </div>
                          ) : null}
                          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 700 }}>
                            <input
                              type="radio"
                              name="invoiceChoiceMode"
                              value="CREATE_NEW"
                              defaultChecked={!latestContractInvoiceChoice || latestContractInvoiceChoice.mode === "CREATE_NEW"}
                            />
                            <span>{t(lang, "Create new invoice after parent signs / 家长签署后生成新发票", "Create new invoice after parent signs / 家长签署后生成新发票")}</span>
                          </label>
                          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 700 }}>
                            <input
                              type="radio"
                              name="invoiceChoiceMode"
                              value="LINK_EXISTING"
                              defaultChecked={latestContractInvoiceChoice?.mode === "LINK_EXISTING"}
                            />
                            <span>{t(lang, "Link existing invoice / 关联已有发票", "Link existing invoice / 关联已有发票")}</span>
                          </label>
                          {latestContractInvoiceOptions.length > 0 ? (
                            <label style={{ display: "grid", gap: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Existing invoice to link", "选择要关联的已有发票")}</span>
                              <select
                                name="invoiceChoiceInvoiceId"
                                defaultValue={latestContractInvoiceChoice?.invoiceId ?? ""}
                                style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #fdba74" }}
                              >
                                <option value="">{t(lang, "Select invoice if linking existing", "如果关联已有发票，请选择")}</option>
                                {latestContractInvoiceOptions.map((option) => (
                                  <option key={option.invoice.id} value={option.invoice.id}>
                                    {option.invoice.invoiceNo} | {option.invoice.issueDate} | SGD {Number(option.invoice.totalAmount || 0).toFixed(2)} | {option.hasReceipt ? t(lang, "receipt exists", "已有收据") : t(lang, "no receipt", "无收据")} | {option.linkedContracts.length ? t(lang, "linked contract", "已关联合同") : t(lang, "no linked contract", "未关联合同")} | {option.source === "CONTRACT" ? t(lang, "contract-created", "合同生成") : t(lang, "manual", "手动")}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <div style={{ color: "#92400e", fontSize: 13 }}>
                              {t(lang, "No existing invoice is available for this package.", "当前课包没有可关联的已有发票。")}
                            </div>
                          )}
                          <label style={{ display: "grid", gap: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 700 }}>{t(lang, "Confirmation note", "确认备注")}</span>
                            <textarea
                              name="invoiceChoiceNote"
                              defaultValue={latestContractInvoiceChoice?.confirmationNote ?? ""}
                              placeholder={t(lang, "Required when linking a receipted invoice or creating a new invoice despite a similar one", "关联已有收据的发票，或已有类似发票仍要新开时必填")}
                              style={{ minHeight: 58, padding: "8px 10px", borderRadius: 10, border: "1px solid #fdba74" }}
                            />
                          </label>
                          {latestContractInvoiceChoice ? (
                            <div style={{ color: "#64748b", fontSize: 12 }}>
                              {t(lang, "Last saved", "上次保存")}: {latestContractInvoiceChoice.mode} · {latestContractInvoiceChoice.selectedBy} · {new Date(latestContractInvoiceChoice.selectedAt).toLocaleString(lang === "ZH" ? "zh-CN" : "en-SG")}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                        <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #16a34a", background: "#16a34a", color: "#fff", fontWeight: 700 }}>
                          {latestContract.status === "READY_TO_SIGN"
                            ? t(lang, "Save and refresh sign link", "保存并刷新签字链接")
                            : t(lang, "Save and generate sign link", "保存并生成签字链接")}
                        </button>
                      </div>
                    </form>
                  </div>
                ) : null}

                {latestContract.signedAt || latestContract.invoiceNo || latestContract.status === "INVOICE_CREATED" ? (
                  <div style={{ border: "1px solid #bbf7d0", borderRadius: 12, background: "#f0fdf4", padding: 14, display: "grid", gap: 8 }}>
                    <div style={{ fontWeight: 800, color: "#166534" }}>{t(lang, "Signed result", "签署完成结果")}</div>
                    <div style={{ color: "#166534", fontSize: 13 }}>
                      {t(
                        lang,
                        latestContract.invoiceId
                          ? "Signed. Review the linked invoice and collection status separately."
                          : "The parent has finished signing. The old invoice draft has already been removed, so this signed version now stays in history while you prepare the corrected contract version.",
                        latestContract.invoiceId
                          ? "家长已签署，请分别核对关联发票与收款进度。"
                          : "家长已经完成签字。旧发票草稿已删除，这份已签版本会保留在历史里，接下来请创建更正合同版本。"
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, color: "#166534" }}>
                      <span>{t(lang, "Invoice", "发票")}: {latestContract.invoiceNo ?? "-"}</span>
                      {latestContract.invoiceCreatedAt ? (
                        <span>{t(lang, "Created", "创建于")}: {latestContract.invoiceCreatedAt.toLocaleString(lang === "ZH" ? "zh-CN" : "en-SG")}</span>
                      ) : null}
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      {latestContract.invoiceId ? (
                        <a href={`/api/exports/parent-invoice/${encodeURIComponent(latestContract.invoiceId)}`} target="_blank" rel="noreferrer">
                          {t(lang, "Open invoice PDF", "打开对应发票 PDF")}
                        </a>
                      ) : null}
                      <a href={buildPackageBillingHref(packageId, { sourceWorkflow, receiptsBack }) + "#invoices"}>
                        {t(lang, "Open invoice lane", "打开发票区")}
                      </a>
                      {canDeleteLatestContractInvoiceDraft && latestContractInvoice ? (
                        <InvoiceArchiveForm action={deleteInvoiceAction} lang={lang} packageId={packageId} view="contract">
                          <input type="hidden" name="packageId" value={packageId} />
                          <input type="hidden" name="invoiceId" value={latestContractInvoice.id} />
                          <input type="hidden" name="expectedUpdatedAt" value={latestContractInvoice.updatedAt} />
                          <input required minLength={10} maxLength={2000} name="reason" aria-label={t(lang,"Deletion review reason","删除核对原因")} placeholder={t(lang,"Reason (at least10 characters)","核对原因（至少10字）")} />
                          <input type="hidden" name="source" value={sourceWorkflow} />
                          <input type="hidden" name="receiptsBack" value={receiptsBack} />
                          <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #b45309", background: "#fff7ed", color: "#9a3412", fontWeight: 700 }}>
                            {t(lang, "Delete old invoice draft", "删除旧发票草稿")}
                          </button>
                        </InvoiceArchiveForm>
                      ) : null}
                    </div>
                    {contractBusinessInfo?.careServiceIncluded ? (
                      <div style={{ borderTop: "1px solid #86efac", paddingTop: 10, display: "grid", gap: 8 }}>
                        <strong>{t(lang, "Required handover after signature", "签约后的必做交接")}</strong>
                        <div style={{ color: "#166534", fontSize: 13 }}>
                          {parentReportLinkCount > 0
                            ? t(lang, "Parent report access is bound. Continue to the care project and complete the launch gate.", "家长报告权限已绑定，请进入全托管项目完成启动门槛。")
                            : t(lang, "Parent report access is not bound yet. Generate the parent invite before activating the care project.", "家长报告权限尚未绑定；启用全托管项目之前，请先生成家长邀请并完成绑定。")}
                        </div>
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                          <a href={`/admin/students/${encodeURIComponent(pkg.studentId)}#parent-portal`} style={{ display: "inline-flex", minHeight: 40, alignItems: "center", padding: "8px 12px", border: "1px solid #86efac", borderRadius: 8, color: "#166534", fontWeight: 750, textDecoration: "none" }}>{t(lang, "Parent binding", "家长绑定")}</a>
                          {careEngagement ? <a href={`/admin/care/${encodeURIComponent(careEngagement.id)}`} style={{ display: "inline-flex", minHeight: 40, alignItems: "center", padding: "8px 12px", border: "1px solid #15803d", borderRadius: 8, background: "#15803d", color: "#fff", fontWeight: 800, textDecoration: "none" }}>{t(lang, "Open launch gate", "打开启动门槛")}</a> : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {fullCareWorkspace && careEngagement ? (
                  <details style={{ border: "1px solid #cbd5e1", borderRadius: 12, background: "#f8fafc", overflow: "hidden" }}>
                    <summary style={{ cursor: "pointer", padding: 14, fontWeight: 800, color: "#334155" }}>
                      {t(lang, "Current Full Care price catalogue (preview only)", "当前全托管价目表（仅预览）")}
                    </summary>
                    <div style={{ borderTop: "1px solid #e2e8f0", padding: 14, display: "grid", gap: 12 }}>
                      <div style={{ color: "#64748b", fontSize: 13, lineHeight: 1.55 }}>
                        {t(lang, "Use this to explain options to the parent. Opening this preview never changes the signed contract, package balance or invoice.", "用于向家长解释可选方案。打开此预览不会修改已签合同、课包余额或发票。")}
                      </div>
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", minWidth: 720, borderCollapse: "collapse", fontSize: 13 }}>
                          <thead><tr style={{ color: "#475569", textAlign: "left" }}><th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>{t(lang, "Tier", "价格档")}</th><th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>{t(lang, "Hours", "课时")}</th><th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>{t(lang, "Published", "原价")}</th><th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>{t(lang, "Bundle discount", "整包优惠")}</th><th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>{t(lang, "One-time total", "一次性总价")}</th></tr></thead>
                          <tbody>{availableCarePricingPlans.map((plan) => <tr key={plan.value}><td style={{ padding: "9px 10px", borderBottom: "1px solid #e2e8f0", fontWeight: 750 }}>{plan.tier === "IB_AP" ? "IB/AP" : t(lang, "Standard", "标准")}</td><td style={{ padding: "9px 10px", borderBottom: "1px solid #e2e8f0" }}>{plan.hours}h</td><td style={{ padding: "9px 10px", borderBottom: "1px solid #e2e8f0" }}>S${plan.listFee.toLocaleString("en-SG")}</td><td style={{ padding: "9px 10px", borderBottom: "1px solid #e2e8f0", color: "#166534", fontWeight: 750 }}>{Math.round(plan.discountRate * 100)}% · S${plan.bundleSavings.toLocaleString("en-SG")}</td><td style={{ padding: "9px 10px", borderBottom: "1px solid #e2e8f0", fontWeight: 850 }}>S${plan.totalFee.toLocaleString("en-SG")}</td></tr>)}</tbody>
                        </table>
                      </div>
                      <div style={{ color: "#92400e", fontSize: 12, lineHeight: 1.55 }}>
                        {t(lang, "A management discount can be entered only while preparing a new contract, requires a reason, is audited, and is capped at 15% of the published bundle total.", "管理层优惠只能在准备新合同时填写，必须说明原因并留痕，最高不超过公布整包成交价的15%。")}
                      </div>
                    </div>
                  </details>
                ) : null}

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                  {!contractIsTerminal(latestContract.status) && contractNeedsParentInfo(latestContract.status) && !contractFromParentIntake ? (
                    <form action={resendContractIntakeAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="contractId" value={latestContract.id} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <input type="hidden" name="workspace" value={contractWorkspace} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #2563eb", background: "#fff", color: "#2563eb", fontWeight: 700 }}>
                        {t(lang, "Resend parent info link", "重发资料链接")}
                      </button>
                    </form>
                  ) : null}
                  {!contractIsTerminal(latestContract.status) ? (
                    <ContractVoidForm action={voidContractAction} lang={lang} packageId={packageId} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="contractId" value={latestContract.id} />
                      <input type="hidden" name="expectedUpdatedAt" value={latestContract.updatedAt.toISOString()} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <input type="hidden" name="workspace" value={contractWorkspace} />
                      <input name="reason" placeholder={t(lang, "Void reason", "作废原因")} style={{ minWidth: 220, padding: "8px 10px", borderRadius: 10, border: "1px solid #fca5a5" }} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #dc2626", background: "#fff1f2", color: "#b91c1c", fontWeight: 700 }}>
                        {t(lang, "Void contract only", "仅作废合同")}
                      </button>
                    </ContractVoidForm>
                  ) : null}
                </div>

                {contractIsTerminal(latestContract.status) ? (
                  <>
                      {hasRenewalContractParentInfo && (latestContract.flowType === "NEW_PURCHASE" || (!fullCareWorkspace && credit.ordinary && latestContract.contractMode==="TUITION_AGREEMENT" && !!latestContract.signedAt && pkg.status==="ACTIVE")) ? (
                        <form action={createContractDraftAction}>
                          <input type="hidden" name="packageId" value={packageId} />
                          <input type="hidden" name="studentId" value={pkg.studentId} />
                          <input type="hidden" name="flowType" value="RENEWAL" />
                          <input type="hidden" name="contractMode" value={StudentContractMode.TUITION_AGREEMENT} />
                          <input type="hidden" name="source" value={sourceWorkflow} />
                          <input type="hidden" name="receiptsBack" value={receiptsBack} />
                          <input type="hidden" name="workspace" value={contractWorkspace} />
                          <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #166534", background: "#f0fdf4", color: "#166534", fontWeight: 700 }}>
                            {t(lang, "Additional purchase · prepare renewal draft", "另购课时 · 准备续费草稿")}
                          </button>
                        </form>
                      ) : null}
                  <details><summary style={{cursor:"pointer",fontWeight:700}}>{t(lang,"More · Correct or void this version","更多操作 · 更正或作废本版合同")}</summary>
                  <p>{pkg.student.name} · {pkg.course.name} · {latestContract.invoiceNo ?? "—"} — {t(lang,"For a correction only, stop and consult Finance if the signature preview adds hours. Verify the invoice and receipts separately.","更正前请核对原发票、收据和课时。如仅更正资料，签署预览有新增课时时请停止并联系财务。")}</p>
                  <div style={{ border: "1px solid #fecaca", borderRadius: 12, background: "#fff7f7", padding: 14, display: "grid", gap: 10 }}>
                    <div style={{ fontWeight: 800, color: "#991b1b" }}>{t(lang, "Need a corrected contract version?", "需要更正这份合同吗？")}</div>
                    <div style={{ color: "#7f1d1d", fontSize: 13, lineHeight: 1.6 }}>
                      {t(lang, "Signed or invoiced contracts stay in history. If the signed contract is wrong, mark it void with a reason; invoices, receipts and purchased entitlement remain unchanged and require separate review.", "已经签过或开过票的合同会保留在历史中。如果已签合同有误，请填写原因并作废；发票、收据及购入权益保持不变，须分别核对处理。")}
                    </div>
                    {latestContract.invoiceId ? (
                      <div style={{ border: "1px solid #fecaca", borderRadius: 10, background: "#fff", padding: 10, color: "#7f1d1d", fontSize: 13, lineHeight: 1.5 }}>
                        {t(lang, "Linked invoice", "关联合同发票")}: <strong>{latestContract.invoiceNo ?? "-"}</strong>
                        {" · "}
                        {latestContractInvoiceReceipts.length > 0
                          ? t(lang, "Receipt exists: invoice cannot be deleted automatically.", "已有收据：发票不能自动删除。")
                          : t(lang, "No receipt yet: finance can review whether this invoice should be deleted after contract handling.", "暂无收据：处理合同后，财务可再复核是否删除这张发票。")}
                      </div>
                    ) : null}
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      <a href={buildPackageBillingHref(packageId, { sourceWorkflow, receiptsBack }) + "#invoices"}>
                        {t(lang, "Open old invoice lane first", "先打开旧发票区")}
                      </a>
                      <ContractVoidForm action={voidContractAction} lang={lang} packageId={packageId} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <input type="hidden" name="packageId" value={packageId} />
                        <input type="hidden" name="contractId" value={latestContract.id} />
                      <input type="hidden" name="expectedUpdatedAt" value={latestContract.updatedAt.toISOString()} />
                        <input type="hidden" name="source" value={sourceWorkflow} />
                        <input type="hidden" name="receiptsBack" value={receiptsBack} />
                        <input type="hidden" name="workspace" value={contractWorkspace} />
                        <input required name="reason" placeholder={t(lang, "Required void reason", "必填作废原因")} style={{ minWidth: 220, padding: "8px 10px", borderRadius: 10, border: "1px solid #fca5a5" }} />
                        <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #dc2626", background: "#fff1f2", color: "#b91c1c", fontWeight: 700 }}>
                          {t(lang, "Void signed contract only", "仅作废已签合同")}
                        </button>
                      </ContractVoidForm>














                      <form action={createContractDraftAction}>
                        <input type="hidden" name="packageId" value={packageId} />
                        <input type="hidden" name="studentId" value={pkg.studentId} />
                        <input type="hidden" name="flowType" value={latestContract.flowType} />
                        <input type="hidden" name="contractMode" value={latestContract.contractMode} />
                        <input type="hidden" name="replacementFromContractId" value={latestContract.id} />
                        <input type="hidden" name="source" value={sourceWorkflow} />
                        <input type="hidden" name="receiptsBack" value={receiptsBack} />
                        <input type="hidden" name="workspace" value={contractWorkspace} />
                        <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #991b1b", background: "#991b1b", color: "#fff", fontWeight: 700 }}>
                          {latestContract.flowType === "RENEWAL"
                            ? t(lang, "Correct this renewal contract", "更正本次续费合同")
                            : t(lang, "Create replacement first-purchase contract", "创建新的首购合同版本")}
                        </button>
                      </form>
                    </div>
                  </div>
                  </details></>
                ) : null}
              </>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ color: "#475569", fontSize: 13 }}>
                  {fullCareWorkspace
                    ? t(lang, "Create one combined Full Care agreement for this annual package. This will not appear in ordinary contract history.", "为这个全年课包创建一份整合的全托管合同；它不会混入普通合同历史。")
                    : likelyLegacyNoContract
                    ? t(lang, "This is an existing direct-billing package, so new sales should start as renewal even if parent details need to be collected first.", "这是已有直客课包，所以新的销售应走续费流程；即使还需要先收集家长资料，也不要再走首购。")
                    : t(lang, "Use first-purchase flow only for a genuinely new package. Existing packages and top-ups should use renewal.", "只有真正新课包才走首购；已有课包和增购续费应走续费。")}
                </div>
                {!fullCareWorkspace && likelyLegacyNoContract && packageContracts.length === 0 ? (
                  <div style={{ border: "1px solid #fed7aa", borderRadius: 12, background: "#fff7ed", padding: 12, color: "#9a3412", fontSize: 13, lineHeight: 1.6 }}>
                    {t(lang, "Legacy direct-billing package without contract history detected. The current package can continue, but the next renewal should use the renewal contract flow instead of manual top-up.", "系统识别到这像是一条历史存量直客课包，目前还没有合同历史。当前课包可继续使用，但下一次续费应改走续费合同流程，而不是手工 top-up。")}
                  </div>
                ) : null}
                {!fullCareWorkspace && eduTrustProfile?.isEduTrustCourse ? (
                  <div style={{ border: `1px solid ${canCreateSsgContract ? "#bbf7d0" : "#fed7aa"}`, borderRadius: 12, background: canCreateSsgContract ? "#f0fdf4" : "#fff7ed", padding: 12, color: canCreateSsgContract ? "#166534" : "#9a3412", fontSize: 13, lineHeight: 1.6 }}>
                    {canCreateSsgContract
                      ? t(lang, "This package is ready for SSG Standard PEI-Student Contract v4.0 creation.", "该课包已满足创建 SSG Standard PEI-Student Contract v4.0 的系统条件。")
                      : t(lang, "SSG v4 contract is hidden until the course is marked PERMITTED, the Course File is APPROVED, and package hours meet the configured minimum.", "只有课程标记为 PERMITTED、Course File 为 APPROVED，且课包课时达到最低小时数后，才显示 SSG v4 合同入口。")}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  {fullCareWorkspace && !latestArchivedVoidContract && !otherOpenContract && careEngagement ? (
                    <form action={createContractDraftAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="flowType" value={!credit.first && (hasRenewalContractParentInfo || likelyLegacyNoContract) ? "RENEWAL" : "NEW_PURCHASE"} />
                      <input type="hidden" name="contractMode" value={StudentContractMode.FULL_CARE_AGREEMENT} />
                      <input type="hidden" name="workspace" value="full-care" />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <button type="submit" className={styles.primaryCareAction}>{t(lang, "Create Full Care agreement", "创建全托管合同")}</button>
                    </form>
                  ) : null}
                  {fullCareWorkspace && otherOpenContract ? (
                    <div className={styles.workspaceError}>
                      <strong>{t(lang, "An ordinary contract draft is still open", "当前还有一份普通合同草稿未处理")}</strong>
                      <span>{t(lang, "Complete or void that draft first. The system will not silently turn it into a Full Care agreement.", "请先完成或作废普通合同草稿；系统不会再把普通合同静默变成全托管合同。")}</span>
                      <a href={buildPackageContractHref(packageId, { sourceWorkflow, receiptsBack })}>{t(lang, "Return to ordinary contracts", "返回普通合同工作台")}</a>
                    </div>
                  ) : null}
                  {latestArchivedVoidContract ? (
                    <form action={createContractDraftAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="flowType" value={latestArchivedVoidContract.flowType} />
                      <input type="hidden" name="contractMode" value={latestArchivedVoidContract.contractMode} />
                      <input type="hidden" name="replacementFromContractId" value={latestArchivedVoidContract.id} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <input type="hidden" name="workspace" value={contractWorkspace} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #991b1b", background: "#991b1b", color: "#fff", fontWeight: 700 }}>
                        {latestArchivedVoidContract.flowType === "RENEWAL"
                          ? t(lang, "Create corrected renewal contract", "创建更正版续费合同")
                          : t(lang, "Create corrected first-purchase contract", "创建更正版首购合同")}
                      </button>
                    </form>
                  ) : null}
                  {!fullCareWorkspace && credit.first && <p style={{color:"#066350"}}>首购已入账，补签新增 0 分钟 / First purchase credited. Signing adds 0 min.</p>}
                  {!fullCareWorkspace && !likelyLegacyNoContract ? (
                    <form action={createContractDraftAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="flowType" value="NEW_PURCHASE" />
                      <input type="hidden" name="contractMode" value={StudentContractMode.TUITION_AGREEMENT} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #2563eb", background: "#2563eb", color: "#fff", fontWeight: 700 }}>
                        {t(lang, "Send parent info link", "发送家长资料链接")}
                      </button>
                    </form>
                  ) : null}
                  {!fullCareWorkspace && !likelyLegacyNoContract && canCreateSsgContract ? (
                    <form action={createContractDraftAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="flowType" value="NEW_PURCHASE" />
                      <input type="hidden" name="contractMode" value={StudentContractMode.SSG_STANDARD_PEI_V4} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #0369a1", background: "#eff6ff", color: "#075985", fontWeight: 700 }}>
                        {t(lang, "Create SSG v4 PEI contract", "创建 SSG v4 PEI 合同")}
                      </button>
                    </form>
                  ) : null}
                  {!fullCareWorkspace && !credit.first && (hasRenewalContractParentInfo || likelyLegacyNoContract) ? (
                    <form action={createContractDraftAction}>
                      <input type="hidden" name="packageId" value={packageId} />
                      <input type="hidden" name="studentId" value={pkg.studentId} />
                      <input type="hidden" name="flowType" value="RENEWAL" />
                      <input type="hidden" name="contractMode" value={StudentContractMode.TUITION_AGREEMENT} />
                      <input type="hidden" name="source" value={sourceWorkflow} />
                      <input type="hidden" name="receiptsBack" value={receiptsBack} />
                      <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #16a34a", background: "#fff", color: "#166534", fontWeight: 700 }}>
                        {hasRenewalContractParentInfo
                          ? t(lang, "Create renewal contract", "创建续费合同")
                          : t(lang, "Start renewal intake", "发起续费资料链接")}
                      </button>
                    </form>
                  ) : !fullCareWorkspace && !credit.first ? (
                    <div style={{ fontSize: 13, color: "#475569" }}>
                      {t(lang, "No reusable parent profile yet, so renewal contract is hidden until the first purchase intake has been completed once.", "当前还没有可复用的家长资料，所以在首购资料流程至少完成一次前，不展示续费合同入口。")}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {deletedInvoiceHistory.length > 0 ? (
            <details style={{ border: "1px dashed #cbd5e1", borderRadius: 12, background: "#fff", padding: 14 }}>
              <summary style={{ cursor: "pointer", fontWeight: 800 }}>
                {t(lang, `Deleted invoice draft history (${deletedInvoiceHistory.length})`, `已删发票草稿记录（${deletedInvoiceHistory.length}）`)}
              </summary>
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                <div style={{ color: "#64748b", fontSize: 13, lineHeight: 1.6 }}>
                  {t(
                    lang,
                    "Use this log to check which draft number was removed. Later invoice numbers now stay unchanged after a delete; only deleting the month-end tail number lets the next new draft reuse that tail slot.",
                    "这里会记录被删掉的是哪一张草稿发票。删除后，后面已经存在的发票号现在不会再改；只有删掉当月尾号时，下一张新草稿才会自然补回这个尾号。"
                  )}
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table cellPadding={8} style={{ borderCollapse: "collapse", width: "100%", minWidth: 760 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc" }}>
                        <th align="left">{t(lang, "Deleted invoice no.", "已删发票号")}</th>
                        <th align="left">{t(lang, "Issue date", "开票日期")}</th>
                        <th align="left">{t(lang, "Bill to", "开票对象")}</th>
                        <th align="left">{t(lang, "Deleted by", "删除人")}</th>
                        <th align="left">{t(lang, "Deleted at", "删除时间")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deletedInvoiceHistory.map((row) => (
                        <tr key={row.id} style={{ borderTop: "1px solid #e5e7eb" }}>
                          <td style={{ fontWeight: 700 }}>{row.invoiceNo}</td>
                          <td>{row.issueDate || "-"}</td>
                          <td>{row.billTo || "-"}</td>
                          <td>{row.deletedBy}</td>
                          <td>{new Date(row.deletedAt).toLocaleString(lang === "ZH" ? "zh-CN" : "en-SG")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          ) : null}

          {voidContracts.length > 0 ? (
            <details style={{ border: "1px dashed #cbd5e1", borderRadius: 12, background: "#fff", padding: 14 }}>
              <summary style={{ cursor: "pointer", fontWeight: 800 }}>
                {t(lang, `Void history (${voidContracts.length})`, `作废历史（${voidContracts.length}）`)}
              </summary>
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                <div style={{ color: "#64748b", fontSize: 13 }}>
                  {t(lang, "Only void drafts that were never signed and never generated an invoice can be deleted. Signed or invoiced void contracts stay here as history.", "只有未签字、未开票的作废草稿可以删除。已经签过或开过票的作废合同会保留在这里作为历史记录。")}
                </div>
                {deletableVoidContracts.length > 0 ? (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div style={{ fontWeight: 700, color: "#991b1b" }}>{t(lang, "Void drafts you can delete", "可删除的作废草稿")}</div>
                    {deletableVoidContracts.map((contract) => (
                      <div key={contract.id} style={{ border: "1px solid #fecaca", borderRadius: 12, background: "#fff7f7", padding: 12, display: "grid", gap: 8 }}>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <WorkbenchStatusChip
                            label={`${studentContractFlowLabel(contract.flowType)} / ${studentContractFlowLabelZh(contract.flowType)}`}
                            tone="neutral"
                          />
                          <WorkbenchStatusChip
                            label={`${studentContractStatusLabel(contract.status)} / ${studentContractStatusLabelZh(contract.status)}`}
                            tone="error"
                            strong
                          />
                        </div>
                        <div style={{ fontSize: 13, color: "#7f1d1d", lineHeight: 1.5 }}>
                          {t(lang, "This void draft never reached signature or invoice creation, so it can be safely deleted.", "这份作废草稿还没进入签字和开票阶段，因此可以安全删除。")}
                        </div>
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                          {contract.contractSnapshot ? (
                            <a href={`/api/exports/student-contract/${encodeURIComponent(contract.id)}`} target="_blank" rel="noreferrer">
                              {t(lang, "Preview PDF", "预览 PDF")}
                            </a>
                          ) : null}
                          <form action={deleteVoidContractDraftAction}>
                            <input type="hidden" name="packageId" value={packageId} />
                            <input type="hidden" name="contractId" value={contract.id} />
                            <input type="hidden" name="source" value={sourceWorkflow} />
                            <input type="hidden" name="receiptsBack" value={receiptsBack} />
                            <input type="hidden" name="workspace" value={contractWorkspace} />
                            <button type="submit" style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid #dc2626", background: "#fff1f2", color: "#b91c1c", fontWeight: 700 }}>
                              {t(lang, "Delete void draft", "删除作废草稿")}
                            </button>
                          </form>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {archivedVoidContracts.length > 0 ? (
                  <div style={{ display: "grid", gap: 10 }}>
                    <div style={{ fontWeight: 700, color: "#475569" }}>{t(lang, "Archived contract history", "已归档的合同历史")}</div>
                    {archivedVoidContracts.map((contract) => (
                      <div key={contract.id} style={{ border: "1px solid #e2e8f0", borderRadius: 12, background: "#f8fafc", padding: 12, display: "grid", gap: 8 }}>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <WorkbenchStatusChip
                            label={`${studentContractFlowLabel(contract.flowType)} / ${studentContractFlowLabelZh(contract.flowType)}`}
                            tone="neutral"
                          />
                          <WorkbenchStatusChip
                            label={`${studentContractStatusLabel(contract.status)} / ${studentContractStatusLabelZh(contract.status)}`}
                            tone="error"
                            strong
                          />
                        </div>
                        <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
                          {contract.signedAt
                            ? t(lang, `Signed on ${contract.signedAt.toLocaleString("en-SG")} and kept here as history.`, `已于 ${contract.signedAt.toLocaleString("zh-CN")} 签署，作为历史保留。`)
                            : contract.invoiceNo
                              ? t(lang, `Linked invoice ${contract.invoiceNo} keeps this void record in history.`, `已关联发票 ${contract.invoiceNo}，因此这条作废记录会保留在历史中。`)
                              : t(lang, "This contract stays here for audit or later renewal reference.", "这条记录会保留在这里，供审计或后续续费参考。")}
                        </div>
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                          {contract.contractSnapshot ? (
                            <a href={`/api/exports/student-contract/${encodeURIComponent(contract.id)}`} target="_blank" rel="noreferrer">
                              {t(lang, "Preview PDF", "预览 PDF")}
                            </a>
                          ) : null}
                          {contract.signedPdfPath ? (
                            <a href={`/api/exports/student-contract/${encodeURIComponent(contract.id)}?download=1`}>
                              {t(lang, "Download signed PDF", "下载已签署 PDF")}
                            </a>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      )}
    </div>
  );
}
