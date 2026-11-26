import { config } from 'dotenv';
import { resolve } from 'path';
import { runDispatchIngestion } from '../src/lib/dispatch-reader/ingest';

config({ path: resolve(process.cwd(), '.env.local') });
config();

async function main() {
  const report = await runDispatchIngestion();
  console.log(JSON.stringify(report, null, 2));

  if (!report.ok) {
    console.warn(
      'Dispatch ingestion completed with partial source or alert errors.'
    );
  }
}

main().catch((err) => {
  console.error('Fatal error during dispatch ingestion:', err);
  process.exit(1);
});
