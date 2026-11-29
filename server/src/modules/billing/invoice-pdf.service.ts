import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from 'bidi-shaper';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { GlobalRole } from '@prisma/client';
import { withSystem } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { formatSar } from '../../utils/money.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';

const fontDir = fileURLToPath(new URL('../../../assets/fonts/', import.meta.url));
const regularFont = readFileSync(`${fontDir}NotoNaskhArabic-Regular.ttf`);
const boldFont = readFileSync(`${fontDir}NotoNaskhArabic-Bold.ttf`);

/** bidi-shaper gives PDFKit a visual-order string with Arabic presentation forms. */
const ar = (value: unknown): string => render(String(value ?? '—'));

type InvoiceRow = Awaited<ReturnType<typeof loadInvoice>>;

async function loadInvoice(id: string) {
  return withSystem((tx) =>
    tx.invoice.findUnique({
      where: { id },
      include: {
        school: true,
        installments: { orderBy: { createdAt: 'asc' } },
        offer: { include: { items: { include: { course: { select: { title: true } } } } } },
      },
    }),
  );
}

export async function buildInvoicePdf(
  id: string,
  auth: AuthContext,
  schoolId?: string,
): Promise<Buffer> {
  const invoice = await loadInvoice(id);
  if (!invoice) throw notFound('الفاتورة غير موجودة');
  const isOwner = effectiveGlobalRoles(auth).includes(GlobalRole.PLATFORM_OWNER);
  const scopedFinance =
    hasPlatformPermission(auth, 'FINANCE_MANAGE') && Boolean(schoolId) && schoolId === invoice.schoolId;
  if (!isOwner && auth.schoolId !== invoice.schoolId && !scopedFinance) {
    throw forbidden('لا توجد صلاحية على هذه الفاتورة');
  }

  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.registerFont('Noto', regularFont);
  doc.registerFont('Noto-Bold', boldFont);
  doc.font('Noto');
  const pageWidth = doc.page.width - 96;
  const right = doc.page.width - 48;
  const text = (value: unknown, x: number, y: number, options: PDFKit.Mixins.TextOptions = {}) => {
    doc.text(ar(value), x, y, { width: pageWidth, align: 'right', ...options });
  };

  // Header
  doc.rect(48, 40, pageWidth, 66).fill('#0f5132');
  doc.fillColor('#ffffff').font('Noto-Bold').fontSize(21);
  text('فاتورة اشتراك', 48, 57);
  doc.font('Noto').fontSize(10);
  text(`رقم الفاتورة: ${invoice.number}`, 48, 84);

  doc.fillColor('#212529').font('Noto-Bold').fontSize(12);
  text(invoice.school.name, 48, 126);
  doc.font('Noto').fontSize(10).fillColor('#495057');
  if (invoice.school.vatNumber) text(`الرقم الضريبي: ${invoice.school.vatNumber}`, 48, 148);
  if (invoice.school.address) text(invoice.school.address, 48, 168);
  text(`تاريخ الإصدار: ${(invoice.issuedAt ?? invoice.createdAt).toISOString().slice(0, 10)}`, 48, 188);
  if (invoice.status === 'VOID') {
    doc.fillColor('#c92a2a').font('Noto-Bold').fontSize(11);
    text(`فاتورة ملغية${invoice.voidReason ? ` — ${invoice.voidReason}` : ''}`, 48, 208);
    doc.fillColor('#212529').font('Noto').fontSize(10);
  }

  // Line items table
  let y = 228;
  doc.fillColor('#0f5132').font('Noto-Bold').fontSize(11);
  text('الدورة', 48, y, { width: pageWidth * 0.5 });
  text('المقاعد / الأشهر', right - pageWidth * 0.42, y, { width: pageWidth * 0.22, align: 'center' });
  text('المبلغ', right - pageWidth * 0.2, y, { width: pageWidth * 0.2 });
  y += 24;
  doc.moveTo(48, y).lineTo(right, y).strokeColor('#dee2e6').stroke();
  y += 10;

  doc.font('Noto').fillColor('#212529').fontSize(10);
  const items = invoice.offer?.items ?? [];
  for (const item of items) {
    const lineTotal = item.seats * item.periodMonths * item.unitPriceHalalas;
    text(item.course.title, 48, y, { width: pageWidth * 0.5 });
    text(`${item.seats} / ${item.periodMonths}`, right - pageWidth * 0.42, y, {
      width: pageWidth * 0.22,
      align: 'center',
    });
    text(formatSar(lineTotal), right - pageWidth * 0.2, y, { width: pageWidth * 0.2 });
    y += 22;
  }
  if (items.length === 0) text('لا توجد بنود تفصيلية', 48, y);
  y += 12;
  doc.moveTo(48, y).lineTo(right, y).strokeColor('#dee2e6').stroke();
  y += 18;

  // Totals
  const totalRow = (label: string, amount: number, bold = false) => {
    doc.font(bold ? 'Noto-Bold' : 'Noto').fontSize(bold ? 12 : 10);
    text(label, right - 240, y, { width: 160 });
    text(formatSar(amount), right - 80, y, { width: 80 });
    y += bold ? 26 : 20;
  };
  totalRow('المجموع الفرعي', invoice.subtotalHalalas);
  if (invoice.discountHalalas > 0) {
    totalRow(`الخصم${invoice.discountReason ? ` (${invoice.discountReason})` : ''}`, -invoice.discountHalalas);
  }
  totalRow(`ضريبة القيمة المضافة (${invoice.vatBasisPoints / 100}%)`, invoice.vatAmountHalalas);
  totalRow('الإجمالي', invoice.totalHalalas, true);
  totalRow('المدفوع', invoice.paidAmountHalalas);
  totalRow('المتبقي', invoice.totalHalalas - invoice.paidAmountHalalas, true);

  // Payment block + QR
  y += 12;
  doc.roundedRect(48, y, pageWidth, 112, 8).fill('#f8f9fa');
  doc.fillColor('#212529').font('Noto-Bold').fontSize(11);
  text('تعليمات الدفع', 64, y + 14, { width: pageWidth - 32 });
  doc.font('Noto').fontSize(10);
  text(`الحساب البنكي: ${invoice.bankAccountRef}`, 64, y + 38, { width: pageWidth - 32 });
  text(`مرجع التحويل: ${invoice.paymentReference}`, 64, y + 58, { width: pageWidth - 32 });
  doc.fontSize(9);
  text('يرجى إرفاق مرجع التحويل عند الدفع، وتفعيل التراخيص بعد اكتمال المبلغ.', 64, y + 78, {
    width: pageWidth - 230,
  });
  doc.fontSize(10);

  const qrPayload = [
    'ALIF-INVOICE',
    `number=${invoice.number}`,
    `ref=${invoice.paymentReference}`,
    `bank=${invoice.bankAccountRef}`,
    `totalHalalas=${invoice.totalHalalas}`,
  ].join('&');
  const qr = await QRCode.toBuffer(qrPayload, { type: 'png', width: 180, margin: 1 });
  doc.image(qr, 72, y + 20, { width: 84 });

  doc.fontSize(8).fillColor('#6c757d');
  text(`أنشئت بواسطة منصة ألف — ${new Date().toISOString().slice(0, 10)}`, 48, doc.page.height - 54, {
    width: pageWidth,
  });

  doc.end();
  return finished;
}

export function invoiceFilename(number: string): string {
  return `invoice-${number.replace(/[^A-Za-z0-9_-]/g, '-')}.pdf`;
}
