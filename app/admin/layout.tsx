import { isRenewalReviewer, trackingPath } from "@/lib/tutor-contracts/tracking";
import WorkflowHelpClient from "./_components/WorkflowHelpClient";
import { requireHrAreaUser } from "@/lib/hr-access";
import { getCurrentUser, isManagerUser, requireAdminAreaUser } from "@/lib/auth";
import { getLang, t } from "@/lib/i18n";
import { parseLedgerIntegrityAlertState, LEDGER_INTEGRITY_ALERT_KEY } from "@/lib/ledger-integrity-alert";
import { prisma } from "@/lib/prisma";
import { isResourceOnlyRole } from "@/lib/staff-roles";
import { adminRoomReservationsPath, canManageAdminRoomReservations } from "@/lib/room-reservations";
import { isOperationsAdminPathAllowed } from "@/lib/operations-admin-access";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { formatBusinessDateTime } from "@/lib/date-only";
import LanguageSelectorClient from "./_components/LanguageSelectorClient";
import AdminWorkspaceContextClient from "./_components/AdminWorkspaceContextClient";
import AdminSidebarNavClient from "./AdminSidebarNavClient";
import { reorganizeAdminNavigation } from "@/lib/admin-navigation";
import SidebarScrollMemoryClient from "./_components/SidebarScrollMemoryClient";
import WorkbenchStickyGuardClient from "./_components/WorkbenchStickyGuardClient";

