import body from "./agreement-body.json";

export const TEMPLATE_VERSION = "GT-STEM-2026-12-v1";
export const SIGNATORY = "Jasmine Tsai";
export const SIGNATORY_TITLE = "Managing Director";
export const CONSENT =
  "I have read this agreement and agree to sign it electronically. My typed name is my signature on this version.";
export const TITLE = "Teacher Contractor Services Agreement (Singapore)";
export const STATUS = {
  DRAFT: "Draft / 草稿",
  SENT: "Awaiting tutor / 待导师签",
  TUTOR_SIGNED: "Awaiting Jasmine / 待 Jasmine 签",
  COMPLETE: "Completed / 已完成",
  RETURNED: "Returned for review / 已退回",
  VOID: "Withdrawn / 已撤回",
} as const;

export type Rate = {
  course: string;
  subject: string;
  level: string;
  mode: string;
  currency: string;
  amount: string;
};
export type Draft = {
  tutor: string;
  tutorEmail: string;
  tutorMobile: string;
  tutorAddress: string;
  identityReference: string;
  company: string;
  registration: string;
  address: string;
  companyEmail: string;
  signerEmail: string;
  rates: Rate[];
  sourceRates: Rate[];
  subjects: string[];
  overrideNote: string;
};
export type Snapshot = { version: string; paragraphs: string[] };

export function rateKey(row: Rate) {
  return JSON.stringify(
    [row.course, row.subject, row.level, row.mode].map((x) =>
      x.trim().toLowerCase(),
    ),
  );
}

export function excludedTutorName(name: string) {
  const words = name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  return ["jasmine", "jessika", "sharilyn"].some((word) =>
    words.includes(word),
  );
}

export function readDraft(form: FormData, before: Draft): Draft {
  const field = (name: string, max = 200) =>
    String(form.get(name) ?? "")
      .trim()
      .slice(0, max);
  const rates = Array.from(
    { length: Math.min(form.getAll("amount").length, 60) },
    (_, i) => {
      const at = (name: string) =>
        String(form.getAll(name)[i] ?? "")
          .trim()
          .slice(0, 120);
      return {
        course: at("course"),
        subject: at("subject"),
        level: at("level"),
        mode: at("mode"),
        currency: at("currency").toUpperCase(),
        amount: at("amount"),
      };
    },
  ).filter((r) =>
    [r.course, r.subject, r.level, r.mode, r.amount].some(Boolean),
  );
  if (form.getAll("amount").length > 60)
    throw new Error("A contract supports up to 60 rate rows.");
  const draft = {
    ...before,
    rates,
    tutor: field("tutor"),
    tutorEmail: field("tutorEmail"),
    tutorMobile: field("tutorMobile"),
    tutorAddress: field("tutorAddress", 400),
    identityReference: field("identityReference", 100),
    company: field("company"),
    registration: field("registration", 80),
    address: field("address", 400),
    companyEmail: field("companyEmail"),
    signerEmail: field("signerEmail").toLowerCase(),
    overrideNote: field("overrideNote", 1000),
  };
  return draft;
}

export function validateForIssue(draft: Draft) {
  if (
    ![draft.tutor, draft.company, draft.registration, draft.address].every(
      Boolean,
    ) ||
    ![draft.tutorEmail, draft.companyEmail, draft.signerEmail].every((s) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),
    )
  ) {
    throw new Error(
      "Confirm the legal names, company registration, address and email addresses.",
    );
  }
  if (!draft.rates.length || draft.rates.length > 60)
    throw new Error("Add at least one rate and no more than 60.");
  const keys = new Set<string>();
  for (const row of draft.rates) {
    if (
      !row.subject ||
      !row.mode ||
      !/^[A-Z]{3}$/.test(row.currency) ||
      !/^\d{1,6}(\.\d{1,2})?$/.test(row.amount) ||
      Number(row.amount) <= 0
    ) {
      throw new Error(
        "Each rate needs a subject, teaching mode, three-letter currency and positive hourly amount.",
      );
    }
    const key = rateKey(row);
    if (keys.has(key))
      throw new Error("Resolve duplicate rate rows for the same scope.");
    keys.add(key);
  }
  const comparable = (rows: Rate[]) =>
    rows
      .map((row) =>
        JSON.stringify([rateKey(row), row.currency, Number(row.amount)]),
      )
      .sort()
      .join("\n");
  if (
    comparable(draft.rates) !== comparable(draft.sourceRates) &&
    !draft.overrideNote.trim()
  ) {
    throw new Error(
      "Record the reason for rates different from the system prefill.",
    );
  }
}

