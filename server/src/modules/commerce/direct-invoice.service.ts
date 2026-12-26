import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { env } from '../../env.js';
import { formatInvoiceAmount, tokenizeLogical } from '../billing/invoice-pdf.service.js';

const fontDir = fileURLToPath(new URL('../../../assets/fonts/', import.meta.url));
// Same brand face as the school invoices (see billing/invoice-pdf.service.ts).
const regularFont = readFileSync(`${fontDir}Tajarib_Typeface_Regular.otf`);
const boldFont = readFileSync(`${fontDir}Tajarib_Typeface_Bold.otf`);
const logoImage = readFileSync(
  fileURLToPath(new URL('../../../assets/images/alif-logo.png', import.meta.url)),
);

const BRAND = '#4338F2';
const TEXT = '#212529';
const MUTED = '#6c757d';
const LINE = '#dee2e6';
const ZEBRA = '#f4f4fe';

const MARGIN = 48;
const SELLER_NAME = 'منصة ألف المستقبل';

/**
 * ZATCA simplified-invoice QR payload: TLV with tags 1..4 (seller name, VAT
 * number, timestamp, invoice total with VAT), base64-encoded.
 */
export function buildZatcaQrPayload(input: {
  sellerName: string;
  vatNumber: string;
  timestamp: Date;
  totalHalalas: number;
}): string {
  const total = (Math.abs(input.totalHalalas) / 100).toFixed(2);
  const values = [
    Buffer.from(input.sellerName, 'utf8'),
    Buffer.from(input.vatNumber, 'utf8'),
    Buffer.from(input.timestamp.toISOString(), 'utf8'),
    Buffer.from(total, 'utf8'),
  ];
  const bytes: number[] = [];
  for (let tag = 1; tag <= values.length; tag += 1) {
    const value = values[tag - 1];
    bytes.push(tag, value.length, ...value);
  }
  return Buffer.from(bytes).toString('base64');
}

export type DirectInvoiceData = {
  orderNumber: string;
  invoiceNumber: string;
  status: string;
  paidAt: Date | null;
  customerName: string;
  customerEmail: string;
  courseTitle: string;
  quantity: number;
  unitPriceHalalas: number;
  vatBasisPoints: number;
  subtotalHalalas: number;
  vatAmountHalalas: number;
  totalHalalas: number;
  paymentMethodLabel: string;
  paymentNote: string | null;
  receiptRef: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  PENDING_PAYMENT: 'بانتظار الدفع',
  PAID: 'مدفوعة',
  CANCELLED: 'ملغاة',
  REFUNDED: 'مسترجعة',
  REVOKED: 'موقوفة',
};

const DATE = (value: Date | null | undefined): string =>
  value ? value.toISOString().slice(0, 10) : '—';

