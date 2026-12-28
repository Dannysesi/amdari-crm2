import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildLeadPayload,
  canSeeRecordings,
  isDispatchEnabled,
  retryPendingDispatches,
  sanitizeLeadForUser,
  signPayload,
  verifySignedRequest,
} from './client';
import type { CrmLead, CrmSettings, CrmUser } from '@/lib/db/crm-store';
import {
  buildPhoneLookupCandidates,
  findLeadByLookup,
  invalidateCrmServerCache,
  loadCrmConfigMeta,
  loadCrmWebhooks,
  loadDeltaLeadsSince,
  loadPendingDispatchLeads,
  saveLead,
} from '@/lib/db/crm-store';
import { processZapierWebhook } from '@/lib/webhooks/zapier';

test('HMAC signature matches docs/CRM_WEBHOOK.md test vector', () => {
  const sig = signPayload('test-secret', '1700000000', '{"event":"ping"}');
  assert.equal(sig, 'cd7e71ba36756efbc3413b1b978c6d70974f1afd9b6de4693a6d0fc5937eb6f9');
  const nowTs = 1700000010;
  assert.equal(
    verifySignedRequest('test-secret', '1700000000', sig, Buffer.from('{"event":"ping"}'), nowTs).ok,
    true
  );
  assert.equal(
    verifySignedRequest('test-secret', '1700000000', 'bad', Buffer.from('{"event":"ping"}'), nowTs).ok,
    false
  );
  assert.equal(
    verifySignedRequest('test-secret', '1700000000', sig, Buffer.from('{"event":"ping"}'), nowTs + 600).ok,
    false
  );
});

test('missing or empty noConsent counts as no consent', () => {
  const baseLead = {
    id: 'L-TEST1',
    first: 'Ada',
    last: 'Marsh',
    email: 'ada@example.com',
    phone: '+442079460123',
    src: 'Job Lab',
    region: 'EU',
    country: 'GB',
    comment: '',
    ba: '',
    caller: '',
    calendly: '',
    attendance: '',
    callStatus: '',
    path: 'Data Analytics',
    visa: '',
    earn: '',
    timeline: '',
    intent: '',
    pay: '',
    createdD: '2026-12-24T12:00:00Z',
    clarityD: null,
    callD: null,
    h: 1,
    emailMin: 3,
    opened: false,
    clicked: false,
    events: [],
    cc: '',
    ea: '',
    tag: '',
    promise: null,
    paidD: null,
    lastD: '2026-12-24T12:00:00Z',
    wa: {},
  } as CrmLead;

  assert.equal(buildLeadPayload(baseLead, []).noConsent, true);
  assert.equal(buildLeadPayload({ ...baseLead, noConsent: true }, []).noConsent, true);
  assert.equal(buildLeadPayload({ ...baseLead, noConsent: false }, []).noConsent, false);
});

test('sanitizeLeadForUser respects RULES.rec === admin', () => {
  const settings = {
    targets: {},
    rules: { att: 'ea', weekly: true, rec: 'admin', base26: null },
    library: [],
    rrPtr: { EU: 0, NA: 0 },
    seqn: 0,
  } as CrmSettings;

  const ba: CrmUser = { id: 'u1', email: 'ba@amdari.io', name: 'BA', role: 'ba', title: 'BA', active: true };
  const admin: CrmUser = { id: 'u2', email: 'a@amdari.io', name: 'Admin', role: 'admin', bi: true, title: 'Admin', active: true };

  const lead = {
    id: 'L-1',
    ai: {
      type: 'First call',
      st: 'Done',
      t: '2026-12-24T12:00:00Z',
      out: 'Interested',
      hasRecording: true,
      lines: [['Amdari', 'Secret transcript']],
    },
  } as CrmLead;

  assert.equal(canSeeRecordings(ba, settings), false);
  const forBa = sanitizeLeadForUser(lead, ba, settings);
  assert.equal(forBa.ai?.lines, undefined);
  assert.equal(forBa.ai?.hasRecording, false);

  assert.equal(canSeeRecordings(admin, settings), true);
  const forAdmin = sanitizeLeadForUser(lead, admin, settings);
  assert.deepEqual(forAdmin.ai?.lines, [['Amdari', 'Secret transcript']]);
  assert.equal(forAdmin.ai?.hasRecording, true);
});

