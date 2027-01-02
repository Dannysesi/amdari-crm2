import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore, isFirebaseConfigured } from '@/lib/firebase/admin';

export type CrmRole =
  | 'admin'
  | 'cx'
  | 'ba'
  | 'ea'
  | 'cc'
  | 'alex'
  | 'cm'
  | 'ps'
  | 'fin'
  | 'bi';

export interface CrmUser {
  id: string;
  commsMemberId?: string;
  email: string;
  name: string;
  role: CrmRole;
  region?: 'EU' | 'NA' | '';
  caller?: boolean;
  ea?: string;
  bi?: boolean;
  manage?: boolean;
  title: string;
  active: boolean;
  thumb?: string;
}

export interface CrmLeadEvent {
  d: string;
  who: string;
  txt: string;
  cls?: string;
}

export interface CrmAiCall {
  type: 'First call' | 'Onboarding call';
  callId?: string;
  eventId?: string;
  n?: number;
  st: 'Queued' | 'Calling' | 'Done' | 'Not called' | 'Offline';
  t: string;
  want?: string;
  out?: string;
  sum?: string;
  worry?: string;
  dur?: number;
  hasRecording?: boolean;
  doNotCall?: boolean;
  callbackAt?: string | null;
  lines?: Array<[string, string]>;
  demo?: boolean;
}

export interface CrmAiDispatch {
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  eventId: string;
  event: 'lead.created' | 'payment.confirmed' | 'followup.done' | 'lead.do_not_call';
  tries: number;
  lastError?: string;
  updatedAt: string;
  payload?: Record<string, unknown>;
}

export interface CrmSale {
  id?: string;
  pd?: string;
  product: string;
  prog: string;
  plan: string;
  cohort: string;
  tot: number;
  amt: number;
  out: number;
  gender?: string;
  disc?: string;
  infl?: string;
  sess?: string;
  ref?: string;
  status: string;
  loc?: string;
  camp?: string;
  fin?: string;
  inst?: string;
  paymentIds?: string[];
  crm?: number;
  arr: number[];
}

export interface CrmDeal {
  ba: string;
  cc: string;
  ea: string;
  caller: string;
  clarity: string | null;
  landed: string;
  paid: string;
  ai: boolean;
  up: number;
}

export interface CrmOnboardingStep {
  st: 'done' | 'missed' | 'flag' | 'wait' | 'na';
  d: string | null;
  by: string;
  n: string;
}

export interface CrmLead {
  id: string;
  first: string;
  last: string;
  email: string;
  phone: string;
  phoneNorm?: string;
  src: string;
  region: 'EU' | 'NA';
  country: string;
  comment: string;
  ccComment?: string;
  ba: string;
  was?: string;
  baWas?: string;
  caller: string;
  booker?: string;
  bkBy?: string;
  rebk?: string;
  winBy?: string;
  wins?: number;
  calendly: '' | 'on' | 'not';
  attendance: '' | 'Attended' | 'No-show';
  conf?: '' | 'Confirmed';
  resch?: number;
  rebooked?: string | null;
  callStatus: string;
  path: string;
  role?: string;
  visa: string;
  earn: string;
  timeline: string;
  intent: string;
  interest?: string;
  reason?: string;
  knowledge?: string;
  discovery?: string;
  session?: string;
  challenge?: string;
  help?: string;
  bestCallTime?: string;
  contactMethod?: string;
  wantsClarity?: string;
  otherAnswers?: Record<string, string>;
  int?: string[];
  pay: string;
  createdD: string;
  clarityD: string | null;
  firstC?: string | null;
  callD: string | null;
  due?: string | null;
  held?: string | null;
  released?: string | null;
  told?: number;
  h: number;
  emailMin: number;
  emailedAt?: string | null;
  emailedBy?: string;
  welcomeEmailSentAt?: string | null;
  welcomeEmailId?: string;
  opened: boolean;
  clicked: boolean;
  events: CrmLeadEvent[];
  cc: string;
  ea: string;
  tag: '' | 'Hot' | 'Warm' | 'Cold';
  quality?: 'Qualified' | 'Not qualified' | '';
  nextActionDate?: string | null;
  promise: string | null;
  paidD: string | null;
  lastD: string;
  wa: Record<string, boolean>;
  ho?: Record<string, boolean>;
  want?: string;
  noConsent?: boolean;
  consentWording?: string;
  consentAt?: string;
  consentSource?: string;
  aiDispatch?: CrmAiDispatch;
  aiEventIds?: string[];
  phoneOk?: boolean;
  badNo?: boolean;
  bounced?: boolean;
  hotAt?: string | null;
  hotCall?: string | null;
  balance?: string | null;
  cart?: { d: string } | null;
  ai?: CrmAiCall | null;
  onb?: CrmAiCall | null;
  sale?: CrmSale | null;
  sales?: CrmSale[];
  money?: { tot: number; amt: number; out: number; n: number; plan: string; cur: '£' | '$' } | null;
  deal?: CrmDeal | null;
  hist?: CrmDeal[];
  ob?: Record<string, unknown> | null;
  camp6?: string;
  sim?: number;
  simCall?: number;
  simAtt?: number;
  simPaid?: number;
  updatedAt?: string;
  sourcePayload?: Record<string, unknown>;
}

