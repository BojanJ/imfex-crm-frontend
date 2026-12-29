import jsPDF from 'jspdf';
import type {
  CompanySettings,
  DispatchNote,
  Offer,
  Product,
  Project,
  PurchaseInvoice,
  SalesInvoice,
  ServiceTicket,
} from '@/types';
import { formatDate, resolveOfferValidUntil } from '@/lib/date-format';
import { formatAmountBare, formatCurrency } from '@/lib/formatters';
import { getServiceTypeLabel } from '@/lib/enum-labels';

export interface VectorPdfResult {
  pdf: jsPDF;
  pdfBase64: string;
}

const FONT_FAMILY = 'DejaVuSans';
const FONT_REGULAR_VFS = 'DejaVuSans.ttf';
const FONT_BOLD_VFS = 'DejaVuSans-Bold.ttf';

export interface FontBundle {
  regular: string;
  bold: string;
}

export interface LogoBundle {
  dark: string; // data:image/png;base64,... (for light/white backgrounds)
  light: string; // data:image/png;base64,... (for dark navy backgrounds)
}

const LOGO_ASPECT_HEIGHT_OVER_WIDTH = 546 / 408;

// Cached base64 font & logo payloads across calls
let cachedFontsPromise: Promise<FontBundle | null> | null = null;
let customFontLoader: (() => Promise<FontBundle | null>) | null = null;
let cachedLogosPromise: Promise<LogoBundle | null> | null = null;
let customLogoLoader: (() => Promise<LogoBundle | null>) | null = null;

/** Allows non-browser environments (e.g. Vitest tests) to supply font buffers without Node imports in client bundles. */
export function registerPdfFontLoader(loader: (() => Promise<FontBundle | null>) | null): void {
  customFontLoader = loader;
  cachedFontsPromise = null;
}

/** Allows non-browser environments (e.g. Vitest tests) to supply official logo PNGs without Node imports in client bundles. */
export function registerPdfLogoLoader(loader: (() => Promise<LogoBundle | null>) | null): void {
  customLogoLoader = loader;
  cachedLogosPromise = null;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

async function loadCyrillicFonts(): Promise<FontBundle | null> {
  if (cachedFontsPromise) return cachedFontsPromise;

  cachedFontsPromise = (async () => {
    try {
      if (customFontLoader) {
        return await customFontLoader();
      }
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const [regRes, boldRes] = await Promise.all([
          fetch('/fonts/DejaVuSans.ttf'),
          fetch('/fonts/DejaVuSans-Bold.ttf'),
        ]);
        if (!regRes.ok || !boldRes.ok) return null;
        const [regBuf, boldBuf] = await Promise.all([
          regRes.arrayBuffer(),
          boldRes.arrayBuffer(),
        ]);
        return {
          regular: arrayBufferToBase64(regBuf),
          bold: arrayBufferToBase64(boldBuf),
        };
      }
      return null;
    } catch {
      return null;
    }
  })();

  return cachedFontsPromise;
}

async function loadBrandLogos(): Promise<LogoBundle | null> {
  if (cachedLogosPromise) return cachedLogosPromise;

  cachedLogosPromise = (async () => {
    try {
      if (customLogoLoader) {
        return await customLogoLoader();
      }
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const [darkRes, lightRes] = await Promise.all([
          fetch('/images/imfex-logo-dark.png'),
          fetch('/images/imfex-logo-light.png'),
        ]);
        if (!darkRes.ok || !lightRes.ok) return null;
        const [darkBuf, lightBuf] = await Promise.all([
          darkRes.arrayBuffer(),
          lightRes.arrayBuffer(),
        ]);
        return {
          dark: `data:image/png;base64,${arrayBufferToBase64(darkBuf)}`,
          light: `data:image/png;base64,${arrayBufferToBase64(lightBuf)}`,
        };
      }
      return null;
    } catch {
      return null;
    }
  })();

  return cachedLogosPromise;
}

async function createVectorPdfDoc(): Promise<{ pdf: jsPDF; fontName: string; logos: LogoBundle | null }> {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const [fonts, logos] = await Promise.all([loadCyrillicFonts(), loadBrandLogos()]);
  if (fonts) {
    pdf.addFileToVFS(FONT_REGULAR_VFS, fonts.regular);
    pdf.addFont(FONT_REGULAR_VFS, FONT_FAMILY, 'normal');
    pdf.addFileToVFS(FONT_BOLD_VFS, fonts.bold);
    pdf.addFont(FONT_BOLD_VFS, FONT_FAMILY, 'bold');
    pdf.setFont(FONT_FAMILY, 'normal');
    return { pdf, fontName: FONT_FAMILY, logos };
  }

  pdf.setFont('helvetica', 'normal');
  return { pdf, fontName: 'helvetica', logos };
}

function finalizePdf(pdf: jsPDF, filename?: string): VectorPdfResult {
  const dataUri = pdf.output('datauristring');
  const pdfBase64 = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;

  if (filename && typeof window !== 'undefined') {
    pdf.save(filename);
  }
  return { pdf, pdfBase64 };
}

const COLORS = {
  navy: [11, 19, 41] as [number, number, number],
  slate900: [15, 23, 42] as [number, number, number],
  slate700: [51, 65, 85] as [number, number, number],
  slate500: [100, 116, 139] as [number, number, number],
  slate300: [203, 213, 225] as [number, number, number],
  slate200: [226, 232, 240] as [number, number, number],
  slate100: [241, 245, 249] as [number, number, number],
  slate50: [248, 250, 252] as [number, number, number],
  blue600: [37, 99, 235] as [number, number, number],
  blue300: [147, 197, 253] as [number, number, number],
  emerald700: [4, 120, 87] as [number, number, number],
  emerald50: [236, 253, 245] as [number, number, number],
  amber700: [180, 83, 9] as [number, number, number],
  rose600: [225, 29, 72] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  cardBg: [244, 247, 251] as [number, number, number],
  cardBorder: [219, 226, 234] as [number, number, number],
  rowAlt: [248, 250, 252] as [number, number, number],
  logoGray: [184, 188, 194] as [number, number, number],
  sigLine: [180, 190, 204] as [number, number, number],
};

/**
 * Draws the official IMFEX GROUP PNG logo (dark variant for white pages, light variant for dark navy surfaces).
 * Falls back to a clean text emblem if image loading is unavailable.
 */
function drawImfexLogoMark(
  pdf: jsPDF,
  fontName: string,
  x: number,
  y: number,
  widthMm: number = 17,
  logos: LogoBundle | null = null,
  variant: 'dark' | 'light' = 'dark'
): void {
  const imgData = logos ? (variant === 'light' ? logos.light : logos.dark) : null;
  if (imgData) {
    const h = widthMm * LOGO_ASPECT_HEIGHT_OVER_WIDTH;
    pdf.addImage(imgData, 'PNG', x, y, widthMm, h, undefined, 'FAST');
    return;
  }

  // Fallback minimal text badge when PNG assets cannot be loaded
  const fg = variant === 'light' ? COLORS.white : COLORS.navy;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(widthMm * 0.62);
  pdf.setTextColor(...fg);
  pdf.text('IMFEX', x + widthMm / 2, y + widthMm * 0.72, { align: 'center' });
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(widthMm * 0.24);
  pdf.text('GROUP', x + widthMm / 2, y + widthMm * 0.96, { align: 'center' });
}

function drawV3PreparedByRow(
  pdf: jsPDF,
  fontName: string,
  margin: number,
  contentWidth: number,
  y: number
): number {
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.navy);
  pdf.text('Изработил', margin, y);

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  const nameLabelX = margin + 22;
  pdf.text('Име и презиме', nameLabelX, y);
  pdf.setDrawColor(...COLORS.sigLine);
  pdf.setLineWidth(0.35);
  pdf.line(nameLabelX + 24, y + 0.5, margin + 108, y + 0.5);

  const posLabelX = margin + 115;
  pdf.text('Позиција', posLabelX, y);
  pdf.line(posLabelX + 16, y + 0.5, margin + contentWidth, y + 0.5);

  return y + 12;
}

function drawV3ThreeColumnSignatures(
  pdf: jsPDF,
  fontName: string,
  margin: number,
  contentWidth: number,
  y: number
): void {
  const gap = 10;
  const colW = (contentWidth - gap * 2) / 3;
  const labels = ['Примил', 'Издал', 'Овластено лице за потпис'];

  labels.forEach((label, idx) => {
    const cx = margin + idx * (colW + gap);
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.8);
    pdf.setTextColor(...COLORS.navy);
    pdf.text(label, cx, y);

    pdf.setDrawColor(...COLORS.sigLine);
    pdf.setLineWidth(0.35);
    pdf.line(cx, y + 11, cx + colW, y + 11);
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(7.2);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text('Име и презиме', cx, y + 15);

    pdf.line(cx, y + 25, cx + colW, y + 25);
    pdf.text('Потпис', cx, y + 29);
  });
}

