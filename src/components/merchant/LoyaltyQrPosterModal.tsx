import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  Gift,
  Printer,
  QrCode,
  RotateCcw,
  Send,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { Store, StoreWalletPassConfig } from '../../types';
import { WalletPassService } from '../../lib/walletPassService';

interface LoyaltyQrPosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  store: Store;
  walletConfig?: StoreWalletPassConfig;
  customerUrl: string;
}

interface CopyPreset {
  id: string;
  label: string;
  headline: string;
  subtitle: string;
}

function sanitizeHexColor(value: string | undefined | null, fallback: string): string {
  const trimmed = String(value || '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function buildPosterCopyPresets(
  store: Store,
  effectiveConfig: StoreWalletPassConfig,
  showModeDetails: boolean
): {
  mode: 'stamps' | 'points' | 'cashback';
  modeBadge: string;
  presets: CopyPreset[];
} {
  const rawMode = effectiveConfig.loyalty_mode || 'points';
  const mode: 'stamps' | 'points' | 'cashback' =
    rawMode === 'stamps' ? 'stamps' : rawMode === 'cashback' ? 'cashback' : 'points';

  const universalPresets: CopyPreset[] = [
    {
      id: 'universal-default',
      label: 'عمومية ومباشرة (الافتراضية)',
      headline: 'امسح الكود.. اجمع واربح مكافأتك!',
      subtitle: 'سجّل في ثوانٍ واستمتع بهدايا ومكافآت حصرية مع كل زيارة ✨',
    },
    {
      id: 'universal-visits',
      label: 'تحفيز الزيارات',
      headline: 'كل زيارة تقرّبك من مكافأتك!',
      subtitle: `امسح الباركود وأضف بطاقة ${store.name} لمحفظة جوالك الآن 🎁`,
    },
    {
      id: 'universal-vip',
      label: 'عضوية فاخرة',
      headline: 'انضم لنادي عملائنا المميزين!',
      subtitle: 'امسح الكود واحصل على بطاقة الولاء الرقمية ومزايا الأعضاء الخاصة 🌟',
    },
    {
      id: 'universal-short',
      label: 'قصيرة للكاونتر',
      headline: 'امسح الكود واحصل على هديتك!',
      subtitle: 'بطاقة مكافآت رقمية بدون تطبيق — تُحفظ مباشرة في جوالك 📲',
    },
  ];

  const stampsIcon = (effectiveConfig.stamps_icon || '').trim() || '💮';

  if (!showModeDetails) {
    return {
      mode,
      modeBadge: 'بطاقة الولاء والمكافآت ✨',
      presets: universalPresets,
    };
  }

  if (mode === 'stamps') {
    const stampsTarget = effectiveConfig.stamps_target || 6;
    const stampsReward =
      (effectiveConfig.stamps_reward_title || '').trim() || 'مكافأتك المجانية 🎁';
    const hasFreeWord = /مجان|free/i.test(stampsReward);

    return {
      mode,
      modeBadge: `بطاقة الأختام التراكمية ${stampsIcon}`,
      presets: [
        ...universalPresets,
        {
          id: 'stamps-default',
          label: 'تفاصيل الأختام',
          headline: 'امسح الكود وابدأ جمع أختامك!',
          subtitle: `اجمع ${stampsTarget} أختام واحصل على ${hasFreeWord ? stampsReward : `${stampsReward} مجاناً 🎁`}`,
        },
      ],
    };
  }

  if (mode === 'cashback') {
    return {
      mode,
      modeBadge: 'بطاقة الاسترداد النقدي 💳',
      presets: [
        ...universalPresets,
        {
          id: 'cashback-default',
          label: 'تفاصيل الكاش باك',
          headline: 'امسح الكود واسترد كاش باك على كل طلب!',
          subtitle: 'اكسب رصيداً فورياً مع كل زيارة واستخدمه في طلباتك القادمة 💳',
        },
      ],
    };
  }

  const ppr = Math.max(1, Number(store.points_per_riyal || 1));
  const pointsLabel = ppr === 1 ? 'نقطة' : `${ppr} نقاط`;

  return {
    mode,
    modeBadge: 'بطاقة النقاط ومكافآت VIP ⭐',
    presets: [
      ...universalPresets,
      {
        id: 'points-default',
        label: 'تفاصيل النقاط',
        headline: 'امسح الكود وحمّل بطاقة مكافآتك!',
        subtitle: `اكسب ${pointsLabel} مع كل ريال واستبدلها بهدايا ومزايا VIP حصرية ⭐`,
      },
    ],
  };
}

function resolveWelcomeGiftBadge(
  store: Store,
  mode: 'stamps' | 'points' | 'cashback',
  showModeDetails: boolean
): string | null {
  const giftType = store.welcome_gift_type;
  const welcomePoints = Number(store.welcome_points || 0);
  const offerTitle = (store.welcome_offer_title || '').trim();
  const hasAnyGift =
    ((giftType === 'POINTS' || giftType === 'STAMPS') && welcomePoints > 0) ||
    (giftType === 'OFFER' && Boolean(offerTitle));

  if (!hasAnyGift) return null;

  if (!showModeDetails) {
    return '🎁 هدية ترحيبية ومكافآت بانتظارك فور التسجيل!';
  }

  if (mode === 'stamps') {
    if (giftType === 'STAMPS' && welcomePoints > 0) {
      if (welcomePoints === 1) return '🎁 هدية فورية: ختم ترحيبي مجاني عند التسجيل!';
      if (welcomePoints === 2) return '🎁 هدية فورية: ختمان ترحيبيان مجاناً عند التسجيل!';
      return `🎁 هدية فورية: ${welcomePoints} أختام ترحيبية مجاناً عند التسجيل!`;
    }
    if (giftType === 'OFFER' && offerTitle) {
      return `🎁 هدية ترحيبية فورية: ${offerTitle}`;
    }
    return null;
  }

  if (mode === 'cashback') {
    if (giftType === 'OFFER' && offerTitle) {
      return `🎁 هدية ترحيبية فورية: ${offerTitle}`;
    }
    return null;
  }

  if (giftType === 'POINTS' && welcomePoints > 0) {
    return `🎁 هدية فورية: ${welcomePoints} نقطة مجانية فور تحميل البطاقة!`;
  }

  if (giftType === 'OFFER' && offerTitle) {
    return `🎁 هدية ترحيبية فورية: ${offerTitle}`;
  }

  return null;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const normalized = String(text || '').trim().replace(/\s+/g, ' ');
  if (!normalized) return [];

  const words = normalized.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const candidate = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      currentLine = candidate;
    } else {
      if (currentLine) {
        lines.push(currentLine);
      }
      currentLine = word;
    }
  }

  if (currentLine) {
    lines.push(currentLine);
  }

  return lines;
}