test('Zapier webhook lookup, multi-instalment no re-onboarding, booking.canceled, payment.failed & refunded', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'amdari-crm-test-'));
  const tmpDb = path.join(tmpDir, 'crm-db.json');
  const prevBackend = process.env.STORAGE_BACKEND;
  const prevPath = process.env.CRM_LOCAL_DB_PATH;
  const prevDispatch = process.env.AI_CALLS_DISPATCH;
  process.env.STORAGE_BACKEND = 'local';
  process.env.CRM_LOCAL_DB_PATH = tmpDb;
  process.env.AI_CALLS_DISPATCH = 'on';

  try {
    // Verify phone candidate normalization covers Apex 10-digit tail + UK 07 + full E.164
    assert.deepEqual(buildPhoneLookupCandidates('+44 7840 986149'), ['447840986149', '7840986149']);
    assert.deepEqual(buildPhoneLookupCandidates('07840986149'), ['07840986149', '7840986149', '447840986149']);

    // Seed 1 lead without passing full snapshot to processZapierWebhook (uses loadCrmMeta + findLeadByLookup)
    const r0 = await processZapierWebhook({
      event: 'form.submitted',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada.instalment@example.com',
      phone: '+447840986149',
      source: 'Clarity FB',
      country: 'United Kingdom',
      consent: true,
    });
    assert.equal(r0.action, 'created');
    const leadId = r0.lead.id;

    // Book then cancel Clarity session
    const rBook = await processZapierWebhook({
      event: 'booking.created',
      email: 'ada.instalment@example.com',
      clarityDate: '2027-01-10T18:00:00Z',
    });
    assert.equal(rBook.action, 'booking_updated');
    assert.equal(rBook.lead.calendly, 'on');

    const rCancel = await processZapierWebhook({
      event: 'booking.canceled',
      email: 'ada.instalment@example.com',
      reason: 'Schedule conflict',
    });
    assert.equal(rCancel.action, 'booking_canceled');
    assert.equal(rCancel.lead.clarityD, null);
    assert.equal(rCancel.lead.conf, '');
    assert.equal(rCancel.lead.calendly, 'not');

    // Lookup also works by email via findLeadByLookup without snapshot
    const found = await findLeadByLookup({ email: 'ada.instalment@example.com' });
    assert.equal(found?.id, leadId);

    // 1st instalment payment triggers initial onboarding aiDispatch
    const rPay1 = await processZapierWebhook({
      event: 'payment.confirmed',
      email: 'ada.instalment@example.com',
      paymentId: 'pi_inst_1',
      product: 'Career Accelerator',
      programme: 'Data Analytics Internship',
      totalAmount: 600,
      amountPaid: 200,
      instalments: 3,
      currency: '£',
    });
    assert.equal(rPay1.action, 'payment_confirmed');
    assert.equal(rPay1.lead.sale?.amt, 200);
    assert.equal(rPay1.lead.sale?.out, 400);
    assert.equal(rPay1.lead.aiDispatch?.eventId, 'pi_inst_1:payment');

    // Duplicate retry of exact same paymentId is ignored idempotently
    const rDup = await processZapierWebhook({
      event: 'payment.confirmed',
      email: 'ada.instalment@example.com',
      paymentId: 'pi_inst_1',
      amountPaid: 200,
    });
    assert.equal(rDup.action, 'duplicate_payment_ignored');
    assert.equal(rDup.lead.sale?.amt, 200);

    // 2nd instalment (new Stripe paymentId) accumulates onto same enrolment & keeps original aiDispatch
    const rPay2 = await processZapierWebhook({
      event: 'payment.confirmed',
      email: 'ada.instalment@example.com',
      paymentId: 'pi_inst_2',
      amountPaid: 200,
    });
    assert.equal(rPay2.action, 'instalment_updated');
    assert.equal(rPay2.lead.sale?.amt, 400);
    assert.equal(rPay2.lead.sale?.out, 200);
    assert.equal(rPay2.lead.sale?.inst, 'Paid 2 instalments');
    assert.equal(rPay2.lead.aiDispatch?.eventId, 'pi_inst_1:payment');

    // Failed instalment attempt marks balance overdue / Defaulted
    const rFail = await processZapierWebhook({
      event: 'payment.failed',
      email: 'ada.instalment@example.com',
      amount: 200,
      reason: 'Insufficient funds',
    });
    assert.equal(rFail.action, 'payment_failed');
    assert.equal(rFail.lead.sale?.fin, 'Defaulted');
    assert.equal(rFail.lead.sale?.status, 'Overdue');
    assert.ok(rFail.lead.balance);

    // 3rd instalment clears balance and never fires another onboarding call
    const rPay3 = await processZapierWebhook({
      event: 'payment.confirmed',
      email: 'ada.instalment@example.com',
      paymentId: 'pi_inst_3',
      amountPaid: 200,
    });
    assert.equal(rPay3.action, 'instalment_updated');
    assert.equal(rPay3.lead.sale?.amt, 600);
    assert.equal(rPay3.lead.sale?.out, 0);
    assert.equal(rPay3.lead.sale?.fin, 'Completed');
    assert.equal(rPay3.lead.balance, null);
    assert.equal(rPay3.lead.aiDispatch?.eventId, 'pi_inst_1:payment');

    // Full refund clears active Paid status cleanly
    const rRefund = await processZapierWebhook({
      event: 'payment.refunded',
      email: 'ada.instalment@example.com',
      refundAmount: 600,
      reason: 'Requested within guarantee',
    });
    assert.equal(rRefund.action, 'payment_refunded');
    assert.equal(rRefund.lead.sale?.fin, 'Refunded');
    assert.equal(rRefund.lead.pay, '');
    assert.equal(rRefund.lead.paidD, null);

    // Structured webhook log includes created, updated, duplicate, and failed results + errors
    const logRaw = JSON.parse(await fs.readFile(tmpDb, 'utf8')) as {
      webhooks: Array<{ name: string; result?: string; error?: string; leadId?: string }>;
    };
    const resultsSeen = new Set(logRaw.webhooks.map((w) => w.result));
    assert.equal(resultsSeen.has('created'), true);
    assert.equal(resultsSeen.has('updated'), true);
    assert.equal(resultsSeen.has('duplicate'), true);
    assert.equal(resultsSeen.has('failed'), true);
    const failedRow = logRaw.webhooks.find((w) => w.result === 'failed');
    assert.equal(failedRow?.name, 'payment.failed');
    assert.equal(failedRow?.error, 'Insufficient funds');
  } finally {
    if (prevBackend === undefined) delete process.env.STORAGE_BACKEND;
    else process.env.STORAGE_BACKEND = prevBackend;
    if (prevPath === undefined) delete process.env.CRM_LOCAL_DB_PATH;
    else process.env.CRM_LOCAL_DB_PATH = prevPath;
    if (prevDispatch === undefined) delete process.env.AI_CALLS_DISPATCH;
    else process.env.AI_CALLS_DISPATCH = prevDispatch;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('isDispatchEnabled accepts truthy values and retryPendingDispatches skips full snapshot', async () => {
  const prevBackend = process.env.STORAGE_BACKEND;
  const prevPath = process.env.CRM_LOCAL_DB_PATH;
  const prevDispatch = process.env.AI_CALLS_DISPATCH;
  const prevUrl = process.env.AI_CALLS_API_URL;
  const prevSecret = process.env.AI_CALLS_INBOUND_SECRET;

  for (const v of ['on', 'true', '1', 'yes', 'TRUE']) {
    process.env.AI_CALLS_DISPATCH = v;
    assert.equal(isDispatchEnabled(), true, `expected ${v} to enable dispatch`);
  }
  for (const v of ['off', 'false', '0', '']) {
    process.env.AI_CALLS_DISPATCH = v;
    assert.equal(isDispatchEnabled(), false, `expected ${v} to disable dispatch`);
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crm-retry-'));
  const tmpDb = path.join(tmpDir, 'crm.json');
  process.env.STORAGE_BACKEND = 'local';
  process.env.CRM_LOCAL_DB_PATH = tmpDb;
  process.env.AI_CALLS_DISPATCH = 'true';
  process.env.AI_CALLS_API_URL = 'https://calls.example.test';
  process.env.AI_CALLS_INBOUND_SECRET = 'test-inbound-secret';

  try {
    await fs.writeFile(
      tmpDb,
      JSON.stringify({ leads: [], users: [], campaigns: [], webhooks: [], settings: null }),
      'utf8'
    );

    const makeLead = (id: string, status: 'pending' | 'sent'): CrmLead => ({
      id,
      first: id,
      last: 'Lead',
      email: `${id.toLowerCase()}@example.com`,
      phone: '+442079460199',
      src: 'Job Lab',
      region: 'EU',
      country: 'GB',
      comment: '',
      ba: '',
      caller: '',
      calendly: '',
      attendance: '',
      callStatus: '',
      path: 'Data Science',
      visa: '',
      earn: '',
      timeline: '',
      intent: '',
      pay: '',
      createdD: '2026-12-28T10:00:00.000Z',
      clarityD: null,
      callD: null,
      h: 0,
      emailMin: 0,
      opened: false,
      clicked: false,
      events: [],
      cc: '',
      ea: '',
      tag: '',
      promise: null,
      paidD: null,
      lastD: '2026-12-28T10:00:00.000Z',
      wa: {},
      aiDispatch: {
        status,
        eventId: `evt-${id}`,
        event: 'lead.created',
        tries: 1,
        updatedAt: '2026-12-28T10:00:00.000Z',
        payload:
          status === 'pending'
            ? { event: 'lead.created', event_id: `evt-${id}`, lead_id: id }
            : undefined,
      },
    });

    await saveLead(makeLead('L-PEND-1', 'pending'));
    await saveLead(makeLead('L-SENT-1', 'sent'));

    const pendingOnly = await loadPendingDispatchLeads();
    assert.deepEqual(
      pendingOnly.map((l) => l.id),
      ['L-PEND-1']
    );

    const dispatchedUrls: string[] = [];
    const mockFetch = (async (input: string | URL | Request) => {
      dispatchedUrls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const summary = await retryPendingDispatches(undefined, mockFetch);
    assert.deepEqual(summary, { checked: 1, sent: 1, failed: 0 });
    assert.equal(dispatchedUrls.length, 1);
    assert.equal(dispatchedUrls[0], 'https://calls.example.test/v1/webhooks/crm');

    const remainingPending = await loadPendingDispatchLeads();
    assert.equal(remainingPending.length, 0);

    const configMeta = await loadCrmConfigMeta();
    assert.equal(configMeta.backend, 'local');
    assert.equal('webhooks' in configMeta, false);
    const webhooks = await loadCrmWebhooks();
    assert.equal(webhooks.length >= 1, true);
    const deltas = await loadDeltaLeadsSince('2020-01-01T00:00:00.000Z');
    assert.equal(deltas.length, 2);
    invalidateCrmServerCache('all');
  } finally {
    if (prevBackend === undefined) delete process.env.STORAGE_BACKEND;
    else process.env.STORAGE_BACKEND = prevBackend;
    if (prevPath === undefined) delete process.env.CRM_LOCAL_DB_PATH;
    else process.env.CRM_LOCAL_DB_PATH = prevPath;
    if (prevDispatch === undefined) delete process.env.AI_CALLS_DISPATCH;
    else process.env.AI_CALLS_DISPATCH = prevDispatch;
    if (prevUrl === undefined) delete process.env.AI_CALLS_API_URL;
    else process.env.AI_CALLS_API_URL = prevUrl;
    if (prevSecret === undefined) delete process.env.AI_CALLS_INBOUND_SECRET;
    else process.env.AI_CALLS_INBOUND_SECRET = prevSecret;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
