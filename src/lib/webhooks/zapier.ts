import crypto from 'node:crypto';
import {
  buildLeadPayload,
  dispatchLeadEvent,
  isDispatchEnabled,
} from '@/lib/ai-calls/client';
import { sendWelcomeEmailForLead } from '@/lib/mail/mailgun';
import {
  appendWebhookLog,
  findLeadByLookup,
  loadCrmConfigMeta,
  loadClarityLeadsForDay,
  saveLead,
  saveSettings,
  type CrmConfigMeta,
  type CrmLead,
  type CrmMetaSnapshot,
  type CrmSnapshot,
  type CrmUser,
} from '@/lib/db/crm-store';

export function normPhone(raw: unknown): string {
  return String(raw || '').replace(/[^\d]/g, '');
}

export function normEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function pickStr(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return fallback;
}

function inferRegion(payload: Record<string, unknown>, phone: string): 'EU' | 'NA' {
  const raw = pickStr(payload, ['region', 'Region', 'territory']).toUpperCase();
  if (raw === 'NA' || raw.includes('NORTH AMERICA') || raw === 'US' || raw === 'CA') return 'NA';
  if (raw === 'EU' || raw.includes('UK') || raw.includes('EUROPE')) return 'EU';
  const country = pickStr(payload, ['country', 'Country', 'location']).toLowerCase();
  if (/united states|usa|\bus\b|canada|\bca\b/.test(country)) return 'NA';
  const digits = normPhone(phone);
  if (digits.length === 11 && digits.startsWith('1')) return 'NA';
  return 'EU';
}

function splitName(payload: Record<string, unknown>): { first: string; last: string } {
  const first = pickStr(payload, ['first', 'firstName', 'first_name', 'First Name']);
  const last = pickStr(payload, ['last', 'lastName', 'last_name', 'Last Name']);
  if (first || last) {
    return { first: first || 'Lead', last: last || '' };
  }
  const full = pickStr(payload, ['fullName', 'full_name', 'name', 'Name', 'lead_name'], 'New Lead');
  const parts = full.split(/\s+/);
  return {
    first: parts[0] || 'New',
    last: parts.slice(1).join(' '),
  };
}

function dueByWorkingHours(created: Date): Date {
  const x = new Date(created.getTime());
  const h = x.getHours();
  if (h >= 12 && h < 21) {
    const d = new Date(x.getTime() + 2 * 36e5);
    if (d.getHours() >= 21 || d.getHours() < 12) {
      const over = d.getHours() >= 21 ? d.getHours() - 21 + d.getMinutes() / 60 : 0;
      const next = new Date(x);
      next.setDate(next.getDate() + 1);
      next.setHours(12 + Math.floor(over), Math.round((over % 1) * 60), 0, 0);
      return next;
    }
    return d;
  }
  if (h >= 21) x.setDate(x.getDate() + 1);
  x.setHours(14, 0, 0, 0);
  return x;
}

function thirdMonday(y: number, m: number): Date {
  const d = new Date(y, m, 1);
  return new Date(y, m, 15 + ((8 - d.getDay()) % 7));
}

function freeWeekEnd(now: Date): Date {
  const y = now.getFullYear();
  const m = now.getMonth();
  let start = thirdMonday(y, m);
  let end = new Date(start.getTime() + 4 * 864e5);
  end.setHours(21, 0, 0, 0);
  if (now > end) {
    const nm = m === 11 ? 0 : m + 1;
    const ny = m === 11 ? y + 1 : y;
    start = thirdMonday(ny, nm);
    end = new Date(start.getTime() + 4 * 864e5);
    end.setHours(21, 0, 0, 0);
  }
  return end;
}

function callerOf(users: CrmUser[], region: 'EU' | 'NA'): string {
  const explicit = users.find((u) => u.active && u.caller && u.region === region);
  if (explicit) return explicit.name;
  return region === 'NA' ? 'Miracle' : 'Alex';
}

function pickCC(users: CrmUser[], leads: CrmLead[], region: 'EU' | 'NA', sessionDateIso: string): CrmUser | null {
  const pool = users.filter((u) => u.active && u.role === 'cc' && u.region === region);
  if (!pool.length) return null;
  const dayKey = sessionDateIso.slice(0, 10);
  const scored = pool.map((u) => ({
    u,
    cnt: leads.filter((l) => l.cc === u.name && l.clarityD && l.clarityD.slice(0, 10) === dayKey).length,
  }));
  scored.sort((a, b) => a.cnt - b.cnt);
  return scored[0].u;
}

function normalizeSource(raw: string): string {
  const s = raw.toLowerCase();
  if (/free\s*intern|1\s*week/.test(s)) return '1 Week Free Internship';
  if (/calendly/.test(s)) return 'Clarity Calendly';
  if (/clarity|facebook|meta|fb/.test(s)) return 'Clarity FB';
  if (/job\s*lab|saturday/.test(s)) return 'Job Lab';
  if (/tech\s*career/.test(s)) return 'Tech Career';
  if (/webinar|session/.test(s)) return 'Session attendee';
  if (/organic|website/.test(s)) return 'Organic';
  return raw || 'Clarity FB';
}

