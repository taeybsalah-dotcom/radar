import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { Store, StoreBranch, POSRefund, getStoreActiveModules } from '../types';
import { getActiveTenantConfig, normalizeWhatsappPhone } from '../config/tenant';
import { generateZatcaTLVQR } from './zatcaQR';
import { resolveLoyaltyUnit } from './loyaltyCopy';

export type WhatsAppPngDeliveryResult =
  | 'shared_file'
  | 'copied_and_opened_wa'
  | 'downloaded_and_opened_wa';

export function getStoreCrNumber(store: Store): string {
  return String(
    store?.cr_number || (store?.fulfillment_settings as any)?.cr_number || ''
  ).trim();
}

export function resolveReceiptBranchContact(
  record: any,
  activeBranch?: StoreBranch | null,
  branches?: StoreBranch[] | null
): { branchAddress: string; branchPhone: string } {
  const list = Array.isArray(branches) ? branches : [];
  const recBranchId = record?.branch_id ? String(record.branch_id).trim() : '';
  const recBranchName = record?.branch_name ? String(record.branch_name).trim() : '';

  const matchedBranch =
    (recBranchId ? list.find((b) => b.id === recBranchId) : undefined) ||
    (recBranchName ? list.find((b) => String(b.name || '').trim() === recBranchName) : undefined) ||
    activeBranch ||
    list.find((b) => b.is_main) ||
    list[0] ||
    null;

  const branchAddress = String(
    record?.branch_address || matchedBranch?.address || ''
  ).trim();
  const branchPhone = String(
    record?.branch_phone || matchedBranch?.phone || ''
  ).trim();

  return { branchAddress, branchPhone };
}

export function getStoreLoyaltyQrUrl(store: Store): string {
  if (store?.custom_domain) {
    return `https://${store.custom_domain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/`;
  }
  if (store?.slug) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/${store.slug}`;
  }
  return '';
}

function normalizeAsciiDigits(raw?: string | null): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

/**
 * Checks whether a phone number is empty or a walk-in dummy placeholder
 * (e.g. 0500000000, 500000000, 966500000000).
 */
export function isWalkInPlaceholderPhone(phone?: string | null): boolean {
  const digits = normalizeAsciiDigits(phone).replace(/[^0-9]/g, '');
  if (digits.length < 8) return true;
  return (
    digits === '0500000000' ||
    digits === '500000000' ||
    digits === '966500000000'
  );
}

/**
 * Formats an ISO timestamp into Western-digit Gregorian date + 12h Arabic AM/PM time.
 */
export function formatReceiptDateTime(iso?: string | null): {
  dateStr: string;
  timeStr: string;
  fullStr: string;
} {
  let d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) d = new Date();

  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}/${mm}/${dd}`;

  let timeStr = '';
  try {
    timeStr = new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    const h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    const period = h >= 12 ? 'م' : 'ص';
    const h12 = String(h % 12 || 12).padStart(2, '0');
    timeStr = `${h12}:${m} ${period}`;
  }

  return {
    dateStr,
    timeStr,
    fullStr: `${dateStr} • ${timeStr}`,
  };
}

/**
 * Checks whether the current browser supports Web Share API with files.
 */
export function canNativeShareFiles(): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
      return false;
    }
    const testFile = new File(['x'], 'test.png', { type: 'image/png' });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}

async function loadLogoImage(url?: string | null): Promise<HTMLImageElement | null> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;

  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 3500);

    img.onload = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(img);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = cleanUrl;
  });
}

