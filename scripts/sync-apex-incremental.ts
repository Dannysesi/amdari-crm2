import fs from 'node:fs/promises';
import {
  findLeadByLookup,
  loadCrmConfigMeta,
  saveCampaign,
  saveLeadsBatch,
  type CrmCampaign,
  type CrmLead,
} from '../src/lib/db/crm-store';

const DEFAULT_CANDIDATES =
  '/Users/mac/.gemini/antigravity/brain/b30f5060-1c02-4451-8a11-22f74822ffb1/scratch/apex_delta_candidates.json';
const MIGRATION_CUTOFF_ISO = '2026-12-26T22:00:00.000Z';

function parseArgs() {
  const args = process.argv.slice(2);
  let input = DEFAULT_CANDIDATES;
  let live = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--input' && args[i + 1]) input = args[++i];
    else if (args[i] === '--live') live = true;
    else if (args[i] === '--dry-run') live = false;
  }
  return { input, live };
}

function normDigits(phone: string | undefined): string | undefined {
  const d = String(phone || '').replace(/[^\d]/g, '');
  return d.length >= 7 ? d : undefined;
}

function buildMissingCampaigns(leads: CrmLead[], existing: CrmCampaign[]): CrmCampaign[] {
  const seen = new Set(existing.map((c) => `${c.src}::${c.reg}`));
  const toCreate: CrmCampaign[] = [];
  let idx = existing.length;

  for (const l of leads) {
    const src = (l.src || '').trim();
    if (!src || src === 'Old lead' || src === 'Direct sale' || src === 'Session attendee') continue;
    const reg: 'EU' | 'NA' = l.region === 'NA' ? 'NA' : 'EU';
    const key = `${src}::${reg}`;
    if (seen.has(key)) continue;
    seen.add(key);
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

function mergeSheetUpdate(existing: CrmLead, sheetLead: CrmLead): CrmLead {
  // Keep live CRM identity, consent, AI call state, and raw webhook payloads intact.
  const phoneNorm = existing.phoneNorm || normDigits(sheetLead.phone || existing.phone);
  return {
    ...existing,
    ...sheetLead,
    id: existing.id,
    phoneNorm,
    noConsent: existing.noConsent,
    consentWording: existing.consentWording,
    consentAt: existing.consentAt,
    consentSource: existing.consentSource,
    aiDispatch: existing.aiDispatch,
    aiEventIds: existing.aiEventIds,
    ai: existing.ai,
    onb: existing.onb,
    sourcePayload: existing.sourcePayload,
  };
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function main() {
  const { input, live } = parseArgs();
  const raw = JSON.parse(await fs.readFile(input, 'utf8')) as {
    added: CrmLead[];
    changed: Array<{ lead: CrmLead; diffs: string[] }>;
  };

  const toInsert: CrmLead[] = [];
  const toUpdate: CrmLead[] = [];
  let skippedLiveDuplicates = 0;
  let skippedEditedInCrm = 0;

  await mapConcurrent(raw.added, 12, async (lead) => {
    const existing = await findLeadByLookup({
      leadId: lead.id,
      email: lead.email,
      phone: lead.phone,
    });
    if (existing) {
      skippedLiveDuplicates++;
      return;
    }
    toInsert.push({
      ...lead,
      phoneNorm: lead.phoneNorm || normDigits(lead.phone),
    });
  });

  await mapConcurrent(raw.changed, 12, async ({ lead }) => {
    const existing = await findLeadByLookup({
      leadId: lead.id,
      email: lead.email,
      phone: lead.phone,
    });
    if (!existing) {
      toInsert.push({
        ...lead,
        phoneNorm: lead.phoneNorm || normDigits(lead.phone),
      });
      return;
    }
    if (!existing.id.startsWith('APX-') || (existing.updatedAt && existing.updatedAt > MIGRATION_CUTOFF_ISO)) {
      skippedEditedInCrm++;
      return;
    }
    toUpdate.push(mergeSheetUpdate(existing, lead));
  });

  const meta = await loadCrmConfigMeta();
  const allWriteLeads = [...toInsert, ...toUpdate];
  const newCampaigns = buildMissingCampaigns(allWriteLeads, meta.campaigns);

  console.log('=== INCREMENTAL APEX SYNC ===');
  console.log('Mode:', live ? 'LIVE WRITE' : 'DRY RUN');
  console.log('To insert (missing from Firestore):', toInsert.length);
  console.log('To update (unchanged in CRM since Dec 26):', toUpdate.length);
  console.log('Skipped (already in Firestore via Zapier/dedup):', skippedLiveDuplicates);
  console.log('Skipped (already edited live in CRM or L-* record):', skippedEditedInCrm);
  console.log('Missing campaigns to add:', newCampaigns.map((c) => c.n));

  if (!live) {
    console.log('\nDry run complete. Pass --live to write to Firestore.');
    return;
  }

  for (const camp of newCampaigns) {
    await saveCampaign(camp);
  }
  await saveLeadsBatch(allWriteLeads, true);
  console.log(`Synced ${toInsert.length} new leads + ${toUpdate.length} updated leads cleanly.`);
}

main().catch((err) => {
  console.error('Incremental sync failed:', err);
  process.exit(1);
});