async function loadCorsSafeImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  const clean = String(src || '').trim();
  if (!clean || typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 4000);

    try {
      const img = new Image();
      if (!clean.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        window.clearTimeout(timer);
        finish(img);
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        finish(null);
      };
      img.src = clean;
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

export const LoyaltyQrPosterModal: React.FC<LoyaltyQrPosterModalProps> = ({
  isOpen,
  onClose,
  store,
  walletConfig,
  customerUrl,
}) => {
  const [fetchedWalletConfig, setFetchedWalletConfig] = useState<StoreWalletPassConfig | null>(null);

  useEffect(() => {
    let active = true;
    if (!isOpen || !store?.id || walletConfig) {
      return;
    }
    WalletPassService.fetchCloudWalletConfig(store.id || store.slug)
      .then((cfg) => {
        if (active && cfg) {
          setFetchedWalletConfig(cfg);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, store?.id, store?.slug, walletConfig]);

  const effectiveConfig = useMemo(
    () => walletConfig || fetchedWalletConfig || WalletPassService.getWalletConfig(store),
    [walletConfig, fetchedWalletConfig, store]
  );

  const primaryColor = useMemo(
    () => sanitizeHexColor(store.primary_color, '#0F172A'),
    [store.primary_color]
  );
  const secondaryColor = useMemo(
    () => sanitizeHexColor(store.secondary_color, '#F59E0B'),
    [store.secondary_color]
  );

  const [showModeDetails, setShowModeDetails] = useState<boolean>(false);

  const { mode, modeBadge, presets } = useMemo(
    () => buildPosterCopyPresets(store, effectiveConfig, showModeDetails),
    [store, effectiveConfig, showModeDetails]
  );

  const welcomeGiftBadge = useMemo(
    () => resolveWelcomeGiftBadge(store, mode, showModeDetails),
    [store, mode, showModeDetails]
  );

  const [posterTheme, setPosterTheme] = useState<'light' | 'dark'>('light');
  const [headline, setHeadline] = useState<string>(presets[0]?.headline || '');
  const [subtitle, setSubtitle] = useState<string>(presets[0]?.subtitle || '');
  const [showWelcomeGift, setShowWelcomeGift] = useState<boolean>(true);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [logoPreviewFailed, setLogoPreviewFailed] = useState<boolean>(false);

  const hiddenQrCanvasWrapRef = useRef<HTMLDivElement | null>(null);

  const stampsTarget = effectiveConfig.stamps_target || 6;
  const stampsReward = (effectiveConfig.stamps_reward_title || '').trim() || 'مكافأتك المجانية';
  const stampsIcon = (effectiveConfig.stamps_icon || '').trim() || '💮';
  const pointsPerRiyal = Math.max(1, Number(store.points_per_riyal || 1));

  useEffect(() => {
    if (!isOpen) return;
    setShowModeDetails(false);
    const defaultUniversal = buildPosterCopyPresets(store, effectiveConfig, false).presets[0];
    setHeadline(defaultUniversal?.headline || '');
    setSubtitle(defaultUniversal?.subtitle || '');
    setShowWelcomeGift(Boolean(resolveWelcomeGiftBadge(store, mode, false)));
    setLogoPreviewFailed(false);
  }, [isOpen, store.id]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const cleanDisplayUrl = customerUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const storeInitial = (store.name || 'S').trim().slice(0, 1).toUpperCase();

  const renderPosterToDataUrl = async (): Promise<string | null> => {
    const qrCanvas = hiddenQrCanvasWrapRef.current?.querySelector('canvas');
    if (!qrCanvas) return null;

    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
    } catch {
      // Proceed cleanly if document.fonts is unavailable
    }

    const loadedLogo = await loadCorsSafeImage(store.logo_url);

    const drawCard = (logoImg: HTMLImageElement | null): string => {
      const W = 1200;
      const H = 1750;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';

      const isLight = posterTheme === 'light';

      // 1. Background
      if (isLight) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, W, H);
      } else {
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#070B14');
        bgGrad.addColorStop(0.55, '#0F172A');
        bgGrad.addColorStop(1, '#090D16');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);
      }

      // Outer decorative radial glows
      ctx.save();
      ctx.globalAlpha = isLight ? 0.08 : 0.18;
      ctx.fillStyle = secondaryColor;
      ctx.beginPath();
      ctx.arc(W - 110, 140, 260, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = primaryColor;
      ctx.beginPath();
      ctx.arc(110, H - 150, 240, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Main card frame
      const cardX = 56;
      const cardY = 56;
      const cardW = W - 112;
      const cardH = H - 112;

      ctx.save();
      drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 52);
      ctx.fillStyle = isLight ? '#FFFFFF' : '#0F172A';
      ctx.fill();
      ctx.lineWidth = isLight ? 4 : 3;
      ctx.strokeStyle = isLight ? '#E2E8F0' : `${secondaryColor}55`;
      ctx.stroke();
      ctx.clip();

      // Top accent bar inside clipped card
      const barGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
      barGrad.addColorStop(0, primaryColor);
      barGrad.addColorStop(1, secondaryColor);
      ctx.fillStyle = barGrad;
      ctx.fillRect(cardX, cardY, cardW, 24);
      ctx.restore();

      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 3. Store Logo Circle
      const logoRadius = 86;
      const logoCenterX = W / 2;
      const logoCenterY = 200;

      ctx.save();
      ctx.beginPath();
      ctx.arc(logoCenterX, logoCenterY, logoRadius + 8, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? '#F1F5F9' : '#1E293B';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = secondaryColor;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(logoCenterX, logoCenterY, logoRadius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      if (logoImg) {
        const iw = logoImg.naturalWidth || logoImg.width || 1;
        const ih = logoImg.naturalHeight || logoImg.height || 1;
        const scale = Math.max((logoRadius * 2) / iw, (logoRadius * 2) / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(
          logoCenterX - logoRadius,
          logoCenterY - logoRadius,
          logoRadius * 2,
          logoRadius * 2
        );
        ctx.drawImage(logoImg, logoCenterX - dw / 2, logoCenterY - dh / 2, dw, dh);
      } else {
        const logoBg = ctx.createLinearGradient(
          logoCenterX - logoRadius,
          logoCenterY - logoRadius,
          logoCenterX + logoRadius,
          logoCenterY + logoRadius
        );
        logoBg.addColorStop(0, primaryColor);
        logoBg.addColorStop(1, secondaryColor);
        ctx.fillStyle = logoBg;
        ctx.fillRect(
          logoCenterX - logoRadius,
          logoCenterY - logoRadius,
          logoRadius * 2,
          logoRadius * 2
        );
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 74px Cairo, sans-serif';
        ctx.fillText(storeInitial, logoCenterX, logoCenterY + 4);
      }
      ctx.restore();

      // 4. Store Name
      ctx.fillStyle = isLight ? '#0F172A' : '#FFFFFF';
      ctx.font = '900 54px Cairo, sans-serif';
      const nameLines = wrapRtlText(ctx, store.name, cardW - 140).slice(0, 2);
      let cursorY = 345;
      for (const line of nameLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 66;
      }

      // 5. Loyalty Mode Pill
      ctx.font = '800 28px Cairo, sans-serif';
      const pillTextWidth = ctx.measureText(modeBadge).width;
      const pillW = Math.min(cardW - 140, Math.max(320, pillTextWidth + 76));
      const pillH = 56;
      const pillX = W / 2 - pillW / 2;
      const pillY = cursorY + 4;

      drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 28);
      ctx.fillStyle = isLight ? `${primaryColor}14` : `${secondaryColor}22`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isLight ? `${primaryColor}35` : `${secondaryColor}66`;
      ctx.stroke();

      ctx.fillStyle = isLight ? primaryColor : secondaryColor;
      ctx.fillText(modeBadge, W / 2, pillY + pillH / 2 + 2);

      // 6. Headline & Subtitle
      cursorY = pillY + pillH + 62;
      ctx.fillStyle = isLight ? '#0F172A' : '#FFFFFF';
      ctx.font = '900 50px Cairo, sans-serif';
      const headlineLines = wrapRtlText(ctx, headline, cardW - 150).slice(0, 2);
      for (const line of headlineLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 64;
      }

      cursorY += 8;
      ctx.fillStyle = isLight ? '#475569' : '#CBD5E1';
      ctx.font = '700 32px Cairo, sans-serif';
      const subtitleLines = wrapRtlText(ctx, subtitle, cardW - 160).slice(0, 3);
      for (const line of subtitleLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 46;
      }

      // 7. Welcome Gift Pill (optional)
      if (showWelcomeGift && welcomeGiftBadge) {
        cursorY += 10;
        ctx.font = '800 26px Cairo, sans-serif';
        const giftTextW = ctx.measureText(welcomeGiftBadge).width;
        const giftW = Math.min(cardW - 130, giftTextW + 76);
        const giftH = 52;
        const giftX = W / 2 - giftW / 2;

        drawRoundedRectPath(ctx, giftX, cursorY, giftW, giftH, 26);
        ctx.fillStyle = isLight ? '#FFFBEB' : 'rgba(245, 158, 11, 0.16)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isLight ? '#FCD34D' : 'rgba(245, 158, 11, 0.48)';
        ctx.stroke();

        ctx.fillStyle = isLight ? '#B45309' : '#FCD34D';
        ctx.fillText(welcomeGiftBadge, W / 2, cursorY + giftH / 2 + 2);
        cursorY += giftH + 18;
      } else {
        cursorY += 12;
      }

      // 7.5 Visual Stamps Strip when Store enables detailed mode & uses Stamps mode
      if (showModeDetails && mode === 'stamps') {
        const slotCount = Math.min(Math.max(2, stampsTarget), 8);
        const stripW = cardW - 150;
        const stripH = 114;
        const stripX = W / 2 - stripW / 2;

        drawRoundedRectPath(ctx, stripX, cursorY, stripW, stripH, 24);
        ctx.fillStyle = isLight ? '#F8FAFC' : 'rgba(15, 23, 42, 0.85)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isLight ? `${secondaryColor}55` : `${secondaryColor}66`;
        ctx.stroke();

        const slotSize = 48;
        const slotGap = 12;
        const rowW = slotCount * slotSize + (slotCount - 1) * slotGap;
        const startX = W / 2 - rowW / 2;
        const slotY = cursorY + 14;

        ctx.direction = 'ltr';
        for (let i = 0; i < slotCount; i++) {
          const sx = startX + i * (slotSize + slotGap);
          const isRewardSlot = i === slotCount - 1;
          drawRoundedRectPath(ctx, sx, slotY, slotSize, slotSize, 14);
          ctx.fillStyle = isRewardSlot
            ? isLight
              ? '#FFFBEB'
              : 'rgba(245, 158, 11, 0.2)'
            : isLight
            ? '#FFFFFF'
            : '#1E293B';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = isRewardSlot ? secondaryColor : isLight ? '#CBD5E1' : '#334155';
          ctx.stroke();

          ctx.fillStyle = isRewardSlot ? '#D97706' : isLight ? '#64748B' : '#CBD5E1';
          ctx.font = '800 20px Cairo, sans-serif';
          ctx.fillText(isRewardSlot ? '🎁' : String(i + 1), sx + slotSize / 2, slotY + slotSize / 2 + 1);
        }

        ctx.direction = 'rtl';
        ctx.fillStyle = isLight ? '#334155' : '#E2E8F0';
        ctx.font = '800 22px Cairo, sans-serif';
        ctx.fillText(
          `هدف البطاقة: ${stampsTarget} أختام ${stampsIcon}  ←  ${stampsReward}`,
          W / 2,
          cursorY + 86
        );
        cursorY += stripH + 16;
      }

      // 8. QR Frame Box (centered neatly above footer)
      const qrBoxSize = showModeDetails && mode === 'stamps' ? 520 : 590;
      const maxQrTop = H - 285 - qrBoxSize;
      const qrBoxY = Math.max(cursorY + 8, Math.min(maxQrTop, cursorY + 24));
      const qrBoxX = W / 2 - qrBoxSize / 2;

      ctx.save();
      ctx.shadowColor = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 12;
      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 42);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();

      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 42);
      ctx.lineWidth = 5;
      ctx.strokeStyle = isLight ? secondaryColor : `${secondaryColor}AA`;
      ctx.stroke();

      const qrPad = 46;
      const qrDrawSize = qrBoxSize - qrPad * 2;
      ctx.drawImage(qrCanvas, qrBoxX + qrPad, qrBoxY + qrPad, qrDrawSize, qrDrawSize);

      // Center Store Logo inside QR (Safe with level="H" 30% ECC)
      if (logoImg) {
        const badgeSize = 120;
        const bx = W / 2 - badgeSize / 2;
        const by = qrBoxY + qrBoxSize / 2 - badgeSize / 2;

        ctx.save();
        drawRoundedRectPath(ctx, bx - 10, by - 10, badgeSize + 20, badgeSize + 20, 28);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = isLight ? '#E2E8F0' : secondaryColor;
        ctx.stroke();

        drawRoundedRectPath(ctx, bx, by, badgeSize, badgeSize, 22);
        ctx.clip();

        const iw = logoImg.naturalWidth || logoImg.width || 1;
        const ih = logoImg.naturalHeight || logoImg.height || 1;
        const scale = Math.max(badgeSize / iw, badgeSize / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(bx, by, badgeSize, badgeSize);
        ctx.drawImage(logoImg, W / 2 - dw / 2, qrBoxY + qrBoxSize / 2 - dh / 2, dw, dh);
        ctx.restore();
      }

      // 9. Bottom Wallet Strip & Clean Store Link
      const footerPillY = qrBoxY + qrBoxSize + 44;
      const footerPillW = cardW - 140;
      const footerPillH = 66;
      const footerPillX = W / 2 - footerPillW / 2;

      drawRoundedRectPath(ctx, footerPillX, footerPillY, footerPillW, footerPillH, 33);
      ctx.fillStyle = isLight ? '#0F172A' : '#1E293B';
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 28px Cairo, sans-serif';
      ctx.fillText(
        'بدون تحميل تطبيق  •  يدعم Apple Wallet و Google Wallet',
        W / 2,
        footerPillY + footerPillH / 2 + 2
      );

      ctx.direction = 'ltr';
      ctx.fillStyle = isLight ? '#64748B' : '#94A3B8';
      ctx.font = '700 24px monospace';
      ctx.fillText(cleanDisplayUrl, W / 2, footerPillY + footerPillH + 46);

      return canvas.toDataURL('image/png');
    };

    try {
      return drawCard(loadedLogo);
    } catch {
      // Safety fallback if a third-party image CDN ignores CORS during export
      try {
        return drawCard(null);
      } catch {
        return null;
      }
    }
  };

  const handleDownloadPng = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const dataUrl = await renderPosterToDataUrl();
      if (!dataUrl) return;
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `loyalty-qr-${store.slug || 'store'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPoster = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      const dataUrl = await renderPosterToDataUrl();
      if (!dataUrl) return;

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        document.body.removeChild(iframe);
        return;
      }

      doc.open();
      doc.write(`<!doctype html>
<html dir="rtl" lang="ar">
  <head>
    <meta charset="utf-8" />
    <title>${store.name} - باركود بطاقة الولاء</title>
    <style>
      @page { size: A5 portrait; margin: 6mm; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 100vh;
      }
      img {
        max-width: 100%;
        max-height: 98vh;
        width: auto;
        height: auto;
        display: block;
        margin: 0 auto;
        object-fit: contain;
      }
    </style>
  </head>
  <body>
    <img id="poster-print-img" src="${dataUrl}" alt="${store.name}" />
  </body>
</html>`);
      doc.close();

      const triggerIframePrint = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          // Ignore print errors cleanly
        }
        window.setTimeout(() => {
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }, 60000);
      };

      const imgEl = doc.getElementById('poster-print-img') as HTMLImageElement | null;
      if (imgEl && !imgEl.complete) {
        imgEl.onload = triggerIframePrint;
      } else {
        window.setTimeout(triggerIframePrint, 120);
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(customerUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  };

  const handleWhatsAppShare = () => {
    const giftLine = showWelcomeGift && welcomeGiftBadge ? `\n${welcomeGiftBadge}` : '';
    const message = `*${store.name}*\n${headline}\n${subtitle}${giftLine}\n\n📲 حمّل بطاقة الولاء الآن:\n${customerUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
  };

  const isLightPreview = posterTheme === 'light';

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md overflow-y-auto animate-fade-in text-right"
      dir="rtl"
      onClick={onClose}
    >
      {/* Hidden pure-QR canvas used exclusively for crisp, CORS-safe high-res PNG generation */}
      <div
        ref={hiddenQrCanvasWrapRef}
        aria-hidden="true"
        className="fixed -left-[9999px] -top-[9999px] pointer-events-none opacity-0"
      >
        <QRCodeCanvas value={customerUrl} size={640} level="H" includeMargin={false} />
      </div>

      <div className="min-h-full flex items-center justify-center p-3 sm:p-5">
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-5xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-up"
        >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
                <span>بوستر وستاند باركود بطاقة الولاء لعملاء {store.name}</span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold">
                  {modeBadge}
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                تصميم عمومي وأنيق بهوية متجرك وشعارك — صالح للطباعة الدائمة مع جميع أنظمة الولاء (أختام / نقاط / كاش باك).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: 2 Columns */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left / Preview Column */}
          <div className="lg:col-span-6 flex flex-col items-center justify-center">
            <div
              className={`w-full max-w-[390px] rounded-[2rem] overflow-hidden shadow-2xl border-2 transition-all duration-300 ${
                isLightPreview
                  ? 'bg-white text-slate-900 border-slate-200'
                  : 'bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white border-slate-700'
              }`}
              style={{
                borderColor: isLightPreview ? '#E2E8F0' : `${secondaryColor}66`,
              }}
            >
              {/* Top Accent Bar */}
              <div
                className="h-3 w-full"
                style={{
                  background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
                }}
              />

              <div className="p-6 flex flex-col items-center text-center space-y-4">
                {/* Store Logo */}
                <div
                  className={`w-20 h-20 rounded-full p-1 shadow-lg flex items-center justify-center overflow-hidden ${
                    isLightPreview ? 'bg-slate-100' : 'bg-slate-800'
                  }`}
                  style={{ border: `3px solid ${secondaryColor}` }}
                >
                  {store.logo_url && !logoPreviewFailed ? (
                    <img
                      src={store.logo_url}
                      alt={store.name}
                      onError={() => setLogoPreviewFailed(true)}
                      className="w-full h-full object-cover rounded-full bg-white"
                    />
                  ) : (
                    <div
                      className="w-full h-full rounded-full flex items-center justify-center text-2xl font-black text-white"
                      style={{
                        background: `linear-gradient(135deg, ${primaryColor}, ${secondaryColor})`,
                      }}
                    >
                      {storeInitial}
                    </div>
                  )}
                </div>

                {/* Store Name + Mode Badge */}
                <div className="space-y-1.5">
                  <h4
                    className={`text-xl font-black tracking-tight ${
                      isLightPreview ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {store.name}
                  </h4>
                  <span
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-extrabold border"
                    style={{
                      backgroundColor: isLightPreview ? `${primaryColor}12` : `${secondaryColor}20`,
                      borderColor: isLightPreview ? `${primaryColor}30` : `${secondaryColor}55`,
                      color: isLightPreview ? primaryColor : secondaryColor,
                    }}
                  >
                    <span>{modeBadge}</span>
                  </span>
                </div>

                {/* Call-to-action Headline & Subtitle */}
                <div className="space-y-1.5 px-1">
                  <p
                    className={`text-lg font-black leading-snug ${
                      isLightPreview ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {headline}
                  </p>
                  <p
                    className={`text-xs font-bold leading-relaxed ${
                      isLightPreview ? 'text-slate-600' : 'text-slate-300'
                    }`}
                  >
                    {subtitle}
                  </p>
                </div>

                {/* Welcome Gift Highlight */}
                {showWelcomeGift && welcomeGiftBadge && (
                  <div
                    className={`px-3.5 py-1.5 rounded-full text-[11px] font-black border ${
                      isLightPreview
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    }`}
                  >
                    {welcomeGiftBadge}
                  </div>
                )}

                {/* Visual Stamps Strip (only when merchant enables detailed mode) */}
                {showModeDetails && mode === 'stamps' && (
                  <div
                    className={`w-full px-3 py-2.5 rounded-2xl border space-y-2 ${
                      isLightPreview
                        ? 'bg-slate-50 border-slate-200'
                        : 'bg-slate-950/70 border-slate-700/80'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1.5 flex-wrap" dir="ltr">
                      {Array.from({ length: Math.min(Math.max(2, stampsTarget), 8) }).map((_, i, arr) => {
                        const isRewardSlot = i === arr.length - 1;
                        return (
                          <div
                            key={i}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-black border ${
                              isRewardSlot
                                ? isLightPreview
                                  ? 'bg-amber-50 border-amber-400 text-amber-700'
                                  : 'bg-amber-500/20 border-amber-400/70 text-amber-300'
                                : isLightPreview
                                ? 'bg-white border-slate-300 text-slate-500'
                                : 'bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                          >
                            {isRewardSlot ? '🎁' : i + 1}
                          </div>
                        );
                      })}
                    </div>
                    <p
                      className={`text-[11px] font-black ${
                        isLightPreview ? 'text-slate-700' : 'text-slate-200'
                      }`}
                    >
                      هدف البطاقة: {stampsTarget} أختام {stampsIcon} ← {stampsReward}
                    </p>
                  </div>
                )}

                {/* QR Box with Center Store Logo */}
                <div
                  className="p-4 bg-white rounded-3xl shadow-xl border-[3px]"
                  style={{ borderColor: secondaryColor }}
                >
                  <QRCodeSVG
                    value={customerUrl}
                    size={200}
                    level="H"
                    includeMargin={false}
                    imageSettings={
                      store.logo_url && !logoPreviewFailed
                        ? {
                            src: store.logo_url,
                            height: 42,
                            width: 42,
                            excavate: true,
                          }
                        : undefined
                    }
                  />
                </div>

                {/* Bottom Wallet Strip */}
                <div className="w-full space-y-2 pt-1">
                  <div
                    className={`w-full py-2.5 px-3 rounded-2xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 ${
                      isLightPreview ? 'bg-slate-900 text-white' : 'bg-slate-800 text-slate-100'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>بدون تطبيق • أضفها لـ Apple Wallet و Google Wallet في ثوانٍ</span>
                  </div>
                  <p
                    className={`text-[11px] font-mono truncate ${
                      isLightPreview ? 'text-slate-500' : 'text-slate-400'
                    }`}
                    dir="ltr"
                  >
                    {cleanDisplayUrl}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right / Controls Column */}
          <div className="lg:col-span-6 space-y-4">
            {/* Active Loyalty Mode Status */}
            <div className="px-4 py-3 rounded-2xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-400 font-bold">نظام المتجر النشط:</span>
              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 font-black">
                {mode === 'stamps'
                  ? `بطاقة أختام (${stampsTarget} أختام ${stampsIcon})`
                  : mode === 'cashback'
                  ? 'كاش باك'
                  : `نقاط (${pointsPerRiyal} ${pointsPerRiyal === 1 ? 'نقطة' : 'نقاط'}/ريال)`}
              </span>
            </div>

            {/* Theme Selector */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
              <label className="text-xs font-black text-white block">
                1. مظهر البوستر والستاند:
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPosterTheme('light')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black border transition flex items-center justify-center gap-1.5 ${
                    posterTheme === 'light'
                      ? 'bg-white text-slate-950 border-amber-400 shadow-lg'
                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <span>أبيض للطباعة 🖨️</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPosterTheme('dark')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black border transition flex items-center justify-center gap-1.5 ${
                    posterTheme === 'dark'
                      ? 'bg-slate-800 text-white border-emerald-400 shadow-lg'
                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <span>داكن فاخر ✨</span>
                </button>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-black text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>2. عبارات تحفيزية جاهزة (عمومية ودائمة):</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setHeadline(presets[0]?.headline || '');
                    setSubtitle(presets[0]?.subtitle || '');
                  }}
                  className="text-[11px] font-bold text-slate-400 hover:text-amber-300 flex items-center gap-1 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>استعادة الافتراضي</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {presets.map((preset) => {
                  const isActive =
                    headline === preset.headline && subtitle === preset.subtitle;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setHeadline(preset.headline);
                        setSubtitle(preset.subtitle);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                        isActive
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Text Editing */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 block">
                  العنوان الرئيسي:
                </label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={70}
                  className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white outline-none transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 block">
                  العبارة التحفيزية:
                </label>
                <textarea
                  rows={2}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  maxLength={140}
                  className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-xs font-medium text-white outline-none transition resize-none"
                />
              </div>

              {welcomeGiftBadge && (
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                    <Gift className="w-4 h-4 shrink-0" />
                    <span>إظهار شارة الهدية الترحيبية على البوستر</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={showWelcomeGift}
                    onChange={(e) => setShowWelcomeGift(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                  />
                </label>
              )}

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800 cursor-pointer">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
                  <Sparkles className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>إظهار تفاصيل النظام الحالي (أختام / نقاط / أرقام) على البوستر</span>
                </div>
                <input
                  type="checkbox"
                  checked={showModeDetails}
                  onChange={(e) => setShowModeDetails(e.target.checked)}
                  className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                />
              </label>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDownloadPng}
                className="py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition active:scale-95 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{isExporting ? 'جاري تجهيز الصورة...' : 'تحميل صورة البوستر (PNG)'}</span>
              </button>

              <button
                type="button"
                disabled={isPrinting}
                onClick={handlePrintPoster}
                className="py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition active:scale-95 disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                <span>{isPrinting ? 'جاري التجهيز للطباعة...' : 'طباعة كستاند كاشير 🖨️'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyUrl}
                className="py-2.5 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 flex items-center justify-center gap-2 transition"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-300">تم نسخ الرابط!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-300" />
                    <span>نسخ رابط البطاقة</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="py-2.5 px-4 rounded-2xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border border-emerald-500/30 font-bold text-xs flex items-center justify-center gap-2 transition"
              >
                <Send className="w-4 h-4" />
                <span>مشاركة عبر واتساب 📲</span>
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