export type WebhookResult = 'created' | 'updated' | 'duplicate' | 'failed';

export interface CrmWebhookLog {
  id: string;
  d: string;
  way: string;
  name: string;
  leadId: string;
  leadName: string;
  source?: string;
  result?: WebhookResult;
  error?: string;
  res: string;
  bad?: boolean;
}

export interface CrmCampaign {
  id: string;
  n: string;
  t: string;
  src: string;
  reg: 'EU' | 'NA';
  on: boolean;
  spend: number | null;
  link: string;
}

export interface CrmSettings {
  targets: Record<string, [number, number]>;
  rules: {
    att: 'ea' | 'split' | 'ba';
    weekly: boolean;
    rec: 'all' | 'admin';
    base26: number | null;
  };
  library: Array<{ n: string; k: string; u: string }>;
  rrPtr: { EU: number; NA: number };
  seqn: number;
}

export interface CrmSnapshot {
  backend: 'firestore' | 'local';
  users: CrmUser[];
  leads: CrmLead[];
  webhooks: CrmWebhookLog[];
  campaigns: CrmCampaign[];
  settings: CrmSettings;
}

const DEFAULT_USERS: CrmUser[] = [
  { id: 'u21', email: 'daniel@amdari.io', name: 'Daniel Olusesi', role: 'admin', bi: true, manage: true, title: 'Super admin, BI and Automation Lead', active: true },
  { id: 'u2', email: 'omowunmi@amdari.io', name: 'Omowunmi Sampson', role: 'admin', manage: true, title: 'Super admin', active: true },
  { id: 'u1', email: 'efemena@amdari.io', name: 'Efemena Ikpro', role: 'admin', manage: true, title: 'Super admin', active: true },
  { id: 'u3', email: 'adeiza@amdari.io', name: 'Adeiza Suleman', role: 'admin', manage: true, title: 'Super admin', active: true },
  { id: 'u22', email: 'divine@amdari.io', name: 'Divine', role: 'admin', bi: true, manage: true, title: 'Super admin, BI Analyst', active: true },
  { id: 'u4', email: 'blessing.enagbare@amdari.io', name: 'Blessing', role: 'cx', manage: true, title: 'Super admin, Customer Experience Operations Lead', active: true },
  { id: 'u5', email: 'faridah@amdari.io', name: 'Faridah', role: 'ba', region: 'EU', title: 'Booking advisor', active: true },
  { id: 'u8', email: 'miracle@amdari.io', name: 'Miracle', role: 'ba', region: 'NA', caller: true, title: 'Booking advisor and attendance caller', active: true },
  { id: 'u9', email: 'rita@amdari.io', name: 'Rita', role: 'ea', region: 'EU', title: 'Enrollment advisor', active: true },
  { id: 'u10', email: 'taiwoowolabi@amdari.io', name: 'Taiwo', role: 'ea', region: 'NA', title: 'Enrollment advisor', active: true },
  { id: 'u11', email: 'christiana@amdari.io', name: 'Christiana', role: 'cc', region: 'EU', ea: 'Rita', title: 'Career consultant', active: true },
  { id: 'u12', email: 'azeezat@amdari.io', name: 'Azeezat', role: 'cc', region: 'EU', ea: 'Rita', title: 'Career consultant', active: true },
  { id: 'u13', email: 'omowunmi.cc@amdari.io', name: 'Omowunmi', role: 'cc', region: 'EU', ea: 'Rita', title: 'Career consultant (also super admin)', active: true },
  { id: 'u14', email: 'angel@amdari.io', name: 'Angel', role: 'cc', region: 'NA', ea: 'Taiwo', title: 'Career consultant', active: true },
  { id: 'u15', email: 'blessing.cc@amdari.io', name: 'Blessing', role: 'cc', region: 'NA', ea: 'Taiwo', title: 'Career consultant (also CX lead)', active: true },
  { id: 'u16', email: 'alexandra@amdari.io', name: 'Alex', role: 'alex', region: 'EU', caller: true, title: 'Clarity attendance caller', active: true },
  { id: 'u17', email: 'ummilkhair@amdari.io', name: 'Ummi', role: 'cm', title: 'Community manager', active: true },
  { id: 'u18', email: 'participantsupport@amdari.io', name: 'Damilola Olorunse', role: 'ps', title: 'Participant Support Associate', active: true },
  { id: 'u19', email: 'rereloluwa@amdari.io', name: 'Rereloluwa', role: 'ps', title: 'Employability Associate', active: true },
  { id: 'u20', email: 'aminat@amdari.io', name: 'Aminat', role: 'ps', title: 'Employability Associate', active: true },
  { id: 'u23', email: 'finance@amdari.io', name: 'Adaeze', role: 'fin', title: 'Finance Associate', active: true },
  { id: 'u24', email: 'olumide@amdari.io', name: 'Olumide', role: 'bi', bi: true, title: 'Ads Specialist, data pipelines', active: true },
];

