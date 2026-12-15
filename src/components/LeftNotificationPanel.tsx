import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileCheck2,
  Inbox,
  Mail,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import {
  buildLoginNotificationSummary,
  buildRoleLeftNotifications,
  type RoleLeftNotificationItem,
  type RoleNotifEventType,
  type RoleNotifTone,
} from '../utils/documentLogic';
import { useServerWibClock } from '../hooks/useServerWibClock';
import { formatWibCompactClock, formatWibDateTime, getWibDateKey } from '../utils/wibTime';
import {
  getBrowserNotifPermission,
  getNotificationPreferences,
  loadSeenNotificationIds,
  playNotifSound,
  saveSeenNotificationIds,
  sendBrowserNotificationIfEnabled,
  setLoginSummaryPopupEnabled,
  setNotifSoundEnabled,
  subscribeNotificationPrefs,
  toggleBrowserNotifPreference,
  unlockNotifAudio,
  type NotificationPreferences,
} from '../utils/notificationSound';
import {
  getZimbraEmailPrefs,
  mapRoleNotificationToEmailCategory,
  saveZimbraEmailPrefs,
  sendZimbraDigestEmail,
  sendZimbraEmailNotification,
  sendZimbraTestEmail,
  type EmailNotificationPrefs,
} from '../utils/emailNotificationClient';

export type LeftNotificationFilterKey = 'all' | RoleNotifEventType | 'review';

interface LeftNotificationPanelProps {
  panelOpen?: boolean;
  onPanelOpenChange?: (open: boolean) => void;
  onUnreadCountChange?: (count: number) => void;
  onBellPulse?: () => void;
}

interface IncomingToastPayload {
  id: string;
  items: RoleLeftNotificationItem[];
  receivedAtLabel: string;
  hasUrgentExpiry: boolean;
}

const AUTO_DISMISS_MS = 10_000;
const HIGHLIGHT_DURATION_MS = 3_600;
const DISMISSED_STORAGE_PREFIX = 'sikendi_left_notif_dismissed_v1_';

