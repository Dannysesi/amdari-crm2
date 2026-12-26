import fs from 'node:fs/promises';
import { loadEnvConfig } from '@next/env';
import { rebuildLeadPacks, type CrmLead } from '../src/lib/db/crm-store';

loadEnvConfig(process.cwd());

const DEFAULT_INPUT =
  '/Users/mac/.gemini/antigravity/brain/b30f5060-1c02-4451-8a11-22f74822ffb1/scratch/apex_migrated.json';

async function main() {
  const input = process.argv[2] || DEFAULT_INPUT;
  const raw = await fs.readFile(input, 'utf8');
  const leads = JSON.parse(raw) as CrmLead[];
  // Use slightly past timestamp or current time matching the migrated snapshot
  const builtAt = '2026-12-26T20:00:00.000Z';
  const meta = await rebuildLeadPacks(leads, builtAt);
  console.log('Rebuilt crm_packs:', meta);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