function drawRunningHeader(
  pdf: jsPDF,
  fontName: string,
  companyName: string,
  rightLabel: string,
  margin: number,
  pageWidth: number,
  logos: LogoBundle | null = null
): number {
  if (logos?.dark) {
    drawImfexLogoMark(pdf, fontName, margin, 9.5, 8.5, logos, 'dark');
  } else {
    pdf.setFillColor(...COLORS.navy);
    pdf.roundedRect(margin, 12, 8, 8, 1.5, 1.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.white);
    pdf.text('iF', margin + 4, 17.2, { align: 'center' });
  }

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text(companyName.toUpperCase(), margin + 11.5, 17.2);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(rightLabel, pageWidth - margin, 17.2, { align: 'right' });

  pdf.setDrawColor(...COLORS.slate900);
  pdf.setLineWidth(0.5);
  pdf.line(margin, 23, pageWidth - margin, 23);

  return 30;
}

function addPageFooters(
  pdf: jsPDF,
  fontName: string,
  leftText: string,
  skipFirstPage: boolean,
  margin: number
): void {
  const totalPages = pdf.getNumberOfPages();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  for (let p = 1; p <= totalPages; p++) {
    if (skipFirstPage && p === 1) continue;
    pdf.setPage(p);
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.3);
    pdf.line(margin, pageHeight - 15, pageWidth - margin, pageHeight - 15);
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(leftText, margin, pageHeight - 10);
    pdf.text(`Страна ${p} од ${totalPages}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
  }
}

/**
 * Generates a true vector, selectable-text multi-page Offer PDF with full Cyrillic support.
 */
export async function generateOfferVectorPdf(
  offer: Offer,
  products: Product[],
  company: CompanySettings,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const maxBodyY = pageHeight - 22;

  const advancePercent = Math.min(100, Math.max(0, Number(company.defaultAdvancePercent ?? 50)));
  const balancePercent = Math.max(0, 100 - advancePercent);
  const currentYear = new Date().getFullYear();

  const customerName = offer.customer?.companyName || offer.customer?.name || 'Почитуван Клиент';
  const customerContactLine = [
    offer.customer?.city || '',
    offer.customer?.phone ? `Тел: ${offer.customer.phone}` : '',
    offer.customer?.email || '',
  ]
    .filter(Boolean)
    .join('  |  ');

  const dateCreated = formatDate(offer.createdAt, formatDate(new Date()));
  const validUntil = resolveOfferValidUntil(offer);

  const firstItem = offer.items?.[0];
  const firstProduct = products.find((p) => p.id === firstItem?.productId);
  const firstModel = firstProduct?.models.find((m) => m.id === firstItem?.productModelId);

  // =========================================================================
  // PAGE 1: EXECUTIVE COVER PAGE
  // =========================================================================
  pdf.setFillColor(...COLORS.navy);
  pdf.rect(0, 0, pageWidth, pageHeight, 'F');

  // Subtle decorative accent band
  pdf.setFillColor(20, 34, 70);
  pdf.roundedRect(margin, 24, contentWidth, 42, 4, 4, 'F');

  // Brand emblem (official white/light logo on dark navy cover)
  if (logos?.light) {
    drawImfexLogoMark(pdf, fontName, pageWidth / 2 - 11.5, 29, 23, logos, 'light');
  } else {
    pdf.setFillColor(37, 99, 235);
    pdf.roundedRect(pageWidth / 2 - 8, 30, 16, 12, 2.5, 2.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(...COLORS.white);
    pdf.text('iF', pageWidth / 2, 38, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(20);
    pdf.setTextColor(...COLORS.white);
    pdf.text('IMFEX GROUP', pageWidth / 2, 52, { align: 'center' });
  }

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.blue300);
  pdf.text('SOLUTIONS BUILT TO LAST.', pageWidth / 2, logos?.light ? 63.5 : 59, { align: 'center' });

  // Main Cover Title
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(22);
  pdf.setTextColor(...COLORS.white);
  pdf.text('ТЕХНИЧКА И КОМЕРЦИЈАЛНА', pageWidth / 2, 102, { align: 'center' });
  pdf.text('ПОНУДА', pageWidth / 2, 113, { align: 'center' });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text('Професионално решение за вашиот објект', pageWidth / 2, 123, { align: 'center' });

  // 3 Metadata Cards
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const metaCards = [
    { label: 'БРОЈ НА ПОНУДА', value: offer.offerNumber },
    { label: 'ДАТУМ', value: dateCreated },
    { label: 'ВАЖИ ДО', value: validUntil },
  ];
  metaCards.forEach((card, idx) => {
    const x = margin + idx * (cardW + cardGap);
    pdf.setFillColor(24, 38, 72);
    pdf.setDrawColor(56, 78, 128);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(x, 138, cardW, 22, 3, 3, 'FD');

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.slate300);
    pdf.text(card.label, x + cardW / 2, 145.5, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(...COLORS.white);
    pdf.text(card.value, x + cardW / 2, 154, { align: 'center' });
  });

  // Highlight Product Card
  pdf.setFillColor(18, 30, 58);
  pdf.setDrawColor(45, 65, 110);
  pdf.roundedRect(margin, 174, contentWidth, 38, 4, 4, 'FD');

  pdf.setFillColor(...COLORS.blue600);
  const badgeText = (firstProduct?.name || 'ПРЕМИУМ СИСТЕМИ').toUpperCase().slice(0, 42);
  const badgeWidth = Math.min(contentWidth - 16, Math.max(44, badgeText.length * 2.2 + 10));
  pdf.roundedRect(margin + 8, 182, badgeWidth, 7, 1.5, 1.5, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.white);
  pdf.text(badgeText, margin + 12, 186.8);

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(
    'Алуминиумски и челични сегментни врати, прозорци, индустриски системи и автоматика.',
    margin + 8,
    198,
    { maxWidth: contentWidth - 16 }
  );
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.white);
  pdf.text(
    `Вкупно конфигурирани ставки: ${offer.items?.length || 0}   •   Вкупен износ: ${formatCurrency(offer.totalAmount)}`,
    margin + 8,
    206
  );

  // Customer & Issuer White Card
  pdf.setFillColor(...COLORS.white);
  pdf.roundedRect(margin, 236, contentWidth, 40, 4, 4, 'F');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.blue600);
  pdf.text('ПОДГОТВЕНО ЗА', margin + 8, 245);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text(customerName, margin + 8, 253, { maxWidth: contentWidth * 0.56 });

  if (customerContactLine) {
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(customerContactLine, margin + 8, 261, { maxWidth: contentWidth * 0.56 });
  }

  // Divider
  pdf.setDrawColor(...COLORS.slate200);
  pdf.setLineWidth(0.3);
  pdf.line(margin + contentWidth * 0.62, 242, margin + contentWidth * 0.62, 270);

  const rightColX = pageWidth - margin - 8;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('ПОДГОТВЕНО ОД', rightColX, 245, { align: 'right' });

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text(company.companyName, rightColX, 253, { align: 'right', maxWidth: contentWidth * 0.34 });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(company.phone || '', rightColX, 262, { align: 'right' });
  pdf.text(company.email || '', rightColX, 267, { align: 'right' });

  // =========================================================================
  // PAGE 2+: TECHNICAL SPECIFICATIONS
  // =========================================================================
  pdf.addPage();
  let y = drawRunningHeader(pdf, fontName, company.companyName, `ПОНУДА ${offer.offerNumber}`, margin, pageWidth, logos);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxBodyY) {
      pdf.addPage();
      y = drawRunningHeader(pdf, fontName, company.companyName, `ПОНУДА ${offer.offerNumber}`, margin, pageWidth, logos);
    }
  };

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('ТЕХНИЧКА СПЕЦИФИКАЦИЈА', margin, y);
  y += 5;
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('Конфигурација и параметри на понуденото решение', margin, y);
  y += 8;

  // 2x2 Summary Grid
  const halfW = (contentWidth - 4) / 2;
  const summaryBoxes = [
    { label: 'ВКУПНО СТАВКИ', value: `${offer.items?.length || 0} Конфигурирани ставки` },
    { label: 'ГЛАВЕН ПРОИЗВОД', value: firstProduct?.name || 'IMFEX Системи' },
    { label: 'МОДЕЛ', value: firstModel?.name || 'Премиум Конфигурација' },
    {
      label: 'ДИМЕНЗИИ НА ГЛАВНА СТАВКА',
      value: firstItem?.widthMm && firstItem?.heightMm ? `${firstItem.widthMm} x ${firstItem.heightMm} mm` : 'По барање',
    },
  ];

  for (let i = 0; i < summaryBoxes.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = margin + col * (halfW + 4);
    const by = y + row * 18;
    pdf.setFillColor(...COLORS.slate50);
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(bx, by, halfW, 15, 2, 2, 'FD');

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(summaryBoxes[i].label, bx + 4, by + 5.5);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(summaryBoxes[i].value, bx + 4, by + 11.5, { maxWidth: halfW - 8 });
  }
  y += 42;

  // Detailed Specs Per Item
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('ДЕТАЛНА ТЕХНИЧКА СПЕЦИФИКАЦИЈА ПО СТАВКИ', margin, y);
  y += 5;

  for (let idx = 0; idx < (offer.items || []).length; idx++) {
    const item = offer.items[idx];
    const product = products.find((p) => p.id === item.productId);
    const model = product?.models.find((m) => m.id === item.productModelId);
    const specs =
      item.specifications && item.specifications.length > 0
        ? item.specifications
        : ((item as any).offerItemSpecifications || []);
    const activeSpecs = specs.filter((s: any) => s.specificationOptionId || s.customValue);

    const itemTitle =
      item.customTitle || (product ? `${product.name}${model ? ` - ${model.name}` : ''}` : 'Понудена ставка');

    ensureSpace(24);

    // Item Header Bar
    pdf.setFillColor(...COLORS.slate100);
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(margin, y, contentWidth, 13, 2, 2, 'FD');

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(...COLORS.blue600);
    pdf.text(`СТАВКА #${idx + 1}`, margin + 4, y + 4.8);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(itemTitle, margin + 4, y + 10.2, { maxWidth: contentWidth - 46 });

    if (item.widthMm && item.heightMm) {
      const dimLabel = `${item.widthMm} x ${item.heightMm} mm`;
      pdf.setFillColor(...COLORS.navy);
      pdf.roundedRect(pageWidth - margin - 38, y + 3, 34, 7, 1.5, 1.5, 'F');
      pdf.setFont(fontName, 'bold');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...COLORS.white);
      pdf.text(dimLabel, pageWidth - margin - 21, y + 7.6, { align: 'center' });
    }
    y += 15;

    if (item.serviceTypes && item.serviceTypes.length > 0) {
      const servicesLine = item.serviceTypes.map((st) => getServiceTypeLabel(st, 'mk')).join('  •  ');
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...COLORS.blue600);
      pdf.text(`Услуги: ${servicesLine}`, margin + 2, y + 2);
      y += 5;
    }

    if (activeSpecs.length > 0) {
      for (let sIdx = 0; sIdx < activeSpecs.length; sIdx++) {
        const s: any = activeSpecs[sIdx];
        const keyObj = product?.specificationKeys.find((k) => k.id === s.specificationKeyId);
        const optObj = keyObj?.options.find((o) => o.id === s.specificationOptionId);
        const keyLabel = keyObj?.name || s.customKeyName || 'Спецификација';
        const valLabel =
          optObj?.label && s.customValue && s.customValue !== optObj.label
            ? `${optObj.label} (${s.customValue})`
            : optObj?.label || s.customValue || 'Избрано';

        const valLines = pdf.splitTextToSize(String(valLabel), contentWidth * 0.5 - 6);
        const rowH = Math.max(7, valLines.length * 4 + 3);
        ensureSpace(rowH + 2);

        if (sIdx % 2 === 0) {
          pdf.setFillColor(...COLORS.slate50);
          pdf.rect(margin, y, contentWidth, rowH, 'F');
        }
        pdf.setDrawColor(...COLORS.slate200);
        pdf.setLineWidth(0.2);
        pdf.rect(margin, y, contentWidth, rowH, 'S');

        pdf.setFont(fontName, 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(...COLORS.slate700);
        pdf.text(keyLabel, margin + 3, y + 4.8, { maxWidth: contentWidth * 0.46 });

        pdf.setFont(fontName, 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(...COLORS.slate900);
        pdf.text(valLines, margin + contentWidth * 0.5, y + 4.8);

        y += rowH;
      }
    } else {
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...COLORS.slate500);
      pdf.text('Стандардна спецификација согласно спецификациите на производителот.', margin + 2, y + 3);
      y += 6;
    }

    y += 5;
  }

  // =========================================================================
  // COMMERCIAL OVERVIEW & FINANCIALS
  // =========================================================================
  pdf.addPage();
  y = drawRunningHeader(pdf, fontName, company.companyName, `ПОНУДА ${offer.offerNumber}`, margin, pageWidth, logos);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('КОМЕРЦИЈАЛЕН ПРЕГЛЕД', margin, y);
  y += 5;
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('Финални ставки и финансиска пресметка на понудата', margin, y);
  y += 8;

  // Table Header
  const drawOfferTableHeader = () => {
    pdf.setFillColor(...COLORS.navy);
    pdf.rect(margin, y, contentWidth, 8.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.white);
    pdf.text('#', margin + 4, y + 5.6, { align: 'center' });
    pdf.text('ОПИС И СПЕЦИФИКАЦИЈА', margin + 10, y + 5.6);
    pdf.text('КОЛ.', margin + contentWidth - 54, y + 5.6, { align: 'center' });
    pdf.text('ЦЕНА (МКД)', margin + contentWidth - 28, y + 5.6, { align: 'right' });
    pdf.text('ВКУПНО (МКД)', margin + contentWidth - 3, y + 5.6, { align: 'right' });
    y += 8.5;
  };

  drawOfferTableHeader();

  for (let idx = 0; idx < (offer.items || []).length; idx++) {
    const item = offer.items[idx];
    const product = products.find((p) => p.id === item.productId);
    const model = product?.models.find((m) => m.id === item.productModelId);
    const specs =
      item.specifications && item.specifications.length > 0
        ? item.specifications
        : ((item as any).offerItemSpecifications || []);

    const title = item.customTitle || (product ? `${product.name}${model ? ` - ${model.name}` : ''}` : 'Ставка');
    const detailParts: string[] = [];
    if (item.widthMm && item.heightMm) detailParts.push(`Димензии: ${item.widthMm} x ${item.heightMm} mm`);
    const specSummary = specs
      .map((s: any) => {
        const keyObj = product?.specificationKeys.find((k) => k.id === s.specificationKeyId);
        const optObj = keyObj?.options.find((o) => o.id === s.specificationOptionId);
        return `${keyObj?.name || s.customKeyName || 'Спец.'}: ${optObj?.label || s.customValue || 'Избрано'}`;
      })
      .join(' | ');
    if (specSummary) detailParts.push(specSummary);
    if (item.serviceTypes?.length) {
      detailParts.push(item.serviceTypes.map((st) => getServiceTypeLabel(st, 'mk')).join(', '));
    }

    const descColW = contentWidth - 76;
    const titleLines = pdf.splitTextToSize(title, descColW);
    const detailLines = detailParts.length ? pdf.splitTextToSize(detailParts.join(' • '), descColW) : [];
    const rowH = Math.max(10, titleLines.length * 4 + detailLines.length * 3.4 + 4.5);

    if (y + rowH > maxBodyY) {
      pdf.addPage();
      y = drawRunningHeader(pdf, fontName, company.companyName, `ПОНУДА ${offer.offerNumber}`, margin, pageWidth, logos);
      drawOfferTableHeader();
    }

    if (idx % 2 === 1) {
      pdf.setFillColor(...COLORS.slate50);
      pdf.rect(margin, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.2);
    pdf.rect(margin, y, contentWidth, rowH, 'S');

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(String(idx + 1), margin + 4, y + 5.2, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(titleLines, margin + 10, y + 5.2);

    if (detailLines.length > 0) {
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(...COLORS.slate500);
      pdf.text(detailLines, margin + 10, y + 5.2 + titleLines.length * 4);
    }

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(String(item.quantity), margin + contentWidth - 54, y + 5.2, { align: 'center' });

    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(formatAmountBare(item.unitPrice), margin + contentWidth - 28, y + 5.2, { align: 'right' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(formatAmountBare(item.totalPrice), margin + contentWidth - 3, y + 5.2, { align: 'right' });

    y += rowH;
  }

  y += 6;
  ensureSpace(48);

  // Totals Breakdown (right-aligned)
  const totalsW = 78;
  const totalsX = pageWidth - margin - totalsW;
  const totalRows: { label: string; value: string; color?: [number, number, number] }[] = [
    { label: 'Меѓузбир:', value: formatCurrency(offer.subtotal) },
  ];
  if (Number(offer.discountAmount || 0) > 0) {
    totalRows.push({
      label: `Попуст (${Number(offer.discountRate || 0)}%):`,
      value: `-${formatCurrency(offer.discountAmount)}`,
      color: COLORS.rose600,
    });
  }
  totalRows.push({ label: `ДДВ (${offer.taxRate ?? 18}%):`, value: formatCurrency(offer.taxAmount) });

  totalRows.forEach((tr) => {
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...(tr.color || COLORS.slate700));
    pdf.text(tr.label, totalsX, y);
    pdf.text(tr.value, pageWidth - margin, y, { align: 'right' });
    y += 5.5;
  });

  y += 2;
  // Grand Total Navy Banner
  pdf.setFillColor(...COLORS.navy);
  pdf.roundedRect(margin, y, contentWidth, 16, 3, 3, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...COLORS.white);
  pdf.text('ВКУПНО:', margin + 7, y + 10.2);
  pdf.setFontSize(16);
  pdf.text(formatCurrency(offer.totalAmount), pageWidth - margin - 7, y + 10.6, { align: 'right' });
  y += 24;

  // Payment & Delivery Terms (3 Cards)
  ensureSpace(34);
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('ПЛАЌАЊЕ И РОКОВИ', margin, y);
  y += 4;

  const termCards = [
    { label: 'НАЧИН НА ПЛАЌАЊЕ', title: `${advancePercent}% аванс`, sub: `${balancePercent}% пред испорака` },
    { label: 'РОК НА ИСПОРАКА', title: '4-6 недели', sub: 'по прием на аванс' },
    { label: 'ГАРАНЦИЈА', title: '24 месеци', sub: 'според условите' },
  ];
  termCards.forEach((tc, idx) => {
    const x = margin + idx * (cardW + cardGap);
    pdf.setFillColor(...COLORS.slate50);
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(x, y, cardW, 20, 2, 2, 'FD');

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(tc.label, x + 4, y + 5.5);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(tc.title, x + 4, y + 12);

    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(tc.sub, x + 4, y + 16.8);
  });
  y += 28;

  // =========================================================================
  // TERMS, NEXT STEPS, SIGN-OFF & COMPANY FOOTER
  // =========================================================================
  ensureSpace(95);
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('УСЛОВИ И СЛЕДНИ ЧЕКОРИ', margin, y);
  y += 5;

  const steps = [
    ['1', 'Прифаќање на понуда', 'Понудата се смета за прифатена по писмена потврда и уплата на договорениот аванс.'],
    ['2', 'Техничка проверка', 'Пред производство се потврдуваат мерките, условите за монтажа и финалната конфигурација.'],
    ['3', 'Испорака и монтажа', 'Терминот се координира со клиентот по пристигнување на опремата и контрола на квалитетот.'],
    ['4', 'Гаранција и сервис', 'Гаранцијата важи согласно гарантните услови и правилното користење на производот.'],
  ];

  steps.forEach(([num, title, desc], sIdx) => {
    ensureSpace(14);
    if (sIdx % 2 === 0) {
      pdf.setFillColor(...COLORS.slate50);
      pdf.rect(margin, y, contentWidth, 12, 'F');
    }
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.2);
    pdf.rect(margin, y, contentWidth, 12, 'S');

    pdf.setFillColor(...COLORS.navy);
    pdf.roundedRect(margin + 3, y + 2.5, 7, 7, 1.5, 1.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.white);
    pdf.text(num, margin + 6.5, y + 7.2, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(title, margin + 13, y + 5.2);

    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(desc, margin + 13, y + 9.8, { maxWidth: contentWidth - 16 });
    y += 12;
  });

  y += 8;
  ensureSpace(54);

  // Customer Sign-off Box
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(margin, y, contentWidth, 24, 2.5, 2.5, 'FD');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('ПОТВРДА ОД КЛИЕНТ', margin + 5, y + 6);

  const signColW = (contentWidth - 18) / 3;
  const signCols = [
    { label: 'ИМЕ И ПРЕЗИМЕ', value: customerName },
    { label: 'ДАТУМ', value: `__ . __ . ${currentYear}` },
    { label: 'ПОТПИС И ПЕЧАТ', value: '_____________________' },
  ];
  signCols.forEach((sc, idx) => {
    const sx = margin + 5 + idx * (signColW + 4);
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(sc.label, sx, y + 12.5);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text(sc.value, sx, y + 19, { maxWidth: signColW });
  });
  y += 30;

  // Company Contact Footer Banner (no fake QR code!)
  ensureSpace(26);
  pdf.setFillColor(...COLORS.navy);
  pdf.roundedRect(margin, y, contentWidth, 24, 3, 3, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(...COLORS.white);
  pdf.text(company.companyName, margin + 6, y + 7.5);

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(company.address || '', margin + 6, y + 13.2);
  pdf.text(`Тел: ${company.phone || '—'}   |   Е-пошта: ${company.email || '—'}`, margin + 6, y + 18.5);

  if (company.taxId || company.bankAccount) {
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.blue300);
    if (company.taxId) {
      pdf.text(`ЕДБ: ${company.taxId}`, pageWidth - margin - 6, y + 10, { align: 'right' });
    }
    if (company.bankAccount) {
      pdf.text(`Жиро: ${company.bankAccount}`, pageWidth - margin - 6, y + 16, { align: 'right' });
    }
  }

  addPageFooters(pdf, fontName, `${company.companyName} — Официјална комерцијална понуда`, true, margin);
  return finalizePdf(pdf, filename);
}

/**
 * Generates a true vector, selectable-text Sales Invoice (Proforma / Advance / Final / Credit Note) PDF
 * matching the IMFEX v3 templates in MKD.
 */
export async function generateSalesInvoiceVectorPdf(
  invoice: SalesInvoice,
  company: CompanySettings,
  projectNumber?: string,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const maxBodyY = pageHeight - 24;

  const isAdvance = invoice.invoiceType === 'ADVANCE';
  const isFinal = invoice.invoiceType === 'FINAL';
  const isProforma = invoice.invoiceType === 'PROFORMA';
  const isCreditNote = invoice.invoiceType === 'CREDIT_NOTE';

  const typeTitle = isProforma
    ? 'ПРО-ФАКТУРА'
    : isAdvance
    ? 'АВАНСНА ФАКТУРА'
    : isCreditNote
    ? 'КНИЖНО ОДОБРЕНИЕ'
    : 'ФАКТУРА-ИСПРАТНИЦА';

  const typeSubtitle = isProforma
    ? 'Документ за уплата по понуда (не претставува даночна фактура)'
    : isAdvance
    ? 'Даночен документ за примен аванс со пресметан ДДВ'
    : isCreditNote
    ? 'Документ за корекција на даночна фактура'
    : 'Конечна даночна фактура';

  const customerName = invoice.customer?.companyName || invoice.customer?.name || invoice.customerName || 'Клиент';
  const customerTaxId = invoice.customer?.taxId || '—';
  const customerAddress = [invoice.customer?.address, invoice.customer?.city].filter(Boolean).join(', ') || 'Скопје';
  const customerPhone = invoice.customer?.phone || '—';

  const netPayable =
    invoice.advanceDeductedAmount > 0
      ? Math.round((invoice.totalAmount / (1 + (invoice.taxRate || 18) / 100)) * 100) / 100
      : invoice.subtotal - (invoice.discountAmount || 0);
  const vatPayable =
    invoice.advanceDeductedAmount > 0
      ? Math.round((invoice.totalAmount - netPayable) * 100) / 100
      : invoice.taxAmount;

  let y = 13;

  // Brand Logo Mark (official dark logo on white background)
  drawImfexLogoMark(pdf, fontName, margin, y, 16, logos, 'dark');

  // Company Header (Left)
  const infoX = margin + 21;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(company.companyName.toUpperCase(), infoX, y + 6.5, { maxWidth: 102 });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(company.address || '', infoX, y + 11.5, { maxWidth: 102 });
  pdf.text(
    `ЕДБ: ${company.taxId || '—'}${company.bankAccount ? `  |  Жиро: ${company.bankAccount}` : ''}`,
    infoX,
    y + 15.8,
    { maxWidth: 102 }
  );
  pdf.text(`Е-пошта: ${company.email || '—'}  |  Тел: ${company.phone || '—'}`, infoX, y + 20, { maxWidth: 102 });

  // Right Document Badge & Meta
  const badgeW = isFinal ? 52 : isCreditNote ? 54 : 46;
  pdf.setFillColor(...COLORS.navy);
  pdf.roundedRect(pageWidth - margin - badgeW, y + 1, badgeW, 8.5, 2.5, 2.5, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.2);
  pdf.setTextColor(...COLORS.white);
  pdf.text(typeTitle, pageWidth - margin - badgeW / 2, y + 6.5, { align: 'center' });

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(invoice.invoiceNumber, pageWidth - margin, y + 15, { align: 'right' });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  let metaY = y + 19.8;
  pdf.text(`Датум: ${formatDate(invoice.issueDate)}`, pageWidth - margin, metaY, { align: 'right' });
  if (invoice.dueDate) {
    metaY += 4;
    pdf.text(`Рок на плаќање: ${formatDate(invoice.dueDate)}`, pageWidth - margin, metaY, { align: 'right' });
  }

  y = Math.max(y + 26, metaY + 6);

  // Soft Subtitle Banner Strip (3-column: Subtitle | #AccountingRef | Project)
  pdf.setFillColor(...COLORS.cardBg);
  pdf.roundedRect(margin, y, contentWidth, 9, 2, 2, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(typeSubtitle, margin + 4, y + 5.7);

  if (invoice.externalAccountingNumber) {
    const accLabel = invoice.externalAccountingNumber.startsWith('#')
      ? invoice.externalAccountingNumber
      : `#${invoice.externalAccountingNumber}`;
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.navy);
    pdf.text(accLabel, margin + contentWidth * 0.62, y + 5.8, { align: 'center' });
  }

  if (projectNumber) {
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.navy);
    pdf.text(`Проект: ${projectNumber}`, pageWidth - margin - 4, y + 5.7, { align: 'right' });
  }
  y += 13;

  // Recipient & Document Details Rounded Cards (dynamic height if address wraps)
  const colW = (contentWidth - 6) / 2;
  const addrLines = pdf.splitTextToSize(`Адреса: ${customerAddress}`, colW - 9);
  const leftCardNeededH = 18 + addrLines.length * 4.2 + 5;
  const rightCardNeededH = invoice.linkedAdvanceInvoiceNumber ? 31 : 27;
  const cardH = Math.max(leftCardNeededH, rightCardNeededH);

  pdf.setFillColor(...COLORS.white);
  pdf.setDrawColor(...COLORS.cardBorder);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(margin, y, colW, cardH, 2.5, 2.5, 'FD');
  pdf.roundedRect(margin + colW + 6, y, colW, cardH, 2.5, 2.5, 'FD');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.2);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('КУПУВАЧ / КЛИЕНТ', margin + 4.5, y + 6);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(customerName, margin + 4.5, y + 11.8, { maxWidth: colW - 9 });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(addrLines, margin + 4.5, y + 17);
  pdf.text(`ЕДБ: ${customerTaxId}   |   Тел: ${customerPhone}`, margin + 4.5, y + 17 + addrLines.length * 4.2 + 0.8, {
    maxWidth: colW - 9,
  });

  const rx = margin + colW + 10.5;
  const rEdge = pageWidth - margin - 4.5;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.2);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('ДЕТАЛИ ЗА ДОКУМЕНТОТ', rx, y + 6);

  const statusText =
    invoice.status === 'PAID'
      ? 'ПЛАТЕНО'
      : invoice.status === 'PARTIAL_PAID'
      ? 'ДЕЛУМНО ПЛАТЕНО'
      : invoice.status === 'CANCELLED'
      ? 'СТОРНИРАНО'
      : 'ЗА НАПЛАТА';
  const detailRows: [string, string][] = [
    ['Тип на документ:', typeTitle],
    ['Статус на наплата:', statusText],
    ['Даночна стапка (ДДВ):', `${invoice.taxRate}%`],
  ];
  if (invoice.linkedAdvanceInvoiceNumber) {
    detailRows.push(['Поврзана авансна:', invoice.linkedAdvanceInvoiceNumber]);
  }
  detailRows.forEach(([k, v], i) => {
    const ry = y + 11.8 + i * 5;
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(k, rx, ry);
    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.navy);
    pdf.text(v, rEdge, ry, { align: 'right' });
  });
  y += cardH + 6.5;

  // Items Table (v3 rounded dark navy header bar + hairline row dividers)
  const itemColHeader = isFinal ? 'ПРОИЗВОДИ' : 'ОПИС';
  const colQtyX = margin + contentWidth - 69;
  const colUnitX = margin + contentWidth - 34;
  const colTotalX = margin + contentWidth - 4;
  const drawInvTableHeader = () => {
    pdf.setFillColor(...COLORS.navy);
    pdf.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.4);
    pdf.setTextColor(...COLORS.white);
    pdf.text('#', margin + 4.5, y + 5.8, { align: 'center' });
    pdf.text(itemColHeader, margin + 10.5, y + 5.8);
    pdf.text('КОЛ.', colQtyX, y + 5.8, { align: 'center' });
    pdf.text('ЕД. ЦЕНА (МКД)', colUnitX, y + 5.8, { align: 'right' });
    pdf.text('ВКУПНО (МКД)', colTotalX, y + 5.8, { align: 'right' });
    y += 9.5;
  };
  drawInvTableHeader();

  for (let idx = 0; idx < (invoice.items || []).length; idx++) {
    const item = invoice.items[idx];
    const titleLines = pdf.splitTextToSize(item.title || 'Ставка', contentWidth - 92);
    const descLines = item.description ? pdf.splitTextToSize(item.description, contentWidth - 92) : [];
    const rowH = Math.max(9.5, titleLines.length * 4 + descLines.length * 3.4 + 4.5);

    if (y + rowH > maxBodyY) {
      pdf.addPage();
      y = drawRunningHeader(pdf, fontName, company.companyName, `${typeTitle} ${invoice.invoiceNumber}`, margin, pageWidth, logos);
      drawInvTableHeader();
    }

    if (idx % 2 === 1) {
      pdf.setFillColor(...COLORS.rowAlt);
      pdf.rect(margin, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.2);
    pdf.line(margin, y + rowH, margin + contentWidth, y + rowH);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(String(idx + 1), margin + 4.5, y + 5.4, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.6);
    pdf.setTextColor(...COLORS.navy);
    pdf.text(titleLines, margin + 10.5, y + 5.4);
    if (descLines.length > 0) {
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(7.2);
      pdf.setTextColor(...COLORS.slate500);
      pdf.text(descLines, margin + 10.5, y + 5.4 + titleLines.length * 4);
    }

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...COLORS.navy);
    pdf.text(String(item.quantity), colQtyX, y + 5.4, { align: 'center' });
    pdf.setFont(fontName, 'normal');
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(formatAmountBare(item.unitPrice), colUnitX, y + 5.4, { align: 'right' });
    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.navy);
    pdf.text(formatAmountBare(item.totalPrice), colTotalX, y + 5.4, { align: 'right' });

    y += rowH;
  }

  y += 6.5;
  if (y + 52 > maxBodyY) {
    pdf.addPage();
    y = drawRunningHeader(pdf, fontName, company.companyName, `${typeTitle} ${invoice.invoiceNumber}`, margin, pageWidth, logos);
  }

  // Right-aligned Soft Totals Card
  const boxW = 90;
  const boxX = pageWidth - margin - boxW;
  const summaryRows: { label: string; value: string; bold?: boolean; color?: [number, number, number] }[] = [
    { label: 'Меѓузбир (Основица):', value: formatCurrency(invoice.subtotal) },
  ];
  if (Number(invoice.discountAmount || 0) > 0) {
    summaryRows.push({
      label: `Попуст (${invoice.discountRate}%):`,
      value: `-${formatCurrency(invoice.discountAmount)}`,
      color: COLORS.emerald700,
    });
  }
  summaryRows.push({ label: `Пресметан ДДВ (${invoice.taxRate}%):`, value: formatCurrency(invoice.taxAmount) });
  summaryRows.push({
    label: 'Вкупна вредност со ДДВ:',
    value: formatCurrency(invoice.grossTotalAmount || invoice.totalAmount),
    bold: true,
  });

  if (isFinal && Number(invoice.advanceDeductedAmount || 0) > 0) {
    summaryRows.push({
      label: `Минус аванс (${invoice.linkedAdvanceInvoiceNumber || 'Аванс'}):`,
      value: `-${formatCurrency(invoice.advanceDeductedAmount)}`,
      bold: true,
      color: COLORS.amber700,
    });
    summaryRows.push({ label: 'Преостаната основица:', value: formatCurrency(netPayable) });
    summaryRows.push({ label: `Преостанат ДДВ (${invoice.taxRate}%):`, value: formatCurrency(vatPayable) });
  }

  const boxH = summaryRows.length * 5.8 + 6.5;
  pdf.setFillColor(...COLORS.cardBg);
  pdf.roundedRect(boxX, y, boxW, boxH, 2.5, 2.5, 'F');

  summaryRows.forEach((sr, i) => {
    const sy = y + 6.2 + i * 5.8;
    pdf.setFont(fontName, sr.bold ? 'bold' : 'normal');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...(sr.color || (sr.bold ? COLORS.navy : COLORS.slate700)));
    pdf.text(sr.label, boxX + 5, sy);
    pdf.text(sr.value, pageWidth - margin - 5, sy, { align: 'right' });
  });
  y += boxH + 5.5;

  // Grand Payable Navy Banner (MKD everywhere)
  pdf.setFillColor(...COLORS.navy);
  pdf.roundedRect(margin, y, contentWidth, 15.5, 3, 3, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9.8);
  pdf.setTextColor(...COLORS.white);
  pdf.text(
    isFinal && invoice.advanceDeductedAmount > 0
      ? 'ОСТАТОК ЗА ДОПЛАТА ПО ФАКТУРА:'
      : 'ВКУПНО ЗА ПЛАЌАЊЕ:',
    margin + 6.5,
    y + 9.6
  );
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(14.5);
  pdf.setTextColor(...COLORS.white);
  pdf.text(formatCurrency(invoice.totalAmount), pageWidth - margin - 6.5, y + 10.3, { align: 'right' });
  y += 21;

  // Note Card (optional)
  if (invoice.notes) {
    const noteLines = pdf.splitTextToSize(invoice.notes, contentWidth - 10);
    const noteH = noteLines.length * 4.2 + 9.5;
    pdf.setFillColor(...COLORS.cardBg);
    pdf.roundedRect(margin, y, contentWidth, noteH, 2.5, 2.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(...COLORS.navy);
    pdf.text('ЗАБЕЛЕШКА:', margin + 5, y + 5.5);
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(noteLines, margin + 5, y + 10.5);
    y += noteH + 6;
  } else {
    y += 4;
  }

  // Ensure bottom section (Изработил + Terms + 3-col signatures) fits cleanly
  if (y + 66 > maxBodyY) {
    pdf.addPage();
    y = drawRunningHeader(pdf, fontName, company.companyName, `${typeTitle} ${invoice.invoiceNumber}`, margin, pageWidth, logos);
  }

  const bottomAnchor = Math.max(y, pageHeight - 86);
  let by = drawV3PreparedByRow(pdf, fontName, margin, contentWidth, bottomAnchor);

  // Legal Terms Section (v3 exact wording)
  const dueDatePhrase = invoice.dueDate ? `Рок за плаќање е ${formatDate(invoice.dueDate)}. ` : '';
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(isAdvance ? 'УСЛОВИ ЗА ПЛАЌАЊЕ' : 'УСЛОВИ ЗА ПЛАЌАЊЕ И ПРИЕМ', margin, by);
  by += 4.8;

  const termsLine1 = `${dueDatePhrase}При задоцнување се должи законска казнена камата согласно со чл. 266 и 266-а од Законот за облигационите односи.`;
  const termsLine2 = isAdvance
    ? 'Со потписот се потврдува приемот на авансната фактура. Испораката се потврдува одделно.'
    : isFinal
    ? 'При приемот проверете ги количината и состојбата на производите. Видливите оштетувања и разликите во количината наведете ги на испратницата. Скриените недостатоци пријавете ги во законскиот рок.'
    : 'Со потписот се потврдува приемот на документот.';

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(...COLORS.slate700);
  const t1Lines = pdf.splitTextToSize(termsLine1, contentWidth);
  pdf.text(t1Lines, margin, by);
  by += t1Lines.length * 3.8 + 1;
  const t2Lines = pdf.splitTextToSize(termsLine2, contentWidth);
  pdf.text(t2Lines, margin, by);

  // 3-column signature block anchored near footer
  const sigY = Math.max(by + t2Lines.length * 3.8 + 7, pageHeight - 46);
  drawV3ThreeColumnSignatures(pdf, fontName, margin, contentWidth, sigY);

  addPageFooters(pdf, fontName, `${company.companyName} — Документ: ${invoice.invoiceNumber}`, false, margin);
  return finalizePdf(pdf, filename);
}

