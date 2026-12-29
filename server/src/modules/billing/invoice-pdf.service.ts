import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { GlobalRole, InvoiceStatus } from '@prisma/client';
import { withSystem } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';

const fontDir = fileURLToPath(new URL('../../../assets/fonts/', import.meta.url));
/**
 * The platform's own brand face (the Tajarib OTFs shipped with the mobile app
 * and the admin dashboard webfont) covers Arabic, Latin, digits and all
 * invoice punctuation in one font, and its OpenType tables shape connected
 * Arabic — including the required lam-alef ligature — when given logical-order
 * base letters. PDF and admin UI now share one identity.
 */
const regularFont = readFileSync(`${fontDir}Tajarib_Typeface_Regular.otf`);
const boldFont = readFileSync(`${fontDir}Tajarib_Typeface_Bold.otf`);
const logoImage = readFileSync(
  fileURLToPath(new URL('../../../assets/images/alif-logo.png', import.meta.url)),
);

export type LogicalToken = { text: string; ltr: boolean };

const RTL_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_SCRIPT = /[A-Za-z0-9]/;
const MIRRORED_PAIRS: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{' };

/**
 * PDFKit cannot lay out an RTL paragraph by itself: fontkit reverses each
 * fragment it is handed, but fragments are emitted in logical left-to-right
 * order, so a multi-word Arabic phrase would render with its words back to
 * front (and a pre-shaped visual string gets reversed a second time). This
 * splitter arranges logical text into its visual sequence at the token level
 * — words flow right-to-left, Latin/numeric runs keep their internal order —
 * and fontkit then shapes and reverses each single token correctly.
 */
export function tokenizeLogical(value: string): LogicalToken[] {
  const parts = value.trim().split(/(\s+)/);
  const words: Array<{ text: string; ltr: boolean }> = [];
  for (let index = 0; index < parts.length; index += 2) {
    const word = parts[index];
    if (!word) continue;
    const rtl = RTL_SCRIPT.test(word);
    if (!rtl) {
      words.push({ text: word, ltr: LTR_SCRIPT.test(word) });
      continue;
    }
    // Paired punctuation mirrors in RTL runs; fontkit will reverse the token,
    // so swapping the code point here makes it land in the right position
    // with the right-facing glyph.
    const text = [...word].map((char) => MIRRORED_PAIRS[char] ?? char).join('');
    words.push({ text, ltr: false });
  }
  words.reverse();
  const tokens: LogicalToken[] = [];
  for (let index = 0; index < words.length; index += 1) {
    if (index > 0) tokens.push({ text: ' ', ltr: false });
    tokens.push(words[index]);
  }
  return tokens;
}

const AMOUNT_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Grouped digits read far better on an invoice than a bare decimal. */
export function formatInvoiceAmount(halalas: number): string {
  return `${AMOUNT_FORMATTER.format(Math.abs(halalas) / 100)} ر.س`;
}

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  DRAFT: 'مسودة',
  AWAITING_TRANSFER: 'بانتظار التحويل',
  PARTIAL: 'مدفوعة جزئياً',
  PAID: 'مدفوعة',
  VOID: 'ملغاة',
};

const STATUS_COLOR: Record<InvoiceStatus, string> = {
  DRAFT: '#6c757d',
  AWAITING_TRANSFER: '#b7791f',
  PARTIAL: '#1971c2',
  PAID: '#2b8a3e',
  VOID: '#c92a2a',
};

const APPROVAL_LABEL = {
  NONE: 'محسوبة',
  PENDING: 'بانتظار الاعتماد',
  APPROVED: 'معتمدة',
  REJECTED: 'مرفوضة',
} as const;

const BRAND = '#4338F2';
const BRAND_DEEP = '#05045E';
const TEXT = '#212529';
const MUTED = '#6c757d';
const LINE = '#dee2e6';
const ZEBRA = '#f4f4fe';

const MARGIN = 48;
const DATE = (value: Date | null | undefined): string =>
  value ? value.toISOString().slice(0, 10) : '—';

type InvoiceRow = Awaited<ReturnType<typeof loadInvoice>>;