function normalizeEventName(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (
    s === 'booking.canceled' ||
    s === 'booking.cancelled' ||
    s === 'calendly.canceled' ||
    s === 'calendly.cancelled' ||
    s === 'invitee.canceled' ||
    s === 'invitee.cancelled'
  ) {
    return 'booking.canceled';
  }
  if (s === 'payment.failed' || s === 'invoice.payment_failed' || s === 'charge.failed') {
    return 'payment.failed';
  }
  if (s === 'payment.refunded' || s === 'charge.refunded' || s === 'refund.created') {
    return 'payment.refunded';
  }
  return s;
}

function detectEventType(payload: Record<string, unknown>): string {
  const explicit = normalizeEventName(
    pickStr(payload, ['event', 'event_type', 'eventType', 'type'])
  );
  if (explicit) return explicit;
  if (payload.refundAmount !== undefined || payload.amountRefunded !== undefined) {
    return 'payment.refunded';
  }
  const pst = String(payload.paymentStatus || payload.status || '');
  if (/refund/i.test(pst)) return 'payment.refunded';
  if (/fail|declin/i.test(pst)) return 'payment.failed';
  if (payload.amountPaid !== undefined || payload.paymentStatus || payload.product || payload.paidAt) {
    return /abandon/i.test(pst) ? 'checkout.abandoned' : 'payment.confirmed';
  }
  if (payload.callOutcome || payload.aiOutcome || payload.transcript) return 'call.completed';
  if (payload.clarityDate || payload.calendlyTime || payload.scheduledAt) return 'booking.created';
  return 'form.submitted';
}

const KNOWN_ZAPIER_KEYS_LOWER = new Set([
  'event', 'event_type', 'eventtype', 'type', 'secret',
  'first', 'firstname', 'first_name', 'first name',
  'last', 'lastname', 'last_name', 'last name',
  'fullname', 'full_name', 'name', 'lead_name',
  'email', 'lead_email',
  'phone', 'phonenumber', 'phone_number', 'whatsapp',
  'leadid', 'lead_id', 'id',
  'region', 'territory', 'country', 'location',
  'source', 'src', 'formname', 'form_name',
  'careerpath', 'path', 'career path',
  'visa', 'sponsorship', 'needssponsorship', 'needs_sponsorship',
  'techtraining', 'tech_training', 'had_tech_training', 'knowledge',
  'helpneeded', 'help_needed', 'help_wanted', 'help', 'challenge',
  'bestcalltime', 'best_call_time', 'besttimetocall', 'preferredcalltime',
  'contactmethod', 'contact_method', 'preferredcontactmethod', 'preferredcontact',
  'wantsclarity', 'wants_clarity', 'wantsclaritysession',
  'earn', 'affordability', 'timeline', 'intent', 'interest', 'reason',
  'discovery', 'campaign', 'interests', 'helpwith', 'comment', 'notes',
  'consent', 'callconsent', 'consentwording', 'consent_wording', 'consentat', 'consent_at', 'consentsource', 'consent_source',
  'claritydate', 'calendlytime', 'scheduledat', 'start_time', 'cc', 'consultant',
  'paymentid', 'payment_id', 'stripepaymentid', 'invoiceid', 'invoice_id',
  'product', 'programme', 'prog', 'program', 'currency', 'cur',
  'totalamount', 'tot', 'amount', 'amountpaid', 'amt', 'instalments', 'n', 'cohort',
  'cumulativeamountpaid', 'refundamount', 'amountrefunded', 'fullrefund',
  'failuremessage', 'failure_message', 'error', 'paymentstatus', 'status', 'paidat',
  'calloutcome', 'aioutcome', 'transcript', 'calltype', 'calledat', 'callid', 'duration', 'hasrecording',
]);

function extractOtherAnswers(payload: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(payload)) {
    const key = rawKey.trim();
    if (!key) continue;
    if (KNOWN_ZAPIER_KEYS_LOWER.has(key.toLowerCase())) continue;
    if (rawVal === undefined || rawVal === null) continue;
    const str =
      typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal).trim();
    if (!str) continue;
    out[key] = str;
  }
  return out;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseInstCount(instLabel: string | undefined): number {
  const m = String(instLabel || '').match(/(\d+)/);
  return m ? Number(m[1]) || 0 : 0;
}

export async function maybeSendWelcomeEmail(
  lead: CrmLead,
  nowIso: string,
  fetcher?: typeof fetch
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const res = await sendWelcomeEmailForLead(lead, fetcher);
  if (res.skipped) return { sent: false, skipped: true };

  if (res.ok) {
    lead.emailedAt = nowIso;
    lead.emailedBy = 'Mailgun';
    lead.welcomeEmailSentAt = nowIso;
    if (res.id) lead.welcomeEmailId = res.id;
    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Mailgun → Lead',
      txt: `Welcome email sent via Mailgun (${lead.region})`,
      cls: 'g',
    });
    await appendWebhookLog({
      id: 'WH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      d: nowIso,
      way: 'CRM → Email',
      name: 'email.welcome',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: lead.src,
      result: 'created',
      res: `Sent welcome email (${lead.region})`,
    });
    return { sent: true };
  }

  lead.events.push({
    d: nowIso,
    who: 'Mailgun',
    txt: `Welcome email failed: ${res.error || 'Unknown error'}`,
    cls: 'x',
  });
  await appendWebhookLog({
    id: 'WH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    d: nowIso,
    way: 'CRM → Email',
    name: 'email.welcome',
    leadId: lead.id,
    leadName: `${lead.first} ${lead.last}`.trim(),
    source: lead.src,
    result: 'failed',
    error: res.error || 'Mailgun error',
    res: res.error || 'Mailgun error',
    bad: true,
  });
  return { sent: false, error: res.error };
}