/**
 * Generates a true vector, selectable-text Dispatch Note (Испратница) PDF
 * matching the IMFEX v3 template visual style.
 */
export async function generateDispatchNoteVectorPdf(
  dispatch: DispatchNote,
  company: CompanySettings,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const maxBodyY = pageHeight - 24;

  const customerName = dispatch.customer?.companyName || dispatch.customer?.name || dispatch.customerName || 'Клиент';
  const deliveryAddr =
    dispatch.deliveryAddress ||
    [dispatch.customer?.address, dispatch.customer?.city].filter(Boolean).join(', ') ||
    'Скопје';

  let y = 13;

  // Brand Logo Mark (official dark logo on white background)
  drawImfexLogoMark(pdf, fontName, margin, y, 16, logos, 'dark');

  // Company Header (Left)
  const infoX = margin + 21;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(company.companyName.toUpperCase(), infoX, y + 6.5, { maxWidth: 102 });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(company.address || '', infoX, y + 11.5, { maxWidth: 102 });
  pdf.text(
    `ЕДБ: ${company.taxId || '—'}${company.bankAccount ? `  |  Жиро: ${company.bankAccount}` : ''}`,
    infoX,
    y + 15.8,
    { maxWidth: 102 }
  );
  pdf.text(`Е-пошта: ${company.email || '—'}  |  Тел: ${company.phone || '—'}`, infoX, y + 20, { maxWidth: 102 });

  // Right Document Badge & Meta
  pdf.setFillColor(...COLORS.navy);
  pdf.roundedRect(pageWidth - margin - 42, y + 1, 42, 8.5, 2.5, 2.5, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.2);
  pdf.setTextColor(...COLORS.white);
  pdf.text('ИСПРАТНИЦА', pageWidth - margin - 21, y + 6.5, { align: 'center' });

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(dispatch.dispatchNumber, pageWidth - margin, y + 15, { align: 'right' });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(`Датум на испорака: ${formatDate(dispatch.issueDate)}`, pageWidth - margin, y + 19.8, { align: 'right' });

  y += 26;

  // Soft Subtitle Banner Strip
  pdf.setFillColor(...COLORS.cardBg);
  pdf.roundedRect(margin, y, contentWidth, 9, 2, 2, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.navy);
  pdf.text('Документ за физички излез и испорака на стока', margin + 4, y + 5.7);
  if (dispatch.projectId) {
    pdf.text(`Магацински документ`, pageWidth - margin - 4, y + 5.7, { align: 'right' });
  }
  y += 13;

  // Rounded Info Cards (dynamic height if address wraps)
  const colW = (contentWidth - 6) / 2;
  const dispAddrLines = pdf.splitTextToSize(`Адреса: ${deliveryAddr}`, colW - 9);
  const dispCardH = Math.max(27, 18 + dispAddrLines.length * 4.2 + 5);

  pdf.setFillColor(...COLORS.white);
  pdf.setDrawColor(...COLORS.cardBorder);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(margin, y, colW, dispCardH, 2.5, 2.5, 'FD');
  pdf.roundedRect(margin + colW + 6, y, colW, dispCardH, 2.5, 2.5, 'FD');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.2);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('ПРИМАЧ НА СТОКАТА', margin + 4.5, y + 6);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text(customerName, margin + 4.5, y + 11.8, { maxWidth: colW - 9 });

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(dispAddrLines, margin + 4.5, y + 17);
  pdf.text(`Тел: ${dispatch.customer?.phone || '—'}`, margin + 4.5, y + 17 + dispAddrLines.length * 4.2 + 0.8, {
    maxWidth: colW - 9,
  });

  const rx = margin + colW + 10.5;
  const rEdge = pageWidth - margin - 4.5;
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.2);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('ДЕТАЛИ ЗА ДОКУМЕНТОТ', rx, y + 6);

  const whRows: [string, string][] = [
    ['Статус на испратница:', dispatch.status === 'ISSUED' ? 'ИЗДАДЕНА (Раздолжена)' : dispatch.status === 'DELIVERED' ? 'ИСПОРАЧАНА' : 'НАЦРТ'],
    ['Издал од магацин:', dispatch.issuedBy || 'Магационер IMFEX'],
    ['Примил на локација:', dispatch.receivedBy || customerName],
  ];
  whRows.forEach(([k, v], i) => {
    const ry = y + 11.8 + i * 5;
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(k, rx, ry);
    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.navy);
    pdf.text(v, rEdge, ry, { align: 'right', maxWidth: colW - 36 });
  });
  y += dispCardH + 7;

  // Items Table (v3 rounded dark navy header bar + hairline row dividers)
  const drawDispTableHeader = () => {
    pdf.setFillColor(...COLORS.navy);
    pdf.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.white);
    pdf.text('#', margin + 4.5, y + 5.8, { align: 'center' });
    pdf.text('ШИФРА', margin + 12, y + 5.8);
    pdf.text('ПРОИЗВОДИ / ОПРЕМА', margin + 38, y + 5.8);
    pdf.text('СЕРИСКИ БР.', margin + contentWidth - 48, y + 5.8);
    pdf.text('КОЛ.', margin + contentWidth - 10, y + 5.8, { align: 'center' });
    y += 9.5;
  };
  drawDispTableHeader();

  for (let idx = 0; idx < (dispatch.items || []).length; idx++) {
    const item = dispatch.items[idx];
    const titleLines = pdf.splitTextToSize(item.title || 'Производ', contentWidth - 94);
    const rowH = Math.max(9.5, titleLines.length * 4 + 4.5);

    if (y + rowH > maxBodyY) {
      pdf.addPage();
      y = drawRunningHeader(pdf, fontName, company.companyName, `ИСПРАТНИЦА ${dispatch.dispatchNumber}`, margin, pageWidth, logos);
      drawDispTableHeader();
    }

    if (idx % 2 === 1) {
      pdf.setFillColor(...COLORS.rowAlt);
      pdf.rect(margin, y, contentWidth, rowH, 'F');
    }
    pdf.setDrawColor(...COLORS.slate200);
    pdf.setLineWidth(0.2);
    pdf.line(margin, y + rowH, margin + contentWidth, y + rowH);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(String(idx + 1), margin + 4.5, y + 5.4, { align: 'center' });

    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(item.productCode || 'АРТ', margin + 12, y + 5.4, { maxWidth: 24 });

    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.navy);
    pdf.text(titleLines, margin + 38, y + 5.4);

    pdf.setFont(fontName, 'normal');
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(item.serialNumber || '—', margin + contentWidth - 48, y + 5.4, { maxWidth: 30 });

    pdf.setFont(fontName, 'bold');
    pdf.setTextColor(...COLORS.navy);
    pdf.text(`${item.quantity} парч.`, margin + contentWidth - 10, y + 5.4, { align: 'center' });

    y += rowH;
  }

  y += 8;
  if (dispatch.notes) {
    const noteLines = pdf.splitTextToSize(dispatch.notes, contentWidth - 10);
    const noteH = noteLines.length * 4.2 + 9.5;
    pdf.setFillColor(...COLORS.cardBg);
    pdf.roundedRect(margin, y, contentWidth, noteH, 2.5, 2.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(...COLORS.navy);
    pdf.text('ЗАБЕЛЕШКА:', margin + 5, y + 5.5);
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(noteLines, margin + 5, y + 10.5);
    y += noteH + 8;
  }

  // Ensure bottom section fits cleanly
  if (y + 72 > maxBodyY) {
    pdf.addPage();
    y = drawRunningHeader(pdf, fontName, company.companyName, `ИСПРАТНИЦА ${dispatch.dispatchNumber}`, margin, pageWidth, logos);
  }

  const bottomAnchor = Math.max(y, pageHeight - 90);
  let by = drawV3PreparedByRow(pdf, fontName, margin, contentWidth, bottomAnchor);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text('УСЛОВИ ЗА ПРИЕМ', margin, by);
  by += 5;

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(...COLORS.slate700);
  const dispTerms = pdf.splitTextToSize(
    'При приемот проверете ги количината и состојбата на производите. Видливите оштетувања и разликите во количината наведете ги на испратницата. Скриените недостатоци пријавете ги во законскиот рок.',
    contentWidth
  );
  pdf.text(dispTerms, margin, by);

  const sigY = Math.max(by + dispTerms.length * 4 + 10, pageHeight - 48);
  drawV3ThreeColumnSignatures(pdf, fontName, margin, contentWidth, sigY);

  addPageFooters(pdf, fontName, `${company.companyName} — Документ: ${dispatch.dispatchNumber}`, false, margin);
  return finalizePdf(pdf, filename);
}