export function buildSnapshot(draft: Draft): Snapshot {
  const rates = draft.rates.map((r) =>
    [
      r.subject,
      r.course,
      r.level,
      r.mode,
      `${r.currency} ${r.amount} per completed teaching hour`,
    ]
      .filter(Boolean)
      .join(" | "),
  );
  return {
    version: TEMPLATE_VERSION,
    paragraphs: [
      TITLE,
      "This Agreement takes effect when both Parties have signed. The Company signs last.",
      "Client / Company",
      draft.company,
      `UEN / registration: ${draft.registration}`,
      `Registered address: ${draft.address}`,
      `Contact email: ${draft.companyEmail}`,
      "Contractor / Teacher",
      `Name: ${draft.tutor}`,
      ...(draft.identityReference
        ? [`Identity reference: ${draft.identityReference}`]
        : []),
      ...(draft.tutorAddress ? [`Address: ${draft.tutorAddress}`] : []),
      ...(draft.tutorMobile ? [`Mobile: ${draft.tutorMobile}`] : []),
      `Email: ${draft.tutorEmail}`,
      'The Company and the Contractor are together referred to as the "Parties".',
      ...body,
      "Schedule 1: Commercial Terms Summary",
      "This summary is for operational clarity and should be read together with the main body of this Agreement.",
      `Company: ${draft.company}`,
      `Contractor: ${draft.tutor}`,
      "Service title: Contractor Teacher / Tutor",
      "Main services: Teaching, preparation, lesson follow-up, student communication and progress updates.",
      "Start date: Singapore calendar date of the final signature completing this Agreement. End date: first anniversary of the start date.",
      "Usual place of service: Online and/or at locations approved by the Company and accepted by the Contractor.",
      "Usual lesson duration: 1 to 3 hours.",
      "Booking method: Company platform and designated written communication channel.",
      "Applicable subjects and rates",
      ...rates,
      "Free trial: One complimentary 40-minute trial lesson for each new student introduced by the Company, subject to requests from the Company.",
      "Billing cycle: Monthly. Submission deadline: Last calendar day of each month.",
      "Payment date: By the 10th day of the following month.",
      "Payment method: Bank transfer to the Contractor's nominated Singapore bank account.",
      "Notice period: 1 month by either Party. Renewal: By mutual written agreement.",
      "Non-solicitation period: 12 months after expiry or termination.",
      "Signatures",
      `Contractor: ${draft.tutor}`,
      `For the Company: ${SIGNATORY}, ${SIGNATORY_TITLE}, ${draft.company}`,
      "The Contractor signs first, followed by the Company signatory. The signature record accompanies this Agreement.",
    ],
  };
}

export function singaporeTerm(at: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  const year = get("year"),
    month = get("month"),
    day = get("day");
  const format = (y: number, m: number, d: number) =>
    [y, m, d].map((n) => String(n).padStart(2, "0")).join("-");
  const lastDay = new Date(Date.UTC(year + 1, month, 0)).getUTCDate();
  return {
    effectiveDate: format(year, month, day),
    expiryDate: format(year + 1, month, Math.min(day, lastDay)),
  };
}

export function signatureName(
  value: FormDataEntryValue | null,
  expected: string,
) {
  const normalize = (s: string) =>
    s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const name = String(value ?? "").trim();
  if (!name || name.length > 200 || normalize(name) !== normalize(expected)) {
    throw new Error("Type the full name shown on this agreement.");
  }
  return name;
}
