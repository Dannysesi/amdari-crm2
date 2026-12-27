import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { appendWebhookLog } from '@/lib/db/crm-store';
import { processZapierWebhook } from '@/lib/webhooks/zapier';

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function safePayloadMeta(item: Record<string, unknown> | null): {
  event: string;
  source: string;
  leadName: string;
} {
  if (!item) return { event: 'unknown', source: 'Zapier', leadName: '–' };
  const event = String(item.event || item.event_type || item.eventType || item.type || 'unknown').trim() || 'unknown';
  const source = String(item.source || item.src || item.formName || item.form_name || 'Zapier').trim() || 'Zapier';
  const fullName = String(
    item.fullName ||
      item.full_name ||
      item.name ||
      `${String(item.first || item.firstName || item.first_name || '')} ${String(item.last || item.lastName || item.last_name || '')}`.trim() ||
      item.email ||
      '–'
  ).trim();
  return { event, source, leadName: fullName };
}

export async function POST(req: NextRequest) {
  const expected = String(process.env.ZAPIER_WEBHOOK_SECRET || '').trim();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: 'ZAPIER_WEBHOOK_SECRET is not configured on Amdari CRM.' },
      { status: 500 }
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const headerSecret = (req.headers.get('x-zapier-secret') || '').trim();
  const querySecret = (req.nextUrl.searchParams.get('secret') || '').trim();
  const provided = bearer || headerSecret || querySecret;

  if (!provided || !safeEqual(provided, expected)) {
    await appendWebhookLog({
      id: 'WH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      d: new Date().toISOString(),
      way: 'Zapier → CRM',
      name: 'auth.failed',
      leadId: '',
      leadName: '–',
      source: 'Zapier',
      result: 'failed',
      error: 'Unauthorized webhook secret',
      res: 'Unauthorized webhook secret',
      bad: true,
    }).catch(() => undefined);
    return NextResponse.json({ ok: false, error: 'Unauthorized webhook secret.' }, { status: 401 });
  }

  let currentItem: Record<string, unknown> | null = null;
  try {
    const raw = (await req.json()) as unknown;
    const items = Array.isArray(raw) ? raw : [raw];
    const results = [];

    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      currentItem = item as Record<string, unknown>;
      const res = await processZapierWebhook(currentItem);
      results.push({
        event: res.event,
        action: res.action,
        leadId: res.lead.id,
        stageHint: res.lead.paidD ? 'Enrolled' : res.lead.held ? 'Held' : 'Active',
      });
    }

    return NextResponse.json({ ok: true, processed: results.length, results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid webhook payload or internal error.';
    const meta = safePayloadMeta(currentItem);
    await appendWebhookLog({
      id: 'WH-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      d: new Date().toISOString(),
      way: 'Zapier → CRM',
      name: meta.event,
      leadId: '',
      leadName: meta.leadName,
      source: meta.source,
      result: 'failed',
      error: msg.slice(0, 220),
      res: msg.slice(0, 220),
      bad: true,
    }).catch(() => undefined);

    if (msg.includes('call.completed')) {
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
    console.error('Zapier webhook processing error:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook payload or internal error.' },
      { status: 400 }
    );
  }
}
