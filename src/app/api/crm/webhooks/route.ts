import { NextResponse } from 'next/server';
import { canAccessBi } from '@/lib/ai-calls/client';
import { getSignedInCrmSession } from '@/lib/auth/session';
import { loadCrmMeta } from '@/lib/db/crm-store';

export async function GET() {
  const session = await getSignedInCrmSession();
  if (!session) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  const meta = await loadCrmMeta();
  const me =
    meta.users.find((u) => u.active && u.id === session.userId) ||
    meta.users.find((u) => u.active && u.commsMemberId === session.commsMemberId) ||
    meta.users.find((u) => u.active && u.email.toLowerCase() === session.email.toLowerCase());

  if (!me) {
    return NextResponse.json({ ok: false, needsSignIn: true }, { status: 401 });
  }

  if (!canAccessBi(me)) {
    return NextResponse.json(
      { ok: false, error: 'Forbidden: admin or BI role required' },
      { status: 403 }
    );
  }

  return NextResponse.json({
    ok: true,
    webhooks: meta.webhooks,
  });
}
