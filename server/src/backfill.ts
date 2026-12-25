/** Date legacy enrolments/completions: `npm run backfill` (add `-- --dry-run` to preview). */
import mongoose from "mongoose";
import { env } from "./config/env";
import { backfillDates } from "./utils/backfill";

async function run() {
  if (!env.mongoUrl) throw new Error("Set MONGODB_URL in server/.env first");
  const dryRun = process.argv.includes("--dry-run");
  await mongoose.connect(env.mongoUrl);
  const r = await backfillDates({ dryRun });
  console.log(
    `${dryRun ? "[dry run] would change" : "changed"} ${r.usersChanged}/${r.usersScanned} users: ` +
      `${r.enrollmentsAdded} enrolment dates, ${r.completionsAdded} completion dates`
  );
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