async function loadInvoice(id: string) {
  return withSystem((tx) =>
    tx.invoice.findUnique({
      where: { id },
      include: {
        school: true,
        installments: { orderBy: { receivedAt: 'asc' } },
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
  const bottomLimit = doc.page.height - 66;

  type DrawOptions = {
    width: number;
    font?: 'Tajarib' | 'Tajarib-Bold';
    size?: number;
    color?: string;
    align?: 'right' | 'center' | 'left';
  };

  const measure = (value: string, options: Pick<DrawOptions, 'font' | 'size'>): number => {
    const font = options.font ?? 'Tajarib';
    const size = options.size ?? 10;
    return tokenizeLogical(value).reduce(
      (sum, token) => sum + doc.font(font).fontSize(size).widthOfString(token.text),
      0,
    );
  };

  /**
   * Draws logical-order text inside a box, right-aligned by default. Tokens
   * are placed in visual order; `lineBreak: false` keeps PDFKit from
   * re-wrapping a single-line token.
   */
  const draw = (value: unknown, x: number, y: number, options: DrawOptions = { width: contentWidth }) => {
    const font = options.font ?? 'Tajarib';
    const size = options.size ?? 10;
    const color = options.color ?? TEXT;
    const align = options.align ?? 'right';
    const text = String(value ?? '—');
    const tokens = tokenizeLogical(text);
    const total = measure(text, { font, size });
    let cursor =
      align === 'right'
        ? x + options.width - total
        : align === 'center'
          ? x + (options.width - total) / 2
          : x;
    if (align === 'right' && total > options.width) cursor = x;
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

  /** Logical-order wrapping: lines stay in reading order, drawn top-down. */
  const wrapLogical = (
    value: string,
    width: number,
    font: 'Tajarib' | 'Tajarib-Bold' = 'Tajarib',
    size = 10,
  ): string[] => {
    const words = String(value).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current: string[] = [];
    for (const word of words) {
      const attempt = [...current, word].join(' ');
      if (current.length > 0 && measure(attempt, { font, size }) > width) {
        lines.push(current.join(' '));
        current = [word];
      } else {
        current.push(word);
      }
    }
    if (current.length > 0) lines.push(current.join(' '));
    return lines;
  };

  let y = 0;
  /** Page-break guard: flips to a fresh page instead of drawing off the sheet. */
  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (y + needed <= bottomLimit) return;
    doc.addPage();
    y = 64;
    onNewPage?.();
  };

  // ---------------------------------------------------------------- header
  // White letterhead: logo and platform identity, no colored band.
  doc.image(logoImage, right - 56, 44, { width: 56 });
  draw('منصة ألف المستقبل', left, 50, {
    width: contentWidth - 68,
    font: 'Tajarib-Bold',
    size: 13,
  });
  draw('فاتورة اشتراك', left, 74, {
    width: contentWidth - 68,
    font: 'Tajarib-Bold',
    size: 20,
    color: BRAND_DEEP,
  });
  doc.moveTo(left, 114).lineTo(right, 114).strokeColor(LINE).lineWidth(0.75).stroke();

  // Status chip sits at the far (visual) left, level with the logo.
  const label = STATUS_LABEL[invoice.status];
  const labelWidth = measure(label, { font: 'Tajarib-Bold', size: 9 });
  const chipWidth = labelWidth + 22;
  const chipX = left + 14;
  const chipY = 60;
  doc.roundedRect(chipX, chipY, chipWidth, 22, 11).fill(STATUS_COLOR[invoice.status]);
  draw(label, chipX, chipY + 6, {
    width: chipWidth,
    size: 9,
    color: '#ffffff',
    align: 'center',
    font: 'Tajarib-Bold',
  });

  if (invoice.status === InvoiceStatus.DRAFT) {
    // A draft must be unmistakable even in a printed copy.
    doc.save();
    doc.opacity(0.08);
    doc.rotate(-45, { origin: [doc.page.width / 2, doc.page.height / 2] });
    draw('مسودة', doc.page.width / 2 - 130, doc.page.height / 2 - 60, {
      width: 260,
      font: 'Tajarib-Bold',
      size: 84,
      align: 'center',
    });
    doc.restore();
    doc.opacity(1);
  }

  // ------------------------------------------------- school + invoice meta
  y = 132;
  draw(invoice.school.name, left, y, { width: contentWidth, font: 'Tajarib-Bold', size: 13 });
  y += 22;
  if (invoice.school.vatNumber) {
    draw(`الرقم الضريبي: ${invoice.school.vatNumber}`, left, y, { width: contentWidth, size: 9, color: MUTED });
    y += 16;
  }
  for (const line of wrapLogical(invoice.school.address ?? '', contentWidth)) {
    draw(line, left, y, { width: contentWidth, size: 9, color: MUTED });
    y += 14;
  }
  if (invoice.school.contactName || invoice.school.contactPhone) {
    draw(
      `جهة الاتصال: ${[invoice.school.contactName, invoice.school.contactPhone].filter(Boolean).join(' — ')}`,
      left,
      y,
      { width: contentWidth, size: 9, color: MUTED },
    );
    y += 16;
  }

  const metaRows: Array<[string, string]> = [
    ['رقم الفاتورة', invoice.number],
    ['تاريخ الإصدار', DATE(invoice.issuedAt ?? invoice.createdAt)],
    ['تاريخ الاستحقاق', DATE(invoice.dueAt)],
    ['العملة', 'ريال سعودي (SAR)'],
  ];
  if (invoice.voidedAt) metaRows.push(['تاريخ الإلغاء', DATE(invoice.voidedAt)]);
  let metaY = 132;
  for (const [metaLabel, metaValue] of metaRows) {
    // Label on the right of the pair, value to its left: Arabic reading order.
    draw(metaLabel, left + 120, metaY, { width: 120, size: 9, color: MUTED });
    draw(metaValue, left, metaY, { width: 116, size: 9, font: 'Tajarib-Bold' });
    metaY += 16;
  }
  y = Math.max(y, metaY) + 8;

  if (invoice.status === InvoiceStatus.VOID && invoice.voidReason) {
    // The reason is free text (up to 500 chars): wrap it inside the banner.
    const bannerLines = wrapLogical(`فاتورة ملغاة — ${invoice.voidReason}`, contentWidth - 20);
    const bannerHeight = Math.max(26, bannerLines.length * 14 + 10);
    doc.roundedRect(left, y - 4, contentWidth, bannerHeight, 4).fill('#fdecea');
    let bannerY = y + 2;
    for (const line of bannerLines) {
      draw(line, left + 10, bannerY, { width: contentWidth - 20, size: 10, color: '#c92a2a' });
      bannerY += 14;
    }
    y += bannerHeight + 10;
  }

  // ------------------------------------------------------------ items table
  const columns = {
    course: { x: right - 218, width: 218 },
    seats: { x: right - 278, width: 60 },
    months: { x: right - 328, width: 50 },
    unitPrice: { x: right - 423, width: 95 },
    total: { x: left, width: right - 423 - left },
  };
  const drawItemsHeader = () => {
    doc.rect(left, y, contentWidth, 26).fill(BRAND);
    doc.fillColor('#ffffff');
    draw('الدورة', columns.course.x + 8, y + 7, {
      width: columns.course.width - 16,
      font: 'Tajarib-Bold',
      size: 10,
    });
    draw('المقاعد', columns.seats.x, y + 7, {
      width: columns.seats.width,
      font: 'Tajarib-Bold',
      size: 10,
      align: 'center',
    });
    draw('الأشهر', columns.months.x, y + 7, {
      width: columns.months.width,
      font: 'Tajarib-Bold',
      size: 10,
      align: 'center',
    });
    draw('سعر المقعد', columns.unitPrice.x, y + 7, {
      width: columns.unitPrice.width,
      font: 'Tajarib-Bold',
      size: 10,
      align: 'center',
    });
    draw('إجمالي البند', columns.total.x, y + 7, {
      width: columns.total.width,
      font: 'Tajarib-Bold',
      size: 10,
      align: 'center',
    });
    y += 26;
  };

  draw('بنود الاشتراك', left, y, { width: contentWidth, font: 'Tajarib-Bold', size: 12, color: BRAND_DEEP });
  y += 24;
  drawItemsHeader();

  const items = invoice.offer?.items ?? [];
  let rowIndex = 0;
  // Lines are listed before VAT. The ratio is 1 on invoices issued when entered prices excluded it.
  const enteredSum = items.reduce((sum, item) => sum + item.seats * item.periodMonths * item.unitPriceHalalas, 0);
  const netRatio = enteredSum ? invoice.subtotalHalalas / enteredSum : 1;
  let remaining = invoice.subtotalHalalas;
  for (const item of items) {
    // The last line absorbs rounding so the lines add up to the subtotal.
    const lineTotal = rowIndex === items.length - 1
      ? remaining
      : Math.round(item.seats * item.periodMonths * item.unitPriceHalalas * netRatio);
    remaining -= lineTotal;
    const titleLines = wrapLogical(item.course.title, columns.course.width - 16);
    const rowHeight = Math.max(26, titleLines.length * 14 + 12);
    ensureSpace(rowHeight, drawItemsHeader);
    if (rowIndex % 2 === 1) {
      doc.rect(left, y, contentWidth, rowHeight).fill(ZEBRA);
    }
    let lineY = y + 6;
    for (const line of titleLines) {
      draw(line, columns.course.x + 8, lineY, { width: columns.course.width - 16, size: 10 });
      lineY += 14;
    }
    draw(String(item.seats), columns.seats.x, y + 6, {
      width: columns.seats.width,
      size: 10,
      align: 'center',
    });
    draw(String(item.periodMonths), columns.months.x, y + 6, {
      width: columns.months.width,
      size: 10,
      align: 'center',
    });
    draw(formatInvoiceAmount(Math.round(item.unitPriceHalalas * netRatio)), columns.unitPrice.x, y + 6, {
      width: columns.unitPrice.width,
      size: 10,
      align: 'center',
    });
    draw(formatInvoiceAmount(lineTotal), columns.total.x, y + 6, {
      width: columns.total.width,
      size: 10,
      font: 'Tajarib-Bold',
      align: 'center',
    });
    doc.moveTo(left, y + rowHeight).lineTo(right, y + rowHeight).strokeColor(LINE).lineWidth(0.5).stroke();
    y += rowHeight;
    rowIndex += 1;
  }
  if (items.length === 0) {
    draw('لا توجد بنود تفصيلية', left, y + 8, { width: contentWidth, size: 10, color: MUTED });
    y += 30;
  }

  // ---------------------------------------------------------------- totals
  const totals: Array<{
    label: string;
    value: string;
    bold?: boolean;
    color?: string;
    subLines?: string[];
  }> = [
    { label: 'المجموع الفرعي', value: formatInvoiceAmount(invoice.subtotalHalalas) },
  ];
  if (invoice.discountHalalas > 0) {
    totals.push({
      label: 'الخصم',
      value: formatInvoiceAmount(invoice.discountHalalas),
      color: '#c92a2a',
      // Free text (up to 500 chars): wrap it inside the totals column so the
      // line always ends at the page's right edge instead of off the sheet.
      subLines: invoice.discountReason
        ? wrapLogical(`سبب الخصم: ${invoice.discountReason}`, 280, 'Tajarib', 8)
        : undefined,
    });
  }
  totals.push({
    label: `ضريبة القيمة المضافة (${invoice.vatBasisPoints / 100}%)`,
    value: formatInvoiceAmount(invoice.vatAmountHalalas),
  });
  totals.push({ label: 'الإجمالي', value: formatInvoiceAmount(invoice.totalHalalas), bold: true });
  totals.push({ label: 'المدفوع', value: formatInvoiceAmount(invoice.paidAmountHalalas) });
  totals.push({
    label: 'المتبقي',
    value: formatInvoiceAmount(invoice.totalHalalas - invoice.paidAmountHalalas),
    bold: true,
  });

  const totalsHeight = totals.reduce(
    (sum, row) => sum + (row.bold ? 26 : 20) + (row.subLines?.length ?? 0) * 12,
    0,
  );
  ensureSpace(totalsHeight + 20);
  y += 10;
  doc.moveTo(right - 280, y).lineTo(right, y).strokeColor(BRAND).lineWidth(1).stroke();
  y += 12;
  for (const row of totals) {
    draw(row.label, right - 180, y, {
      width: 180,
      size: row.bold ? 12 : 10,
      font: row.bold ? 'Tajarib-Bold' : 'Tajarib',
      color: row.color ?? TEXT,
    });
    draw(row.value, right - 300, y, {
      width: 120,
      size: row.bold ? 12 : 10,
      font: row.bold ? 'Tajarib-Bold' : 'Tajarib',
      color: row.color ?? TEXT,
    });
    y += row.bold ? 26 : 20;
    for (const line of row.subLines ?? []) {
      draw(line, right - 280, y, { width: 280, size: 8, color: MUTED });
      y += 12;
    }
  }

  // ------------------------------------------------------- payments record
  if (invoice.installments.length > 0) {
    const drawPaymentsHeader = () => {
      draw('التاريخ', right - 90, y, { width: 90, size: 9, font: 'Tajarib-Bold', color: MUTED });
      draw('المبلغ', right - 190, y, { width: 100, size: 9, font: 'Tajarib-Bold', color: MUTED });
      draw('المرجع', right - 300, y, { width: 110, size: 9, font: 'Tajarib-Bold', color: MUTED });
      draw('الحالة', right - 420, y, { width: 120, size: 9, font: 'Tajarib-Bold', color: MUTED });
      draw('ملاحظة', left, y, { width: right - 420 - left, size: 9, font: 'Tajarib-Bold', color: MUTED });
      y += 16;
    };
    ensureSpace(60);
    y += 10;
    draw('الدفعات المسجلة', left, y, { width: contentWidth, font: 'Tajarib-Bold', size: 12, color: BRAND_DEEP });
    y += 22;
    drawPaymentsHeader();
    for (const row of invoice.installments) {
      // Notes are free text (up to 500 chars): wrap within the note column.
      const noteLines = wrapLogical(row.note ?? '—', right - 420 - left, 'Tajarib', 9);
      const rowHeight = Math.max(22, noteLines.length * 13 + 9);
      ensureSpace(rowHeight, drawPaymentsHeader);
      draw(DATE(row.receivedAt), right - 90, y, { width: 90, size: 9 });
      draw(formatInvoiceAmount(row.amountHalalas), right - 190, y, { width: 100, size: 9 });
      draw(row.bankReference ?? '—', right - 300, y, { width: 110, size: 9 });
      draw(APPROVAL_LABEL[row.approvalStatus], right - 420, y, { width: 120, size: 9 });
      let noteY = y;
      for (const line of noteLines) {
        draw(line, left, noteY, { width: right - 420 - left, size: 9, color: MUTED });
        noteY += 13;
      }
      y += rowHeight;
    }
  }

  // ------------------------------------------------------ payment box + QR
  const boxHeight = 118;
  ensureSpace(boxHeight + 14);
  y += 12;
  doc.roundedRect(left, y, contentWidth, boxHeight, 8).fill('#f8f9fa');
  draw('تعليمات الدفع', left + 16, y + 12, { width: contentWidth - 180, font: 'Tajarib-Bold', size: 11 });
  draw(`الحساب البنكي: ${invoice.bankAccountRef}`, left + 16, y + 34, {
    width: contentWidth - 180,
    size: 10,
  });
  draw(`مرجع التحويل: ${invoice.paymentReference}`, left + 16, y + 52, {
    width: contentWidth - 180,
    size: 10,
  });
  const noteLines = wrapLogical(
    'يرجى إرفاق مرجع التحويل عند الدفع. تُفعَّل التراخيص بعد اكتمال المبلغ واعتماد الدفعات.',
    contentWidth - 180,
    'Tajarib',
    8,
  );
  let noteY = y + 72;
  for (const line of noteLines) {
    draw(line, left + 16, noteY, { width: contentWidth - 180, size: 8, color: MUTED });
    noteY += 12;
  }

  const qrPayload = [
    'ALIF-INVOICE',
    `number=${invoice.number}`,
    `ref=${invoice.paymentReference}`,
    `bank=${invoice.bankAccountRef}`,
    `totalHalalas=${invoice.totalHalalas}`,
  ].join('&');
  const qr = await QRCode.toBuffer(qrPayload, { type: 'png', width: 180, margin: 1 });
  doc.image(qr, right - 106, y + 20, { width: 86 });

  // ----------------------------------------------------- footer + numbering
  const range = doc.bufferedPageRange();
  const pageCount = range.count;
  for (let index = range.start; index < range.start + pageCount; index += 1) {
    doc.switchToPage(index);
    const footerY = doc.page.height - 40;
    draw(`صفحة ${index - range.start + 1} من ${pageCount}`, left, footerY, {
      width: 140,
      size: 8,
      color: MUTED,
      align: 'left',
    });
    draw(`منصة ألف المستقبل — ${new Date().toISOString().slice(0, 10)}`, left, footerY, {
      width: contentWidth,
      size: 8,
      color: MUTED,
    });
  }

  doc.end();
  return finished;
}

export function invoiceFilename(number: string): string {
  return `invoice-${number.replace(/[^A-Za-z0-9_-]/g, '-')}.pdf`;
}
