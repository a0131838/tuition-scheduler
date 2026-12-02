import PDFDocument from "pdfkit";
import path from "node:path";
import { CONSENT, TITLE, type Snapshot } from "./terms";

export async function renderTutorAgreement(
  snapshot: Snapshot,
  record: {
    id: string;
    previewStatus?: string;
    hash?: string | null;
    tutorName?: string | null;
    tutorAt?: Date | null;
    companyName?: string | null;
    companyAt?: Date | null;
    effectiveDate?: string | null;
    expiryDate?: string | null;
  },
) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 46,
    info: { Title: TITLE },
  });
  const chunks: Buffer[] = [];
  const bytes = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.font(path.join(process.cwd(), "fonts/NotoSansCJKsc-Regular.otf"));
  doc.fontSize(17).text(TITLE).moveDown(0.5);
  doc
    .fontSize(9)
    .fillColor("#52645e")
    .text(`${snapshot.version}  |  ${record.id}`)
    .moveDown(0.7)
    .fillColor("black");
  if (record.previewStatus)
    doc
      .fontSize(10)
      .fillColor("#8a3624")
      .text(record.previewStatus)
      .moveDown()
      .fillColor("black");
  for (const line of snapshot.paragraphs.slice(1)) {
    const heading =
      /^\d+\.\s|^Schedule 1:|^Signatures$|^Applicable subjects and rates$/.test(
        line,
      );
    doc.fontSize(heading ? 11 : 9.5).text(line, { lineGap: 2 });
    doc.moveDown(heading ? 0.35 : 0.2);
  }
  doc.addPage().fontSize(15).text("Electronic signature record").moveDown();
  doc.fontSize(9.5).text(`Agreement version: ${snapshot.version}`);
  if (record.hash) doc.text(`Terms SHA-256: ${record.hash}`);
  const singapore = new Intl.DateTimeFormat("en-SG", {
    timeZone: "Asia/Singapore",
    dateStyle: "medium",
    timeStyle: "long",
  });
  doc
    .moveDown()
    .text(
      record.tutorAt && record.tutorName
        ? `Contractor: ${record.tutorName} | ${singapore.format(record.tutorAt)}`
        : "Contractor: Awaiting signature",
    );
  doc.text(
    record.companyAt && record.companyName
      ? `Company: ${record.companyName} | ${singapore.format(record.companyAt)}`
      : "Company: Awaiting signature",
  );
  if (record.effectiveDate && record.expiryDate) {
    doc.text(
      `Effective date: ${record.effectiveDate} | Expiry date: ${record.expiryDate} (Singapore)`,
    );
  }
  if (record.tutorAt) doc.moveDown().text(CONSENT);
  doc.end();
  return bytes;
}