export async function processZapierWebhook(
  rawPayload: Record<string, unknown>,
  snapOrOpts?: CrmSnapshot | { meta: CrmConfigMeta | CrmMetaSnapshot; skipLookup?: boolean }
): Promise<{
  ok: boolean;
  event: string;
  action: string;
  lead: CrmLead;
}> {
  const fullSnap = snapOrOpts && 'leads' in snapOrOpts ? snapOrOpts : undefined;
  const providedMeta = snapOrOpts && 'meta' in snapOrOpts ? snapOrOpts.meta : undefined;
  const skipLookup = Boolean(snapOrOpts && 'skipLookup' in snapOrOpts && snapOrOpts.skipLookup);

  const meta: CrmConfigMeta | CrmMetaSnapshot = fullSnap || providedMeta || (await loadCrmConfigMeta());
  const event = detectEventType(rawPayload);
  const now = new Date();
  const nowIso = now.toISOString();

  const { first, last } = splitName(rawPayload);
  const email = pickStr(rawPayload, ['email', 'Email', 'lead_email']);
  const phone = pickStr(rawPayload, ['phone', 'Phone', 'phoneNumber', 'phone_number', 'whatsapp']);
  const explicitId = pickStr(rawPayload, ['leadId', 'lead_id', 'id']);
  const region = inferRegion(rawPayload, phone);
  const src = normalizeSource(pickStr(rawPayload, ['source', 'src', 'formName', 'form_name', 'Source'], 'Clarity FB'));

  let lead: CrmLead | null = skipLookup
    ? null
    : await findLeadByLookup({
        leadId: explicitId,
        email,
        phone,
        fallbackLeads: fullSnap?.leads,
      });
  const hookId = 'WH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

  if (event === 'call.completed') {
    throw new Error('call.completed is no longer accepted on /api/webhooks/zapier. Use /api/webhooks/ai-calls.');
  }

  if (event === 'booking.canceled') {
    if (!lead) {
      const createdRes = await processZapierWebhook(
        { ...rawPayload, event: 'form.submitted', src: 'Clarity Calendly' },
        fullSnap || { meta, skipLookup: true }
      );
      lead = createdRes.lead;
    }
    const cancelReason = pickStr(rawPayload, ['reason', 'cancelReason', 'cancel_reason']);
    if (!lead.paidD && lead.attendance !== 'Attended') {
      lead.clarityD = null;
      lead.conf = '';
      lead.calendly = 'not';
      lead.attendance = '';
      lead.rebooked = null;
      lead.resch = (lead.resch || 0) + 1;
    }
    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Calendly (Zapier)',
      txt: `Clarity booking canceled${cancelReason ? ': ' + cancelReason : ''}`,
      cls: 'x',
    });

    await saveLead(lead);
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: 'booking.canceled',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: 'Calendly',
      result: 'updated',
      res: cancelReason || 'Booking canceled',
      bad: true,
    });
    return { ok: true, event, action: 'booking_canceled', lead };
  }

  if (event === 'booking.created' || event === 'calendly.booked' || event === 'booking.rescheduled') {
    if (!lead) {
      const createdRes = await processZapierWebhook(
        { ...rawPayload, event: 'form.submitted', src: 'Clarity Calendly' },
        fullSnap || { meta, skipLookup: true }
      );
      lead = createdRes.lead;
    }
    const rawWhen = pickStr(rawPayload, ['clarityDate', 'calendlyTime', 'scheduledAt', 'start_time'], new Date(now.getTime() + 864e5).toISOString());
    const bookedIso = Number.isNaN(Date.parse(rawWhen)) ? new Date(now.getTime() + 864e5).toISOString() : new Date(rawWhen).toISOString();
    const ccName = pickStr(rawPayload, ['cc', 'consultant']);
    let ccUser = ccName
      ? meta.users.find((u) => u.role === 'cc' && u.name.toLowerCase() === ccName.toLowerCase()) || null
      : null;
    if (!ccUser && !lead.cc) {
      const dayLeads = fullSnap ? fullSnap.leads : await loadClarityLeadsForDay(bookedIso);
      ccUser = pickCC(meta.users, dayLeads, lead.region, bookedIso);
    }
    if (ccUser) {
      lead.cc = ccUser.name;
      if (ccUser.ea) lead.ea = ccUser.ea;
    }
    if (!lead.caller) lead.caller = callerOf(meta.users, lead.region);
    lead.clarityD = bookedIso;
    if (!lead.firstC) lead.firstC = bookedIso;
    lead.calendly = 'on';
    lead.attendance = '';
    lead.rebooked = null;
    lead.conf = '';
    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Calendly (Zapier)',
      txt: `Clarity booked for ${bookedIso.slice(0, 16).replace('T', ' ')}${lead.cc ? ' with ' + lead.cc : ''}`,
      cls: 'g',
    });

    await saveLead(lead);
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: event,
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: 'Calendly',
      result: 'updated',
      res: `Booked with ${lead.cc || 'consultant'}`,
    });
    return { ok: true, event, action: 'booking_updated', lead };
  }

  if (event === 'payment.failed') {
    if (!lead) {
      const createdRes = await processZapierWebhook(
        { ...rawPayload, event: 'form.submitted' },
        fullSnap || { meta, skipLookup: true }
      );
      lead = createdRes.lead;
    }
    const failReason = pickStr(rawPayload, ['reason', 'failureMessage', 'failure_message', 'error']);
    const failAmt = Number(rawPayload.amount ?? rawPayload.amountDue ?? rawPayload.amountPaid ?? 0) || 0;
    const cur = pickStr(rawPayload, ['currency', 'cur']) === '$' || lead.region === 'NA' ? '$' : '£';

    if (lead.sale) {
      lead.sale.fin = 'Defaulted';
      lead.sale.status = 'Overdue';
    }
    if (lead.paidD && (lead.sale?.out || lead.money?.out || 0) > 0.01) {
      // Surface immediately as overdue in Finance -> Outstanding balances
      lead.balance = nowIso;
    } else if (!lead.paidD) {
      lead.cart = { d: nowIso };
    }

    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Stripe / Zapier',
      txt: `Payment failed${failAmt > 0 ? ` (${cur}${failAmt})` : ''}${failReason ? ': ' + failReason : ''}`,
      cls: 'x',
    });

    await saveLead(lead);
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: 'payment.failed',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: 'Stripe',
      result: 'failed',
      error: failReason || (failAmt > 0 ? `Failed ${cur}${failAmt}` : 'Payment failed'),
      res: failReason || (failAmt > 0 ? `Failed ${cur}${failAmt}` : 'Payment failed'),
      bad: true,
    });
    return { ok: true, event, action: 'payment_failed', lead };
  }

  if (event === 'payment.refunded') {
    if (!lead) {
      const createdRes = await processZapierWebhook(
        { ...rawPayload, event: 'form.submitted' },
        fullSnap || { meta, skipLookup: true }
      );
      lead = createdRes.lead;
    }
    const cur = (lead.money?.cur || (pickStr(rawPayload, ['currency', 'cur']) === '$' || lead.region === 'NA' ? '$' : '£')) as '£' | '$';
    const refundAmt = Number(rawPayload.refundAmount ?? rawPayload.amountRefunded ?? rawPayload.amount ?? 0) || 0;
    const prevAmt = lead.sale?.amt ?? lead.money?.amt ?? 0;
    const netPaid =
      rawPayload.fullRefund === true
        ? 0
        : refundAmt > 0
          ? Math.max(0, round2(prevAmt - refundAmt))
          : 0;
    const refundReason = pickStr(rawPayload, ['reason', 'refundReason', 'refund_reason']);

    if (lead.sale) {
      lead.sale.amt = netPaid;
      lead.sale.out = 0;
      lead.sale.fin = 'Refunded';
      lead.sale.status = 'Refunded';
    }
    if (lead.money) {
      lead.money.amt = netPaid;
      lead.money.out = 0;
    }
    if (netPaid <= 0.01 || rawPayload.fullRefund !== false) {
      lead.paidD = null;
      lead.pay = '';
      lead.balance = null;
    }
    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Stripe / Zapier',
      txt: `Payment refunded${refundAmt > 0 ? ` (${cur}${refundAmt})` : ''}${refundReason ? ': ' + refundReason : ''}`,
      cls: 'x',
    });

    await saveLead(lead);
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: 'payment.refunded',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: 'Stripe',
      result: 'updated',
      res: refundAmt > 0 ? `Refunded ${cur}${refundAmt}` : 'Refunded',
      bad: true,
    });
    return { ok: true, event, action: 'payment_refunded', lead };
  }

  if (event === 'payment.confirmed' || event === 'checkout.abandoned') {
    if (!lead) {
      const createdRes = await processZapierWebhook(
        { ...rawPayload, event: 'form.submitted' },
        fullSnap || { meta, skipLookup: true }
      );
      lead = createdRes.lead;
    }
    const product = pickStr(rawPayload, ['product'], 'Career Accelerator');
    const prog = pickStr(rawPayload, ['programme', 'prog', 'program'], lead.path || 'Data Analytics Internship');
    const cur = (pickStr(rawPayload, ['currency', 'cur']) === '$' || lead.region === 'NA') ? '$' : '£';
    const tot = Number(rawPayload.totalAmount ?? rawPayload.tot ?? rawPayload.amount ?? 600) || 600;
    const isAbandoned = event === 'checkout.abandoned';
    const amt = isAbandoned ? 0 : Number(rawPayload.amountPaid ?? rawPayload.amt ?? rawPayload.amount ?? tot) || tot;
    const out = Math.max(0, round2(tot - amt));
    const instCount = Number(rawPayload.instalments ?? rawPayload.n ?? (out > 0.01 ? 4 : 1)) || 1;
    const planLabel = instCount > 1 ? `${instCount} instalments` : 'One-time payment';
    const cohort = pickStr(rawPayload, ['cohort'], 'Next Cohort (' + (lead.region === 'NA' ? 'NA' : 'UK') + ')');

    if (isAbandoned) {
      lead.cart = { d: nowIso };
      lead.lastD = nowIso;
      lead.events.push({
        d: nowIso,
        who: 'Zapier (Checkout)',
        txt: `Started checkout for ${product} and left before paying`,
        cls: 'x',
      });
      await saveLead(lead);
      await appendWebhookLog({
        id: hookId,
        d: nowIso,
        way: 'Zapier → CRM',
        name: 'checkout.abandoned',
        leadId: lead.id,
        leadName: `${lead.first} ${lead.last}`.trim(),
        source: 'Checkout',
        result: 'updated',
        res: `${product} (${cur}${tot})`,
        bad: true,
      });
      return { ok: true, event, action: 'checkout_abandoned', lead };
    }

    const payId = pickStr(
      rawPayload,
      ['paymentId', 'payment_id', 'stripePaymentId', 'invoiceId', 'invoice_id'],
      `pay-${lead.id}-${Date.now()}`
    );
    const prevPayIds = Array.isArray(lead.sale?.paymentIds) ? lead.sale.paymentIds : [];

    // Exact retry of an already processed Stripe payment ID: idempotent no-op.
    if (prevPayIds.includes(payId)) {
      await appendWebhookLog({
        id: hookId,
        d: nowIso,
        way: 'Zapier → CRM',
        name: 'payment.confirmed',
        leadId: lead.id,
        leadName: `${lead.first} ${lead.last}`.trim(),
        source: 'Payment',
        result: 'duplicate',
        res: `Duplicate paymentId ${payId} ignored`,
      });
      return { ok: true, event, action: 'duplicate_payment_ignored', lead };
    }

    const wasAlreadyEnrolled =
      Boolean(lead.paidD || lead.pay === 'Paid' || lead.sale) &&
      lead.sale?.fin !== 'Refunded' &&
      lead.sale?.fin !== 'Cancelled';
    const isUpgrade =
      wasAlreadyEnrolled &&
      lead.sale?.product === 'Experience Pass' &&
      product !== 'Experience Pass' &&
      tot > (lead.sale?.tot || 0);

    // 2nd / 3rd+ instalment with a new Stripe payment ID on an existing enrolment:
    // update the same enrolment and NEVER trigger another onboarding call.
    if (wasAlreadyEnrolled && !isUpgrade) {
      const existingTot = lead.sale?.tot || lead.money?.tot || tot;
      const prevAmt = lead.sale?.amt ?? lead.money?.amt ?? 0;
      const nextAmt =
        rawPayload.cumulativeAmountPaid !== undefined
          ? Math.min(existingTot, Number(rawPayload.cumulativeAmountPaid) || prevAmt)
          : round2(prevAmt + amt);
      const nextOut = Math.max(0, round2(existingTot - nextAmt));
      const nextPayIds = [...prevPayIds, payId];
      const nextInstCount = Math.max(
        nextPayIds.length,
        (parseInstCount(lead.sale?.inst) || 1) + 1
      );
      const nextInstLabel =
        nextOut <= 0.01 ? 'Completed' : `Paid ${nextInstCount} instalments`;

      if (lead.sale) {
        lead.sale = {
          ...lead.sale,
          amt: nextAmt,
          out: nextOut,
          inst: nextInstLabel,
          fin: nextOut <= 0.01 ? 'Completed' : 'Active',
          status: nextOut <= 0.01 ? 'Completed payment' : 'Active',
          paymentIds: nextPayIds,
        };
      }
      if (lead.money) {
        lead.money = {
          ...lead.money,
          tot: existingTot,
          amt: nextAmt,
          out: nextOut,
        };
      } else {
        lead.money = {
          tot: existingTot,
          amt: nextAmt,
          out: nextOut,
          n: lead.sale?.arr?.length || instCount,
          plan: lead.sale?.plan || planLabel,
          cur,
        };
      }
      if (nextOut > 0.01) {
        const nextDue = new Date(now);
        nextDue.setMonth(nextDue.getMonth() + 1);
        lead.balance = nextDue.toISOString();
      } else {
        lead.balance = null;
      }
      lead.pay = 'Paid';
      lead.cart = null;
      lead.lastD = nowIso;
      lead.events.push({
        d: nowIso,
        who: 'Stripe / Zapier',
        txt: `Instalment #${nextInstCount} received (${cur}${amt}). Total paid ${cur}${nextAmt} of ${cur}${existingTot}${nextOut > 0.01 ? `, ${cur}${nextOut} remaining` : ' — balance cleared'}`,
        cls: 'g',
      });

      await saveLead(lead);
      await appendWebhookLog({
        id: hookId,
        d: nowIso,
        way: 'Zapier → CRM',
        name: 'payment.confirmed',
        leadId: lead.id,
        leadName: `${lead.first} ${lead.last}`.trim(),
        source: 'Payment',
        result: 'updated',
        res: `Instalment #${nextInstCount} · ${cur}${amt} (no duplicate onboarding call)`,
      });
      return { ok: true, event, action: 'instalment_updated', lead };
    }

    if (isUpgrade && lead.sale && lead.deal) {
      lead.sales = [...(lead.sales || []), lead.sale];
      lead.hist = [...(lead.hist || []), lead.deal];
    }

    lead.sale = {
      product,
      prog,
      plan: planLabel,
      cohort,
      tot,
      amt,
      out,
      gender: pickStr(rawPayload, ['gender']),
      disc: pickStr(rawPayload, ['discovery', 'disc'], lead.discovery || src),
      infl: pickStr(rawPayload, ['influence', 'infl']),
      sess: pickStr(rawPayload, ['sessionOfInfluence', 'sess'], lead.cc ? `Clarity with ${lead.cc}` : ''),
      ref: pickStr(rawPayload, ['referrer', 'ref']),
      status: out <= 0.01 ? 'Completed payment' : 'Active',
      fin: out <= 0.01 ? 'Completed' : 'Active',
      inst: instCount > 1 ? 'Paid 1 instalment' : 'Completed',
      paymentIds: [payId],
      loc: lead.country,
      crm: 1,
      arr: Array.from({ length: instCount }, () => Math.round((tot / instCount) * 100) / 100),
    };
    lead.money = { tot, amt, out, n: instCount, plan: planLabel, cur };
    lead.paidD = pickStr(rawPayload, ['paidAt', 'paidD'], nowIso);
    lead.pay = 'Paid';
    lead.promise = null;
    lead.cart = null;
    if (out > 0.01) {
      const nextDue = new Date(now);
      nextDue.setMonth(nextDue.getMonth() + 1);
      lead.balance = nextDue.toISOString();
    } else {
      lead.balance = null;
    }
    if (!lead.ea) lead.ea = lead.region === 'NA' ? 'Taiwo' : 'Rita';
    lead.deal = {
      ba: lead.baWas || lead.ba,
      cc: lead.clarityD && lead.paidD >= lead.clarityD ? lead.cc : '',
      ea: lead.ea,
      caller: lead.caller || callerOf(meta.users, lead.region),
      clarity: lead.clarityD && lead.paidD >= lead.clarityD ? lead.clarityD : null,
      landed: lead.createdD,
      paid: lead.paidD,
      ai: Boolean(lead.ai && lead.ai.st === 'Done'),
      up: isUpgrade ? 1 : 0,
    };
    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Zapier (Payment)',
      txt: `${isUpgrade ? 'Upgraded' : 'Payment confirmed'}: ${product} (${cur}${amt} of ${cur}${tot}). Handed to Participant Support`,
      cls: 'g',
    });

    const payEventId = `${payId}:payment`;
    const payBody: Record<string, unknown> = {
      event: 'payment.confirmed',
      event_id: payEventId,
      occurred_at: nowIso,
      payment: {
        payment_id: payId,
        status: 'successful',
        amount_minor: Math.round(amt * 100),
        currency: cur === '$' ? 'USD' : 'GBP',
        paid_at: lead.paidD,
      },
      lead: buildLeadPayload(lead, meta.campaigns),
    };

    // Never dispatch another onboarding call if this lead was already enrolled (e.g. upgrade or prior enrolment).
    if (!wasAlreadyEnrolled) {
      if (isDispatchEnabled()) {
        lead.aiDispatch = {
          status: 'pending',
          eventId: payEventId,
          event: 'payment.confirmed',
          tries: 0,
          updatedAt: nowIso,
          payload: payBody,
        };
      } else {
        lead.aiDispatch = {
          status: 'skipped',
          eventId: payEventId,
          event: 'payment.confirmed',
          tries: 0,
          updatedAt: nowIso,
        };
      }
    }

    await saveLead(lead);
    if (!wasAlreadyEnrolled && isDispatchEnabled()) {
      void dispatchLeadEvent(lead, payBody).catch(() => undefined);
    }
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: 'payment.confirmed',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: 'Payment',
      result: 'updated',
      res: `${product} · ${cur}${amt}`,
    });
    return { ok: true, event, action: 'payment_confirmed', lead };
  }

  // Default: form.submitted / lead.created — deduplicate returning leads cleanly
  const incomingFields: Array<[string, keyof CrmLead, string]> = [
    ['Career path', 'path', pickStr(rawPayload, ['careerPath', 'path', 'Career Path'])],
    ['Needs sponsorship', 'visa', pickStr(rawPayload, ['needsSponsorship', 'needs_sponsorship', 'visa', 'sponsorship'])],
    ['Tech training', 'knowledge', pickStr(rawPayload, ['techTraining', 'tech_training', 'had_tech_training', 'knowledge'])],
    ['Help needed', 'help', pickStr(rawPayload, ['helpNeeded', 'help_needed', 'help_wanted', 'help', 'challenge'])],
    ['Best call time', 'bestCallTime', pickStr(rawPayload, ['bestCallTime', 'best_call_time', 'bestTimeToCall', 'preferredCallTime'])],
    ['Contact method', 'contactMethod', pickStr(rawPayload, ['contactMethod', 'contact_method', 'preferredContactMethod', 'preferredContact'])],
    ['Wants Clarity', 'wantsClarity', pickStr(rawPayload, ['wantsClarity', 'wants_clarity', 'wantsClaritySession'])],
    ['Timeline', 'timeline', pickStr(rawPayload, ['timeline'])],
    ['Affordability', 'earn', pickStr(rawPayload, ['earn', 'affordability'])],
    ['Country', 'country', pickStr(rawPayload, ['country', 'Country'])],
    ['Discovery', 'discovery', pickStr(rawPayload, ['discovery', 'campaign'])],
    ['Intent', 'intent', pickStr(rawPayload, ['intent', 'interest'])],
    ['Reason', 'reason', pickStr(rawPayload, ['reason'])],
  ];
  const incomingOther = extractOtherAnswers(rawPayload);

  if (lead) {
    const patchComment = pickStr(rawPayload, ['comment', 'notes']);
    const historyDiffs: string[] = [];

    for (const [label, key, nextVal] of incomingFields) {
      if (!nextVal) continue;
      const prevVal = String((lead[key] as unknown) ?? '').trim();
      if (prevVal && prevVal !== nextVal) {
        historyDiffs.push(`${label}: "${prevVal}" → "${nextVal}"`);
      }
      (lead as unknown as Record<string, unknown>)[key] = nextVal;
    }

    if (patchComment) {
      lead.comment = lead.comment ? `${lead.comment} | ${patchComment}` : patchComment;
    }
    if (phone) {
      if (lead.phone && normPhone(lead.phone) !== normPhone(phone)) {
        historyDiffs.push(`Phone: "${lead.phone}" → "${phone}"`);
      }
      if (!lead.phone || normPhone(lead.phone) !== normPhone(phone)) {
        lead.phone = phone;
        lead.phoneNorm = normPhone(phone);
      }
    }

    if (Object.keys(incomingOther).length > 0) {
      const mergedOther = { ...(lead.otherAnswers || {}) };
      for (const [k, v] of Object.entries(incomingOther)) {
        const prev = mergedOther[k];
        if (prev && prev !== v) {
          historyDiffs.push(`Other (${k}): "${prev}" → "${v}"`);
        }
        mergedOther[k] = v;
      }
      lead.otherAnswers = mergedOther;
    }

    lead.lastD = nowIso;
    lead.events.push({
      d: nowIso,
      who: 'Zapier → CRM',
      txt:
        `Filled in a repeat form (${src}). Matched and merged onto ${lead.id}` +
        (historyDiffs.length ? `. Previous answers kept: ${historyDiffs.join('; ')}` : ''),
    });

    if (src !== 'Clarity Calendly' && !lead.clarityD && !lead.welcomeEmailSentAt) {
      await maybeSendWelcomeEmail(lead, nowIso);
    }

    await saveLead(lead);
    await appendWebhookLog({
      id: hookId,
      d: nowIso,
      way: 'Zapier → CRM',
      name: 'form.submitted',
      leadId: lead.id,
      leadName: `${lead.first} ${lead.last}`.trim(),
      source: src,
      result: 'updated',
      res: `Matched existing lead (${lead.id})`,
    });
    return { ok: true, event, action: 'merged_existing', lead };
  }

  // Brand-new lead from Zapier
  const baPool = meta.users.filter((u) => u.active && u.role === 'ba' && u.region === region);
  const ptr = meta.settings.rrPtr[region] || 0;
  const assignedBa = baPool.length ? baPool[ptr % baPool.length].name : '';
  const isFreeWeek = src === '1 Week Free Internship';
  const isCalendly = src === 'Clarity Calendly';
  const rawConsent = rawPayload.consent ?? rawPayload.callConsent;
  const hasExplicitConsent =
    rawConsent === true ||
    ['true', 'yes', '1'].includes(String(rawConsent ?? '').trim().toLowerCase());
  const noConsent = !hasExplicitConsent;
  const consentWording = pickStr(rawPayload, ['consentWording', 'consent_wording']);
  const consentAt = pickStr(rawPayload, ['consentAt', 'consent_at']);
  const consentSource = pickStr(rawPayload, ['consentSource', 'consent_source']);

  const id = 'L-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const heldUntil = isFreeWeek ? freeWeekEnd(now).toISOString() : null;
  const due = !isFreeWeek ? dueByWorkingHours(now).toISOString() : null;

  let ccName = '';
  let eaName = '';
  let callerName = '';
  let clarityIso: string | null = null;

  if (isCalendly) {
    const rawClarity = pickStr(rawPayload, ['clarityDate', 'calendlyTime', 'scheduledAt'], new Date(now.getTime() + 864e5).toISOString());
    clarityIso = Number.isNaN(Date.parse(rawClarity))
      ? new Date(now.getTime() + 864e5).toISOString()
      : new Date(rawClarity).toISOString();
    const dayLeads = fullSnap ? fullSnap.leads : await loadClarityLeadsForDay(clarityIso);
    const ccUser = pickCC(meta.users, dayLeads, region, clarityIso);
    if (ccUser) {
      ccName = ccUser.name;
      eaName = ccUser.ea || (region === 'NA' ? 'Taiwo' : 'Rita');
    }
    callerName = callerOf(meta.users, region);
  }

  const interestList = Array.isArray(rawPayload.interests)
    ? rawPayload.interests.map(String)
    : pickStr(rawPayload, ['interests', 'helpWith'])
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  const newLead: CrmLead = {
    id,
    first,
    last,
    email,
    phone,
    phoneNorm: normPhone(phone),
    src,
    region,
    country: pickStr(rawPayload, ['country', 'Country']),
    comment: pickStr(rawPayload, ['comment', 'notes']),
    ba: isFreeWeek ? '' : assignedBa,
    caller: callerName,
    calendly: isCalendly ? 'on' : src === 'Clarity FB' ? 'not' : '',
    attendance: '',
    callStatus: '',
    path: pickStr(rawPayload, ['careerPath', 'path', 'Career Path']),
    visa: pickStr(rawPayload, ['needsSponsorship', 'needs_sponsorship', 'visa', 'sponsorship']),
    earn: pickStr(rawPayload, ['earn', 'affordability']),
    timeline: pickStr(rawPayload, ['timeline']),
    intent: pickStr(rawPayload, ['intent', 'interest']),
    reason: pickStr(rawPayload, ['reason']),
    knowledge: pickStr(rawPayload, ['techTraining', 'tech_training', 'had_tech_training', 'knowledge']),
    discovery: pickStr(rawPayload, ['discovery', 'campaign']),
    challenge: pickStr(rawPayload, ['challenge']),
    help: pickStr(rawPayload, ['helpNeeded', 'help_needed', 'help_wanted', 'help', 'challenge']),
    bestCallTime: pickStr(rawPayload, ['bestCallTime', 'best_call_time', 'bestTimeToCall', 'preferredCallTime']),
    contactMethod: pickStr(rawPayload, ['contactMethod', 'contact_method', 'preferredContactMethod', 'preferredContact']),
    wantsClarity: pickStr(rawPayload, ['wantsClarity', 'wants_clarity', 'wantsClaritySession']),
    otherAnswers: Object.keys(incomingOther).length > 0 ? incomingOther : undefined,
    int: interestList,
    pay: '',
    createdD: nowIso,
    clarityD: clarityIso,
    firstC: clarityIso,
    callD: null,
    due,
    held: heldUntil,
    told: 1,
    h: Math.floor(Math.random() * 1e6),
    emailMin: 0,
    opened: false,
    clicked: false,
    events: [
      {
        d: nowIso,
        who: 'Zapier → CRM',
        txt: isFreeWeek
          ? `Landed from 1 Week Free Internship. On hold for Ummi until ${heldUntil?.slice(0, 10)}`
          : isCalendly
            ? `Booked Clarity via Calendly for ${clarityIso?.slice(0, 16).replace('T', ' ')} with ${ccName}`
            : `New lead assigned to ${assignedBa || 'team'} (round robin ${region})`,
        cls: 'g',
      },
    ],
    cc: ccName,
    ea: eaName,
    tag: '',
    promise: null,
    paidD: null,
    lastD: nowIso,
    wa: {},
    noConsent,
    consentWording: consentWording || undefined,
    consentAt: consentAt || undefined,
    consentSource: consentSource || undefined,
  };

  if (!isFreeWeek && baPool.length) {
    meta.settings.rrPtr[region] = ptr + 1;
    await saveSettings(meta.settings);
  }

  const matchedCamp = meta.campaigns
    .filter((c) => c.src === src && c.reg === region && c.on)
    .pop();
  if (matchedCamp) newLead.camp6 = matchedCamp.id;

  const firstEventId = `${newLead.id}:first`;
  let dispatchBody: Record<string, unknown> | null = null;
  if (!isFreeWeek && !isCalendly) {
    if (isDispatchEnabled()) {
      dispatchBody = {
        event: 'lead.created',
        event_id: firstEventId,
        occurred_at: nowIso,
        lead: buildLeadPayload(newLead, meta.campaigns, nowIso),
      };
      newLead.aiDispatch = {
        status: 'pending',
        eventId: firstEventId,
        event: 'lead.created',
        tries: 0,
        updatedAt: nowIso,
        payload: dispatchBody,
      };
    } else {
      newLead.aiDispatch = {
        status: 'skipped',
        eventId: firstEventId,
        event: 'lead.created',
        tries: 0,
        updatedAt: nowIso,
      };
    }
  } else if (isCalendly) {
    newLead.aiDispatch = {
      status: 'skipped',
      eventId: firstEventId,
      event: 'lead.created',
      tries: 0,
      updatedAt: nowIso,
      lastError: 'Clarity Calendly already booked',
    };
  }

  if (!isCalendly) {
    await maybeSendWelcomeEmail(newLead, nowIso);
  }

  await saveLead(newLead);
  if (dispatchBody) {
    void dispatchLeadEvent(newLead, dispatchBody).catch(() => undefined);
  }
  await appendWebhookLog({
    id: hookId,
    d: nowIso,
    way: 'Zapier → CRM',
    name: 'form.submitted',
    leadId: newLead.id,
    leadName: `${newLead.first} ${newLead.last}`.trim(),
    source: src,
    result: 'created',
    res: isFreeWeek
      ? 'Held for Free Internship (Ummi)'
      : `Assigned to ${assignedBa || 'round robin'} (${region})`,
  });

  return { ok: true, event, action: 'created', lead: newLead };
}
