import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  FileCheck2,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import { buildPortalNotifications, canAccessModule } from '../utils/documentLogic';
import type { NotificationCategory, PortalNotification } from '../types/qr';
import { useServerWibClock } from '../hooks/useServerWibClock';
import { formatWibDateTime, getWibDateKey } from '../utils/wibTime';
import {
  getNotificationPreferences,
  setNotifSoundEnabled,
  subscribeNotificationPrefs,
  unlockNotifAudio,
} from '../utils/notificationSound';

interface NotificationCenterDrawerProps {
  open: boolean;
  onClose: () => void;
}

type DrawerFilter = 'all' | NotificationCategory;

export const NotificationCenterDrawer: React.FC<NotificationCenterDrawerProps> = ({
  open,
  onClose,
}) => {
  const {
    currentUser,
    visibleDocuments: documents,
    workflowNotifications,
    notificationSettings,
    dismissedNotificationIds,
    readNotificationIds,
    dismissNotification,
    clearNotifications,
    restoreNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    setActiveModule,
    jumpToDocuments,
    openDocumentById,
  } = useAppStore();

  const [filter, setFilter] = useState<DrawerFilter>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    () => getNotificationPreferences().soundEnabled
  );
  const serverNow = useServerWibClock();
  const wibDateKey = getWibDateKey(serverNow);

  useEffect(() => {
    return subscribeNotificationPrefs(() => {
      setSoundEnabled(getNotificationPreferences().soundEnabled);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const allNotifications = useMemo(() => {
    const refDate = new Date(`${wibDateKey}T05:00:00.000Z`);
    return buildPortalNotifications(
      documents,
      refDate,
      workflowNotifications,
      currentUser,
      notificationSettings.nearExpiryDays
    );
  }, [
    documents,
    workflowNotifications,
    wibDateKey,
    currentUser,
    notificationSettings.nearExpiryDays,
  ]);

  const activeNotifications = useMemo(() => {
    const dismissedSet = new Set(dismissedNotificationIds);
    return allNotifications.filter((n) => !dismissedSet.has(n.id));
  }, [allNotifications, dismissedNotificationIds]);

  const readSet = useMemo(() => new Set(readNotificationIds), [readNotificationIds]);

  const workflowCount = useMemo(
    () => activeNotifications.filter((n) => n.category === 'workflow').length,
    [activeNotifications]
  );

  const expiryCount = useMemo(
    () => activeNotifications.filter((n) => n.category === 'expiry').length,
    [activeNotifications]
  );

  const approvalCount = useMemo(
    () => activeNotifications.filter((n) => n.category === 'approval').length,
    [activeNotifications]
  );

  const visibleNotifications = useMemo(() => {
    if (filter === 'all') return activeNotifications;
    return activeNotifications.filter((n) => n.category === filter);
  }, [activeNotifications, filter]);

  const unreadVisibleCount = useMemo(
    () => visibleNotifications.filter((n) => !readSet.has(n.id)).length,
    [visibleNotifications, readSet]
  );

  const clearedCount = allNotifications.length - activeNotifications.length;
  const canOpenTimesheets = currentUser ? canAccessModule(currentUser, 'timesheets') : false;

  if (!open || !currentUser) return null;

  const handleOpenAlert = (notif: PortalNotification) => {
    markNotificationRead(notif.id);
    onClose();
    if (notif.targetAction === 'review_dokumen') {
      setActiveModule('review_dokumen');
      return;
    }
    if (notif.targetAction === 'socialization') {
      jumpToDocuments('approvals', undefined, notif.docId);
      return;
    }
    if (notif.targetAction === 'numbering_requests') {
      jumpToDocuments('input');
      return;
    }
    if (notif.targetAction === 'approval_queue') {
      jumpToDocuments('approvals');
      return;
    }
    openDocumentById(notif.docId);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-[70] flex justify-end bg-[#0F2850]/35"
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Notifikasi QR Portal MHKN"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        transition={{ type: 'spring', stiffness: 340, damping: 32 }}
        className="relative w-full max-w-[min(28rem,100vw)] bg-[#FFFFFF] h-full border-l border-[#DCE6F1] rounded-l-[24px] shadow-[0_8px_24px_rgba(15,40,80,0.15)] flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-[#DCE6F1] flex items-start justify-between gap-3 bg-[#FFFFFF]">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#12263F]">Pusat Notifikasi</h2>
            <p className="text-xs text-[#5B6B80] mt-0.5 font-mono tabular-nums">
              {activeNotifications.length} peringatan aktif · {unreadVisibleCount} belum dibaca
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setNotifSoundEnabled(next);
                if (next) void unlockNotifAudio(false);
              }}
              aria-label={soundEnabled ? 'Senyapkan suara notifikasi' : 'Aktifkan suara notifikasi'}
              title={soundEnabled ? 'Suara notifikasi aktif' : 'Suara notifikasi senyap'}
              className={`rounded-full p-1.5 border transition-colors ${
                soundEnabled
                  ? 'bg-[#FFFFFF] border-[#DCE6F1] text-[#0065A4] hover:bg-[#F4F8FD]'
                  : 'bg-[#FDECEC] border-[#F3B4B4] text-[#B91C1C] hover:bg-[#FADADA]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Pusat Notifikasi"
              className="rounded-full p-1.5 bg-[#FFFFFF] border border-[#DCE6F1] text-[#5B6B80] hover:bg-[#F4F8FD] hover:text-[#12263F] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Segmented Bar + Bulk Actions */}
        <div className="px-5 py-3 border-b border-[#DCE6F1] bg-[#FFFFFF] space-y-2.5">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#F4F8FD] border border-[#DCE6F1]">
            {[
              { id: 'all' as DrawerFilter, label: 'Semua', count: activeNotifications.length },
              { id: 'workflow' as DrawerFilter, label: 'Alur Kerja', count: workflowCount },
              { id: 'approval' as DrawerFilter, label: 'Approval', count: approvalCount },
              { id: 'expiry' as DrawerFilter, label: 'Expired', count: expiryCount },
            ].map((tab) => {
              const isActive = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0065A4] text-white font-semibold'
                      : 'text-[#5B6B80] hover:text-[#0065A4]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? 'text-[#DCEEFB]' : 'text-[#5B6B80]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <button
              type="button"
              disabled={unreadVisibleCount === 0}
              onClick={() => markAllNotificationsRead(visibleNotifications.map((n) => n.id))}
              className="inline-flex items-center gap-1.5 font-semibold text-[#0065A4] hover:text-[#004E82] disabled:text-[#8A99AD] disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Tandai Semua Dibaca</span>
            </button>

            <button
              type="button"
              disabled={visibleNotifications.length === 0}
              onClick={() => clearNotifications(visibleNotifications.map((n) => n.id))}
              className="inline-flex items-center gap-1.5 font-medium text-[#5B6B80] hover:text-[#B91C1C] disabled:text-[#8A99AD] disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Bersihkan Semua</span>
            </button>
          </div>
        </div>

        {/* Scrollable Alerts List */}
        <div className="flex-1 overflow-y-auto bg-[#FFFFFF] divide-y divide-[#DCE6F1]">
          {visibleNotifications.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3 bg-[#FFFFFF]">
              <div className="w-12 h-12 rounded-2xl bg-[#F4F8FD] border border-[#DCE6F1] text-[#5B6B80] flex items-center justify-center mx-auto">
                <BellOff className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#12263F]">
                  Tidak ada peringatan pada kategori ini
                </p>
                <p className="text-xs text-[#5B6B80]">
                  {clearedCount > 0
                    ? `${clearedCount} peringatan sebelumnya telah dibersihkan dari tampilan.`
                    : 'Semua dokumen dan antrean persetujuan dalam kondisi terkendali.'}
                </p>
              </div>
              {clearedCount > 0 && (
                <button
                  type="button"
                  onClick={restoreNotifications}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F1] bg-[#FFFFFF] px-4 py-1.5 text-xs font-semibold text-[#0065A4] hover:bg-[#F4F8FD] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Pulihkan {clearedCount} Peringatan</span>
                </button>
              )}
            </div>
          ) : (
            visibleNotifications.map((notif) => {
              const isRead = readSet.has(notif.id);
              const isCritical = notif.severity === 'critical';
              const isWarning = notif.severity === 'warning';
              const lowerBadge = `${notif.badgeLabel} ${notif.title}`.toLowerCase();
              const isReturned = lowerBadge.includes('dikembalikan') || lowerBadge.includes('revisi');
              const isApproved = lowerBadge.includes('disetujui') || lowerBadge.includes('rilis');
              const isExpired =
                notif.category === 'expiry' &&
                (lowerBadge.includes('kedaluwarsa') ||
                  (lowerBadge.includes('expired') && !lowerBadge.includes('mendekati') && !lowerBadge.includes('h-')));

              const rowSurface = isReturned
                ? 'bg-[#FFEFE3] hover:bg-[#FCE3D0] border-l-[#EA580C]'
                : isApproved
                ? 'bg-[#E6F6EE] hover:bg-[#D6F0E3] border-l-[#00A63E]'
                : isExpired || (notif.category === 'expiry' && isCritical)
                ? 'bg-[#FDECEC] hover:bg-[#FADADA] border-l-[#DC2626]'
                : notif.category === 'expiry'
                ? 'bg-[#FFF4DD] hover:bg-[#FCEAC6] border-l-[#D97706]'
                : 'bg-[#E8F1FB] hover:bg-[#DCEAF9] border-l-[#0065A4]';

              const iconTone = isReturned
                ? 'bg-[#FAD8BF] text-[#C2410C] border-[#F0BC94]'
                : isApproved
                ? 'bg-[#C8ECD9] text-[#007A2E] border-[#A7DEC0]'
                : isExpired || (notif.category === 'expiry' && isCritical)
                ? 'bg-[#F9D2D2] text-[#B91C1C] border-[#F3B4B4]'
                : notif.category === 'expiry' || isWarning
                ? 'bg-[#FBE4B4] text-[#B45309] border-[#E8C57B]'
                : 'bg-[#CFE2F7] text-[#005B94] border-[#B6D2F0]';

              const labelTone = isReturned
                ? 'text-[#C2410C]'
                : isApproved
                ? 'text-[#007A2E]'
                : isExpired || isCritical
                ? 'text-[#B91C1C]'
                : isWarning
                ? 'text-[#B45309]'
                : 'text-[#005B94]';

              const SeverityIcon =
                notif.category === 'approval'
                  ? FileCheck2
                  : isCritical
                  ? AlertTriangle
                  : Clock;

              return (
                <div
                  key={notif.id}
                  className={`px-5 py-4 transition-colors border-l-[3px] ${rowSurface}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 w-9 h-9 rounded-[14px] border flex items-center justify-center shrink-0 ${iconTone}`}
                    >
                      <SeverityIcon className="w-4 h-4" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold ${labelTone}`}>
                          {notif.badgeLabel}
                        </span>
                        <span className="font-mono text-[11px] text-[#5B6B80] tabular-nums shrink-0">
                          {formatWibDateTime(notif.deadlineDate)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenAlert(notif)}
                        className="text-left block w-full group"
                      >
                        <p
                          className={`text-sm leading-snug group-hover:text-[#0065A4] transition-colors ${
                            isRead ? 'font-medium text-[#12263F]' : 'font-semibold text-[#12263F]'
                          }`}
                        >
                          {notif.title}
                        </p>
                        <p className="text-xs text-[#5B6B80] mt-1 leading-relaxed">
                          {notif.description}
                        </p>
                      </button>

                      <p className="font-mono text-[11px] text-[#5B6B80] truncate">
                        {notif.docNumber ? `${notif.docNumber} · ` : ''}Unit {notif.unit}
                      </p>

                      <div className="pt-1.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenAlert(notif)}
                          className="text-xs font-semibold text-[#0065A4] hover:text-[#004E82] transition-colors whitespace-nowrap"
                        >
                          {notif.targetAction === 'review_dokumen'
                            ? 'Buka Review Dokumen →'
                            : notif.targetAction === 'socialization'
                            ? 'Buka Sosialisasi Dokumen →'
                            : notif.targetAction === 'numbering_requests'
                            ? 'Buka Pengajuan Penomoran →'
                            : notif.targetAction === 'approval_queue'
                            ? 'Buka Antrean Approval →'
                            : 'Buka Dokumen →'}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(notif.id)}
                              aria-label={`Tandai dibaca: ${notif.docTitle}`}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#5B6B80] hover:text-[#0065A4] hover:bg-[#FFFFFF] transition-colors"
                            >
                              <Check className="w-3 h-3" />
                              <span>Dibaca</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dismissNotification(notif.id)}
                            aria-label={`Bersihkan peringatan: ${notif.docTitle}`}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#5B6B80] hover:text-[#B91C1C] hover:bg-[#FFFFFF] transition-colors"
                          >
                            <X className="w-3 h-3" />
                            <span>Bersihkan</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Drawer Footer */}
        <div className="px-5 py-3.5 border-t border-[#DCE6F1] bg-[#FFFFFF] flex items-center justify-between gap-3">
          {clearedCount > 0 ? (
            <button
              type="button"
              onClick={restoreNotifications}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5B6B80] hover:text-[#12263F] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Pulihkan ({clearedCount})</span>
            </button>
          ) : (
            <span className="text-xs text-[#5B6B80]">Tersinkron dengan siklus hidup dokumen</span>
          )}

          {canOpenTimesheets && (
            <button
              type="button"
              onClick={() => {
                onClose();
                setActiveModule('timesheets');
              }}
              className="text-xs font-semibold text-[#0065A4] hover:text-[#004E82] transition-colors whitespace-nowrap"
            >
              Buka Timesheets →
            </button>
          )}
        </div>
      </motion.aside>
    </motion.div>
  );
};
