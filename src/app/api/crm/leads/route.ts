import { NextRequest, NextResponse } from 'next/server';
import { sanitizeLeadForUser } from '@/lib/ai-calls/client';
import { getSignedInCrmSession } from '@/lib/auth/session';
import { compactLead, loadCrmConfigMeta, loadLeadsPage } from '@/lib/db/crm-store';

export async function GET(req: NextRequest) {
  const session = await getSignedInCrmSession();
  if (!session) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  const meta = await loadCrmConfigMeta();
  const me =
    meta.users.find((u) => u.active && u.id === session.userId) ||
    meta.users.find((u) => u.active && u.commsMemberId === session.commsMemberId) ||
    meta.users.find((u) => u.active && u.email.toLowerCase() === session.email.toLowerCase());

  if (!me) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  const after = req.nextUrl.searchParams.get('after') || undefined;
  const limit = Number(req.nextUrl.searchParams.get('limit') || '2000');
  const page = await loadLeadsPage(limit, after);

  return NextResponse.json({
    ok: true,
    leads: page.leads.map((l) => compactLead(sanitizeLeadForUser(l, me, meta.settings))),
    nextCursor: page.nextCursor,
  });
}