/**
 * Generates an official printable Purchase Order (Нарачка до добавувач) vector PDF (BIZ-06).
 */
export async function generatePurchaseOrderVectorPdf(
  purchase: PurchaseInvoice,
  company: CompanySettings,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Header
  pdf.setFillColor(...COLORS.navy);
  pdf.rect(0, 0, pageWidth, 34, 'F');
  const textX = logos?.light ? margin + 17 : margin;
  if (logos?.light) {
    drawImfexLogoMark(pdf, fontName, margin, 7, 13, logos, 'light');
  }
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(...COLORS.white);
  pdf.text(company.companyName || 'IMFEX', textX, 14);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(`${company.address} | ДДВ: ${company.taxId} | ${company.phone}`, textX, 21);
  if (company.email) pdf.text(company.email, textX, 26.5);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(...COLORS.white);
  pdf.text('НАРАЧКА / PURCHASE ORDER', pageWidth - margin, 14, { align: 'right' });
  pdf.setFontSize(10);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(purchase.internalNumber, pageWidth - margin, 22, { align: 'right' });

  let y = 44;

  // Supplier & dates box
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(margin, y, contentWidth, 24, 2, 2, 'FD');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text('ДОБАВУВАЧ / SUPPLIER:', margin + 4, y + 6);
  pdf.setFontSize(10);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text(purchase.supplierName || 'Добавувач', margin + 4, y + 12.5);
  if (purchase.supplierInvoiceNumber) {
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate500);
    pdf.text(`Реф. бр.: ${purchase.supplierInvoiceNumber}`, margin + 4, y + 18.5);
  }

  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(`Датум: ${formatDate(purchase.issueDate)}`, pageWidth - margin - 4, y + 7, { align: 'right' });
  if (purchase.expectedDeliveryDate) {
    pdf.text(`Очекувана испорака (ETA): ${formatDate(purchase.expectedDeliveryDate)}`, pageWidth - margin - 4, y + 13, {
      align: 'right',
    });
  }
  if (purchase.dueDate) {
    pdf.text(`Рок на плаќање: ${formatDate(purchase.dueDate)}`, pageWidth - margin - 4, y + 19, { align: 'right' });
  }
  y += 30;

  // Table header
  pdf.setFillColor(...COLORS.navy);
  pdf.rect(margin, y, contentWidth, 8, 'F');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.white);
  pdf.text('#', margin + 3, y + 5.5);
  pdf.text('Опис / Артикл', margin + 12, y + 5.5);
  pdf.text('Тип', margin + 108, y + 5.5);
  pdf.text('Кол.', margin + 128, y + 5.5, { align: 'right' });
  pdf.text('Цена (МКД)', margin + 152, y + 5.5, { align: 'right' });
  pdf.text('Вкупно (МКД)', pageWidth - margin - 3, y + 5.5, { align: 'right' });
  y += 10;

  (purchase.items || []).forEach((it, idx) => {
    if (y > pageHeight - 45) {
      pdf.addPage();
      y = 20;
    }
    const titleLines = pdf.splitTextToSize(it.title || 'Ставка', 92);
    const rowH = Math.max(7.5, titleLines.length * 4 + 3);
    if (idx % 2 === 1) {
      pdf.setFillColor(...COLORS.slate50);
      pdf.rect(margin, y - 2, contentWidth, rowH, 'F');
    }
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text(String(idx + 1), margin + 3, y + 2.5);
    pdf.text(titleLines, margin + 12, y + 2.5);
    pdf.text(it.itemType === 'STOCK' ? 'Залиха' : 'Трошок', margin + 108, y + 2.5);
    pdf.text(String(it.quantity || 1), margin + 128, y + 2.5, { align: 'right' });
    pdf.text(formatAmountBare(it.unitCost), margin + 152, y + 2.5, { align: 'right' });
    pdf.setFont(fontName, 'bold');
    pdf.text(formatAmountBare(it.totalCost), pageWidth - margin - 3, y + 2.5, { align: 'right' });
    y += rowH;
  });

  y += 6;
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(pageWidth - margin - 78, y, 78, 24, 2, 2, 'FD');
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text('Нето (без ДДВ):', pageWidth - margin - 74, y + 6.5);
  pdf.text(formatCurrency(purchase.subtotal), pageWidth - margin - 4, y + 6.5, { align: 'right' });
  pdf.text(`ДДВ (${purchase.taxRate}%):`, pageWidth - margin - 74, y + 12.5);
  pdf.text(formatCurrency(purchase.taxAmount), pageWidth - margin - 4, y + 12.5, { align: 'right' });
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.navy);
  pdf.text('ВКУПНО:', pageWidth - margin - 74, y + 19.5);
  pdf.text(formatCurrency(purchase.totalAmount), pageWidth - margin - 4, y + 19.5, { align: 'right' });

  if (purchase.notes) {
    y += 30;
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.slate700);
    pdf.text('ЗАБЕЛЕШКА:', margin, y);
    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(8);
    pdf.text(pdf.splitTextToSize(purchase.notes, contentWidth), margin, y + 4.5);
  }

  addPageFooters(pdf, fontName, `${company.companyName} — Нарачка: ${purchase.internalNumber}`, false, margin);
  return finalizePdf(pdf, filename || `${purchase.internalNumber}.pdf`);
}

