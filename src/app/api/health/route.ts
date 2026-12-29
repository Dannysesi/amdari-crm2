import { NextResponse } from 'next/server';
import { isDispatchEnabled } from '@/lib/ai-calls/client';
import { isFirebaseConfigured } from '@/lib/firebase/admin';
import { countLeads, loadCrmMeta } from '@/lib/db/crm-store';
import { isMailgunConfigured, isWelcomeEmailEnabled } from '@/lib/mail/mailgun';

export async function GET() {
  try {
    const [meta, leadsCount] = await Promise.all([loadCrmMeta(), countLeads()]);
    return NextResponse.json({
      ok: true,
      app: 'amdari-crm',
      backend: meta.backend,
      firebaseConfigured: isFirebaseConfigured(),
      ssoConfigured: Boolean(process.env.AMDARI_COMMS_URL),
      zapierConfigured: Boolean(process.env.ZAPIER_WEBHOOK_SECRET),
      aiDispatchEnabled: isDispatchEnabled(),
      mailgunConfigured: isMailgunConfigured(),
      welcomeEmailEnabled: isWelcomeEmailEnabled(),
      counts: {
        users: meta.users.length,
        leads: leadsCount,
        webhooks: meta.webhooks.length,
        campaigns: meta.campaigns.length,
      },
    });
  } catch (err) {
    console.error('CRM health check failed:', err);
    return NextResponse.json({ ok: false, error: 'Health check failed' }, { status: 500 });
  }
}