function loadDismissedLeftIds(userId: string): string[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(`${DISMISSED_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedLeftIds(userId: string, ids: string[]): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${DISMISSED_STORAGE_PREFIX}${userId}`,
      JSON.stringify(ids.slice(-300))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function getToneVisuals(
  tone: RoleNotifTone,
  eventType: RoleNotifEventType,
  eventBadgeLabel?: string
) {
  if (eventType === 'dikembalikan') {
    return {
      iconWrap: 'bg-[#FAD8BF] text-[#C2410C]',
      badge: 'bg-[#FFFFFF] text-[#9A3412] border-[#F0BC94]',
      rowBg: 'bg-[#FFEFE3] hover:bg-[#FCE3D0]',
      unseenBorder: 'border-l-[#EA580C]',
      readBorder: 'border-l-[#F2C39F]',
      dot: 'bg-[#EA580C]',
      accentText: 'text-[#C2410C]',
    };
  }

  if (eventType === 'disetujui') {
    return {
      iconWrap: 'bg-[#C8ECD9] text-[#007A2E]',
      badge: 'bg-[#FFFFFF] text-[#007A2E] border-[#A7DEC0]',
      rowBg: 'bg-[#E6F6EE] hover:bg-[#D6F0E3]',
      unseenBorder: 'border-l-[#00A63E]',
      readBorder: 'border-l-[#A7DEC0]',
      dot: 'bg-[#00A63E]',
      accentText: 'text-[#007A2E]',
    };
  }

  if (eventType === 'expiry') {
    if (eventBadgeLabel === 'Review Tahunan') {
      return {
        iconWrap: 'bg-[#CFE2F7] text-[#005B94]',
        badge: 'bg-[#FFFFFF] text-[#004E82] border-[#B6D2F0]',
        rowBg: 'bg-[#E8F1FB] hover:bg-[#DCEAF9]',
        unseenBorder: 'border-l-[#0065A4]',
        readBorder: 'border-l-[#B6D2F0]',
        dot: 'bg-[#0065A4]',
        accentText: 'text-[#005B94]',
      };
    }

    const isExpired =
      eventBadgeLabel === 'Expired' || (eventBadgeLabel === undefined && tone === 'red');
    if (isExpired) {
      return {
        iconWrap: 'bg-[#F9D2D2] text-[#B91C1C]',
        badge: 'bg-[#FFFFFF] text-[#B91C1C] border-[#F3B4B4]',
        rowBg: 'bg-[#FDECEC] hover:bg-[#FADADA]',
        unseenBorder: 'border-l-[#DC2626]',
        readBorder: 'border-l-[#F5B5B5]',
        dot: 'bg-[#DC2626]',
        accentText: 'text-[#B91C1C]',
      };
    }

    return {
      iconWrap: 'bg-[#FBE4B4] text-[#B45309]',
      badge: 'bg-[#FFFFFF] text-[#92400E] border-[#E8C57B]',
      rowBg: 'bg-[#FFF4DD] hover:bg-[#FCEAC6]',
      unseenBorder: 'border-l-[#D97706]',
      readBorder: 'border-l-[#EED096]',
      dot: 'bg-[#D97706]',
      accentText: 'text-[#B45309]',
    };
  }

  // Perlu review, perlu persetujuan (perlu_acc), dan dokumen masuk (masuk)
  return {
    iconWrap: 'bg-[#CFE2F7] text-[#005B94]',
    badge: 'bg-[#FFFFFF] text-[#004E82] border-[#B6D2F0]',
    rowBg: 'bg-[#E8F1FB] hover:bg-[#DCEAF9]',
    unseenBorder: 'border-l-[#0065A4]',
    readBorder: 'border-l-[#B6D2F0]',
    dot: 'bg-[#0065A4]',
    accentText: 'text-[#005B94]',
  };
}

function renderEventIcon(eventType: RoleNotifEventType, className = 'w-3.5 h-3.5') {
  switch (eventType) {
    case 'masuk':
      return <Inbox className={className} />;
    case 'perlu_acc':
      return <FileCheck2 className={className} />;
    case 'dikembalikan':
      return <RotateCcw className={className} />;
    case 'disetujui':
      return <CheckCircle2 className={className} />;
    case 'expiry':
    default:
      return <AlertTriangle className={className} />;
  }
}

function getMergedToastHeadline(items: RoleLeftNotificationItem[]): string {
  const count = items.length;
  const types = new Set(items.map((item) => item.eventType));
  if (types.size === 1) {
    const only = items[0].eventType;
    if (only === 'masuk') return `${count} dokumen baru masuk`;
    if (only === 'perlu_acc') return `${count} dokumen perlu persetujuan Anda`;
    if (only === 'dikembalikan') return `${count} dokumen dikembalikan`;
    if (only === 'disetujui') return `${count} dokumen disetujui QR`;
    if (only === 'expiry') return `${count} peringatan masa berlaku dokumen`;
  }
  return `${count} notifikasi dokumen baru`;
}

function getMergedToastTone(items: RoleLeftNotificationItem[]): {
  tone: RoleNotifTone;
  eventType: RoleNotifEventType;
} {
  if (items.some((i) => i.isUrgentExpiry)) return { tone: 'red', eventType: 'expiry' };
  if (items.some((i) => i.eventType === 'dikembalikan')) {
    return { tone: 'orange', eventType: 'dikembalikan' };
  }
  if (items.every((i) => i.eventType === 'disetujui')) {
    return { tone: 'green', eventType: 'disetujui' };
  }
  if (items.every((i) => i.eventType === 'perlu_acc')) {
    return { tone: 'blue', eventType: 'perlu_acc' };
  }
  return { tone: 'blue', eventType: 'masuk' };
}

function getActorPrefix(eventType: RoleNotifEventType): string {
  if (eventType === 'dikembalikan') return 'Oleh';
  if (eventType === 'disetujui') return 'Disetujui';
  return 'Dari';
}

export const LeftNotificationPanel: React.FC<LeftNotificationPanelProps> = ({
  panelOpen: controlledPanelOpen,
  onPanelOpenChange,
  onUnreadCountChange,
  onBellPulse,
}) => {
  const {
    currentUser,
    visibleDocuments,
    workflowNotifications,
    numberingRequests,
    notificationSettings,
    syncConfig,
    openDocumentById,
    jumpToDocuments,
    setActiveModule,
    addToast,
  } = useAppStore();

  // B1: Bottom-left panel ALWAYS starts closed so top-right summary card is the sole first entry.
  const [internalPanelOpen, setInternalPanelOpen] = useState(false);
  const panelOpen = controlledPanelOpen ?? internalPanelOpen;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [seenIds, setSeenIds] = useState<string[]>([]);
  const [kindFilter, setKindFilter] = useState<LeftNotificationFilterKey>('all');
  const [prefs, setPrefs] = useState<NotificationPreferences>(() => getNotificationPreferences());
  const [emailPrefs, setEmailPrefs] = useState<EmailNotificationPrefs>(() => getZimbraEmailPrefs());
  const [sendingEmailAction, setSendingEmailAction] = useState<'test' | 'digest' | null>(null);
  const [emailStatusNote, setEmailStatusNote] = useState<string>('');
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotifPermission()
  );
  const [showLoginSummaryToast, setShowLoginSummaryToast] = useState(false);
  const [incomingToast, setIncomingToast] = useState<IncomingToastPayload | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [localBellShaking, setLocalBellShaking] = useState(false);

  const serverNow = useServerWibClock();
  const wibDateKey = getWibDateKey(serverNow);

  const initializedUserIdRef = useRef<string | null>(null);
  const prevNotifIdsRef = useRef<Set<string>>(new Set());
  const incomingTimerRef = useRef<number | null>(null);
  const loginTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const bellShakeTimerRef = useRef<number | null>(null);
  const panelOpenRef = useRef<boolean>(panelOpen);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  panelOpenRef.current = panelOpen;

  const setPanelOpenState = useCallback(
    (next: boolean) => {
      if (controlledPanelOpen === undefined) {
        setInternalPanelOpen(next);
      }
      onPanelOpenChange?.(next);
    },
    [controlledPanelOpen, onPanelOpenChange]
  );

  // Sync sound & notification preference changes across components
  useEffect(() => {
    const sync = () => {
      setPrefs(getNotificationPreferences());
      setBrowserPerm(getBrowserNotifPermission());
    };
    return subscribeNotificationPrefs(sync);
  }, []);

  const triggerBellPulse = useCallback(() => {
    onBellPulse?.();
    setLocalBellShaking(true);
    if (bellShakeTimerRef.current) {
      window.clearTimeout(bellShakeTimerRef.current);
    }
    bellShakeTimerRef.current = window.setTimeout(() => {
      setLocalBellShaking(false);
    }, 850);
  }, [onBellPulse]);

  const clearToastTimers = useCallback(() => {
    if (incomingTimerRef.current) {
      window.clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = null;
    }
    if (loginTimerRef.current) {
      window.clearTimeout(loginTimerRef.current);
      loginTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearToastTimers();
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (bellShakeTimerRef.current) window.clearTimeout(bellShakeTimerRef.current);
    };
  }, [clearToastTimers]);

  // B1: Mutual exclusion — whenever bottom-left panel opens, immediately hide any top-right cards.
  useEffect(() => {
    if (panelOpen) {
      clearToastTimers();
      setShowLoginSummaryToast(false);
      setIncomingToast(null);
    }
  }, [panelOpen, clearToastTimers]);

  const allRoleNotifications = useMemo(() => {
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return buildRoleLeftNotifications(
      visibleDocuments,
      currentUser,
      refDate,
      workflowNotifications,
      numberingRequests,
      notificationSettings.nearExpiryDays
    );
  }, [
    visibleDocuments,
    currentUser,
    wibDateKey,
    workflowNotifications,
    numberingRequests,
    notificationSettings.nearExpiryDays,
  ]);

  const activeNotifications = useMemo(() => {
    const dismissedSet = new Set(dismissedIds);
    return allRoleNotifications.filter((n) => !dismissedSet.has(n.id));
  }, [allRoleNotifications, dismissedIds]);

  const seenSet = useMemo(() => new Set(seenIds), [seenIds]);

  const unseenCount = useMemo(
    () => activeNotifications.filter((n) => !seenSet.has(n.id)).length,
    [activeNotifications, seenSet]
  );

  // Sync unread count to LayoutShell (top-bar bell badge & browser tab title)
  useEffect(() => {
    onUnreadCountChange?.(unseenCount);
  }, [unseenCount, onUnreadCountChange]);

  const filterCounts = useMemo(() => {
    let masuk = 0;
    let perlu_acc = 0;
    let dikembalikan = 0;
    let disetujui = 0;
    let review = 0;
    let expiry = 0;
    for (const item of activeNotifications) {
      if (item.kind === 'review') review += 1;
      if (item.kind === 'expiry') expiry += 1;
      if (item.eventType === 'masuk') masuk += 1;
      if (item.eventType === 'perlu_acc') perlu_acc += 1;
      if (item.eventType === 'dikembalikan') dikembalikan += 1;
      if (item.eventType === 'disetujui') disetujui += 1;
    }
    return {
      all: activeNotifications.length,
      masuk,
      perlu_acc,
      dikembalikan,
      disetujui,
      review,
      expiry,
    };
  }, [activeNotifications]);

  const displayedItems = useMemo(() => {
    if (kindFilter === 'all') return activeNotifications;
    if (kindFilter === 'review') return activeNotifications.filter((n) => n.kind === 'review');
    return activeNotifications.filter((n) => n.eventType === kindFilter);
  }, [activeNotifications, kindFilter]);

  const loginSummary = useMemo(
    () => buildLoginNotificationSummary(activeNotifications, currentUser),
    [activeNotifications, currentUser]
  );

  const highlightAndScrollItems = useCallback((ids: string[]) => {
    const validIds = ids.filter(Boolean);
    if (validIds.length === 0) return;

    setHighlightedIds(validIds);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedIds([]);
    }, HIGHLIGHT_DURATION_MS);

    const firstId = validIds[0];
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = itemRefs.current[firstId];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 60);
    });
  }, []);

  // Reset session state & show ONLY top-right login summary card once when user signs in
  useEffect(() => {
    if (!currentUser?.id) {
      initializedUserIdRef.current = null;
      prevNotifIdsRef.current = new Set();
      clearToastTimers();
      setShowLoginSummaryToast(false);
      setIncomingToast(null);
      setHighlightedIds([]);
      return;
    }

    if (initializedUserIdRef.current === currentUser.id) return;

    initializedUserIdRef.current = currentUser.id;
    clearToastTimers();
    setPanelOpenState(false); // B1: Always start closed on login
    setSettingsOpen(false);
    setDismissedIds(loadDismissedLeftIds(currentUser.id));
    setKindFilter('all');
    setIncomingToast(null);
    setHighlightedIds([]);
    setSeenIds(loadSeenNotificationIds(currentUser.id));

    const initialIds = new Set(allRoleNotifications.map((n) => n.id));
    prevNotifIdsRef.current = initialIds;

    if (allRoleNotifications.length > 0) {
      const summary = buildLoginNotificationSummary(allRoleNotifications, currentUser);
      if (getNotificationPreferences().loginPopupEnabled) {
        setShowLoginSummaryToast(true);
        // B5: Auto-hide after ~10s EXCEPT when Expired or H-1 Bulan is present
        if (!summary.hasUrgentExpiry) {
          loginTimerRef.current = window.setTimeout(() => {
            setShowLoginSummaryToast(false);
          }, AUTO_DISMISS_MS);
        }
      } else {
        setShowLoginSummaryToast(false);
      }
      playNotifSound(summary.soundType);
      triggerBellPulse();
    } else {
      setShowLoginSummaryToast(false);
    }
  }, [currentUser, allRoleNotifications, triggerBellPulse, clearToastTimers, setPanelOpenState]);

  // Detect newly incoming documents / stage transitions / newly expired items while logged in
  useEffect(() => {
    if (!currentUser?.id) return;
    if (initializedUserIdRef.current !== currentUser.id) return;

    const prevIds = prevNotifIdsRef.current;
    const newlyArrived = allRoleNotifications.filter((n) => !prevIds.has(n.id));
    prevNotifIdsRef.current = new Set(allRoleNotifications.map((n) => n.id));

    if (newlyArrived.length === 0) return;

    const hasUrgentExpiry = newlyArrived.some((item) => item.isUrgentExpiry);
    const soundType = newlyArrived.some((item) => item.soundType === 'penting')
      ? 'penting'
      : 'biasa';
    playNotifSound(soundType);
    triggerBellPulse();

    // Optional Browser Notification API (only when explicitly enabled by user)
    if (newlyArrived.length === 1) {
      const first = newlyArrived[0];
      sendBrowserNotificationIfEnabled(
        `${first.eventBadgeLabel} · Unit ${first.unit}`,
        first.notificationText
      );
    } else {
      sendBrowserNotificationIfEnabled(
        getMergedToastHeadline(newlyArrived),
        `Terdapat ${newlyArrived.length} notifikasi dokumen baru di QR Portal MHKN.`
      );
    }

    // Auto-forward newly arrived notifications to Zimbra email (deduplicated per WIB date & item ID)
    if (emailPrefs.enabled && currentUser) {
      const first = newlyArrived[0];
      const emailCategory =
        newlyArrived.length === 1 ? mapRoleNotificationToEmailCategory(first) : 'digest';
      const dedupeKey = `${wibDateKey}::arrival::${newlyArrived
        .map((i) => i.id)
        .sort()
        .join(',')}`;
      void sendZimbraEmailNotification({
        category: emailCategory,
        headline:
          newlyArrived.length === 1
            ? `${first.eventBadgeLabel}: ${first.docTitle}`
            : getMergedToastHeadline(newlyArrived),
        summaryText:
          newlyArrived.length === 1
            ? first.notificationText
            : `Terdapat ${newlyArrived.length} notifikasi dokumen baru pada SiKENDI MHKN untuk perhatian ${currentUser.name} (${currentUser.title}).`,
        items: newlyArrived.map((item) => ({
          docNumber: item.docNumber,
          docTitle: item.docTitle,
          unit: item.unit,
          statusLabel: item.eventBadgeLabel || item.statusLabel,
          actorName: item.actorName,
          detail: item.notificationText,
        })),
        actorName: currentUser.name,
        actorRole: currentUser.role,
        actorUnit: currentUser.unit,
        webAppUrl: syncConfig.webAppUrl || undefined,
        dedupeKey,
      }).catch(() => {
        // Non-fatal background notification
      });
    }

    // B1: If bottom-left panel is already open, NEVER show top-right card; highlight in-panel instead.
    if (panelOpenRef.current) {
      setKindFilter('all');
      highlightAndScrollItems(newlyArrived.map((i) => i.id));
      return;
    }

    // Merge into single top-right summary card (closing login toast if still visible)
    setShowLoginSummaryToast(false);
    if (loginTimerRef.current) {
      window.clearTimeout(loginTimerRef.current);
      loginTimerRef.current = null;
    }

    const receivedAtLabel = formatWibCompactClock(new Date());
    setIncomingToast((prev) => {
      const mergedMap = new Map<string, RoleLeftNotificationItem>();
      for (const item of newlyArrived) {
        mergedMap.set(item.id, item);
      }
      if (prev) {
        for (const existing of prev.items) {
          if (!mergedMap.has(existing.id)) {
            mergedMap.set(existing.id, existing);
          }
        }
      }
      const mergedItems = Array.from(mergedMap.values());
      return {
        id: `inc-${Date.now()}`,
        items: mergedItems,
        receivedAtLabel,
        hasUrgentExpiry: hasUrgentExpiry || Boolean(prev?.hasUrgentExpiry),
      };
    });

    if (incomingTimerRef.current) {
      window.clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = null;
    }
    // B5: Auto-hide after ~10s EXCEPT when containing Expired or H-1 Bulan
    if (!hasUrgentExpiry) {
      incomingTimerRef.current = window.setTimeout(() => {
        setIncomingToast(null);
      }, AUTO_DISMISS_MS);
    }
  }, [
    allRoleNotifications,
    currentUser,
    emailPrefs.enabled,
    syncConfig.webAppUrl,
    wibDateKey,
    triggerBellPulse,
    highlightAndScrollItems,
  ]);

  // Daily deduplicated Zimbra priority digest for active Expired, Near-Expired, Perlu Review,
  // Dokumen Masuk, and Waiting Approval (Kadep / Kadiv / Admin QR) notifications
  useEffect(() => {
    if (!currentUser || !emailPrefs.enabled || activeNotifications.length === 0) return;
    const priorityItems = activeNotifications.filter(
      (item) =>
        item.eventType === 'expiry' ||
        item.eventType === 'masuk' ||
        item.eventType === 'perlu_acc' ||
        item.kind === 'review'
    );
    if (priorityItems.length === 0) return;

    const digestSig = priorityItems
      .slice(0, 15)
      .map((i) => i.id)
      .sort()
      .join('|');
    const dedupeKey = `${wibDateKey}::daily_digest::${currentUser.role}::${digestSig}`;

    void sendZimbraDigestEmail({
      notifications: priorityItems,
      actorName: currentUser.name,
      actorRole: currentUser.role,
      actorUnit: currentUser.unit,
      webAppUrl: syncConfig.webAppUrl || undefined,
      dedupeKey,
    }).catch(() => {
      // Non-fatal background sync
    });
  }, [activeNotifications, currentUser, emailPrefs.enabled, syncConfig.webAppUrl, wibDateKey]);

  if (!currentUser) {
    return null;
  }

  const markItemSeen = (id: string) => {
    if (!currentUser?.id) return;
    setSeenIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      saveSeenNotificationIds(currentUser.id, next);
      return next;
    });
  };

  const markAllVisibleSeen = () => {
    if (!currentUser?.id) return;
    setSeenIds((prev) => {
      const merged = Array.from(new Set([...prev, ...activeNotifications.map((n) => n.id)]));
      saveSeenNotificationIds(currentUser.id, merged);
      return merged;
    });
  };

  const handleDismissItem = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    markItemSeen(id);
    setDismissedIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      if (currentUser?.id) {
        saveDismissedLeftIds(currentUser.id, next);
      }
      return next;
    });
  };

  // B1: Clicking "Lihat" on top-right card closes top-right card, opens bottom-left panel,
  // and scrolls to + highlights relevant notification(s) WITHOUT playing sound.
  const handleOpenPanelFromToast = (targetIds: string[]) => {
    clearToastTimers();
    setShowLoginSummaryToast(false);
    setIncomingToast(null);
    setKindFilter('all');
    setPanelOpenState(true);
    highlightAndScrollItems(targetIds);
  };

  const handleCloseIncomingToast = () => {
    if (incomingTimerRef.current) {
      window.clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = null;
    }
    setIncomingToast(null);
  };

  const handleCloseLoginToast = () => {
    if (loginTimerRef.current) {
      window.clearTimeout(loginTimerRef.current);
      loginTimerRef.current = null;
    }
    setShowLoginSummaryToast(false);
  };

  const handleNavigate = (item: RoleLeftNotificationItem) => {
    markItemSeen(item.id);
    if (item.targetSubTab === 'review_dokumen' || item.eventBadgeLabel === 'Review Tahunan') {
      setActiveModule('review_dokumen');
    } else if (item.targetSubTab === 'input') {
      jumpToDocuments('input');
    } else if (item.targetSubTab === 'files') {
      openDocumentById(item.docId);
    } else if (item.targetSubTab === 'revisions') {
      jumpToDocuments('revisions', undefined, item.docId);
    } else {
      jumpToDocuments('approvals', undefined, item.docId);
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setPanelOpenState(false);
    }
  };

  const handleToggleSound = () => {
    const next = !prefs.soundEnabled;
    setNotifSoundEnabled(next);
    if (next) {
      void unlockNotifAudio(false);
    }
  };

  const handleToggleLoginPopup = () => {
    setLoginSummaryPopupEnabled(!prefs.loginPopupEnabled);
  };

  const handleToggleBrowserNotif = async () => {
    await toggleBrowserNotifPreference(!prefs.browserNotifEnabled);
  };

  const handleEnableBlockedAudio = () => {
    void unlockNotifAudio(true);
  };

  const roleHeaderScopeLabel =
    currentUser.role === 'admin_qr'
      ? 'Seluruh Unit · Admin QR'
      : currentUser.role === 'direktur'
      ? 'Seluruh Unit · Direktur'
      : currentUser.role === 'kadiv'
      ? `Kadiv · ${currentUser.managedUnits?.length ?? 1} Unit`
      : currentUser.role === 'kadep'
      ? `Kadep · ${currentUser.managedUnits?.length ?? 1} Unit`
      : `Kanit · Unit ${currentUser.unit}`;

  const canShowTopRightIncoming = !panelOpen && incomingToast !== null;
  const canShowTopRightLoginSummary =
    !panelOpen && !incomingToast && showLoginSummaryToast && activeNotifications.length > 0;

  const loginToastTone: { tone: RoleNotifTone; eventType: RoleNotifEventType } =
    activeNotifications.length === 1
      ? { tone: activeNotifications[0].tone, eventType: activeNotifications[0].eventType }
      : getMergedToastTone(activeNotifications);

  const filterTabs: Array<{ key: LeftNotificationFilterKey; label: string; count: number }> = [
    { key: 'all', label: 'Semua', count: filterCounts.all },
    { key: 'masuk', label: 'Masuk', count: filterCounts.masuk },
    { key: 'perlu_acc', label: 'Perlu ACC', count: filterCounts.perlu_acc },
    { key: 'dikembalikan', label: 'Dikembalikan', count: filterCounts.dikembalikan },
    { key: 'disetujui', label: 'Disetujui', count: filterCounts.disetujui },
    { key: 'review', label: 'Review', count: filterCounts.review },
    { key: 'expiry', label: 'Expired', count: filterCounts.expiry },
  ];

  const loginHighlightTargets = useMemo(() => {
    const unread = activeNotifications.filter((n) => !seenSet.has(n.id));
    const source = unread.length > 0 ? unread : activeNotifications;
    return source.slice(0, 3).map((n) => n.id);
  }, [activeNotifications, seenSet]);

  return (
    <>
      {/* B1 & B5: Top-Right Summary Card — NEVER shown while bottom-left panel is open */}
      {canShowTopRightIncoming || canShowTopRightLoginSummary || prefs.audioBlocked ? (
        <div
          aria-live="polite"
          className="fixed top-[68px] lg:top-[84px] right-3 sm:right-5 z-[70] w-[calc(100vw-24px)] max-w-[380px] sm:w-[380px] flex flex-col gap-2.5 pointer-events-none"
        >
          {/* Incoming New Document / Stage-Transition Summary Card */}
          {canShowTopRightIncoming && incomingToast && (
            <div
              role="status"
              className="pointer-events-auto rounded-[20px] border border-[#DCE6F1] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(15,40,80,0.15)] p-3.5 space-y-2"
            >
              {incomingToast.items.length === 1 ? (
                (() => {
                  const docItem = incomingToast.items[0];
                  const vis = getToneVisuals(
                    docItem.tone,
                    docItem.eventType,
                    docItem.eventBadgeLabel
                  );
                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${vis.iconWrap}`}
                          >
                            {renderEventIcon(docItem.eventType)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${vis.badge}`}
                              >
                                {docItem.eventBadgeLabel}
                              </span>
                              <span className="font-mono text-[10px] text-[#5B6B80]">
                                {formatWibDateTime(docItem.timestamp)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-bold text-[#12263F] leading-snug line-clamp-2">
                              {docItem.docTitle}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCloseIncomingToast}
                          aria-label="Tutup pemberitahuan dokumen baru"
                          className="p-1 rounded-full text-[#5B6B80] hover:text-[#12263F] hover:bg-[#EEF4FA] transition-colors shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="pl-9 space-y-1">
                        <p className="text-[11px] text-[#5B6B80]">
                          {docItem.docCategoryLabel} · Unit {docItem.unit}
                          {docItem.actorName ? (
                            <>
                              {' '}
                              ·{' '}
                              <span className="font-semibold text-[#12263F]">
                                {getActorPrefix(docItem.eventType)}: {docItem.actorName}
                              </span>
                            </>
                          ) : null}
                        </p>
                        {docItem.noteSummary && (
                          <p className="text-[11px] text-[#7A4B00] bg-[#FFF4DD] border border-[#E8C57B] rounded-xl px-2.5 py-1 leading-snug line-clamp-2">
                            Catatan: {docItem.noteSummary}
                          </p>
                        )}
                        <div className="pt-1 flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-[#5B6B80] truncate">
                            {docItem.stageLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleOpenPanelFromToast([docItem.id])}
                            className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] hover:bg-[#00548A] px-3.5 py-1 text-[11px] font-bold text-white shadow-xs transition-colors shrink-0"
                          >
                            <span>Lihat</span>
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()
              ) : (
                (() => {
                  const merged = getMergedToastTone(incomingToast.items);
                  const vis = getToneVisuals(merged.tone, merged.eventType);
                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${vis.iconWrap}`}
                          >
                            <BellRing className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-[#12263F]">
                                {getMergedToastHeadline(incomingToast.items)}
                              </p>
                              <span className="font-mono text-[10px] text-[#5B6B80]">
                                {incomingToast.receivedAtLabel}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#5B6B80] line-clamp-2">
                              {incomingToast.items
                                .slice(0, 2)
                                .map((i) => `${i.docTitle} (${i.unit})`)
                                .join(' · ')}
                              {incomingToast.items.length > 2
                                ? ` +${incomingToast.items.length - 2} lainnya`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCloseIncomingToast}
                          aria-label="Tutup pemberitahuan dokumen baru"
                          className="p-1 rounded-full text-[#5B6B80] hover:text-[#12263F] hover:bg-[#EEF4FA] transition-colors shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="pl-9 flex items-center justify-between gap-2">
                        <span className="text-[10.5px] text-[#5B6B80] truncate">
                          {roleHeaderScopeLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenPanelFromToast(incomingToast.items.map((i) => i.id))
                          }
                          className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] hover:bg-[#00548A] px-3.5 py-1 text-[11px] font-bold text-white shadow-xs transition-colors shrink-0"
                        >
                          <span>Lihat</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </>
                  );
                })()
              )}
            </div>
          )}

          {/* Login / Account Open Summary Card (single card when first opening account) */}
          {canShowTopRightLoginSummary &&
            (() => {
              const singleItem =
                activeNotifications.length === 1 ? activeNotifications[0] : null;
              const vis = getToneVisuals(
                loginToastTone.tone,
                loginToastTone.eventType,
                singleItem?.eventBadgeLabel
              );
              return (
                <div
                  role="status"
                  className="pointer-events-auto rounded-[20px] border border-[#DCE6F1] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(15,40,80,0.15)] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${vis.iconWrap}`}
                      >
                        {singleItem
                          ? renderEventIcon(singleItem.eventType)
                          : loginSummary.hasUrgentExpiry
                          ? <AlertTriangle className="w-3.5 h-3.5" />
                          : <Bell className="w-3.5 h-3.5" />}
                      </span>
                      <div className="min-w-0">
                        {singleItem ? (
                          <>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${vis.badge}`}
                              >
                                {singleItem.eventBadgeLabel}
                              </span>
                              <span className="font-mono text-[10px] text-[#5B6B80]">
                                {formatWibDateTime(singleItem.timestamp)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs font-bold text-[#12263F] leading-snug line-clamp-2">
                              {singleItem.docTitle}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#5B6B80]">
                              {singleItem.docCategoryLabel} · Unit {singleItem.unit}
                              {singleItem.actorName
                                ? ` · ${getActorPrefix(singleItem.eventType)}: ${singleItem.actorName}`
                                : ''}
                            </p>
                            {singleItem.noteSummary && (
                              <p className="mt-1 text-[11px] text-[#7A4B00] bg-[#FFF4DD] border border-[#E8C57B] rounded-xl px-2.5 py-1 leading-snug line-clamp-2">
                                Catatan: {singleItem.noteSummary}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-[#12263F]">
                                {loginSummary.headline}
                              </p>
                              <span className="font-mono text-[10px] text-[#5B6B80]">
                                {formatWibCompactClock(serverNow)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#5B6B80] leading-relaxed">
                              {loginSummary.message}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCloseLoginToast}
                      aria-label="Tutup ringkasan notifikasi"
                      className="p-1 rounded-full text-[#5B6B80] hover:text-[#12263F] hover:bg-[#EEF4FA] transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="pl-9 flex flex-wrap items-center justify-between gap-2">
                    {prefs.audioBlocked ? (
                      <button
                        type="button"
                        onClick={handleEnableBlockedAudio}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#92400E] hover:text-[#78350F] underline underline-offset-2"
                      >
                        <Volume2 className="w-3 h-3 shrink-0" />
                        <span>Klik di sini untuk mengaktifkan suara notifikasi</span>
                      </button>
                    ) : (
                      <span className="text-[10.5px] text-[#5B6B80]">{roleHeaderScopeLabel}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenPanelFromToast(loginHighlightTargets)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#0065A4] hover:bg-[#00548A] px-3.5 py-1 text-[11px] font-bold text-white shadow-xs transition-colors shrink-0"
                    >
                      <span>Lihat</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* Standalone Audio Unlock Nudge if blocked and Login Summary Card is not showing */}
          {prefs.audioBlocked && !canShowTopRightLoginSummary && (
            <button
              type="button"
              onClick={handleEnableBlockedAudio}
              className="pointer-events-auto self-end inline-flex items-center gap-1.5 rounded-full border border-[#E8C57B] bg-[#FFF4DD] px-3.5 py-1.5 text-[11px] font-semibold text-[#7A4B00] shadow-[0_8px_24px_rgba(15,40,80,0.15)] hover:bg-[#FCEAC6] transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
              <span>Klik di sini untuk mengaktifkan suara notifikasi</span>
            </button>
          )}
        </div>
      ) : null}

      {/* B1 & B6: Bottom-Left Notification Panel (starts closed; badge follows unread count) */}
      {(activeNotifications.length > 0 || panelOpen) &&
        (!panelOpen ? (
          <button
            type="button"
            onClick={() => setPanelOpenState(true)}
            aria-label={`Buka panel notifikasi dokumen (${unseenCount} belum dibaca)`}
            className="fixed left-3 lg:left-[292px] bottom-[70px] lg:bottom-4 z-[60] max-w-[calc(100vw-24px)] inline-flex items-center gap-2 rounded-full border border-[#DCE6F1] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#12263F] shadow-[0_8px_24px_rgba(15,40,80,0.15)] hover:bg-[#F4F8FD] transition-colors"
          >
            <Bell
              className={`w-3.5 h-3.5 text-[#0065A4] ${localBellShaking ? 'animate-bell-ring' : ''}`}
            />
            <span>Notifikasi</span>
            {unseenCount > 0 && (
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold tabular-nums inline-flex items-center justify-center">
                {unseenCount > 99 ? '99+' : unseenCount}
              </span>
            )}
          </button>
        ) : (
          <aside
            aria-label="Panel Notifikasi Dokumen"
            className="fixed left-3 lg:left-[292px] bottom-[70px] lg:bottom-4 z-[65] w-[calc(100vw-24px)] max-w-[370px] sm:w-[370px] max-h-[min(460px,calc(100dvh-150px))] flex flex-col rounded-[22px] border border-[#DCE6F1] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(15,40,80,0.15)] overflow-hidden"
          >
            {/* Header + Speaker Toggle + Quick Settings Toggle + Close X */}
            <div className="px-3.5 py-2.5 bg-[#0065A4] text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-full bg-[#005187] flex items-center justify-center shrink-0">
                  <Bell
                    className={`w-3.5 h-3.5 text-white ${localBellShaking ? 'animate-bell-ring' : ''}`}
                  />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold leading-tight truncate text-white">
                    Notifikasi Dokumen
                  </p>
                  <p className="text-[10px] text-[#DCEEFB] truncate">{roleHeaderScopeLabel}</p>
                </div>
                {unseenCount > 0 && (
                  <span
                    title={`${unseenCount} belum dibaca dari ${activeNotifications.length} aktif`}
                    className="ml-0.5 min-w-[20px] h-5 px-1.5 rounded-full bg-[#FFFFFF] text-[#0065A4] font-mono text-[10px] font-extrabold tabular-nums inline-flex items-center justify-center shrink-0"
                  >
                    {unseenCount}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {unseenCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllVisibleSeen}
                    title="Tandai semua sudah dibaca"
                    className="rounded-full bg-[#005187] hover:bg-[#004473] px-2 py-0.5 text-[10px] font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    Tandai dibaca
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleSound}
                  aria-label={
                    prefs.soundEnabled
                      ? 'Senyapkan suara notifikasi'
                      : 'Aktifkan suara notifikasi'
                  }
                  title={
                    prefs.soundEnabled ? 'Suara notifikasi aktif' : 'Suara notifikasi senyap'
                  }
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                    prefs.soundEnabled
                      ? 'bg-[#005187] hover:bg-[#004473] text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {prefs.soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  aria-label="Pengaturan ringkas notifikasi"
                  aria-expanded={settingsOpen}
                  title="Pengaturan notifikasi"
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                    settingsOpen
                      ? 'bg-[#FFFFFF] text-[#0065A4]'
                      : 'bg-[#005187] hover:bg-[#004473] text-white'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setPanelOpenState(false)}
                  aria-label="Tutup panel notifikasi"
                  title="Tutup panel notifikasi"
                  className="w-6 h-6 rounded-full bg-[#005187] hover:bg-[#004473] flex items-center justify-center text-white transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Compact Settings Drawer inside Notification Panel */}
            {settingsOpen && (
              <div className="px-3.5 py-2.5 bg-[#F4F8FD] border-b border-[#DCE6F1] space-y-2 text-[11px] shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#12263F]">Suara notifikasi</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.soundEnabled}
                    onClick={handleToggleSound}
                    className={`rounded-full px-2.5 py-0.5 font-bold transition-colors ${
                      prefs.soundEnabled
                        ? 'bg-[#00A63E] text-white'
                        : 'bg-[#DCE6F1] text-[#5B6B80]'
                    }`}
                  >
                    {prefs.soundEnabled ? 'Aktif' : 'Senyap'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#12263F]">Pop-up ringkasan saat login</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.loginPopupEnabled}
                    onClick={handleToggleLoginPopup}
                    className={`rounded-full px-2.5 py-0.5 font-bold transition-colors ${
                      prefs.loginPopupEnabled
                        ? 'bg-[#0065A4] text-white'
                        : 'bg-[#DCE6F1] text-[#5B6B80]'
                    }`}
                  >
                    {prefs.loginPopupEnabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#12263F] block">Notifikasi browser</span>
                    {browserPerm === 'denied' && (
                      <span className="text-[10px] text-[#B91C1C]">
                        Izin diblokir di pengaturan browser
                      </span>
                    )}
                    {browserPerm === 'unsupported' && (
                      <span className="text-[10px] text-[#5B6B80]">
                        Tidak didukung browser ini
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.browserNotifEnabled}
                    disabled={browserPerm === 'unsupported' || browserPerm === 'denied'}
                    onClick={() => void handleToggleBrowserNotif()}
                    className={`rounded-full px-2.5 py-0.5 font-bold transition-colors disabled:bg-[#E5EDF6] disabled:text-[#6B7C93] shrink-0 ${
                      prefs.browserNotifEnabled
                        ? 'bg-[#0065A4] text-white'
                        : 'bg-[#DCE6F1] text-[#5B6B80]'
                    }`}
                  >
                    {prefs.browserNotifEnabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                {/* Solid Zimbra Email Notification Controls */}
                <div className="pt-2 mt-1 border-t border-[#DCE6F1] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#12263F] flex items-center gap-1">
                        <Mail className="w-3 h-3 text-[#0065A4] shrink-0" />
                        <span>Email Zimbra Otomatis</span>
                      </span>
                      <span className="block font-mono text-[10px] text-[#005B94] truncate">
                        {emailPrefs.recipient}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={emailPrefs.enabled}
                      onClick={() => {
                        const updated = saveZimbraEmailPrefs({ enabled: !emailPrefs.enabled });
                        setEmailPrefs(updated);
                        setEmailStatusNote('');
                      }}
                      className={`rounded-full px-2.5 py-0.5 font-bold transition-colors shrink-0 ${
                        emailPrefs.enabled
                          ? 'bg-[#00A63E] text-white'
                          : 'bg-[#DCE6F1] text-[#5B6B80]'
                      }`}
                    >
                      {emailPrefs.enabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={sendingEmailAction !== null}
                      onClick={async () => {
                        setSendingEmailAction('test');
                        setEmailStatusNote('');
                        try {
                          const res = await sendZimbraTestEmail({
                            actorName: currentUser.name,
                            actorRole: currentUser.role,
                            actorUnit: currentUser.unit,
                            webAppUrl: syncConfig.webAppUrl || undefined,
                          });
                          if (res.ok) {
                            const msg = `Email uji terkirim ke ${res.recipient || emailPrefs.recipient}.`;
                            setEmailStatusNote(msg);
                            addToast({
                              type: 'success',
                              title: 'Email Zimbra Terkirim',
                              description: msg,
                            });
                          } else {
                            const msg = res.error || 'Gagal mengirim email uji ke Zimbra.';
                            setEmailStatusNote(msg);
                            addToast({
                              type: 'warning',
                              title: 'Pengiriman Email Perlu Aktivasi',
                              description: msg,
                            });
                          }
                        } finally {
                          setSendingEmailAction(null);
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-full border border-[#B6D2F0] bg-[#FFFFFF] hover:bg-[#E8F1FB] px-2.5 py-1 text-[10.5px] font-bold text-[#004E82] transition-colors disabled:opacity-50"
                    >
                      <Mail className="w-3 h-3 shrink-0" />
                      <span>{sendingEmailAction === 'test' ? 'Mengirim...' : 'Tes Email'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={sendingEmailAction !== null}
                      onClick={async () => {
                        setSendingEmailAction('digest');
                        setEmailStatusNote('');
                        try {
                          const res = await sendZimbraDigestEmail({
                            notifications: activeNotifications,
                            actorName: currentUser.name,
                            actorRole: currentUser.role,
                            actorUnit: currentUser.unit,
                            webAppUrl: syncConfig.webAppUrl || undefined,
                            forceSend: true,
                          });
                          if (res.ok) {
                            const msg = `Ringkasan (${activeNotifications.length} item) dikirim ke ${res.recipient || emailPrefs.recipient}.`;
                            setEmailStatusNote(msg);
                            addToast({
                              type: 'success',
                              title: 'Ringkasan Zimbra Terkirim',
                              description: msg,
                            });
                          } else {
                            const msg = res.error || 'Gagal mengirim ringkasan ke Zimbra.';
                            setEmailStatusNote(msg);
                            addToast({
                              type: 'warning',
                              title: 'Ringkasan Email Belum Terkirim',
                              description: msg,
                            });
                          }
                        } finally {
                          setSendingEmailAction(null);
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-[#0065A4] hover:bg-[#005187] px-2.5 py-1 text-[10.5px] font-bold text-white transition-colors disabled:opacity-50"
                    >
                      <Send className="w-3 h-3 shrink-0" />
                      <span>
                        {sendingEmailAction === 'digest' ? 'Mengirim...' : 'Kirim Ringkasan'}
                      </span>
                    </button>
                  </div>

                  {emailStatusNote && (
                    <p className="rounded-xl border border-[#DCE6F1] bg-[#FFFFFF] px-2.5 py-1.5 text-[10px] leading-snug text-[#12263F]">
                      {emailStatusNote}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* B6: Category Filter Strip (Semua, Masuk, Perlu ACC, Dikembalikan, Disetujui, Review, Expired) */}
            <div className="px-3 py-2 bg-[#FFFFFF] border-b border-[#DCE6F1] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {filterTabs.map((tab) => {
                const isActive = kindFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setKindFilter(tab.key)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                      isActive
                        ? 'bg-[#0065A4] text-white border-[#0065A4]'
                        : 'bg-[#F4F8FD] text-[#5B6B80] hover:bg-[#E8F1FB] hover:text-[#0065A4] border-[#DCE6F1]'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>

            {/* Scrollable Notification List */}
            <div className="flex-1 overflow-y-auto bg-[#FFFFFF] divide-y divide-[#DCE6F1]">
              {displayedItems.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-[#5B6B80] bg-[#FFFFFF]">
                  Tidak ada notifikasi pada kategori ini.
                </div>
              ) : (
                displayedItems.map((item) => {
                  const isUnseen = !seenSet.has(item.id);
                  const isHighlighted = highlightedIds.includes(item.id);
                  const vis = getToneVisuals(item.tone, item.eventType, item.eventBadgeLabel);

                  return (
                    <div
                      key={item.id}
                      ref={(el) => {
                        itemRefs.current[item.id] = el;
                      }}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNavigate(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNavigate(item);
                        }
                      }}
                      className={`group px-3.5 py-2.5 transition-colors cursor-pointer flex items-start gap-2.5 border-l-[3px] ${
                        isHighlighted
                          ? 'border-l-[#0065A4] bg-[#D9ECFF] ring-2 ring-inset ring-[#0065A4]'
                          : `${vis.rowBg} ${isUnseen ? vis.unseenBorder : vis.readBorder}`
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 relative ${vis.iconWrap}`}
                      >
                        {renderEventIcon(item.eventType)}
                        {isUnseen && (
                          <span
                            aria-label="Belum dibaca"
                            className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white ${vis.dot}`}
                          />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${vis.badge}`}
                          >
                            {item.eventBadgeLabel}
                          </span>
                          <span className="font-mono text-[10px] text-[#5B6B80]">
                            {formatWibDateTime(item.timestamp)}
                          </span>
                        </div>

                        <p className="mt-1 text-xs font-bold text-[#12263F] leading-snug group-hover:text-[#0065A4] transition-colors">
                          {item.notificationText}
                        </p>

                        {item.noteSummary && (
                          <p className="mt-1 text-[10.5px] text-[#7A4B00] bg-[#FFFFFF] border border-[#E8C57B] rounded-lg px-2 py-0.5 leading-snug line-clamp-2">
                            Catatan: {item.noteSummary}
                          </p>
                        )}

                        <p className="mt-0.5 font-mono text-[10px] text-[#5B6B80] truncate">
                          {item.docNumber} · {item.docCategoryLabel} · Unit {item.unit}
                        </p>

                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 text-[10.5px] font-semibold ${vis.accentText}`}
                          >
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{item.remainingLabel}</span>
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#0065A4]">
                            <span>Buka</span>
                            <ChevronRight className="w-3 h-3" />
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => handleDismissItem(e, item.id)}
                        aria-label={`Tutup notifikasi ${item.docTitle}`}
                        title="Tutup notifikasi ini"
                        className="p-1 rounded-full text-[#5B6B80] hover:text-[#12263F] hover:bg-[#FFFFFF] transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        ))}
    </>
  );
};