/**
 * Generates an official signed Project Handover Protocol (Примопредавателен записник) vector PDF (BIZ-12).
 */
export async function generateHandoverProtocolVectorPdf(
  project: Project,
  company: CompanySettings,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  pdf.setFillColor(...COLORS.navy);
  pdf.rect(0, 0, pageWidth, 34, 'F');
  const hpTextX = logos?.light ? margin + 17 : margin;
  if (logos?.light) {
    drawImfexLogoMark(pdf, fontName, margin, 7, 13, logos, 'light');
  }
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(...COLORS.white);
  pdf.text(company.companyName || 'IMFEX', hpTextX, 14);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(`${company.address} | ДДВ: ${company.taxId} | ${company.phone}`, hpTextX, 21);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(...COLORS.white);
  pdf.text('ПРИМОПРЕДАВАТЕЛЕН ЗАПИСНИК', pageWidth - margin, 14, { align: 'right' });
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(project.projectNumber, pageWidth - margin, 22, { align: 'right' });

  let y = 44;
  const clientName = project.customer?.companyName || project.customer?.name || project.customerName || 'Клиент';
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(margin, y, contentWidth, 30, 2, 2, 'FD');

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(`Клиент: ${clientName}`, margin + 4, y + 7);
  pdf.setFont(fontName, 'normal');
  pdf.text(`Локација на монтажа: ${project.installationAddress || project.customer?.address || '—'}`, margin + 4, y + 13.5);
  pdf.text(`Контакт на локација: ${project.installationContact || project.customer?.phone || '—'}`, margin + 4, y + 20);
  pdf.text(`Тим за монтажа: ${project.installationTeam || '—'}`, margin + 4, y + 26);

  pdf.text(`Датум на монтажа: ${formatDate(project.installationDate || new Date().toISOString())}`, pageWidth - margin - 4, y + 7, {
    align: 'right',
  });
  pdf.text(`Одговорно лице: ${project.responsibleUser?.fullName || '—'}`, pageWidth - margin - 4, y + 13.5, {
    align: 'right',
  });
  pdf.text('Гаранција: 24 месеци', pageWidth - margin - 4, y + 20, { align: 'right' });
  y += 38;

  // Scope items from linked offer
  const offerItems = project.offer?.items || [];
  if (offerItems.length > 0) {
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(...COLORS.slate900);
    pdf.text('Вградена опрема и изведени работи:', margin, y);
    y += 5;
    offerItems.forEach((it, idx) => {
      const dims = it.widthMm && it.heightMm ? ` (${it.widthMm}x${it.heightMm} mm)` : '';
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(...COLORS.slate700);
      pdf.text(`${idx + 1}. ${it.customTitle || 'Опрема'}${dims} — кол. ${it.quantity || 1}`, margin + 2, y + 4);
      y += 6;
    });
    y += 4;
  }

  // Handover minutes
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('Записник и констатации при примопредавање:', margin, y);
  y += 4;
  const minutesText =
    project.installationMinutes?.trim() ||
    'Опремата е монтирана, тестирана и предадена во целосно исправна функционална состојба без забелешки.';
  const minLines = pdf.splitTextToSize(minutesText, contentWidth - 8);
  const minH = Math.max(20, minLines.length * 4.5 + 8);
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(margin, y, contentWidth, minH, 2, 2, 'FD');
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(minLines, margin + 4, y + 6);
  y += minH + 10;

  // Embedded client digital signature if captured as PNG/JPEG data URI
  const sigBaseY = Math.max(y + 12, pageHeight - 54);
  if (project.signatureUrl && /^data:image\/(png|jpeg|jpg);base64,/i.test(project.signatureUrl)) {
    try {
      const imgType = project.signatureUrl.toLowerCase().includes('jpeg') || project.signatureUrl.toLowerCase().includes('jpg') ? 'JPEG' : 'PNG';
      pdf.addImage(project.signatureUrl, imgType, pageWidth - margin - 66, sigBaseY - 22, 60, 20);
    } catch {
      // Ignore malformed image data gracefully
    }
  }

  pdf.setDrawColor(...COLORS.slate500);
  pdf.setLineWidth(0.3);
  pdf.line(margin, sigBaseY, margin + 70, sigBaseY);
  pdf.line(pageWidth - margin - 70, sigBaseY, pageWidth - margin, sigBaseY);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text('Предал (Изведувач / Монтер)', margin + 35, sigBaseY + 5, { align: 'center' });
  pdf.text('Примил (Клиент / Потпис)', pageWidth - margin - 35, sigBaseY + 5, { align: 'center' });
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.slate500);
  pdf.text(project.installationTeam || company.companyName, margin + 35, sigBaseY + 10, { align: 'center' });
  pdf.text(clientName, pageWidth - margin - 35, sigBaseY + 10, { align: 'center' });

  addPageFooters(pdf, fontName, `${company.companyName} — Примопредавателен записник: ${project.projectNumber}`, false, margin);
  return finalizePdf(pdf, filename || `Zapisnik-${project.projectNumber}.pdf`);
}