async function loadQrSvgImage(qrValue?: string | null): Promise<HTMLImageElement | null> {
  const cleanVal = String(qrValue || '').trim();
  if (!cleanVal) return null;

  try {
    let svgMarkup = renderToStaticMarkup(
      React.createElement(QRCodeSVG, {
        value: cleanVal,
        size: 220,
        level: 'M',
        includeMargin: false,
        bgColor: '#FFFFFF',
        fgColor: '#000000',
      })
    );
    if (!svgMarkup.includes('xmlns=')) {
      svgMarkup = svgMarkup.replace(
        /^<svg\b/,
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  } catch {
    return null;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawDashedDivider(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) {
  ctx.save();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawMetaRow(
  ctx: CanvasRenderingContext2D,
  cardLeft: number,
  cardRight: number,
  y: number,
  label: string,
  value: string,
  options?: { valueDir?: 'rtl' | 'ltr'; valueColor?: string; boldValue?: boolean }
): number {
  const padX = 28;
  ctx.save();
  ctx.font = '600 18px Cairo, system-ui, sans-serif';
  ctx.fillStyle = '#475569';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cardRight - padX, y);

  ctx.font = `${options?.boldValue ? '800' : '700'} 18px Cairo, system-ui, sans-serif`;
  ctx.fillStyle = options?.valueColor || '#0F172A';
  ctx.direction = options?.valueDir || 'rtl';
  ctx.textAlign = 'left';
  ctx.fillText(value, cardLeft + padX, y);
  ctx.restore();
  return y + 32;
}

function resolvePaymentLabel(order: any): string {
  if (order?.is_app_paid) return 'مدفوع بالتطبيق (Apple Pay / بطاقة)';
  switch (order?.payment_method) {
    case 'cash':
      return 'نقداً (كاش)';
    case 'points':
      return 'نقاط ولاء';
    case 'split':
      return 'دفع مجزأ (كاش + شبكة)';
    case 'card':
      return order?.softpos_auth
        ? `مدى باللمس (${order.softpos_auth})`
        : 'شبكة / مدى';
    default:
      return order?.softpos_auth
        ? `مدى باللمس (${order.softpos_auth})`
        : 'شبكة / مدى';
  }
}

function resolveOrderSourceLabel(order: any): string {
  if (order?.order_source === 'customer_app') {
    return `تطبيق العميل${order.app_order_number ? ` #${order.app_order_number}` : ''}`;
  }
  if (order?.order_source === 'customer_app_booking') {
    return `حجز عبر التطبيق${order.app_order_number ? ` #${order.app_order_number}` : ''}`;
  }
  return 'كاشير مباشر';
}

async function exportCanvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate PNG blob'));
      }, 'image/png');
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Generates a crisp, high-resolution (2x) PNG image for a POS Sales / Tax Invoice.
 */
export async function renderSalesReceiptPng(
  store: Store,
  order: any,
  options?: {
    isVatEnabled?: boolean;
    zatcaQrValue?: string;
    branchAddress?: string | null;
    branchPhone?: string | null;
    activeBranch?: StoreBranch | null;
    branches?: StoreBranch[] | null;
  }
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }

  const isVat = options?.isVatEnabled ?? store.vat_enabled === true;
  const crNumber = getStoreCrNumber(store);
  const resolvedContact = resolveReceiptBranchContact(
    order,
    options?.activeBranch,
    options?.branches
  );
  const branchAddress = String(
    options?.branchAddress ?? resolvedContact.branchAddress ?? ''
  ).trim();
  const branchPhone = String(
    options?.branchPhone ?? resolvedContact.branchPhone ?? ''
  ).trim();
  const isLoyaltyEnabled = getStoreActiveModules(store).loyalty;
  const qrValue =
    options?.zatcaQrValue ??
    (isVat && store.tax_number
      ? generateZatcaTLVQR(
          store.name,
          store.tax_number,
          order?.created_at || new Date().toISOString(),
          String(order?.total_amount || '0.00'),
          String(order?.tax_amount || '0.00')
        )
      : '');
  const loyaltyQrUrl = !isVat && isLoyaltyEnabled ? getStoreLoyaltyQrUrl(store) : '';
  const qrMode: 'zatca' | 'loyalty' | 'none' =
    isVat && qrValue ? 'zatca' : !isVat && loyaltyQrUrl ? 'loyalty' : 'none';
  const targetQrString =
    qrMode === 'zatca' ? qrValue : qrMode === 'loyalty' ? loyaltyQrUrl : '';

  const [logoImg, qrImg] = await Promise.all([
    loadLogoImage(store.logo_url),
    loadQrSvgImage(targetQrString),
  ]);

  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  const { fullStr } = formatReceiptDateTime(order?.created_at);
  const tenantBrand = getActiveTenantConfig().brandName;

  const W = 720;
  const scale = 2;
  const outerPad = 24;
  const cardLeft = outerPad;
  const cardRight = W - outerPad;
  const cardW = cardRight - cardLeft;
  const innerPadX = 28;
  const itemNameMaxW = cardW - innerPadX * 2 - 190;

  // Measure pass using a scratch canvas
  const scratch = document.createElement('canvas');
  const sCtx = scratch.getContext('2d')!;
  sCtx.font = '600 15px Cairo, system-ui, sans-serif';
  const branchAddressLines = branchAddress
    ? wrapTextLines(sCtx, branchAddress, cardW - innerPadX * 2).slice(0, 2)
    : [];
  sCtx.font = '700 18px Cairo, system-ui, sans-serif';

  const preparedItems = items.map((it) => {
    const title = it.catalog_item?.name || it.name || 'صنف';
    const qty = Number(it.quantity || 1);
    const total = Number(
      it.total_price ?? it.total ?? (Number(it.unit_price || 0) * qty)
    ).toFixed(2);
    const lines = wrapTextLines(sCtx, title, itemNameMaxW).slice(0, 3);
    const extraLine = it.specialist_name
      ? `المختص: ${it.specialist_name}`
      : it.notes
      ? String(it.notes)
      : '';
    return { lines: lines.length ? lines : [title], qty, total, extraLine };
  });

  const hasCustomer =
    Boolean(order?.customer_name) && order.customer_name !== 'عميل نقدي مباشر';
  const hasDiscount = Number(order?.discount_amount || 0) > 0;
  const hasPoints = Number(order?.loyalty_points_earned || 0) > 0;
  const hasQr = Boolean(qrImg && qrMode !== 'none');

  const drawPass = (logoToDraw: HTMLImageElement | null): HTMLCanvasElement => {
    // Calculate exact dynamic height
    let h = outerPad + 28; // top card padding
    if (logoToDraw) h += 108;
    h += 38; // store name
    h += 28; // branch name
    if (branchAddressLines.length > 0) h += branchAddressLines.length * 22 + 4;
    if (branchPhone) h += 24;
    if (crNumber) h += 26;
    if (isVat && store.tax_number) h += 26;
    h += 54; // invoice badge + divider

    // Metadata rows: invoice#, datetime, source, payment (+ optional customer)
    h += 32 * (hasCustomer ? 5 : 4) + 22;

    // Items header + items
    h += 34;
    if (preparedItems.length === 0) {
      h += 36;
    } else {
      for (const item of preparedItems) {
        h += item.lines.length * 26 + (item.extraLine ? 22 : 0) + 14;
      }
    }
    h += 24;

    // Totals
    h += 32; // subtotal
    if (hasDiscount) h += 32;
    if (isVat) h += 32;
    h += 54; // grand total bar
    if (hasPoints) h += 42;

    if (hasQr) h += 235;
    h += 68; // footer
    h += outerPad;

    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = Math.ceil(h) * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    // Outer background
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, W, h);

    // Receipt white card
    drawRoundedRect(ctx, cardLeft, outerPad, cardW, h - outerPad * 2, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    let y = outerPad + 30;

    // 1. Logo
    if (logoToDraw) {
      const logoSize = 90;
      const lx = W / 2 - logoSize / 2;
      ctx.save();
      drawRoundedRect(ctx, lx, y, logoSize, logoSize, 20);
      ctx.clip();
      const iw = logoToDraw.naturalWidth || logoToDraw.width || logoSize;
      const ih = logoToDraw.naturalHeight || logoToDraw.height || logoSize;
      const ratio = Math.min(logoSize / iw, logoSize / ih);
      const dw = iw * ratio;
      const dh = ih * ratio;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(lx, y, logoSize, logoSize);
      ctx.drawImage(logoToDraw, W / 2 - dw / 2, y + logoSize / 2 - dh / 2, dw, dh);
      ctx.restore();

      ctx.save();
      drawRoundedRect(ctx, lx, y, logoSize, logoSize, 20);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      y += logoSize + 18;
    }

    // 2. Store Name & Branch
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 30px Cairo, system-ui, sans-serif';
    ctx.fillText(store.name || 'المتجر', W / 2, y + 14);
    y += 38;

    ctx.fillStyle = '#475569';
    ctx.font = '600 19px Cairo, system-ui, sans-serif';
    ctx.fillText(order?.branch_name || 'الفرع الرئيسي', W / 2, y + 10);
    y += 28;

    if (branchAddressLines.length > 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px Cairo, system-ui, sans-serif';
      for (const addrLine of branchAddressLines) {
        ctx.fillText(addrLine, W / 2, y + 8);
        y += 22;
      }
      y += 4;
    }

    if (branchPhone) {
      ctx.fillStyle = '#475569';
      ctx.font = '700 16px Cairo, system-ui, sans-serif';
      ctx.fillText(`جوال الفرع: ${branchPhone}`, W / 2, y + 8);
      y += 24;
    }

    if (crNumber) {
      ctx.fillStyle = '#334155';
      ctx.font = '700 17px Cairo, system-ui, sans-serif';
      ctx.fillText(`السجل التجاري: ${crNumber}`, W / 2, y + 10);
      y += 26;
    }

    if (isVat && store.tax_number) {
      ctx.fillStyle = '#334155';
      ctx.font = '700 17px Cairo, system-ui, sans-serif';
      ctx.fillText(`الرقم الضريبي: ${store.tax_number}`, W / 2, y + 10);
      y += 26;
    }

    // Badge
    const badgeTitle = isVat ? 'فاتورة ضريبية مبسطة' : 'فاتورة مبيعات';
    const badgeW = 240;
    const badgeH = 34;
    drawRoundedRect(ctx, W / 2 - badgeW / 2, y + 4, badgeW, badgeH, 10);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 16px Cairo, system-ui, sans-serif';
    ctx.fillText(badgeTitle, W / 2, y + 4 + badgeH / 2 + 1);
    ctx.restore();

    y += 52;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;

    // 3. Metadata
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'رقم الفاتورة:', `#${order?.order_number || ''}`, {
      valueDir: 'ltr',
      boldValue: true,
    });
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'التاريخ والوقت:', fullStr, {
      valueDir: 'ltr',
    });
    if (hasCustomer) {
      y = drawMetaRow(ctx, cardLeft, cardRight, y, 'العميل:', String(order.customer_name));
    }
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'قناة الطلب:', resolveOrderSourceLabel(order));
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'طريقة الدفع:', resolvePaymentLabel(order));

    y += 2;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;

    // 4. Items Header
    ctx.save();
    ctx.fillStyle = '#64748B';
    ctx.font = '700 16px Cairo, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText('الصنف', cardRight - innerPadX, y);
    ctx.textAlign = 'center';
    ctx.fillText('الكمية', cardLeft + innerPadX + 145, y);
    ctx.textAlign = 'left';
    ctx.fillText('الإجمالي', cardLeft + innerPadX, y);
    ctx.restore();
    y += 24;

    if (preparedItems.length === 0) {
      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 17px Cairo, system-ui, sans-serif';
      ctx.fillText('—', W / 2, y + 12);
      ctx.restore();
      y += 36;
    } else {
      for (const item of preparedItems) {
        ctx.save();
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 18px Cairo, system-ui, sans-serif';

        // Quantity & Total on first line
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillText(`${item.qty}x`, cardLeft + innerPadX + 145, y);

        ctx.textAlign = 'left';
        ctx.font = '800 18px Cairo, system-ui, sans-serif';
        ctx.fillText(`${item.total} ر.س`, cardLeft + innerPadX, y);

        // Item name lines
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.font = '700 18px Cairo, system-ui, sans-serif';
        item.lines.forEach((line, idx) => {
          ctx.fillText(line, cardRight - innerPadX, y + idx * 26);
        });
        y += item.lines.length * 26;

        if (item.extraLine) {
          ctx.fillStyle = '#64748B';
          ctx.font = '600 15px Cairo, system-ui, sans-serif';
          ctx.fillText(item.extraLine, cardRight - innerPadX, y);
          y += 22;
        }
        ctx.restore();
        y += 12;
      }
    }

    y += 4;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 24;

    // 5. Financial Totals
    const subtotalVal = Number(order?.subtotal ?? order?.total_amount ?? 0).toFixed(2);
    y = drawMetaRow(
      ctx,
      cardLeft,
      cardRight,
      y,
      isVat ? 'المجموع الفرعي (شامل الضريبة):' : 'المجموع الفرعي:',
      `${subtotalVal} ر.س`,
      { valueDir: 'rtl' }
    );

    if (hasDiscount) {
      y = drawMetaRow(
        ctx,
        cardLeft,
        cardRight,
        y,
        'خصم الولاء:',
        `-${Number(order.discount_amount).toFixed(2)} ر.س`,
        { valueDir: 'rtl', valueColor: '#047857', boldValue: true }
      );
    }

    if (isVat) {
      y = drawMetaRow(
        ctx,
        cardLeft,
        cardRight,
        y,
        'ضريبة القيمة المضافة (15%):',
        `${Number(order?.tax_amount || 0).toFixed(2)} ر.س`,
        { valueDir: 'rtl' }
      );
    }

    // Grand Total Highlight Box
    const totalBoxH = 48;
    ctx.save();
    drawRoundedRect(ctx, cardLeft + innerPadX, y - 6, cardW - innerPadX * 2, totalBoxH, 14);
    ctx.fillStyle = '#0F172A';
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '800 20px Cairo, system-ui, sans-serif';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText('الإجمالي المدفوع:', cardRight - innerPadX - 18, y - 6 + totalBoxH / 2 + 1);

    ctx.fillStyle = '#FBBF24';
    ctx.font = '900 24px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `${Number(order?.total_amount || 0).toFixed(2)} ر.س`,
      cardLeft + innerPadX + 18,
      y - 6 + totalBoxH / 2 + 1
    );
    ctx.restore();
    y += totalBoxH + 14;

    if (hasPoints) {
      const loyaltyUnit = resolveLoyaltyUnit(
        store.fulfillment_settings?.wallet_pass_config?.loyalty_mode
      );
      const ptsText = loyaltyUnit.isStamps
        ? `تمت إضافة +${order.loyalty_points_earned} ختم ولاء إلى رصيدك`
        : `تمت إضافة +${order.loyalty_points_earned} نقطة ولاء إلى رصيدك`;
      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#047857';
      ctx.font = '800 17px Cairo, system-ui, sans-serif';
      ctx.fillText(ptsText, W / 2, y + 8);
      ctx.restore();
      y += 38;
    }

    // 6. ZATCA QR Code
    if (hasQr && qrImg) {
      drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
      y += 18;
      const qrSize = 164;
      const boxPad = 10;
      const boxSize = qrSize + boxPad * 2;
      ctx.save();
      drawRoundedRect(ctx, W / 2 - boxSize / 2, y, boxSize, boxSize, 14);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.drawImage(qrImg, W / 2 - qrSize / 2, y + boxPad, qrSize, qrSize);

      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px Cairo, system-ui, sans-serif';
      ctx.fillText(
        qrMode === 'zatca'
          ? 'متوافق مع هيئة الزكاة والضريبة والجمارك (ZATCA)'
          : 'امسح الباركود لبطاقة الولاء والمكافآت',
        W / 2,
        y + boxSize + 20
      );
      ctx.restore();
      y += boxSize + 40;
    }

    // 7. Footer
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 17px Cairo, system-ui, sans-serif';
    ctx.fillText('شكراً لزيارتكم ونتطلع لخدمتكم دائماً', W / 2, y);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 14px Cairo, system-ui, sans-serif';
    ctx.fillText(`${tenantBrand} Cloud POS`, W / 2, y + 24);
    ctx.restore();

    return canvas;
  };

  try {
    return await exportCanvasToPngBlob(drawPass(logoImg));
  } catch {
    return await exportCanvasToPngBlob(drawPass(null));
  }
}

