import { config } from 'dotenv';
import { resolve } from 'path';
import { runDispatchDigest } from '../src/lib/dispatch-reader/digest';

config({ path: resolve(process.cwd(), '.env.local') });
config();

async function main() {
  const dryRun =
    process.argv.includes('--dry-run') ||
    process.env.DRY_RUN === 'true' ||
    process.env.DRY_RUN === '1';

  const report = await runDispatchDigest({ dryRun });
  console.log(JSON.stringify(report, null, 2));

  if (!report.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error during dispatch digest:', err);
  process.exit(1);
});
