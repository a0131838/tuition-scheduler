import { prisma } from "../lib/prisma";
import { reconcileNotices } from "../lib/reschedule-reconciliation";
const apply = process.argv.includes("--apply");
reconcileNotices(apply)
  .then((result) =>
    console.log(JSON.stringify({ at: new Date(), apply, ...result })),
  )
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