/**
 * Generates a crisp, high-resolution (2x) PNG image for a Credit Note / Refund Receipt.
 */
export async function renderCreditNotePng(
  store: Store,
  refund: POSRefund,
  options?: {
    branchAddress?: string | null;
    branchPhone?: string | null;
    activeBranch?: StoreBranch | null;
    branches?: StoreBranch[] | null;
  }
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => undefined);
  }

  const isTaxed = Number(refund.tax_amount || 0) > 0;
  const crNumber = getStoreCrNumber(store);
  const resolvedContact = resolveReceiptBranchContact(
    refund,
    options?.activeBranch,
    options?.branches
  );
  const branchAddress = String(
    options?.branchAddress ?? resolvedContact.branchAddress ?? ''
  ).trim();
  const branchPhone = String(
    options?.branchPhone ?? resolvedContact.branchPhone ?? ''
  ).trim();
  const [logoImg, qrImg] = await Promise.all([
    loadLogoImage(store.logo_url),
    loadQrSvgImage(isTaxed ? refund.zatca_qr : null),
  ]);

  const items = Array.isArray(refund.items) ? refund.items : [];
  const { fullStr } = formatReceiptDateTime(refund.created_at);
  const tenantBrand = getActiveTenantConfig().brandName;

  const W = 720;
  const scale = 2;
  const outerPad = 24;
  const cardLeft = outerPad;
  const cardRight = W - outerPad;
  const cardW = cardRight - cardLeft;
  const innerPadX = 28;
  const itemNameMaxW = cardW - innerPadX * 2 - 190;

  const scratch = document.createElement('canvas');
  const sCtx = scratch.getContext('2d')!;
  sCtx.font = '600 15px Cairo, system-ui, sans-serif';
  const branchAddressLines = branchAddress
    ? wrapTextLines(sCtx, branchAddress, cardW - innerPadX * 2).slice(0, 2)
    : [];
  sCtx.font = '700 18px Cairo, system-ui, sans-serif';

  const preparedItems = items.map((it) => {
    const lines = wrapTextLines(sCtx, it.name || 'صنف', itemNameMaxW).slice(0, 3);
    return {
      lines: lines.length ? lines : [it.name || 'صنف'],
      qty: Number(it.quantity || 1),
      total: Number(it.total_price || 0).toFixed(2),
    };
  });

  const hasPointsDeducted = Number(refund.loyalty_points_deducted || 0) > 0;
  const hasQr = Boolean(isTaxed && qrImg);

  const drawPass = (logoToDraw: HTMLImageElement | null): HTMLCanvasElement => {
    let h = outerPad + 30;
    if (logoToDraw) h += 108;
    h += 38 + 28;
    if (branchAddressLines.length > 0) h += branchAddressLines.length * 22 + 4;
    if (branchPhone) h += 24;
    if (crNumber) h += 26;
    if (isTaxed && store.tax_number) h += 26;
    h += 54;

    const metaRowsCount =
      4 + (refund.cashier_name ? 1 : 0) + (refund.customer_name ? 1 : 0);
    h += 32 * metaRowsCount + 22;

    h += 34 + Math.max(1, preparedItems.length) * 38 + 24;
    if (isTaxed) h += 64;
    h += 54 + 34;
    if (hasPointsDeducted) h += 38;
    if (hasQr) h += 235;
    h += 68 + outerPad;

    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = Math.ceil(h) * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, W, h);

    drawRoundedRect(ctx, cardLeft, outerPad, cardW, h - outerPad * 2, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    let y = outerPad + 30;

    if (logoToDraw) {
      const logoSize = 90;
      const lx = W / 2 - logoSize / 2;
      ctx.save();
      drawRoundedRect(ctx, lx, y, logoSize, logoSize, 20);
      ctx.clip();
      const iw = logoToDraw.naturalWidth || logoToDraw.width || logoSize;
      const ih = logoToDraw.naturalHeight || logoToDraw.height || logoSize;
      const ratio = Math.min(logoSize / iw, logoSize / ih);
      const dw = iw * ratio;
      const dh = ih * ratio;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(lx, y, logoSize, logoSize);
      ctx.drawImage(logoToDraw, W / 2 - dw / 2, y + logoSize / 2 - dh / 2, dw, dh);
      ctx.restore();
      y += logoSize + 18;
    }

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 30px Cairo, system-ui, sans-serif';
    ctx.fillText(store.name || 'المتجر', W / 2, y + 14);
    y += 38;

    ctx.fillStyle = '#475569';
    ctx.font = '600 19px Cairo, system-ui, sans-serif';
    ctx.fillText(refund.branch_name || 'الفرع الرئيسي', W / 2, y + 10);
    y += 28;

    if (branchAddressLines.length > 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px Cairo, system-ui, sans-serif';
      for (const addrLine of branchAddressLines) {
        ctx.fillText(addrLine, W / 2, y + 8);
        y += 22;
      }
      y += 4;
    }

    if (branchPhone) {
      ctx.fillStyle = '#475569';
      ctx.font = '700 16px Cairo, system-ui, sans-serif';
      ctx.fillText(`جوال الفرع: ${branchPhone}`, W / 2, y + 8);
      y += 24;
    }

    if (crNumber) {
      ctx.fillStyle = '#334155';
      ctx.font = '700 17px Cairo, system-ui, sans-serif';
      ctx.fillText(`السجل التجاري: ${crNumber}`, W / 2, y + 10);
      y += 26;
    }

    if (isTaxed && store.tax_number) {
      ctx.fillStyle = '#334155';
      ctx.font = '700 17px Cairo, system-ui, sans-serif';
      ctx.fillText(`الرقم الضريبي: ${store.tax_number}`, W / 2, y + 10);
      y += 26;
    }

    const badgeTitle = isTaxed ? 'إشعار دائن ضريبي مبسط' : 'إشعار دائن (مرتجع)';
    const badgeW = 260;
    const badgeH = 34;
    drawRoundedRect(ctx, W / 2 - badgeW / 2, y + 4, badgeW, badgeH, 10);
    ctx.fillStyle = '#9F1239';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 16px Cairo, system-ui, sans-serif';
    ctx.fillText(badgeTitle, W / 2, y + 4 + badgeH / 2 + 1);
    ctx.restore();

    y += 52;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;

    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'رقم الإشعار الدائن:', `#${refund.credit_note_number}`, {
      valueDir: 'ltr',
      boldValue: true,
    });
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'الفاتورة الأصلية:', `#${refund.order_number}`, {
      valueDir: 'ltr',
    });
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'تاريخ الاسترجاع:', fullStr, {
      valueDir: 'ltr',
    });
    if (refund.cashier_name) {
      y = drawMetaRow(ctx, cardLeft, cardRight, y, 'الكاشير المسؤول:', refund.cashier_name);
    }
    if (refund.customer_name) {
      y = drawMetaRow(ctx, cardLeft, cardRight, y, 'العميل:', refund.customer_name);
    }
    y = drawMetaRow(ctx, cardLeft, cardRight, y, 'سبب الاسترجاع:', refund.refund_reason || '—');

    y += 2;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;

    ctx.save();
    ctx.fillStyle = '#64748B';
    ctx.font = '700 16px Cairo, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText('الصنف المسترجع', cardRight - innerPadX, y);
    ctx.textAlign = 'center';
    ctx.fillText('الكمية', cardLeft + innerPadX + 145, y);
    ctx.textAlign = 'left';
    ctx.fillText('المبلغ', cardLeft + innerPadX, y);
    ctx.restore();
    y += 24;

    for (const item of preparedItems) {
      ctx.save();
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 18px Cairo, system-ui, sans-serif';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillText(`${item.qty}x`, cardLeft + innerPadX + 145, y);
      ctx.textAlign = 'left';
      ctx.font = '800 18px Cairo, system-ui, sans-serif';
      ctx.fillText(`${item.total} ر.س`, cardLeft + innerPadX, y);
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.font = '700 18px Cairo, system-ui, sans-serif';
      item.lines.forEach((line, idx) => {
        ctx.fillText(line, cardRight - innerPadX, y + idx * 26);
      });
      ctx.restore();
      y += item.lines.length * 26 + 12;
    }

    y += 4;
    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 24;

    if (isTaxed) {
      y = drawMetaRow(
        ctx,
        cardLeft,
        cardRight,
        y,
        'المبلغ الخاضع للضريبة:',
        `${Number(refund.subtotal || 0).toFixed(2)} ر.س`,
        { valueDir: 'rtl' }
      );
      y = drawMetaRow(
        ctx,
        cardLeft,
        cardRight,
        y,
        'ضريبة القيمة المضافة (15%):',
        `${Number(refund.tax_amount || 0).toFixed(2)} ر.س`,
        { valueDir: 'rtl' }
      );
    }

    const totalBoxH = 48;
    ctx.save();
    drawRoundedRect(ctx, cardLeft + innerPadX, y - 6, cardW - innerPadX * 2, totalBoxH, 14);
    ctx.fillStyle = '#881337';
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFE4E6';
    ctx.font = '800 20px Cairo, system-ui, sans-serif';
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText('المبلغ المسترد الإجمالي:', cardRight - innerPadX - 18, y - 6 + totalBoxH / 2 + 1);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 24px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `${Number(refund.total_refunded || 0).toFixed(2)} ر.س`,
      cardLeft + innerPadX + 18,
      y - 6 + totalBoxH / 2 + 1
    );
    ctx.restore();
    y += totalBoxH + 14;

    y = drawMetaRow(
      ctx,
      cardLeft,
      cardRight,
      y,
      'طريقة رد المبلغ:',
      refund.refund_method === 'cash' ? 'نقداً (كاش)' : 'بطاقة / مدى'
    );

    if (hasPointsDeducted) {
      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#B45309';
      ctx.font = '800 17px Cairo, system-ui, sans-serif';
      ctx.fillText(
        `نقاط الولاء المخصومة: -${refund.loyalty_points_deducted} نقطة`,
        W / 2,
        y + 8
      );
      ctx.restore();
      y += 38;
    }

    if (hasQr && qrImg) {
      drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
      y += 18;
      const qrSize = 164;
      const boxPad = 10;
      const boxSize = qrSize + boxPad * 2;
      ctx.save();
      drawRoundedRect(ctx, W / 2 - boxSize / 2, y, boxSize, boxSize, 14);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.drawImage(qrImg, W / 2 - qrSize / 2, y + boxPad, qrSize, qrSize);

      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px Cairo, system-ui, sans-serif';
      ctx.fillText('رمز التحقق الضريبي المعتمد (ZATCA TLV)', W / 2, y + boxSize + 20);
      ctx.restore();
      y += boxSize + 40;
    }

    drawDashedDivider(ctx, cardLeft + innerPadX, cardRight - innerPadX, y);
    y += 22;
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 17px Cairo, system-ui, sans-serif';
    ctx.fillText('تم توثيق عملية الاسترجاع وإصدار الإشعار الدائن', W / 2, y);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 14px Cairo, system-ui, sans-serif';
    ctx.fillText(`${tenantBrand} Cloud POS`, W / 2, y + 24);
    ctx.restore();

    return canvas;
  };

  try {
    return await exportCanvasToPngBlob(drawPass(logoImg));
  } catch {
    return await exportCanvasToPngBlob(drawPass(null));
  }
}