const DEFAULT_CAMPAIGNS: CrmCampaign[] = [
  { id: 'c0', n: 'Clarity FB, EU', t: 'Ad campaign', src: 'Clarity FB', reg: 'EU', on: true, spend: null, link: '' },
  { id: 'c1', n: 'Clarity FB, NA', t: 'Ad campaign', src: 'Clarity FB', reg: 'NA', on: true, spend: null, link: '' },
  { id: 'c2', n: 'Job Lab, EU', t: 'Ad campaign', src: 'Job Lab', reg: 'EU', on: true, spend: null, link: '' },
  { id: 'c3', n: 'Job Lab, NA', t: 'Ad campaign', src: 'Job Lab', reg: 'NA', on: true, spend: null, link: '' },
  { id: 'c4', n: '1 Week Free Internship, EU', t: 'Ad campaign', src: '1 Week Free Internship', reg: 'EU', on: true, spend: null, link: '' },
  { id: 'c5', n: '1 Week Free Internship, NA', t: 'Ad campaign', src: '1 Week Free Internship', reg: 'NA', on: true, spend: null, link: '' },
  { id: 'c6', n: 'Clarity Calendly, EU', t: 'Landing page', src: 'Clarity Calendly', reg: 'EU', on: true, spend: null, link: '' },
  { id: 'c7', n: 'Clarity Calendly, NA', t: 'Landing page', src: 'Clarity Calendly', reg: 'NA', on: true, spend: null, link: '' },
  { id: 'c8', n: 'Tech Career, EU', t: 'Landing page', src: 'Tech Career', reg: 'EU', on: true, spend: null, link: '' },
  { id: 'c9', n: 'Organic, EU', t: 'Landing page', src: 'Organic', reg: 'EU', on: true, spend: null, link: '' },
];

const DEFAULT_SETTINGS: CrmSettings = {
  targets: {
    booking: [0.4, 0.4],
    show: [0.6, 0.6],
    close: [0.2, 0.2],
    ea: [0.15, 0.15],
    call: [0.95, 0.95],
    mark: [0.95, 0.95],
  },
  rules: {
    att: 'ea',
    weekly: true,
    rec: 'all',
    base26: null,
  },
  library: [
    { n: 'Amdari Programme Brochure (PDF)', k: 'Brochure', u: '#' },
    { n: 'Intern Testimonials: roles landed', k: 'Testimonials', u: '#' },
    { n: 'Clarity booking link', k: 'Link', u: 'Add your Calendly link here' },
    { n: 'Saturday Job Lab link', k: 'Link', u: 'Add your session link here' },
  ],
  rrPtr: { EU: 0, NA: 0 },
  seqn: 0,
};

function getLocalDbPath(): string {
  return process.env.CRM_LOCAL_DB_PATH || path.join(process.cwd(), '.data', 'crm-db.json');
}

interface LocalDbShape {
  users: CrmUser[];
  leads: CrmLead[];
  webhooks: CrmWebhookLog[];
  campaigns: CrmCampaign[];
  settings: CrmSettings;
}

let localQueue: Promise<void> = Promise.resolve();

