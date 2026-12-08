import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import {
  NotificationScope,
  getUnreadNotificationCount,
  subscribeToInboxUpdates,
  mergeCloudNotificationsIntoInbox,
  sendPortalNotification,
} from '../lib/notifications';
import { LoyaltyEvents, LoyaltyEventPayload } from '../lib/events';
import { LoyaltyService } from '../lib/supabase';
import { getActiveTenantConfig } from '../config/tenant';
import { NotificationCenterModal } from './NotificationCenterModal';

interface NotificationBellProps {
  portalName?: string;
  portalFilter?: string;
  storeId?: string;
  userPhone?: string;
  userId?: string;
  loyaltyMode?: 'points' | 'stamps' | 'cashback' | 'tiers';
  className?: string;
  buttonClassName?: string;
}

// Track recently processed realtime notification IDs across component re-renders to avoid double toast/sound
const processedBellEventIds = new Set<string>();

function normalizePhoneTail(phone?: string | null): string {
  if (!phone) return '';
  const arabic = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  const ascii = phone.replace(/[٠-٩۰۱۲۳۴۵۶۷۸۹]/g, (d) => String(arabic.indexOf(d) % 10));
  return ascii.replace(/\D/g, '').slice(-9);
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  portalName = 'المنصة',
  portalFilter,
  storeId,
  userPhone,
  userId,
  loyaltyMode,
  className = '',
  buttonClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    title: string;
    body: string;
  } | null>(null);
  const toastTimerRef = useRef<any>(null);

  const scope: NotificationScope = useMemo(
    () => ({
      portal: portalFilter,
      storeId,
      userPhone,
      userId,
    }),
    [portalFilter, storeId, userPhone, userId]
  );

  // 🔄 Initial + Focus + Periodic Cloud Synchronization of Inbox Notifications
  useEffect(() => {
    setUnreadCount(getUnreadNotificationCount(scope));
    const unsubscribeInbox = subscribeToInboxUpdates(() => {
      setUnreadCount(getUnreadNotificationCount(scope));
    }, scope);

    if (!portalFilter) {
      return () => unsubscribeInbox();
    }

    let cancelled = false;
    const syncFromCloud = async () => {
      if (cancelled) return;
      try {
        const tenantId = getActiveTenantConfig().tenantId;
        const rows = await LoyaltyService.getPortalNotificationsCloud({
          portal: portalFilter,
          storeId: storeId || null,
          targetId: userId || null,
          phone: userPhone || null,
          tenantId,
          limit: 50,
        });
        if (!cancelled && Array.isArray(rows) && rows.length > 0) {
          mergeCloudNotificationsIntoInbox(rows, scope);
        }
      } catch {}
    };

    syncFromCloud();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncFromCloud();
      }
    };
    window.addEventListener('focus', syncFromCloud);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const interval = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncFromCloud();
      }
    }, 120000);

    return () => {
      cancelled = true;
      unsubscribeInbox();
      window.removeEventListener('focus', syncFromCloud);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(interval);
    };
  }, [scope, portalFilter, storeId, userId, userPhone]);

  // ⚡ Cross-Portal Live Receiver for CUSTOM_NOTIFICATION events
  useEffect(() => {
    if (!portalFilter) return;

    const unsubscribeEvents = LoyaltyEvents.listen((event: LoyaltyEventPayload) => {
      if (event.type !== 'CUSTOM_NOTIFICATION') return;

      const tType = event.targetType || '';
      let matchesPortal = false;

      if (portalFilter === 'customer') {
        const sameStore = !storeId || !event.storeId || event.storeId === storeId || event.storeId === 'all' || event.storeId === 'global';
        if (sameStore) {
          if (tType === 'all_customers') {
            matchesPortal = true;
          } else if (tType === 'customer') {
            const pTail = normalizePhoneTail(userPhone);
            const evTail = normalizePhoneTail(event.phone);
            matchesPortal =
              Boolean(userId && event.targetId === userId) ||
              Boolean(pTail && evTail && pTail === evTail);
          }
        }
      } else if (portalFilter === 'store') {
        matchesPortal =
          tType === 'all_stores' ||
          tType === 'broadcast' ||
          (tType === 'store' && Boolean(storeId && (event.targetId === storeId || event.storeId === storeId)));
      } else if (portalFilter === 'cashier') {
        matchesPortal =
          tType === 'all_stores' ||
          tType === 'broadcast' ||
          ((tType === 'cashier' || tType === 'store') &&
            Boolean(storeId && (event.targetId === storeId || event.storeId === storeId)));
      } else if (portalFilter === 'partner') {
        matchesPortal =
          tType === 'all_partners' ||
          tType === 'broadcast' ||
          (tType === 'partner' && Boolean(userId && event.targetId === userId));
      } else if (portalFilter === 'super_admin') {
        matchesPortal = tType === 'super_admin' || tType === 'broadcast';
      }

      if (!matchesPortal) return;

      const dedupeKey = `${portalFilter}:${event.eventId || `${event.title}:${event.message}`}`;
      if (processedBellEventIds.has(dedupeKey)) return;
      processedBellEventIds.add(dedupeKey);
      if (processedBellEventIds.size > 150) {
        const first = processedBellEventIds.values().next().value;
        if (first) processedBellEventIds.delete(first);
      }

      const notifTitle = event.title || 'إشعار جديد 🔔';
      const notifBody = event.message || '';

      // CustomerWallet handles its own celebration modal & sound for customer portal;
      // for all other portals (store, cashier, partner, super_admin), dispatch full OS banner + sound + toast + inbox!
      if (portalFilter !== 'customer') {
        mergeCloudNotificationsIntoInbox(
          [
            {
              id: event.eventId || `notif_${Date.now()}`,
              title: notifTitle,
              body: notifBody,
              soundType: event.soundType || 'notification',
              targetType: tType,
              targetId: event.targetId,
              storeId: storeId || event.storeId,
              userId,
              portal: portalFilter,
              read: false,
              timestamp: new Date().toISOString(),
            },
          ],
          scope
        );

        sendPortalNotification({
          title: notifTitle,
          body: notifBody,
          soundType: event.soundType || 'notification',
          tag: `portal-${portalFilter}-${event.eventId || Date.now()}`,
        }).catch(() => {});

        setLiveToast({
          id: event.eventId || String(Date.now()),
          title: notifTitle,
          body: notifBody,
        });

        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setLiveToast(null);
        }, 7000);
      }
    });

    return () => {
      unsubscribeEvents();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [portalFilter, storeId, userId, userPhone, scope]);

  return (
    <>
      <div className={`relative inline-block ${className}`}>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className={`relative p-2 sm:p-2.5 rounded-2xl bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition shadow-md flex items-center justify-center ${buttonClassName}`}
          title="صندوق الإشعارات والتنبيهات"
        >
          <Bell className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
          {unreadCount > 0 && (
            <>
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black text-[10px] rounded-full flex items-center justify-center shadow-lg animate-pulse">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
              <span className="absolute -top-1 -right-1 w-[18px] h-[18px] bg-amber-400 rounded-full animate-ping opacity-60 pointer-events-none"></span>
            </>
          )}
        </button>
      </div>

      {liveToast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            onClick={() => {
              setLiveToast(null);
              setIsOpen(true);
            }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[9998] w-[92%] max-w-md bg-slate-900/95 backdrop-blur-xl border border-amber-500/40 rounded-2xl p-4 shadow-2xl shadow-amber-500/15 cursor-pointer animate-fade-in text-right"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-black text-white truncate">{liveToast.title}</p>
                <p className="text-[11px] text-slate-300 mt-1 line-clamp-2 leading-relaxed">{liveToast.body}</p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLiveToast(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
                title="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>,
          document.body
        )}

      <NotificationCenterModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        portalName={portalName}
        portalFilter={portalFilter}
        storeId={storeId}
        userPhone={userPhone}
        userId={userId}
        loyaltyMode={loyaltyMode}
      />
    </>
  );
};
