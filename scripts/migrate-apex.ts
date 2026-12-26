import fs from 'node:fs/promises';
import { loadEnvConfig } from '@next/env';
import { getAdminFirestore, isFirebaseConfigured } from '../src/lib/firebase/admin';
import {
  compactLead,
  loadCrmMeta,
  saveCampaign,
  saveLeadsBatch,
  type CrmCampaign,
  type CrmLead,
} from '../src/lib/db/crm-store';

loadEnvConfig(process.cwd());

const DEFAULT_INPUT =
  '/Users/mac/.gemini/antigravity/brain/b30f5060-1c02-4451-8a11-22f74822ffb1/scratch/apex_migrated.json';

function parseArgs() {
  const args = process.argv.slice(2);
  let input = DEFAULT_INPUT;
  let live = false;
  let dryRun = true;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--input' && args[i + 1]) {
      input = args[++i];
    } else if (args[i] === '--live') {
      live = true;
      dryRun = false;
    } else if (args[i] === '--dry-run') {
      dryRun = true;
      live = false;
    }
  }
  return { input, live, dryRun };
}

function buildCampaignsForLeads(leads: CrmLead[], existing: CrmCampaign[]): CrmCampaign[] {
  const seen = new Set(existing.map((c) => `${c.src}::${c.reg}`));
  const toCreate: CrmCampaign[] = [];
  let idx = existing.length;

  const missingPairs = new Map<string, { src: string; reg: 'EU' | 'NA' }>();
  for (const l of leads) {
    const src = (l.src || '').trim();
    if (!src || src === 'Old lead' || src === 'Direct sale' || src === 'Session attendee') continue;
    const reg: 'EU' | 'NA' = l.region === 'NA' ? 'NA' : 'EU';
    const key = `${src}::${reg}`;
    if (!seen.has(key) && !missingPairs.has(key)) {
      missingPairs.set(key, { src, reg });
    }
  }

  for (const { src, reg } of missingPairs.values()) {
    const t = /Clarity FB|Job Lab|1 Week Free Internship|Info Session/i.test(src)
      ? 'Ad campaign'
      : 'Landing page';
    toCreate.push({
      id: `c-apx-${idx++}`,
      n: `${src}, ${reg}`,
      t,
      src,
      reg,
      on: true,
      spend: null,
      link: '',
    });
  }
  return toCreate;
}

async function main() {
  const { input, live, dryRun } = parseArgs();
  const raw = await fs.readFile(input, 'utf8');
  const parsed = JSON.parse(raw) as CrmLead[];

  const regions: Record<string, number> = {};
  const sources: Record<string, number> = {};
  let paidCount = 0;
  let saleCount = 0;
  let balanceCount = 0;
  let promiseCount = 0;

  let compactBytes = 0;
  for (const l of parsed) {
    regions[l.region] = (regions[l.region] || 0) + 1;
    sources[l.src] = (sources[l.src] || 0) + 1;
    if (l.pay === 'Paid') paidCount++;
    if (l.sale) saleCount++;
    if (l.balance) balanceCount++;
    if (l.promise) promiseCount++;
    compactBytes += Buffer.byteLength(JSON.stringify(compactLead(l))) + 1;
  }

  const meta = await loadCrmMeta();
  const newCampaigns = buildCampaignsForLeads(parsed, meta.campaigns);

  console.log('=== APEX MIGRATION SUMMARY ===');
  console.log('Mode:', live ? 'LIVE WRITE' : 'DRY RUN');
  console.log('Backend configured:', isFirebaseConfigured() ? 'firestore' : 'local');
  console.log('Input file:', input);
  console.log('Total deduplicated leads:', parsed.length);
  console.log('Regions:', regions);
  console.log('Sources:', sources);
  console.log('Paid:', paidCount, '| With All Amdari Sales details:', saleCount, '| Open balance:', balanceCount, '| Committed (promise):', promiseCount);
  console.log('Compacted wire JSON size:', (compactBytes / (1024 * 1024)).toFixed(2), 'MB');
  console.log('Estimated chunk count (2000 leads/page):', Math.ceil(parsed.length / 2000), `(~${(compactBytes / Math.ceil(parsed.length / 2000) / (1024 * 1024)).toFixed(2)} MB/page)`);
  console.log('Missing crm_campaigns to add:', newCampaigns.map((c) => `${c.n} (${c.t})`));

  if (dryRun) {
    console.log('\nDry run complete. Pass --live to write into Firestore.');
    return;
  }

  const db = isFirebaseConfigured() ? getAdminFirestore() : null;
  if (db) {
    const existingSnap = await db.collection('crm_leads').select().get();
    console.log('Existing Firestore crm_leads before migration:', existingSnap.size);
  }

  for (const camp of newCampaigns) {
    await saveCampaign(camp);
  }
  console.log(`Saved ${newCampaigns.length} missing campaigns.`);

  const total = parsed.length;
  const BATCH = 2000;
  for (let i = 0; i < total; i += BATCH) {
    const slice = parsed.slice(i, i + BATCH);
    await saveLeadsBatch(slice);
    console.log(`Upserted ${Math.min(i + BATCH, total)} / ${total} leads...`);
  }

  if (db) {
    const afterSnap = await db.collection('crm_leads').select().get();
    console.log('Verified Firestore crm_leads after migration:', afterSnap.size);
  }
  console.log('Migration complete.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