function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localQueue.then(fn, fn);
  localQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function readLocalDbUnlocked(): Promise<LocalDbShape> {
  try {
    const raw = await fs.readFile(getLocalDbPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbShape>;
    return {
      users: parsed.users && parsed.users.length ? parsed.users : structuredClone(DEFAULT_USERS),
      leads: parsed.leads || [],
      webhooks: parsed.webhooks || [],
      campaigns:
        parsed.campaigns && parsed.campaigns.length
          ? parsed.campaigns
          : structuredClone(DEFAULT_CAMPAIGNS),
      settings: parsed.settings
        ? {
            targets: { ...DEFAULT_SETTINGS.targets, ...parsed.settings.targets },
            rules: { ...DEFAULT_SETTINGS.rules, ...parsed.settings.rules },
            library: parsed.settings.library || structuredClone(DEFAULT_SETTINGS.library),
            rrPtr: parsed.settings.rrPtr || { EU: 0, NA: 0 },
            seqn: parsed.settings.seqn || 0,
          }
        : structuredClone(DEFAULT_SETTINGS),
    };
  } catch {
    const init: LocalDbShape = {
      users: structuredClone(DEFAULT_USERS),
      leads: [],
      webhooks: [],
      campaigns: structuredClone(DEFAULT_CAMPAIGNS),
      settings: structuredClone(DEFAULT_SETTINGS),
    };
    await writeLocalDbUnlocked(init);
    return init;
  }
}

async function writeLocalDbUnlocked(db: LocalDbShape): Promise<void> {
  const dbPath = getLocalDbPath();
  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  const tmpPath = `${dbPath}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tmpPath, dbPath);
}

async function readLocalDb(): Promise<LocalDbShape> {
  return withLocalLock(() => readLocalDbUnlocked());
}

async function writeLocalDb(db: LocalDbShape): Promise<void> {
  return withLocalLock(() => writeLocalDbUnlocked(db));
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

export async function loadCrmSnapshot(): Promise<CrmSnapshot> {
  if (!isFirebaseConfigured()) {
    const local = await readLocalDb();
    return { backend: 'local', ...local };
  }

  const db = getAdminFirestore();
  const [usersSnap, leadsSnap, hooksSnap, campsSnap, settingsSnap] = await Promise.all([
    db.collection('crm_users').get(),
    db.collection('crm_leads').orderBy('createdD', 'desc').get(),
    db.collection('crm_webhooks').orderBy('d', 'desc').limit(200).get(),
    db.collection('crm_campaigns').get(),
    db.collection('crm_settings').doc('main').get(),
  ]);

  let users = usersSnap.docs.map((d) => d.data() as CrmUser);
  let campaigns = campsSnap.docs.map((d) => d.data() as CrmCampaign);
  let settings = settingsSnap.exists
    ? (settingsSnap.data() as CrmSettings)
    : structuredClone(DEFAULT_SETTINGS);

  const batch = db.batch();
  let seeded = false;

  if (users.length === 0) {
    users = structuredClone(DEFAULT_USERS);
    for (const u of users) {
      batch.set(db.collection('crm_users').doc(u.id), stripUndefined(u));
    }
    seeded = true;
  }

  if (campaigns.length === 0) {
    campaigns = structuredClone(DEFAULT_CAMPAIGNS);
    for (const c of campaigns) {
      batch.set(db.collection('crm_campaigns').doc(c.id), stripUndefined(c));
    }
    seeded = true;
  }

  if (!settingsSnap.exists) {
    batch.set(db.collection('crm_settings').doc('main'), stripUndefined(settings));
    seeded = true;
  }

  if (seeded) {
    await batch.commit();
  }

  return {
    backend: 'firestore',
    users,
    leads: leadsSnap.docs.map((d) => d.data() as CrmLead),
    webhooks: hooksSnap.docs.map((d) => d.data() as CrmWebhookLog),
    campaigns,
    settings,
  };
}

async function mutateLocalDb(fn: (db: LocalDbShape) => void): Promise<void> {
  await withLocalLock(async () => {
    const db = await readLocalDbUnlocked();
    fn(db);
    await writeLocalDbUnlocked(db);
  });
}

const CONFIG_CACHE_TTL_MS = 60_000;
const WEBHOOKS_CACHE_TTL_MS = 15_000;
const PACK_META_CACHE_TTL_MS = 30_000;
const COUNT_CACHE_TTL_MS = 60_000;

interface CrmServerCache {
  configMeta: { data: Omit<CrmMetaSnapshot, 'webhooks'>; expiresAt: number } | null;
  configPromise: Promise<Omit<CrmMetaSnapshot, 'webhooks'>> | null;
  webhooks: { data: CrmWebhookLog[]; expiresAt: number } | null;
  webhooksPromise: Promise<CrmWebhookLog[]> | null;
  packMeta: { data: LeadPackMeta | null; expiresAt: number } | null;
  packMetaPromise: Promise<LeadPackMeta | null> | null;
  packs: Map<string, { builtAt: string; leads: CrmLead[] }>;
  leadCount: { count: number; expiresAt: number } | null;
}

function getServerCache(): CrmServerCache {
  const g = globalThis as typeof globalThis & { __amdariCrmServerCache?: CrmServerCache };
  if (!g.__amdariCrmServerCache) {
    g.__amdariCrmServerCache = {
      configMeta: null,
      configPromise: null,
      webhooks: null,
      webhooksPromise: null,
      packMeta: null,
      packMetaPromise: null,
      packs: new Map(),
      leadCount: null,
    };
  }
  return g.__amdariCrmServerCache;
}

export function invalidateCrmServerCache(
  scope: 'all' | 'config' | 'webhooks' | 'packs' | 'count' = 'all'
): void {
  const c = getServerCache();
  if (scope === 'all' || scope === 'config') {
    c.configMeta = null;
    c.configPromise = null;
  }
  if (scope === 'all' || scope === 'webhooks') {
    c.webhooks = null;
    c.webhooksPromise = null;
  }
  if (scope === 'all' || scope === 'packs') {
    c.packMeta = null;
    c.packMetaPromise = null;
    if (scope === 'all') c.packs.clear();
  }
  if (scope === 'all' || scope === 'count') {
    c.leadCount = null;
  }
}

export async function saveLead(lead: CrmLead): Promise<void> {
  const withTs: CrmLead = { ...lead, updatedAt: new Date().toISOString() };
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      const idx = db.leads.findIndex((x) => x.id === withTs.id);
      if (idx >= 0) db.leads[idx] = withTs;
      else db.leads.unshift(withTs);
    });
    return;
  }
  await getAdminFirestore().collection('crm_leads').doc(withTs.id).set(stripUndefined(withTs));
  invalidateCrmServerCache('count');
}

export async function deleteLead(leadId: string): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      db.leads = db.leads.filter((x) => x.id !== leadId);
    });
    return;
  }
  const db = getAdminFirestore();
  await db.collection('crm_leads').doc(leadId).delete();
  await db
    .collection('crm_packs')
    .doc('meta')
    .set({ deletedIds: FieldValue.arrayUnion(leadId) }, { merge: true })
    .catch(() => undefined);
  invalidateCrmServerCache('packs');
  invalidateCrmServerCache('count');
}

export async function saveLeadsBatch(leads: CrmLead[], stampUpdatedAt = true): Promise<void> {
  if (!leads.length) return;
  const nowIso = new Date().toISOString();
  const list = stampUpdatedAt ? leads.map((l) => ({ ...l, updatedAt: nowIso })) : leads;
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      const byId = new Map(db.leads.map((l, idx) => [l.id, idx]));
      for (const lead of list) {
        const i = byId.get(lead.id);
        if (i !== undefined) db.leads[i] = lead;
        else db.leads.unshift(lead);
      }
    });
    return;
  }
  const fsDb = getAdminFirestore();
  for (let i = 0; i < list.length; i += 400) {
    const batch = fsDb.batch();
    for (const l of list.slice(i, i + 400)) {
      batch.set(fsDb.collection('crm_leads').doc(l.id), stripUndefined(l));
    }
    await batch.commit();
  }
  invalidateCrmServerCache('count');
}

export async function saveUser(user: CrmUser): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      const idx = db.users.findIndex((x) => x.id === user.id);
      if (idx >= 0) db.users[idx] = user;
      else db.users.push(user);
    });
    return;
  }
  await getAdminFirestore().collection('crm_users').doc(user.id).set(stripUndefined(user));
  invalidateCrmServerCache('config');
}

export async function deleteUser(userId: string): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      db.users = db.users.filter((x) => x.id !== userId);
    });
    return;
  }
  await getAdminFirestore().collection('crm_users').doc(userId).delete();
  invalidateCrmServerCache('config');
}

export async function saveCampaign(camp: CrmCampaign): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      const idx = db.campaigns.findIndex((x) => x.id === camp.id);
      if (idx >= 0) db.campaigns[idx] = camp;
      else db.campaigns.push(camp);
    });
    return;
  }
  await getAdminFirestore().collection('crm_campaigns').doc(camp.id).set(stripUndefined(camp));
  invalidateCrmServerCache('config');
}

export async function saveSettings(settings: CrmSettings): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      db.settings = settings;
    });
    return;
  }
  await getAdminFirestore().collection('crm_settings').doc('main').set(stripUndefined(settings));
  invalidateCrmServerCache('config');
}

export async function appendWebhookLog(log: CrmWebhookLog): Promise<void> {
  if (!isFirebaseConfigured()) {
    await mutateLocalDb((db) => {
      db.webhooks.unshift(log);
      if (db.webhooks.length > 250) db.webhooks.length = 250;
    });
    return;
  }
  await getAdminFirestore().collection('crm_webhooks').doc(log.id).set(stripUndefined(log));
  invalidateCrmServerCache('webhooks');
}

/**
 * Strip empty top-level values so client wire payloads stay compact;
 * `hydrateLead()` on the client restores all defaults cleanly.
 */
export function compactLead(lead: CrmLead): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(lead)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}

export type CrmMetaSnapshot = Omit<CrmSnapshot, 'leads'>;
export type CrmConfigMeta = Omit<CrmMetaSnapshot, 'webhooks'>;

export async function loadCrmConfigMeta(): Promise<CrmConfigMeta> {
  if (!isFirebaseConfigured()) {
    const local = await readLocalDb();
    return {
      backend: 'local',
      users: local.users,
      campaigns: local.campaigns,
      settings: local.settings,
    };
  }

  const cache = getServerCache();
  const now = Date.now();
  if (cache.configMeta && now < cache.configMeta.expiresAt) {
    return cache.configMeta.data;
  }
  if (cache.configPromise) {
    return cache.configPromise;
  }

  const promise = (async (): Promise<CrmConfigMeta> => {
    const db = getAdminFirestore();
    const [usersSnap, campSnap, settingsSnap] = await Promise.all([
      db.collection('crm_users').get(),
      db.collection('crm_campaigns').get(),
      db.collection('crm_settings').doc('main').get(),
    ]);

    let users = usersSnap.docs.map((d) => d.data() as CrmUser);
    let campaigns = campSnap.docs.map((d) => d.data() as CrmCampaign);
    let settings = settingsSnap.exists
      ? { ...DEFAULT_SETTINGS, ...(settingsSnap.data() as Partial<CrmSettings>) }
      : structuredClone(DEFAULT_SETTINGS);

    if (users.length === 0 || campaigns.length === 0 || !settingsSnap.exists) {
      const batch = db.batch();
      if (users.length === 0) {
        users = structuredClone(DEFAULT_USERS);
        for (const u of users) {
          batch.set(db.collection('crm_users').doc(u.id), stripUndefined(u));
        }
      }
      if (campaigns.length === 0) {
        campaigns = structuredClone(DEFAULT_CAMPAIGNS);
        for (const c of campaigns) {
          batch.set(db.collection('crm_campaigns').doc(c.id), stripUndefined(c));
        }
      }
      if (!settingsSnap.exists) {
        batch.set(db.collection('crm_settings').doc('main'), stripUndefined(settings));
      }
      await batch.commit();
    }

    const result: CrmConfigMeta = {
      backend: 'firestore',
      users,
      campaigns,
      settings,
    };
    cache.configMeta = { data: result, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS };
    return result;
  })();

  cache.configPromise = promise;
  try {
    return await promise;
  } finally {
    if (cache.configPromise === promise) cache.configPromise = null;
  }
}

export async function loadCrmWebhooks(): Promise<CrmWebhookLog[]> {
  if (!isFirebaseConfigured()) {
    const local = await readLocalDb();
    return local.webhooks;
  }

  const cache = getServerCache();
  if (cache.webhooks && Date.now() < cache.webhooks.expiresAt) {
    return cache.webhooks.data;
  }
  if (cache.webhooksPromise) {
    return cache.webhooksPromise;
  }

  const promise = (async (): Promise<CrmWebhookLog[]> => {
    const snap = await getAdminFirestore()
      .collection('crm_webhooks')
      .orderBy('d', 'desc')
      .limit(250)
      .get();
    const list = snap.docs.map((d) => d.data() as CrmWebhookLog);
    cache.webhooks = { data: list, expiresAt: Date.now() + WEBHOOKS_CACHE_TTL_MS };
    return list;
  })();

  cache.webhooksPromise = promise;
  try {
    return await promise;
  } finally {
    if (cache.webhooksPromise === promise) cache.webhooksPromise = null;
  }
}

export async function loadCrmMeta(): Promise<CrmMetaSnapshot> {
  const [config, webhooks] = await Promise.all([loadCrmConfigMeta(), loadCrmWebhooks()]);
  return { ...config, webhooks };
}

export async function loadLeadById(leadId: string): Promise<CrmLead | null> {
  if (!leadId) return null;
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return db.leads.find((x) => x.id === leadId) || null;
  }
  const snap = await getAdminFirestore().collection('crm_leads').doc(leadId).get();
  return snap.exists ? (snap.data() as CrmLead) : null;
}

export async function countLeads(): Promise<number> {
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return db.leads.length;
  }
  const cache = getServerCache();
  if (cache.leadCount && Date.now() < cache.leadCount.expiresAt) {
    return cache.leadCount.count;
  }
  const agg = await getAdminFirestore().collection('crm_leads').count().get();
  const count = agg.data().count;
  cache.leadCount = { count, expiresAt: Date.now() + COUNT_CACHE_TTL_MS };
  return count;
}

export function buildPhoneLookupCandidates(rawPhone: string): string[] {
  const digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (digits.length < 7) return [];
  const out = new Set<string>([digits]);
  if (digits.length > 10) out.add(digits.slice(-10));
  if (digits.startsWith('0') && digits.length === 11) {
    out.add(`44${digits.slice(1)}`);
    out.add(digits.slice(1));
  }
  return Array.from(out).slice(0, 10);
}

export async function findLeadByLookup(opts: {
  leadId?: string;
  email?: string;
  phone?: string;
  fallbackLeads?: CrmLead[];
}): Promise<CrmLead | null> {
  const leadId = String(opts.leadId || '').trim();
  const em = String(opts.email || '').trim().toLowerCase();
  const ph = String(opts.phone || '').replace(/[^\d]/g, '');

  const matchInList = (leads: CrmLead[]): CrmLead | null => {
    if (leadId) {
      const byId = leads.find((l) => l.id === leadId);
      if (byId) return byId;
    }
    if (em && !em.includes('***')) {
      const byEmail = leads.find((l) => String(l.email || '').trim().toLowerCase() === em);
      if (byEmail) return byEmail;
    }
    if (ph.length >= 7) {
      const byPhone = leads.find((l) => {
        const lp = l.phoneNorm || String(l.phone || '').replace(/[^\d]/g, '');
        return (
          lp.length >= 7 &&
          (lp === ph || lp.endsWith(ph.slice(-9)) || ph.endsWith(lp.slice(-9)))
        );
      });
      if (byPhone) return byPhone;
    }
    return null;
  };

  if (opts.fallbackLeads) {
    return matchInList(opts.fallbackLeads);
  }

  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return matchInList(db.leads);
  }

  const col = getAdminFirestore().collection('crm_leads');

  if (leadId) {
    const byIdSnap = await col.doc(leadId).get();
    if (byIdSnap.exists) return byIdSnap.data() as CrmLead;
  }

  if (em && !em.includes('***')) {
    const byEmailSnap = await col.where('email', '==', em).limit(1).get();
    if (!byEmailSnap.empty) return byEmailSnap.docs[0].data() as CrmLead;
  }

  const candidates = buildPhoneLookupCandidates(opts.phone || '');
  if (candidates.length > 0) {
    const byPhoneSnap = await col.where('phoneNorm', 'in', candidates).limit(1).get();
    if (!byPhoneSnap.empty) return byPhoneSnap.docs[0].data() as CrmLead;
  }

  return null;
}

export async function loadClarityLeadsForDay(isoDateTime: string): Promise<CrmLead[]> {
  const day = String(isoDateTime || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return db.leads.filter((l) => l.clarityD && l.clarityD.slice(0, 10) === day);
  }
  const snap = await getAdminFirestore()
    .collection('crm_leads')
    .where('clarityD', '>=', `${day}T00:00:00`)
    .where('clarityD', '<=', `${day}T23:59:59.999Z`)
    .get();
  return snap.docs.map((d) => d.data() as CrmLead);
}

export interface LeadPackMeta {
  builtAt: string;
  totalPacks: number;
  totalLeads: number;
  deletedIds?: string[];
}

async function loadPackMeta(): Promise<LeadPackMeta | null> {
  const cache = getServerCache();
  if (cache.packMeta && Date.now() < cache.packMeta.expiresAt) {
    return cache.packMeta.data;
  }
  if (cache.packMetaPromise) {
    return cache.packMetaPromise;
  }

  const promise = (async (): Promise<LeadPackMeta | null> => {
    const metaSnap = await getAdminFirestore().collection('crm_packs').doc('meta').get();
    const meta = metaSnap.exists ? (metaSnap.data() as LeadPackMeta) : null;
    cache.packMeta = { data: meta, expiresAt: Date.now() + PACK_META_CACHE_TTL_MS };
    return meta;
  })();

  cache.packMetaPromise = promise;
  try {
    return await promise;
  } finally {
    if (cache.packMetaPromise === promise) cache.packMetaPromise = null;
  }
}

export async function rebuildLeadPacks(leads: CrmLead[], builtAt?: string): Promise<LeadPackMeta> {
  const ts = builtAt || new Date().toISOString();
  const PACK_SIZE = 800;
  const totalPacks = Math.ceil(leads.length / PACK_SIZE);
  const meta: LeadPackMeta = {
    builtAt: ts,
    totalPacks,
    totalLeads: leads.length,
    deletedIds: [],
  };

  if (!isFirebaseConfigured()) {
    return meta;
  }

  const db = getAdminFirestore();
  for (let i = 0; i < totalPacks; i++) {
    const slice = leads.slice(i * PACK_SIZE, (i + 1) * PACK_SIZE).map(compactLead);
    const docId = `p${String(i).padStart(3, '0')}`;
    await db.collection('crm_packs').doc(docId).set({
      index: i,
      count: slice.length,
      json: JSON.stringify(slice),
    });
  }
  await db.collection('crm_packs').doc('meta').set(meta);
  const cache = getServerCache();
  cache.packs.clear();
  cache.packMeta = { data: meta, expiresAt: Date.now() + PACK_META_CACHE_TTL_MS };
  return meta;
}

export async function loadPendingDispatchLeads(): Promise<CrmLead[]> {
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return db.leads.filter((l) => l.aiDispatch?.status === 'pending' && Boolean(l.aiDispatch.payload));
  }
  const snap = await getAdminFirestore()
    .collection('crm_leads')
    .where('aiDispatch.status', '==', 'pending')
    .get();
  return snap.docs.map((d) => d.data() as CrmLead);
}

export async function loadDeltaLeadsSince(builtAt: string): Promise<CrmLead[]> {
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    return db.leads.filter((l) => l.updatedAt && l.updatedAt > builtAt);
  }
  const snap = await getAdminFirestore()
    .collection('crm_leads')
    .where('updatedAt', '>', builtAt)
    .get();
  return snap.docs.map((d) => d.data() as CrmLead);
}

export async function loadLeadsPage(
  limit: number,
  afterId?: string,
  knownBuiltAt?: string,
  knownSyncedAt?: string
): Promise<{
  leads: CrmLead[];
  nextCursor: string | null;
  deletedIds?: string[];
  packBuiltAt?: string | null;
  deltaOnly?: boolean;
  incrementalDelta?: boolean;
}> {
  const safeLimit = Math.max(100, Math.min(4000, Math.floor(limit) || 2000));
  if (!isFirebaseConfigured()) {
    const db = await readLocalDb();
    const sorted = [...db.leads].sort((a, b) => a.id.localeCompare(b.id));
    const startIdx = afterId ? sorted.findIndex((x) => x.id > afterId) : 0;
    const slice = startIdx < 0 ? [] : sorted.slice(startIdx, startIdx + safeLimit);
    const hasMore = startIdx >= 0 && startIdx + safeLimit < sorted.length;
    return {
      leads: slice,
      nextCursor: hasMore && slice.length ? slice[slice.length - 1].id : null,
      packBuiltAt: null,
      deltaOnly: false,
      incrementalDelta: false,
    };
  }

  const db = getAdminFirestore();
  const cache = getServerCache();

  // Fast pack + delta path: ~25 Firestore reads cold, or cached server meta + minimal delta when client cache is current
  if (!afterId || afterId.startsWith('pack:') || afterId.startsWith('delta:')) {
    if (afterId?.startsWith('delta:')) {
      const builtAt = afterId.slice('delta:'.length);
      const leads = await loadDeltaLeadsSince(builtAt);
      return {
        leads,
        nextCursor: null,
      };
    }

    const meta = await loadPackMeta();
    if (meta && meta.totalPacks > 0) {
      if (!afterId && knownBuiltAt && knownBuiltAt === meta.builtAt) {
        const useIncremental = Boolean(knownSyncedAt && knownSyncedAt > meta.builtAt);
        const sinceIso = useIncremental && knownSyncedAt ? knownSyncedAt : meta.builtAt;
        const deltaLeads = await loadDeltaLeadsSince(sinceIso);
        return {
          leads: deltaLeads,
          nextCursor: null,
          deletedIds: meta.deletedIds || [],
          packBuiltAt: meta.builtAt,
          deltaOnly: true,
          incrementalDelta: useIncremental,
        };
      }

      const startPack = afterId?.startsWith('pack:') ? Number(afterId.slice('pack:'.length)) || 0 : 0;
      const packsPerPage = 3; // 3 * 800 = 2,400 leads (~1.9 MB wire JSON)
      const endPack = Math.min(meta.totalPacks, startPack + packsPerPage);
      const leads: CrmLead[] = [];
      const toFetch: number[] = [];

      for (let idx = startPack; idx < endPack; idx++) {
        const docId = `p${String(idx).padStart(3, '0')}`;
        const cached = cache.packs.get(docId);
        if (cached && cached.builtAt === meta.builtAt) {
          leads.push(...cached.leads);
        } else {
          toFetch.push(idx);
        }
      }

      if (toFetch.length > 0) {
        const packDocs = await Promise.all(
          toFetch.map((idx) =>
            db.collection('crm_packs').doc(`p${String(idx).padStart(3, '0')}`).get()
          )
        );
        for (const doc of packDocs) {
          const jsonStr = doc.exists ? (doc.data()?.json as string | undefined) : undefined;
          if (jsonStr) {
            const parsed = JSON.parse(jsonStr) as CrmLead[];
            cache.packs.set(doc.id, { builtAt: meta.builtAt, leads: parsed });
            leads.push(...parsed);
          }
        }
      }
      const nextCursor =
        endPack < meta.totalPacks ? `pack:${endPack}` : `delta:${meta.builtAt}`;
      return {
        leads,
        nextCursor,
        deletedIds: !afterId ? meta.deletedIds || [] : undefined,
        packBuiltAt: !afterId ? meta.builtAt : undefined,
        deltaOnly: false,
        incrementalDelta: false,
      };
    }
  }

  let q = db.collection('crm_leads').orderBy(FieldPath.documentId()).limit(safeLimit);
  if (afterId) {
    q = q.startAfter(afterId);
  }
  const snap = await q.get();
  const leads = snap.docs.map((d) => d.data() as CrmLead);
  const nextCursor = snap.docs.length === safeLimit ? snap.docs[snap.docs.length - 1].id : null;
  return { leads, nextCursor, packBuiltAt: null, deltaOnly: false, incrementalDelta: false };
}
