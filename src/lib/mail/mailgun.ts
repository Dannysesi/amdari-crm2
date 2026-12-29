export const CLARITY_CALENDLY_LINKS = {
  EU: 'https://calendly.com/efemena-amdari/how-we-can-help-you-land-a-job-through-work-exp-clone',
  NA: 'https://calendly.com/efemena-amdari/get-a-job-faster-in-the-us-canada',
} as const;

export interface MailgunSendInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  fromName?: string;
}

export interface MailgunSendResult {
  ok: boolean;
  id?: string;
  skipped?: boolean;
  error?: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isMailgunConfigured(): boolean {
  return Boolean(process.env.MAILGUN_API_KEY?.trim() && process.env.MAILGUN_DOMAIN?.trim());
}

export function isWelcomeEmailEnabled(): boolean {
  if (!isMailgunConfigured()) return false;
  const flag = String(process.env.MAILGUN_WELCOME_ENABLED ?? 'true')
    .trim()
    .toLowerCase();
  return !['off', 'false', '0', 'no'].includes(flag);
}

export function clarityBookingLinkForRegion(region?: 'EU' | 'NA' | string): string {
  return region === 'NA' ? CLARITY_CALENDLY_LINKS.NA : CLARITY_CALENDLY_LINKS.EU;
}

export function buildWelcomeEmail(lead: {
  first?: string;
  region?: 'EU' | 'NA' | string;
}): { subject: string; text: string; html: string; bookingLink: string } {
  const firstName = String(lead.first || '').trim() || 'there';
  const bookingLink = clarityBookingLinkForRegion(lead.region);
  const subject =
    process.env.MAILGUN_WELCOME_SUBJECT?.trim() || 'Welcome to Amdari — Your Next Step in Tech';

  const text = [
    `Hi ${firstName},`,
    '',
    'Thank you for showing interest in Amdari!',
    '',
    'We understand that getting started in tech, transitioning into a new career, or securing that first opportunity can sometimes feel challenging.',
    '',
    'You may have taken courses, earned certifications, developed technical skills or spent time learning your chosen career path. But one question often remains:',
    '',
    'How do you gain the real-world experience employers are looking for when most opportunities require previous experience?',
    '',
    "That's exactly where Amdari comes in!",
    '',
    'At Amdari, we are passionate about helping aspiring and early-career tech professionals bridge the gap between learning and employment through practical work experience.',
    '',
    'Our Career Experience Programme is designed to help you move beyond theoretical knowledge and experience what it is actually like to work in a professional environment.',
    '',
    "Here's what you can look forward to:",
    '',
    '• Real-world project experience: Work on practical projects inspired by actual business challenges.',
    '• Industry mentorship: Receive guidance and feedback to help you grow professionally.',
    '• Professional portfolio: Build tangible project deliverables that demonstrate your skills to potential employers.',
    '• Teamwork and collaboration: Experience professional workflows, team stand-ups, documentation and communication.',
    '• Career development: Get support with CV optimisation, LinkedIn positioning, mock interviews and career coaching.',
    '• International reference: Earn a 2-year international job reference from Amdari upon meeting the programme requirements.',
    '',
    "Whether you're looking to start a career in Data Analytics with AI, Data Science & Applied AI, IT Audit, GRC, SOC Analytics, Analytical Engineering, Business Analysis, Project Management or another available career track, our goal is to help you become more confident, experienced and job-ready.",
    '',
    'What happens next?',
    'One of our career advisors will be reaching out to you shortly via phone.',
    '',
    "During the conversation, we'll learn more about your background, understand your career interests, discuss where you currently are in your journey and help you explore how Amdari's work experience programme can support your goals.",
    '',
    'We want this to be more than just another conversation. We want it to be the beginning of a meaningful step towards your career ambitions.',
    '',
    'In the Meantime book for an exclusive conversation with our career consultant:',
    '',
    bookingLink,
    '',
    "We're excited about the possibility of being part of your journey!",
    '',
    'Warm regards,',
    '',
    'The Amdari Team',
    'Career Experience & Employability',
    'https://www.amdari.io',
  ].join('\n');

  const safeName = escapeHtml(firstName);
  const safeLink = escapeHtml(bookingLink);

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#F4F7F8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#112328;line-height:1.6;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#FFFFFF;border-radius:12px;border:1px solid #E2E8EA;padding:32px 28px;">
            <tr>
              <td style="font-size:15px;">
                <p style="margin:0 0 16px;">Hi ${safeName},</p>
                <p style="margin:0 0 14px;">Thank you for showing interest in Amdari!</p>
                <p style="margin:0 0 14px;">We understand that getting started in tech, transitioning into a new career, or securing that first opportunity can sometimes feel challenging.</p>
                <p style="margin:0 0 14px;">You may have taken courses, earned certifications, developed technical skills or spent time learning your chosen career path. But one question often remains:</p>
                <p style="margin:0 0 14px;"><strong>How do you gain the real-world experience employers are looking for when most opportunities require previous experience?</strong></p>
                <p style="margin:0 0 14px;">That's exactly where Amdari comes in!</p>
                <p style="margin:0 0 14px;">At Amdari, we are passionate about helping aspiring and early-career tech professionals bridge the gap between learning and employment through practical work experience.</p>
                <p style="margin:0 0 16px;">Our Career Experience Programme is designed to help you move beyond theoretical knowledge and experience what it is actually like to work in a professional environment.</p>
                <p style="margin:0 0 10px;"><strong>Here's what you can look forward to:</strong></p>
                <ul style="margin:0 0 18px;padding-left:20px;">
                  <li style="margin:0 0 8px;"><strong>Real-world project experience:</strong> Work on practical projects inspired by actual business challenges.</li>
                  <li style="margin:0 0 8px;"><strong>Industry mentorship:</strong> Receive guidance and feedback to help you grow professionally.</li>
                  <li style="margin:0 0 8px;"><strong>Professional portfolio:</strong> Build tangible project deliverables that demonstrate your skills to potential employers.</li>
                  <li style="margin:0 0 8px;"><strong>Teamwork and collaboration:</strong> Experience professional workflows, team stand-ups, documentation and communication.</li>
                  <li style="margin:0 0 8px;"><strong>Career development:</strong> Get support with CV optimisation, LinkedIn positioning, mock interviews and career coaching.</li>
                  <li style="margin:0;"><strong>International reference:</strong> Earn a 2-year international job reference from Amdari upon meeting the programme requirements.</li>
                </ul>
                <p style="margin:0 0 18px;">Whether you're looking to start a career in Data Analytics with AI, Data Science &amp; Applied AI, IT Audit, GRC, SOC Analytics, Analytical Engineering, Business Analysis, Project Management or another available career track, our goal is to help you become more confident, experienced and job-ready.</p>
                <p style="margin:0 0 8px;"><strong>What happens next?</strong><br>One of our career advisors will be reaching out to you shortly via phone.</p>
                <p style="margin:0 0 14px;">During the conversation, we'll learn more about your background, understand your career interests, discuss where you currently are in your journey and help you explore how Amdari's work experience programme can support your goals.</p>
                <p style="margin:0 0 16px;">We want this to be more than just another conversation. We want it to be the beginning of a meaningful step towards your career ambitions.</p>
                <p style="margin:0 0 14px;">In the Meantime book for an exclusive conversation with our career consultant:</p>
                <p style="margin:0 0 14px;">
                  <a href="${safeLink}" style="display:inline-block;background:#1D6B75;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Book Your Clarity Session</a>
                </p>
                <p style="margin:0 0 18px;font-size:13px;word-break:break-all;">
                  Or copy this link: <a href="${safeLink}" style="color:#1D6B75;">${safeLink}</a>
                </p>
                <p style="margin:0 0 18px;">We're excited about the possibility of being part of your journey!</p>
                <p style="margin:0;">Warm regards,<br><br><strong>The Amdari Team</strong><br>Career Experience &amp; Employability<br><a href="https://www.amdari.io" style="color:#1D6B75;">https://www.amdari.io</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html, bookingLink };
}

export async function sendViaMailgun(
  input: MailgunSendInput,
  fetcher: typeof fetch = fetch
): Promise<MailgunSendResult> {
  const apiKey = process.env.MAILGUN_API_KEY?.trim();
  const domain = process.env.MAILGUN_DOMAIN?.trim();
  const apiBase = (process.env.MAILGUN_API_BASE || 'https://api.mailgun.net/v3').replace(/\/+$/, '');

  if (!apiKey || !domain) {
    return {
      ok: false,
      skipped: true,
      error: 'Mailgun is not configured (set MAILGUN_API_KEY and MAILGUN_DOMAIN).',
    };
  }

  const defaultFrom = process.env.MAILGUN_FROM?.trim() || `The Amdari Team <no-reply@${domain}>`;
  const from =
    input.fromName && !defaultFrom.includes('<')
      ? `${input.fromName} <${defaultFrom}>`
      : defaultFrom;

  const form = new FormData();
  form.append('from', from);
  form.append('to', input.to);
  form.append('subject', input.subject);
  form.append('html', input.html);
  form.append('text', input.text);
  const replyTo = input.replyTo || process.env.MAILGUN_REPLY_TO?.trim();
  if (replyTo) {
    form.append('h:Reply-To', replyTo);
  }

  const auth = Buffer.from(`api:${apiKey}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetcher(`${apiBase}/${encodeURIComponent(domain)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
      },
      body: form,
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      return {
        ok: false,
        error: `Mailgun ${res.status}: ${errText.slice(0, 300)}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, id: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Mailgun request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWelcomeEmailForLead(
  lead: {
    first?: string;
    email?: string;
    region?: 'EU' | 'NA' | string;
    src?: string;
    clarityD?: string | null;
    welcomeEmailSentAt?: string | null;
  },
  fetcher: typeof fetch = fetch
): Promise<MailgunSendResult & { bookingLink?: string; subject?: string }> {
  if (lead.src === 'Clarity Calendly' || lead.clarityD) {
    return { ok: false, skipped: true, error: 'Clarity Calendly booking — welcome email skipped' };
  }
  if (lead.welcomeEmailSentAt) {
    return { ok: false, skipped: true, error: 'Welcome email already sent' };
  }
  const email = String(lead.email || '').trim();
  if (!email || !email.includes('@') || email.includes('***')) {
    return { ok: false, skipped: true, error: 'No valid lead email address' };
  }
  if (!isWelcomeEmailEnabled()) {
    return { ok: false, skipped: true, error: 'Mailgun welcome email disabled or unconfigured' };
  }

  const built = buildWelcomeEmail(lead);
  const res = await sendViaMailgun(
    {
      to: email,
      subject: built.subject,
      html: built.html,
      text: built.text,
      fromName: 'The Amdari Team',
    },
    fetcher
  );
  return { ...res, bookingLink: built.bookingLink, subject: built.subject };
}