async function resolvePathnameFromHeaders() {
  const h = await headers();
  const candidates = [
    h.get("x-pathname"),
    h.get("x-invoke-path"),
    h.get("x-matched-path"),
    h.get("next-url"),
    h.get("x-url"),
    h.get("referer"),
  ].filter(Boolean) as string[];

  for (const value of candidates) {
    const raw = value.trim();
    if (!raw) continue;
    if (raw.startsWith("/")) {
      return raw.split("?")[0];
    }
    try {
      return new URL(raw).pathname;
    } catch {
      continue;
    }
  }
  return "";
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = await resolvePathnameFromHeaders();
  if (!pathname) {
    return <>{children}</>;
  }
  const isPublicAdminAuthPath =
    pathname === "/admin/login" || pathname === "/admin/setup" || pathname === "/admin/logout";

  if (isPublicAdminAuthPath) {
    return <>{children}</>;
  }

  const isHrPath = pathname === "/admin/hr" || pathname.startsWith("/admin/hr/");
  const isRoomReservations = pathname === adminRoomReservationsPath;
  const user = await (isRoomReservations ? getCurrentUser() : isHrPath ? requireHrAreaUser() : requireAdminAreaUser());
  if (!user) redirect("/admin/login");
  const manager = await isManagerUser(user);
  const canBookRooms = canManageAdminRoomReservations(user, manager);
  if (isRoomReservations && !canBookRooms) redirect(user.role === "TEACHER" ? "/teacher" : "/admin");
  const hrOnly = user.role === "TEACHER" && !manager && !user.operationsAdmin && user.workspaces.includes("HR");
  const roomOnly = isRoomReservations && user.role === "TEACHER" && !manager && !user.operationsAdmin && !hrOnly;
  if (user.operationsAdmin && !isOperationsAdminPathAllowed(pathname)) {
    redirect("/admin");
  }
  const [lang, showManagerConsole, ledgerAlertRow, employeeProfile] = await Promise.all([
    getLang(),
    Promise.resolve(manager),
    (user.operationsAdmin || hrOnly)
      ? Promise.resolve(null)
      : prisma.appSetting.findUnique({
          where: { key: LEDGER_INTEGRITY_ALERT_KEY },
          select: { value: true },
        }),
    prisma.employeeProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ]);
  const canSeeCare = user.role === "ADMIN" || showManagerConsole || user.operationsAdmin || user.workspaces.includes("CARE");
  const canSeeSharedDocs = showManagerConsole && user.role === "ADMIN";
  const canSeeHr = (user.role === "ADMIN" || user.role === "TEACHER") && (showManagerConsole || user.workspaces.includes("HR"));
  const isFinance = user.role === "FINANCE";
  const isResourceOnly = isResourceOnlyRole(user.role);
  const isCareWorkspace = pathname.startsWith("/admin/care");
  const ledgerAlert = parseLedgerIntegrityAlertState(ledgerAlertRow?.value);
  const approvalInboxLabel = t(lang, "Approval Inbox", "审批提醒");

  const financeAllowedPath =
    (pathname === trackingPath && isRenewalReviewer(user)) ||
    pathname === "/admin" ||
    pathname === "/admin/approvals" ||
    pathname === "/admin/finance/workbench" ||
    pathname === "/admin/finance/student-package-utilization" ||
    pathname === "/admin/finance/individual-student-utility" ||
    pathname === "/admin/finance/tutor-cost-export" ||
    pathname === "/admin/finance/documents" ||
    pathname === "/admin/finance/deleted-invoices" ||
    pathname === "/admin/finance/renewal-signature-exceptions" ||
    pathname === "/admin/finance/student-package-invoices" ||
    pathname === "/admin/finance/student-package-balances" ||
    pathname === "/admin/finance/transport-billing" ||
    pathname === "/admin/finance/business-accounts" ||
    (pathname === "/admin/renewals" || pathname === "/admin/renewals/orders") ||
    pathname.startsWith("/admin/monthly-scheduling") ||
    pathname === "/admin/reports/teacher-payroll" ||
    pathname.startsWith("/admin/reports/teacher-payroll/") ||
    pathname.startsWith("/admin/reports/partner-settlement") ||
    pathname === "/admin/reports/audit-logs" ||
    pathname === "/admin/reports/cancelled-sessions" ||
    pathname === "/admin/reports/package-balance-audit" ||
    pathname === "/admin/expense-claims" ||
    pathname === "/admin/hr/payslips" ||
    pathname === "/admin/teacher-notices" ||
    pathname.startsWith("/admin/receipts-approvals") ||
    pathname === "/admin/recovery/uploads" ||
    (pathname.startsWith("/admin/packages/") && (pathname.endsWith("/billing") || pathname.endsWith("/contract/renewal-exception")));

  if (isFinance && !financeAllowedPath && !isRoomReservations) {
    redirect("/admin/reports/teacher-payroll");
  }

  const resourceAllowedPath =
    pathname === "/admin" ||
    (pathname === "/admin/relationships" || pathname.startsWith("/admin/relationships/")) ||
    pathname === "/admin/leads" ||
    pathname === "/admin/leads/new" ||
    pathname === "/admin/leads/dashboard" ||
    pathname === "/admin/leads/export" ||
    (user.role === "CS" && pathname === "/admin/communication-reminders") ||
    (pathname.startsWith("/admin/leads/") && !pathname.startsWith("/admin/leads/owners")) ||
    (user.role === "CS" && user.workspaces.includes("CARE") && pathname.startsWith("/admin/care")) ||
    (pathname === "/admin/renewals/orders" && (user.role === "CS" || user.role === "SALES")) ||
    (user.role === "CS" && (pathname === "/admin/communications" || pathname === "/admin/mobile" || pathname === "/admin/mobile/parent-requests" || pathname === "/admin/renewals" || pathname === "/admin/reports/renewal"));

  if (isResourceOnly && !resourceAllowedPath && !isRoomReservations) {
    redirect("/admin/leads");
  }

  const roomReservationItems = canBookRooms
    ? [{ href: adminRoomReservationsPath, label: t(lang, "Classroom Reservations", "教室预约"), tone: "accent" as const }]
    : [];
  const adminNavGroups = [
    {
      title: t(lang, "Today", "今日工作"),
      summary: t(lang, "Only the work that needs attention now.", "只保留现在需要处理的工作。"),
      items: [
        { href: "/admin", label: t(lang, "Dashboard", "总览"), description: t(lang, "Open today's workbench and key shortcuts.", "打开今日工作台和关键快捷入口。"), tone: "accent" as const },
        { href: "/admin/todos", label: t(lang, "Todo Center", "待办中心"), description: t(lang, "Attendance, follow-up, renewal, and repair queues.", "点名、跟进、续费和修复队列。"), tone: "warning" as const },
        { href: "/admin/approvals", label: approvalInboxLabel, tone: "warning" as const },
        ...(employeeProfile
          ? [{ href: "/staff/hr", label: t(lang, "My HR & Leave", "我的 HR 与请假"), description: t(lang, "Leave, balances and released payslips.", "申请假期、查看余额和已发布工资单。"), tone: "success" as const }]
          : []),
        { href: "/admin/alerts", label: t(lang, "Sign-in Alerts", "签到告警"), tone: "danger" as const },
        ...(user.workspaces.includes("CS")
          ? [{ href: "/admin?workspace=cs", label: t(lang, "CS Workspace", "客服工作台"), tone: "accent" as const }]
          : []),
        ...(user.workspaces.includes("SALES")
          ? [{ href: "/admin?workspace=sales", label: t(lang, "Sales Workspace", "销售工作台"), tone: "success" as const }]
          : []),
      ],
    },
    {
      title: t(lang, "Teaching Operations", "教学运营"),
      summary: t(lang, "Schedules, students, teachers and teaching quality.", "课表、学生、老师和教学质量。"),
      items: [
        { href: "/admin/schedule", label: t(lang, "Weekly Schedule", "周课表"), tone: "accent" as const },
        ...roomReservationItems,
        { href: "/admin/reports/monthly-schedule", label: t(lang, "Monthly Schedule", "月课表总览"), tone: "neutral" as const },
        { href: "/admin/tickets/scheduling", label: t(lang, "Scheduling Work Orders", "排课执行工单"), tone: "warning" as const },
        { href: "/admin/students", label: t(lang, "Students", "学生"), tone: "accent" as const },
        { href: "/admin/teachers", label: t(lang, "Teachers", "老师"), tone: "neutral" as const },
        { href: "/admin/classes", label: t(lang, "Classes", "班级"), tone: "neutral" as const },
        { href: "/admin/tickets", label: t(lang, "Ticket Center", "工单中心"), tone: "warning" as const },
        { href: "/admin/feedbacks", label: t(lang, "Teacher Quality & Feedback", "老师质量与课后反馈"), tone: "accent" as const },
        { href: "/admin/booking-links", label: t(lang, "Booking Links", "学生选课链接"), tone: "neutral" as const },
        ...(showManagerConsole
          ? [{ href: "/admin/manager/quality", label: t(lang, "Manager Quality Desk", "管理者质量工作台"), tone: "accent" as const }]
          : []),
      ],
    },
    {
      title: t(lang, "Parent & Student Service", "家长与学生服务"),
      summary: t(lang, "Communication, scheduling preferences and student services.", "沟通、时间确认和学生服务。"),
      items: [
        ...((user.role === "ADMIN" || user.role === "CS" || user.operationsAdmin || user.workspaces.includes("CS"))
          ? [{ href: "/admin/communications", label: t(lang, "Parent Communication", "家长沟通与通知"), tone: "warning" as const }]
          : []),
        ...((user.role === "ADMIN" || user.role === "CS" || user.role === "FINANCE" || user.operationsAdmin || user.workspaces.includes("CS") || showManagerConsole)
          ? [{ href: "/admin/renewals", label: t(lang, "Renewal Follow-up", "续费跟进"), tone: "warning" as const }]
          : []),
        ...((user.role === "ADMIN" || user.role === "CS" || user.operationsAdmin || user.workspaces.includes("CS") || showManagerConsole)
          ? [{ href: "/admin/reports/renewal", label: t(lang, "Renewal Progress Reports", "续费前学习进展报告"), tone: "success" as const }]
          : []),
        { href: "/admin/communication-reminders", label: t(lang, "Communication Reminders", "AI 沟通提醒"), tone: "accent" as const },
        { href: "/admin/mobile", label: t(lang, "Mobile Workbench", "员工移动端"), tone: "accent" as const },
        ...((user.role === "ADMIN" || user.role === "CS" || user.role === "FINANCE" || user.operationsAdmin || user.workspaces.includes("CS") || showManagerConsole)
          ? [{ href: "/admin/monthly-scheduling", label: t(lang, "Next-month Scheduling", "下月排课确认"), tone: "warning" as const }]
          : []),
        ...(canSeeCare ? [{ href: "/admin/care", label: t(lang, "Full Care", "全托管"), tone: "success" as const }] : []),
        ...((user.role === "ADMIN" || user.role === "SALES" || user.role === "CS" || user.operationsAdmin) ? [{ href: "/admin/relationships/map", label: t(lang,"Relationship Map","关系地图"), tone: "accent" as const }, { href: "/admin/relationships", label: t(lang,"Relationships & Referrals","关系与转介"), tone: "accent" as const }] : []),
        { href: "/admin/leads", label: t(lang, "Resource Follow-up", "资源跟进"), tone: "accent" as const },
        ...(user.role === "ADMIN" ? [{ href: "/admin/assessment-partners", label: t(lang, "Assessment Partner Links", "合作方测评入口"), tone: "accent" as const }] : []),
        { href: "/admin/school-applications", label: t(lang, "School Applications", "学校申请服务"), tone: "accent" as const },
        { href: "/admin/enrollments", label: t(lang, "Enrollments", "报名"), tone: "success" as const },
        { href: "/admin/packages", label: t(lang, "Packages", "课时包"), tone: "success" as const },
        { href: "/admin/miniapp-notifications", label: t(lang, "Miniapp Notifications", "小程序通知"), tone: "accent" as const },
      ],
    },
    {
      title: t(lang, "People & Training", "人员与培训"),
      summary: t(lang, "Teacher communication, training and HR administration.", "老师通知、培训和人事管理。"),
      items: [
        { href: "/admin/teacher-notices", label: t(lang, "Teacher Notices", "老师通知"), tone: "accent" as const },
        { href: "/admin/miniapp-staff", label: t(lang, "Miniapp Staff", "员工小程序"), tone: "accent" as const },
        { href: "/admin/tickets/handover", label: t(lang, "Daily Handover", "每日交接"), tone: "warning" as const },
        { href: "/admin/tickets/sop", label: t(lang, "SOP One Pager", "SOP 一页纸"), tone: "neutral" as const },
        { href: "/training", label: t(lang, "Training Center", "员工培训中心"), tone: "success" as const },
        ...(canSeeHr
          ? [
              { href: "/admin/hr", label: t(lang, "HR Workspace", "人事工作台"), tone: "accent" as const },
              { href: "/admin/hr/leave", label: t(lang, "Leave Approvals", "假期审批"), tone: "warning" as const },
              { href: "/admin/hr/payslips", label: t(lang, "Employee Payslips", "员工工资单"), tone: "success" as const },
            ]
          : []),
        ...(canSeeSharedDocs ? [{ href: "/admin/shared-docs", label: t(lang, "Shared Docs", "共享文档库"), tone: "neutral" as const }] : []),
      ],
    },
    {
      title: t(lang, "Finance & Review", "财务与审核"),
      summary: t(lang, "Approval queues, settlement, and repair desks.", "审批队列、结算和修复工作台。"),
      items: [
        { href: "/admin/finance/workbench", label: t(lang, "Finance Workbench", "财务工作台"), tone: "warning" as const },
        { href: "/admin/renewals/orders", label: t(lang, "Renewal Orders", "续费确认单"), tone: "warning" as const },
        { href: "/admin/finance/renewal-signature-exceptions", label: t(lang, "Cash Renewal Exceptions", "现金续费例外"), tone: "warning" as const },
        { href: "/admin/finance/transport-billing", label: t(lang, "Transport Billing", "交通费月结"), tone: "warning" as const },
        { href: "/admin/finance/business-accounts", label: t(lang, "Business Accounts", "企业账户"), tone: "accent" as const },
        { href: "/admin/finance/documents", label: t(lang, "Invoices & Receipts", "完整发票与收据"), tone: "success" as const },
        { href: "/admin/reports/teacher-payroll", label: t(lang, "Teacher Payroll", "老师工资单"), tone: "accent" as const },
        { href: "/admin/finance/student-package-utilization", label: t(lang, "Student Package Utilization", "学生课包使用提取"), tone: "success" as const },
        { href: "/admin/finance/individual-student-utility", label: t(lang, "Individual Student Utility", "个人学生课时使用"), tone: "success" as const },
        { href: "/admin/finance/tutor-cost-export", label: t(lang, "Tutor Cost Export", "老师成本导出"), tone: "success" as const },
        { href: "/admin/reports/partner-settlement", label: t(lang, "Partner Settlement", "合作方结算"), tone: "accent" as const },
        { href: "/admin/receipts-approvals/queue", label: t(lang, "Receipt Queue", "收据审批队列"), tone: "warning" as const },
        { href: "/admin/receipts-approvals/package", label: t(lang, "Package Workspace", "课包财务工作区"), tone: "success" as const },
        { href: "/admin/receipts-approvals/repairs", label: t(lang, "Proof Repair", "凭证修复"), tone: "warning" as const },
        { href: "/admin/receipts-approvals/history", label: t(lang, "Receipt History", "收据历史"), tone: "neutral" as const },
        { href: "/admin/expense-claims", label: t(lang, "Expense Claims", "报销审批"), tone: "warning" as const },
        { href: "/admin/recovery/uploads", label: t(lang, "Attachment Health", "附件异常总览"), tone: "warning" as const },
      ],
    },
    {
      title: t(lang, "Setup & Reports", "设置与报表"),
      summary: t(lang, "Lower-frequency configuration, audit and reporting.", "低频配置、审计和报表。"),
      items: [
        { href: "/admin/campuses", label: t(lang, "Campuses", "校区"), tone: "neutral" as const },
        { href: "/admin/rooms", label: t(lang, "Rooms", "教室"), tone: "neutral" as const },
        { href: "/admin/courses", label: t(lang, "Courses", "课程"), tone: "neutral" as const },
        { href: "/admin/edutrust", label: t(lang, "EduTrust Readiness", "EduTrust 合规整改"), tone: "accent" as const },
        { href: "/admin/edutrust/students", label: t(lang, "EduTrust Student Evidence", "EduTrust 学生证据"), tone: "accent" as const },
        { href: "/admin/partners", label: t(lang, "Partners", "合作方配置"), tone: "accent" as const },
        { href: "/admin/student-sources", label: t(lang, "Student Sources", "学生来源"), tone: "neutral" as const },
        { href: "/admin/student-types", label: t(lang, "Student Types", "学生类型"), tone: "neutral" as const },
        ...(showManagerConsole
          ? [{ href: "/admin/manager", label: t(lang, "Manager Console", "管理者驾驶舱"), tone: "accent" as const }]
          : []),
        ...(showManagerConsole
          ? [{ href: "/admin/manager/users", label: t(lang, "System User Admin", "系统使用者管理"), tone: "accent" as const }]
          : []),
        { href: "/admin/reports/monthly-hours", label: t(lang, "Monthly Hours", "月度课时明细"), tone: "neutral" as const },
        { href: "/admin/reports/academic-management", label: t(lang, "Academic Management", "学业管理月报"), tone: "accent" as const },
        { href: "/admin/reports/cancelled-sessions", label: t(lang, "Cancelled Sessions", "已取消课次"), tone: "neutral" as const },
        { href: "/admin/reports/package-sharing-audit", label: t(lang, "Package Sharing Audit", "共享课包审计"), tone: "neutral" as const },
        { href: "/admin/reports/package-balance-audit", label: t(lang, "Package Balance Audit", "课包余额复核"), tone: "danger" as const },
        { href: "/admin/reports/midterm", label: t(lang, "Midterm Reports", "中期报告"), tone: "neutral" as const },
        { href: "/admin/reports/final", label: t(lang, "Final Reports", "结课报告"), tone: "neutral" as const },
        { href: "/admin/reports/undeducted-completed", label: t(lang, "Undeducted Completed", "已完成未减扣"), tone: "danger" as const },
      ],
    },
  ];
  const operationsAdminNavGroups = adminNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isOperationsAdminPathAllowed(item.href)),
    }))
    .filter((group) => group.items.length > 0);

  const financeNavGroups = [
    { title: t(lang, "Classroom Reservations", "教室预约"), items: roomReservationItems },
    {
      title: t(lang, "Today", "今日工作"),
      summary: t(lang, "Current approvals, receipts and finance exceptions.", "当前审批、收据和财务异常。"),
      items: [
        {
          href: "/admin",
          label: t(lang, "Finance Dashboard", "财务首页"),
          description: t(lang, "Open today's finance overview.", "打开今日财务总览。"),
          tone: "accent" as const,
        },
        { href: "/admin/approvals", label: approvalInboxLabel, tone: "warning" as const },
        {
          href: "/admin/finance/workbench",
          label: t(lang, "Finance Workbench", "财务工作台"),
          description: t(lang, "Track parent and partner billing exceptions.", "跟进家长和合作方账单异常。"),
          tone: "warning" as const,
        },
        ...(isRenewalReviewer(user) ? [{ href: trackingPath, label: t(lang, "Tutor Recontracting", "导师续签跟进"), tone: "success" as const }] : []),
        { href: "/admin/receipts-approvals/queue", label: t(lang, "Receipt Queue", "收据审批队列"), tone: "warning" as const },
        { href: "/admin/expense-claims", label: t(lang, "Expense Claims", "报销审批"), tone: "warning" as const },
        ...(employeeProfile
          ? [{ href: "/staff/hr", label: t(lang, "My HR & Leave", "我的 HR 与请假"), tone: "success" as const }]
          : []),
      ],
    },
    {
      title: t(lang, "Billing & Settlement", "账单与结算"),
      summary: t(lang, "Invoices, settlements, payroll and package billing.", "发票、结算、工资和课包账单。"),
      items: [
        { href: "/admin/renewals/orders", label: t(lang, "Renewal Orders", "续费确认单"), tone: "warning" as const },
        { href: "/admin/finance/renewal-signature-exceptions", label: t(lang, "Cash Renewal Exceptions", "现金续费例外"), tone: "warning" as const },
        { href: "/admin/finance/documents", label: t(lang, "Invoices & Receipts", "完整发票与收据"), tone: "success" as const },
        { href: "/admin/finance/student-package-invoices", label: t(lang, "Student Package Invoices", "学生课时包发票"), tone: "success" as const },
        { href: "/admin/finance/business-accounts", label: t(lang, "Business Accounts", "企业账户"), tone: "accent" as const },
        { href: "/admin/finance/transport-billing", label: t(lang, "Transport Billing", "交通费月结"), tone: "warning" as const },
        { href: "/admin/reports/teacher-payroll", label: t(lang, "Teacher Payroll", "老师工资单"), tone: "accent" as const },
        { href: "/admin/reports/partner-settlement", label: t(lang, "Partner Settlement", "合作方结算"), tone: "accent" as const },
        { href: "/admin/receipts-approvals/package", label: t(lang, "Package Workspace", "课包财务工作区"), tone: "success" as const },
        { href: "/admin/hr/payslips", label: t(lang, "Employee Payslips", "员工工资单"), tone: "success" as const },
      ],
    },
    {
      title: t(lang, "Audit & Records", "审计与记录"),
      summary: t(lang, "Usage reports, repairs and completed finance history.", "使用报表、修复工具和财务历史。"),
      items: [
        { href: "/admin/finance/deleted-invoices", label: t(lang, "Deleted Draft History", "已删除草稿历史"), tone: "neutral" as const },
        { href: "/admin/finance/student-package-balances", label: t(lang, "Student Package Balances", "学生课时包余额报表"), tone: "success" as const },
        { href: "/admin/finance/student-package-utilization", label: t(lang, "Student Package Utilization", "学生课包使用提取"), tone: "success" as const },
        { href: "/admin/reports/package-balance-audit", label: t(lang, "Package Balance Audit", "课包余额复核"), tone: "warning" as const },
        { href: "/admin/finance/individual-student-utility", label: t(lang, "Individual Student Utility", "个人学生课时使用"), tone: "success" as const },
        { href: "/admin/finance/tutor-cost-export", label: t(lang, "Tutor Cost Export", "老师成本导出"), tone: "success" as const },
        { href: "/admin/receipts-approvals/repairs", label: t(lang, "Proof Repair", "凭证修复"), tone: "warning" as const },
        { href: "/admin/receipts-approvals/history", label: t(lang, "Receipt History", "收据历史"), tone: "neutral" as const },
        { href: "/admin/recovery/uploads", label: t(lang, "Attachment Health", "附件异常总览"), tone: "warning" as const },
        { href: "/admin/teacher-notices", label: t(lang, "Teacher Notices", "老师通知"), tone: "accent" as const },
        { href: "/admin/reports/cancelled-sessions", label: t(lang, "Cancellations & lesson history", "取消及课次历史"), tone: "neutral" as const },
        { href: "/admin/reports/audit-logs", label: t(lang, "Audit Logs", "审计日志"), tone: "neutral" as const },
      ],
    },
  ];

  const resourceNavGroups = [
    { title: t(lang, "Classroom Reservations", "教室预约"), items: roomReservationItems },
    {
      title: user.role === "CS" ? t(lang, "CS Queue", "客服队列") : t(lang, "Sales Queue", "销售队列"),
      summary: t(lang, "Resource follow-up only.", "只处理资源跟进相关工作。"),
      items: [
        { href: "/admin/renewals/orders", label: t(lang, "Renewal Orders", "续费确认单"), tone: "warning" as const },
        {
          href: "/admin",
          label: user.role === "CS" ? t(lang, "CS Dashboard", "客服首页") : t(lang, "Sales Dashboard", "销售首页"),
          description: t(lang, "Open the resource workspace shortcuts.", "打开资源工作台快捷入口。"),
          tone: "accent" as const,
        },
        {
          href: "/admin/relationships",
          label: t(lang,"Relationships & Referrals","关系与转介"),
          description: t(lang,"Maintain contacts and their separate student deals.","维护联系人及各自的学生商机。"),
          tone: "accent" as const,
        },
        {
          href: "/admin/leads",
          label: t(lang, "Resource Follow-up", "资源跟进"),
          description: t(lang, "Track inquiries, follow-ups, assessments, and outcomes.", "跟进咨询、评估和结果。"),
          tone: "accent" as const,
        },
        {
          href: "/admin/leads/new",
          label: t(lang, "New Resource", "新增资源"),
          description: t(lang, "Create a parent inquiry as soon as it arrives.", "家长咨询后立即录入。"),
          tone: "success" as const,
        },
        {
          href: "/admin/leads/dashboard",
          label: t(lang, "Resource Dashboard", "资源看板"),
          description: t(lang, "Review pipeline health and completion rates.", "查看资源管道和完成情况。"),
          tone: "neutral" as const,
        },
        ...(user.role === "CS"
          ? [
              {
                href: "/admin/communication-reminders",
                label: t(lang, "AI Communication Reminders", "AI 沟通提醒"),
                description: t(lang, "Copy bilingual messages and record the real follow-up status.", "复制中英提醒，并记录真实跟进状态。"),
                tone: "warning" as const,
              },
              {
                href: "/admin/communications",
                label: t(lang, "Parent Communication", "家长沟通与通知"),
                description: t(lang, "Review feedback and complete manual WeChat follow-up.", "审核反馈并完成微信群人工通知。"),
                tone: "warning" as const,
              },
              {
                href: "/admin/mobile",
                label: t(lang, "Mobile Workbench", "员工移动端"),
                description: t(lang, "Open compact parent-service actions.", "打开适合手机的家长服务操作。"),
                tone: "accent" as const,
              },
            ]
          : []),
        ...(user.role === "CS" && user.workspaces.includes("CARE")
          ? [
              {
                href: "/admin/care",
                label: t(lang, "Full Care", "全托管"),
                description: t(lang, "Open assigned care students and tasks.", "查看已分配的托管学生和任务。"),
                tone: "success" as const,
              },
            ]
          : []),
      ],
    },
  ];

  const hrNavGroups = [{
    title: t(lang, "HR workspace", "人事工作台"),
    items: [
      { href: "/teacher", label: t(lang, "Back to teaching", "返回教学工作台"), tone: "neutral" as const },
      { href: "/admin/hr", label: t(lang, "Employees", "员工档案"), tone: "accent" as const },
      { href: "/admin/hr/leave", label: t(lang, "Leave approvals", "假期审批"), tone: "warning" as const },
      { href: "/admin/hr/payslips", label: t(lang, "Employee payslips", "员工工资单"), tone: "success" as const },
      ...(employeeProfile ? [{ href: "/staff/hr", label: t(lang, "My HR & Leave", "我的 HR 与请假"), tone: "neutral" as const }] : []),
      { href: "/training", label: t(lang, "Training centre", "培训中心"), tone: "neutral" as const },
      ...roomReservationItems,
    ],
  }];
  // Regroup only links already selected by the existing role/workspace checks.
  const workspaceNavGroups = reorganizeAdminNavigation(
    roomOnly ? [{ title: t(lang, "Classroom Reservations", "教室预约"), items: roomReservationItems }] :
    hrOnly ? hrNavGroups : isFinance ? financeNavGroups : isResourceOnly ? resourceNavGroups : user.operationsAdmin ? operationsAdminNavGroups : adminNavGroups,
    lang,
  );
  const sidebarNavContent = (
    <>
      <AdminSidebarNavClient
        groups={workspaceNavGroups}
        searchPlaceholder={t(lang, "Search menu", "搜索菜单")}
        favoritesTitle={t(lang, "Favorites", "常用入口")}
        pinLabel={t(lang, "Pin to favorites", "固定到常用入口")}
        unpinLabel={t(lang, "Remove from favorites", "从常用入口移除")}
        favoriteLimitLabel={t(lang, "Up to 4 favorites", "最多固定 4 个入口")}
        noResultsLabel={t(lang, "No matching menu items", "没有匹配的菜单")}
        moreLabel={t(lang, "More tools & records", "更多工具与记录")}
        navigationLabel={t(lang, "Workspace navigation", "工作区导航")}
      />

      <div style={{ marginTop: 20, padding: "12px 9px", borderTop: "1px solid #e2e8e3" }}>
        <Link scroll={false} href="/" style={{ color: "#53635a", fontSize: 12 }}>
          {t(lang, "Back Home", "返回首页")}
        </Link>
      </div>
    </>
  );

  return (
    <div style={{ fontFamily: "system-ui", margin: 0, fontSize: 12.5 }}>
      <div className={`app-shell${isCareWorkspace ? " app-shell-care" : ""}`}>
        <SidebarScrollMemoryClient />
        <aside className="app-sidebar">
          <div
            className="app-admin-brand"
            style={{
              padding: "10px 9px 16px",
              background: "#ffffff",
              marginBottom: 4,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a" }}>
              {isFinance
                ? t(lang, "Finance", "财务")
                : isResourceOnly
                  ? user.role === "CS"
                    ? t(lang, "CS", "客服")
                    : t(lang, "Sales", "销售")
                  : t(lang, "Admin", "管理后台")}
            </div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>SGT Manage</div>
          </div>

          <div className="app-nav-desktop">{sidebarNavContent}</div>
          <details className="app-nav-mobile">
            <summary>{t(lang, "Menu", "菜单")}</summary>
            <div style={{ marginTop: 10 }}>{sidebarNavContent}</div>
          </details>
        </aside>

        <main className={`app-main${isCareWorkspace ? " app-main-care" : ""}`}>
          <WorkbenchStickyGuardClient />
          <div
            className="app-main-head"
            style={{
              padding: "10px 0 14px",
              marginBottom: 18,
              borderBottom: "1px solid #e2e8e3",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "grid", gap: 2 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>
                <AdminWorkspaceContextClient
                  initialPathname={pathname}
                  lang={lang}
                  isFinance={isFinance}
                  isResourceOnly={isResourceOnly}
                  field="title"
                />
              </div>
              <div style={{ color: "#64748b", fontSize: 11.5 }}>
                {t(lang, "Logged in", "已登录")}: <b title={user.email}>{user.name}</b>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <LanguageSelectorClient initialLang={user.language} />
              <a href="/admin/logout">{t(lang, "Logout", "退出登录")}</a>
            </div>
          </div>

          {user.isObserver ? (
            <div
              role="status"
              style={{
                margin: "0 0 14px",
                padding: "12px 14px",
                border: "1px solid #f59e0b",
                borderRadius: 8,
                background: "#fffbeb",
                color: "#92400e",
                fontWeight: 800,
                lineHeight: 1.45,
              }}
            >
              {t(lang, "Observer account: view-only access. Creating, editing, approving, sending and deleting are disabled.", "观察者账号：仅可查看。新增、修改、审批、发送和删除均已禁用。")}
            </div>
          ) : null}

          {ledgerAlert && ledgerAlert.totalIssueCount > 0 ? (
            <details style={{ marginBottom: 14, padding: "10px 12px", border: "1px solid #fecdd3", borderRadius: 6, background: "#fff7f8", color: "#881337" }}>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                {t(lang, "Package reconciliation", "课包对账")}: {ledgerAlert.totalIssueCount} {t(lang, "issues · view details", "条异常 · 查看详情")}
              </summary>
              <div style={{ fontSize: 12, margin: "8px 0" }}>
                {t(lang, "Mismatch", "流水不匹配")}: {ledgerAlert.mismatchCount} · {t(lang, "No package binding", "无课包绑定扣减")}: {ledgerAlert.noPackageDeductCount} · {t(lang, "Updated", "更新时间")}: {formatBusinessDateTime(new Date(ledgerAlert.generatedAt))}
              </div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <Link scroll={false} href="/admin/todos">{t(lang, "Open Todo Center", "打开待办中心")}</Link>
                <Link scroll={false} href="/admin/reports/undeducted-completed">{t(lang, "Completed but undeducted report", "已完成未扣课报表")}</Link>
              </div>
            </details>
          ) : null}
          <WorkflowHelpClient initialPathname={pathname} lang={lang} />
          {children}
        </main>
      </div>
    </div>
  );
}
