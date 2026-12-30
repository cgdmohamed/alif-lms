import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import { HttpError } from '../../utils/http-error.js';

let transporter: Transporter | null = null;

/**
 * Test mode records emails instead of sending them, keeping the flows
 * assertable in CI without exposing raw tokens in API responses.
 */
const sentForTests: Array<{ to: string; subject: string; url?: string }> = [];

/** Never log raw SMTP errors: server replies can echo addresses or credentials. */
function deliveryFailure(kind: string, error: unknown): HttpError {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'UNKNOWN'
    : 'UNKNOWN';
  logger.warn({ kind, code }, 'Transactional email delivery failed');
  return new HttpError(503, 'EMAIL_DELIVERY_FAILED', 'تعذّر إرسال البريد الإلكتروني. حاول مجددًا لاحقًا.');
}

/** For endpoints that promise delivery, fail rather than claiming an email was sent. */
export async function sendConfirmedEmail(kind: string, sendEmail: () => Promise<void>): Promise<void> {
  if (env.NODE_ENV !== 'test' && !env.SMTP_HOST) {
    logger.warn({ kind, code: 'SMTP_NOT_CONFIGURED' }, 'Transactional email delivery failed');
    throw new HttpError(503, 'EMAIL_DELIVERY_FAILED', 'خدمة البريد الإلكتروني غير مهيأة. تواصل مع الدعم.');
  }
  try {
    await sendEmail();
  } catch (error) {
    throw deliveryFailure(kind, error);
  }
}

export function isEmailConfigured(): boolean {
  return env.NODE_ENV === 'test' || Boolean(env.SMTP_HOST);
}

/** Best-effort initial sends must still leave a safe diagnostic in API logs. */
export function sendBackgroundEmail(kind: string, sendEmail: () => Promise<void>): void {
  void sendConfirmedEmail(kind, sendEmail).catch(() => undefined);
}

function baseUrl(): string {
  const configured = env.STOREFRONT_URL?.trim();
  const base = configured ? configured : 'http://localhost:5173';
  return base.replace(/\/+$/, '');
}