/**
 * Triggers a direct browser download for a generated receipt PNG.
 */
export function downloadReceiptPng(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Delivers a PNG receipt via WhatsApp:
 * - Mobile / touch devices with Web Share file support (when requested or no phone): opens native file share sheet.
 * - Desktop / targeted phone: copies PNG image to clipboard (or downloads PNG as fallback) and opens clean wa.me chat without plain-text invoice clutter.
 */
export async function sendReceiptPngViaWhatsApp(params: {
  blob: Blob;
  filename: string;
  phone?: string | null;
  title?: string;
  preferNativeShare?: boolean;
}): Promise<WhatsAppPngDeliveryResult> {
  const file = new File([params.blob], params.filename, { type: 'image/png' });
  const isTouchDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const supportsFileShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    (() => {
      try {
        return navigator.canShare({ files: [file] });
      } catch {
        return false;
      }
    })();

  if (
    supportsFileShare &&
    (params.preferNativeShare ||
      (isWalkInPlaceholderPhone(params.phone) && isTouchDevice) ||
      (!params.phone && isTouchDevice))
  ) {
    try {
      await navigator.share({
        files: [file],
        title: params.title || 'فاتورة',
      });
      return 'shared_file';
    } catch {
      // If user dismissed or share failed, fall back cleanly
      if (params.preferNativeShare) return 'shared_file';
    }
  }

  let copied = false;
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard?.write &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': params.blob }),
      ]);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    downloadReceiptPng(params.blob, params.filename);
  }

  const waUrl = !isWalkInPlaceholderPhone(params.phone)
    ? `https://wa.me/${normalizeWhatsappPhone(params.phone)}`
    : 'https://wa.me/';
  window.open(waUrl, '_blank', 'noopener,noreferrer');

  return copied ? 'copied_and_opened_wa' : 'downloaded_and_opened_wa';
}
