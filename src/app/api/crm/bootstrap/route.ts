import { NextRequest, NextResponse } from 'next/server';
import { sanitizeLeadForUser } from '@/lib/ai-calls/client';
import { getSignedInCrmSession } from '@/lib/auth/session';
import { compactLead, loadCrmMeta, loadCrmSnapshot, loadLeadsPage } from '@/lib/db/crm-store';

export async function GET(req: NextRequest) {
  const session = await getSignedInCrmSession();
  if (!session) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  const chunked = req.nextUrl.searchParams.get('chunked') === '1';
  const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '2000');

  if (chunked) {
    const meta = await loadCrmMeta();
    const me =
      meta.users.find((u) => u.active && u.id === session.userId) ||
      meta.users.find((u) => u.active && u.commsMemberId === session.commsMemberId) ||
      meta.users.find((u) => u.active && u.email.toLowerCase() === session.email.toLowerCase());

    if (!me) {
      return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
    }

    const isSuper = me.role === 'admin' || me.role === 'cx' || Boolean(me.manage);
    const page = await loadLeadsPage(rawLimit);

    return NextResponse.json({
      ok: true,
      backend: meta.backend,
      me,
      users: meta.users.filter((u) => u.active),
      leads: page.leads.map((l) => compactLead(sanitizeLeadForUser(l, me, meta.settings))),
      nextCursor: page.nextCursor,
      deletedIds: page.deletedIds || [],
      webhooks: isSuper || me.bi ? meta.webhooks : [],
      campaigns: meta.campaigns,
      settings: meta.settings,
      zapier:
        isSuper || me.bi
          ? {
              endpoint: `${req.nextUrl.origin}/api/webhooks/zapier`,
              configured: Boolean(process.env.ZAPIER_WEBHOOK_SECRET),
            }
          : null,
    });
  }

  const snap = await loadCrmSnapshot();
  const me =
    snap.users.find((u) => u.active && u.id === session.userId) ||
    snap.users.find((u) => u.active && u.commsMemberId === session.commsMemberId) ||
    snap.users.find((u) => u.active && u.email.toLowerCase() === session.email.toLowerCase());

  if (!me) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  const isSuper = me.role === 'admin' || me.role === 'cx' || Boolean(me.manage);

  return NextResponse.json({
    ok: true,
    backend: snap.backend,
    me,
    users: snap.users.filter((u) => u.active),
    leads: snap.leads.map((l) => compactLead(sanitizeLeadForUser(l, me, snap.settings))),
    nextCursor: null,
    webhooks: isSuper || me.bi ? snap.webhooks : [],
    campaigns: snap.campaigns,
    settings: snap.settings,
    zapier:
      isSuper || me.bi
        ? {
            endpoint: `${req.nextUrl.origin}/api/webhooks/zapier`,
            configured: Boolean(process.env.ZAPIER_WEBHOOK_SECRET),
          }
        : null,
  });
}