function getTransporter(): Transporter | null {
  if (!env.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
  }
  return transporter;
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;max-width:560px;margin:40px auto;padding:0 16px;color:#1e1b4b">
<h2 style="color:#312e81">${title}</h2>
${bodyHtml}
<p style="color:#6b7280;font-size:13px">منصة ألف — لا تشارك هذا البريد مع أي شخص.</p>
</body></html>`;
}

function buttonHtml(url: string, label: string): string {
  return `<p style="text-align:center;margin:28px 0"><a href="${url}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:600">${label}</a></p>`;
}

async function send(
  to: string,
  subject: string,
  html: string,
  url?: string,
  attachment?: { filename: string; content: Buffer },
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    sentForTests.push({ to, subject, url });
    return;
  }
  const transport = getTransporter();
  if (!transport) throw new Error('SMTP_NOT_CONFIGURED');
  await transport.sendMail({
    from: env.SMTP_FROM,
    to,
    subject,
    html,
    ...(attachment ? { attachments: [attachment] } : {}),
  });
}

export async function sendVerificationEmail(to: string, name: string, token: string): Promise<void> {
  const url = `${baseUrl()}/individuals/verify-email?token=${token}`;
  await send(
    to,
    'تأكيد بريدك الإلكتروني — منصة ألف',
    layout(
      'تأكيد البريد الإلكتروني',
      `<p>مرحباً ${name}،</p><p>شكراً لإنشاء حسابك في «ألف للأفراد». اضغط الزر أدناه لتأكيد بريدك الإلكتروني؛ التأكيد مطلوب قبل الشراء وتسجيل الدخول من التطبيق.</p>${buttonHtml(url, 'تأكيد البريد الآن')}`,
    ),
    url,
  );
}

export async function sendPasswordResetEmail(to: string, name: string, token: string): Promise<void> {
  const url = `${baseUrl()}/individuals/reset-password?token=${token}`;
  await send(
    to,
    'إعادة تعيين كلمة المرور — منصة ألف',
    layout(
      'إعادة تعيين كلمة المرور',
      `<p>مرحباً ${name}،</p><p>طلبت إعادة تعيين كلمة مرور حسابك. الرابط صالح لمدة ساعة واحدة ولمرة واحدة فقط؛ إن لم تطلب ذلك فتجاهل هذا البريد.</p>${buttonHtml(url, 'تعيين كلمة مرور جديدة')}`,
    ),
    url,
  );
}

export async function sendStaffPasswordResetEmail(to: string, name: string, token: string): Promise<void> {
  const url = `${baseUrl()}/admin/reset-password?token=${token}`;
  await send(
    to,
    'إعادة تعيين كلمة المرور — منصة ألف',
    layout(
      'إعادة تعيين كلمة المرور',
      `<p>مرحباً ${name}،</p><p>وصلنا طلب لإعادة تعيين كلمة مرور حسابك المدرسي. الرابط صالح لمدة ساعة ولاستخدام واحد. إذا لم تطلب ذلك فتجاهل هذه الرسالة.</p>${buttonHtml(url, 'تعيين كلمة مرور جديدة')}`,
    ),
    url,
  );
}

export async function sendOrderPaidEmail(
  to: string,
  name: string,
  order: {
    orderNumber: string;
    invoiceNumber: string;
    courseTitle: string;
    totalLabel: string;
  },
  invoicePdf?: Buffer,
): Promise<void> {
  await send(
    to,
    `تم تأكيد دفع طلبك ${order.orderNumber} — منصة ألف`,
    layout(
      'تم تأكيد الدفع نقداً',
      `<p>مرحباً ${name}،</p><p>تم تأكيد استلام الدفع للطلب <b>${order.orderNumber}</b> (الفاتورة <b>${order.invoiceNumber}</b>) لدورة «${order.courseTitle}» بإجمالي <b>${order.totalLabel}</b>. ملفات التعلّم المرتبطة بالطلب صارت فعّالة الآن، ويمكن للطالبين الدخول من التطبيق بحسابك واختيار ملفهم.</p><p>تجد الفاتورة الضريبية مرفقة بهذا البريد، ويمكن تنزيلها لاحقاً من صفحة «طلباتي».</p>`,
    ),
    undefined,
    invoicePdf ? { filename: `invoice-${order.invoiceNumber}.pdf`, content: invoicePdf } : undefined,
  );
}

export async function sendActivationEmail(to: string, name: string, token: string): Promise<void> {
  const url = `${baseUrl()}/individuals/activate?token=${token}`;
  await send(
    to,
    'فعّل حسابك في منصة ألف — منصة ألف',
    layout(
      'فعّل حسابك',
      `<p>مرحباً ${name}،</p><p>أنشأ فريق منصة ألف حساباً لك في «ألف للأفراد». اضغط الزر أدناه لاختيار كلمة المرور وتفعيل حسابك؛ الرابط صالح لمدة 48 ساعة ولمرة واحدة فقط.</p>${buttonHtml(url, 'اختر كلمة المرور وفعّل الحساب')}`,
    ),
    url,
  );
}

export async function sendEmailChangeEmail(to: string, name: string, token: string): Promise<void> {
  const url = `${baseUrl()}/individuals/confirm-email?token=${token}`;
  await send(
    to,
    'تأكيد بريدك الجديد — منصة ألف',
    layout(
      'تأكيد البريد الجديد',
      `<p>مرحباً ${name}،</p><p>طلبت استخدام هذا البريد لحسابك في منصة ألف. الرابط صالح لمدة 24 ساعة ولمرة واحدة؛ لن يتغير شيء قبل الضغط عليه.</p>${buttonHtml(url, 'تأكيد البريد الجديد')}`,
    ),
    url,
  );
}

/** Tells the current address, so a change the owner did not make is noticed. */
export async function sendEmailChangeNotice(to: string, name: string, newEmail: string): Promise<void> {
  await send(
    to,
    'طلب تغيير بريد حسابك — منصة ألف',
    layout(
      'طلب تغيير البريد',
      `<p>مرحباً ${name}،</p><p>وصلنا طلب لتغيير بريد حسابك إلى <b dir="ltr">${newEmail}</b>. إن لم تطلب ذلك فغيّر كلمة المرور فوراً؛ تغييرها يلغي الطلب.</p>`,
    ),
  );
}

export function __getSentEmailsForTests(): ReadonlyArray<{ to: string; subject: string; url?: string }> {
  return sentForTests;
}

export function __clearSentEmailsForTests(): void {
  sentForTests.length = 0;
}