/**
 * Generates an official Service Intervention Report (Сервисен Извештај) vector PDF (BIZ-12).
 */
export async function generateServiceReportVectorPdf(
  ticket: ServiceTicket,
  company: CompanySettings,
  filename?: string
): Promise<VectorPdfResult> {
  const { pdf, fontName, logos } = await createVectorPdfDoc();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  pdf.setFillColor(...COLORS.navy);
  pdf.rect(0, 0, pageWidth, 34, 'F');
  const srTextX = logos?.light ? margin + 17 : margin;
  if (logos?.light) {
    drawImfexLogoMark(pdf, fontName, margin, 7, 13, logos, 'light');
  }
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(...COLORS.white);
  pdf.text(company.companyName || 'IMFEX', srTextX, 14);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(`${company.address} | ${company.phone} | ${company.email}`, srTextX, 21);

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(...COLORS.white);
  pdf.text('СЕРВИСЕН ИЗВЕШТАЈ', pageWidth - margin, 14, { align: 'right' });
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.slate300);
  pdf.text(ticket.ticketNumber, pageWidth - margin, 22, { align: 'right' });

  let y = 44;
  const clientName = ticket.customer?.companyName || ticket.customer?.name || ticket.customerName || 'Клиент';
  const billingLabel =
    ticket.billingType === 'BILLABLE'
      ? 'Наплатен сервис'
      : ticket.billingType === 'CONTRACT'
      ? 'Договор за одржување'
      : 'Гарантен сервис';

  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(margin, y, contentWidth, 26, 2, 2, 'FD');
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text(`Клиент: ${clientName}`, margin + 4, y + 7);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(`Опрема: ${ticket.installedItem?.title || 'Општо одржување'}`, margin + 4, y + 13.5);
  pdf.text(`Техничар: ${ticket.assignedTechnician?.fullName || '—'}`, margin + 4, y + 20);

  pdf.text(`Датум: ${formatDate(ticket.scheduledDate || ticket.createdAt)}`, pageWidth - margin - 4, y + 7, { align: 'right' });
  pdf.text(`Тип: ${billingLabel}`, pageWidth - margin - 4, y + 13.5, { align: 'right' });
  pdf.text(`Работни часови: ${Number(ticket.laborHours || 0)} ч.`, pageWidth - margin - 4, y + 20, { align: 'right' });
  y += 33;

  // Defect & Solution
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('Пријавен дефект:', margin, y);
  y += 4;
  const defLines = pdf.splitTextToSize(ticket.defectDescription || '—', contentWidth - 4);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(defLines, margin + 2, y + 2);
  y += defLines.length * 4 + 8;

  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.slate900);
  pdf.text('Извршена интервенција и решение:', margin, y);
  y += 4;
  const solLines = pdf.splitTextToSize(ticket.solution || 'Интервенцијата е во тек / не е внесено решение.', contentWidth - 4);
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text(solLines, margin + 2, y + 2);
  y += solLines.length * 4 + 10;

  // Parts Consumed Table
  const parts = ticket.partsConsumed || [];
  const partsTotal = parts.reduce((sum, p) => sum + Number(p.unitCost || 0) * Number(p.quantity || 1), 0);
  const rate = Number(ticket.hourlyRate ?? company.defaultHourlyLaborRate ?? 1545);
  const laborTotal = Math.round(Number(ticket.laborHours || 0) * rate * 100) / 100;

  if (parts.length > 0) {
    pdf.setFillColor(...COLORS.navy);
    pdf.rect(margin, y, contentWidth, 7.5, 'F');
    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...COLORS.white);
    pdf.text('Вграден резервен дел', margin + 3, y + 5);
    pdf.text('Кол.', margin + 115, y + 5, { align: 'right' });
    pdf.text('Ед. цена', margin + 145, y + 5, { align: 'right' });
    pdf.text('Вкупно', pageWidth - margin - 3, y + 5, { align: 'right' });
    y += 9.5;
    parts.forEach((p) => {
      pdf.setFont(fontName, 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...COLORS.slate700);
      pdf.text(`${p.code ? `[${p.code}] ` : ''}${p.name}`, margin + 3, y + 2);
      pdf.text(String(p.quantity || 1), margin + 115, y + 2, { align: 'right' });
      pdf.text(formatCurrency(p.unitCost), margin + 145, y + 2, { align: 'right' });
      pdf.text(formatCurrency(Number(p.unitCost || 0) * Number(p.quantity || 1)), pageWidth - margin - 3, y + 2, {
        align: 'right',
      });
      y += 6.5;
    });
    y += 4;
  }

  // Cost summary box
  pdf.setFillColor(...COLORS.slate50);
  pdf.setDrawColor(...COLORS.slate200);
  pdf.roundedRect(pageWidth - margin - 94, y, 94, 22, 2, 2, 'FD');
  pdf.setFont(fontName, 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text('Делови:', pageWidth - margin - 90, y + 6);
  pdf.text(formatCurrency(partsTotal), pageWidth - margin - 4, y + 6, { align: 'right' });
  pdf.text(`Труд (${ticket.laborHours} ч × ${formatAmountBare(rate)}):`, pageWidth - margin - 90, y + 12);
  pdf.text(formatCurrency(laborTotal), pageWidth - margin - 4, y + 12, { align: 'right' });
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLORS.navy);
  pdf.text('ВКУПНО (без ДДВ):', pageWidth - margin - 90, y + 18.5);
  pdf.text(formatCurrency(partsTotal + laborTotal), pageWidth - margin - 4, y + 18.5, { align: 'right' });

  const sigY = Math.max(y + 36, pageHeight - 36);
  pdf.setDrawColor(...COLORS.slate500);
  pdf.setLineWidth(0.3);
  pdf.line(margin, sigY, margin + 70, sigY);
  pdf.line(pageWidth - margin - 70, sigY, pageWidth - margin, sigY);
  pdf.setFont(fontName, 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.slate700);
  pdf.text('Сервисен техничар', margin + 35, sigY + 5, { align: 'center' });
  pdf.text('Потпис на клиент', pageWidth - margin - 35, sigY + 5, { align: 'center' });

  addPageFooters(pdf, fontName, `${company.companyName} — Сервисен извештај: ${ticket.ticketNumber}`, false, margin);
  return finalizePdf(pdf, filename || `Servis-${ticket.ticketNumber}.pdf`);
}