/** Builds the simplified tax invoice on demand (no file storage lifecycle). */
export async function buildDirectInvoicePdf(data: DirectInvoiceData): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.registerFont('Tajarib', regularFont);
  doc.registerFont('Tajarib-Bold', boldFont);

  const left = MARGIN;
  const right = doc.page.width - MARGIN;
  const contentWidth = right - left;

  // Measured, forward-advancing token layout (same pattern as the school
  // invoices in billing/invoice-pdf.service.ts). tokenizeLogical already
  // returns visual order, so the cursor advances forward by each token's
  // measured width; alignment only decides the starting position.
  const measure = (value: string, font: 'Tajarib' | 'Tajarib-Bold' = 'Tajarib', size = 10): number => {
    return tokenizeLogical(value).reduce(
      (sum, token) => sum + doc.font(font).fontSize(size).widthOfString(token.text),
      0,
    );
  };

  const draw = (
    value: unknown,
    x: number,
    y: number,
    options: {
      width?: number;
      font?: 'Tajarib' | 'Tajarib-Bold';
      size?: number;
      color?: string;
      align?: 'right' | 'center' | 'left';
    } = {},
  ) => {
    const font = options.font ?? 'Tajarib';
    const size = options.size ?? 10;
    const color = options.color ?? TEXT;
    const align = options.align ?? 'right';
    const width = options.width ?? contentWidth;
    const text = String(value ?? '—');
    const tokens = tokenizeLogical(text);
    const total = measure(text, font, size);
    let cursor =
      align === 'right'
        ? x + width - total
        : align === 'center'
          ? x + (width - total) / 2
          : x;
    if (align === 'right' && total > width) cursor = x;
    doc.fillColor(color);
    for (const token of tokens) {
      doc
        .font(font)
        .fontSize(size)
        .text(token.text, cursor, y, { lineBreak: false });
      cursor += doc.font(font).fontSize(size).widthOfString(token.text);
    }
    doc.font(font);
  };

  // Header: brand on the right, invoice title on the left.
  doc.image(logoImage, right - 46, MARGIN - 6, { width: 38 });
  draw(SELLER_NAME, right - 200 - 46 - 8, MARGIN - 4, { width: 200 - 46, size: 12, font: 'Tajarib-Bold', align: 'right', color: BRAND });
  draw('فاتورة ضريبية مبسطة', left, MARGIN - 4, { width: contentWidth / 2, size: 14, font: 'Tajarib-Bold', align: 'left' });
  draw(STATUS_LABEL[data.status] ?? data.status, left, MARGIN + 20, {
    width: contentWidth / 2,
    size: 10,
    align: 'left',
    color: data.status === 'PAID' ? '#2b8a3e' : '#b7791f',
  });
  doc
    .moveTo(left, MARGIN + 40)
    .lineTo(right, MARGIN + 40)
    .strokeColor(LINE)
    .stroke();

  // Invoice meta rows.
  let y = MARGIN + 52;
  const metaRow = (label: string, value: string) => {
    const labelWidth = measure(`${label}:`, 'Tajarib-Bold', 10);
    draw(`${label}:`, right - labelWidth, y, { width: labelWidth, size: 10, font: 'Tajarib-Bold', align: 'right' });
    draw(value, right - labelWidth - 10 - 160, y, { width: 160, size: 10, align: 'right', color: MUTED });
    y += 18;
  };
  metaRow('رقم الفاتورة', data.invoiceNumber);
  metaRow('رقم الطلب', data.orderNumber);
  metaRow('تاريخ الدفع', DATE(data.paidAt));
  metaRow('طريقة الدفع', data.paymentMethodLabel);

  // Customer block.
  y += 8;
  draw('بيانات المشتري', left, y, { width: contentWidth, size: 11, font: 'Tajarib-Bold', align: 'right' });
  y += 18;
  metaRow('الاسم', data.customerName);
  metaRow('البريد', data.customerEmail);

  // Line table: one row for the purchased course.
  y += 10;
  const tableTop = y;
  const columns = [
    { key: 'الدورة', width: contentWidth * 0.42 },
    { key: 'المقاعد', width: contentWidth * 0.14 },
    { key: 'سعر المقعد', width: contentWidth * 0.22 },
    { key: 'الإجمالي', width: contentWidth * 0.22 },
  ];
  let colX = right;
  doc.rect(left, tableTop, contentWidth, 24).fill(BRAND);
  for (const column of columns) {
    draw(column.key, colX - column.width + 6, tableTop + 7, { width: column.width - 12, size: 9.5, font: 'Tajarib-Bold', align: 'right', color: '#ffffff' });
    colX -= column.width;
  }
  y = tableTop + 24;
  doc.rect(left, y, contentWidth, 26).fill(ZEBRA);
  colX = right;
  const cells = [
    data.courseTitle,
    String(data.quantity),
    formatInvoiceAmount(data.unitPriceHalalas),
    formatInvoiceAmount(data.subtotalHalalas),
  ];
  columns.forEach((column, index) => {
    draw(cells[index], colX - column.width + 6, y + 8, { width: column.width - 12, size: 9.5, align: 'right' });
    colX -= column.width;
  });
  y += 26;
  doc.moveTo(left, y).lineTo(right, y).strokeColor(LINE).stroke();

  // Financial summary.
  y += 12;
  const summaryRow = (label: string, value: string, strong = false) => {
    draw(label, left, y, { width: contentWidth - 140, size: strong ? 11 : 10, font: strong ? 'Tajarib-Bold' : 'Tajarib', align: 'right' });
    draw(value, right - 140, y, { width: 140, size: strong ? 11 : 10, font: strong ? 'Tajarib-Bold' : 'Tajarib', align: 'right', color: strong ? BRAND : TEXT });
    y += 18;
  };
  summaryRow('المجموع الفرعي', formatInvoiceAmount(data.subtotalHalalas));
  summaryRow(`ضريبة القيمة المضافة (${data.vatBasisPoints / 100}%)`, formatInvoiceAmount(data.vatAmountHalalas));
  summaryRow('الإجمالي شاملاً الضريبة', formatInvoiceAmount(data.totalHalalas), true);

  if (data.paymentNote || data.receiptRef) {
    y += 6;
    if (data.receiptRef) metaRow('مرجع الاستلام', data.receiptRef);
    if (data.paymentNote) metaRow('ملاحظة الدفع', data.paymentNote);
  }

  // ZATCA QR (bottom-left). Without a VAT number the PDF still generates.
  if (env.PLATFORM_VAT_NUMBER) {
    const payload = buildZatcaQrPayload({
      sellerName: SELLER_NAME,
      vatNumber: env.PLATFORM_VAT_NUMBER,
      timestamp: data.paidAt ?? new Date(),
      totalHalalas: data.totalHalalas,
    });
    const qrImage = await QRCode.toBuffer(payload, { type: 'png', width: 132 });
    const qrY = doc.page.height - MARGIN - 132 - 18;
    doc.image(qrImage, left, qrY, { width: 132 });
    draw('رمز التحقق الضريبي', left, qrY + 134, { width: 132, size: 8, color: MUTED, align: 'center' });
  } else {
    // Missing configuration must be visible to finance, not silent.
    console.warn('PLATFORM_VAT_NUMBER غير مضبوط — تم توليد الفاتورة بدون رمز ZATCA');
  }

  draw('هذه فاتورة ضريبية مبسطة صادرة إلكترونياً من منصة ألف.', left, doc.page.height - MARGIN - 14, {
    width: contentWidth,
    size: 8.5,
    color: MUTED,
    align: 'center',
  });

  doc.end();
  return finished;
}
