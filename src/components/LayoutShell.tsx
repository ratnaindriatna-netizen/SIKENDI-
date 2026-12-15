import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Database,
  FileStack,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  RotateCcw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import { canAccessModule } from '../utils/documentLogic';
import type { MainModule, UserRole } from '../types/qr';
import { AdminDatabaseSettingsModal } from './AdminDatabaseSettingsModal';
import { CommandPaletteModal } from './CommandPaletteModal';
import { LeftNotificationPanel } from './LeftNotificationPanel';
import { MayapadaLogo, MayapadaWingMark } from './MayapadaLogo';
import { useServerWibClock } from '../hooks/useServerWibClock';
import {
  formatWibCompactClock,
  formatWibFullDate,
  formatWibLiveClock,
  formatWibShortDate,
} from '../utils/wibTime';

interface LayoutShellProps {
  children: React.ReactNode;
}

const MODULE_META: Record<
  MainModule,
  { label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }
> = {
  dashboard: { label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  documents: { label: 'Document Management', shortLabel: 'Dokumen', icon: FileStack },
  review_dokumen: { label: 'Review Dokumen', shortLabel: 'Review', icon: ClipboardCheck },
  project: { label: 'Project', shortLabel: 'Project', icon: FolderKanban },
  accounts: { label: 'Daftar Akun', shortLabel: 'Akun', icon: Users },
  timesheets: { label: 'Timesheets', shortLabel: 'Jadwal', icon: CalendarClock },
  audit_log: { label: 'Document Audit Log', shortLabel: 'Audit', icon: ScrollText },
  sync_db: { label: 'Sinkronisasi Database', shortLabel: 'Sync DB', icon: Database },
};

const DOC_TAB_LABELS: Record<string, string> = {
  files: 'Files per Unit',
  'smart-search': 'Cari Dokumen',
  input: 'Input Dokumen',
  revisions: 'Perlu Revisi',
  approvals: 'Proses Persetujuan',
  analytics: 'Analitik & Tren',
};

const PROJECT_TAB_LABELS: Record<string, string> = {
  akreditasi: 'Akreditasi',
  umand: 'Portal UMAN',
  training: 'Training dari QR',
};

const ROLE_BADGE_META: Record<UserRole, { label: string; classes: string }> = {
  admin_qr: {
    label: 'Admin QR',
    classes: 'bg-[#0065A4]/12 text-[#004E82] border-[#0065A4]/25',
  },
  kanit: {
    label: 'Kanit',
    classes: 'bg-sky-500/12 text-sky-800 border-sky-500/25',
  },
  kadep: {
    label: 'Kadep',
    classes: 'bg-[#00A63E]/12 text-[#008532] border-[#00A63E]/25',
  },
  kadiv: {
    label: 'Kadiv',
    classes: 'bg-indigo-500/12 text-indigo-800 border-indigo-500/25',
  },
  direktur: {
    label: 'Direktur',
    classes: 'bg-amber-500/12 text-amber-800 border-amber-500/25',
  },
};

function getInitials(name: string): string {
  const cleaned = name
    .replace(/\b(dr\.|Ns\.|apt\.|Ir\.|S\.Kep|MARS|Sp\.PD|S\.Farm|SKM|M\.Kes|M\.Kep|MT)\b/gi, '')
    .replace(/,/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'QR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const SidebarGradientWave: React.FC = () => {
  const uid = useId().replace(/:/g, '');
  const backId = `sbWaveBack-${uid}`;
  const mainId = `sbWaveMain-${uid}`;
  const deepId = `sbWaveDeep-${uid}`;
  const sheenId = `sbWaveSheen-${uid}`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-x-0 bottom-0 z-0 h-[118px] overflow-hidden"
    >
      <svg
        viewBox="0 0 272 118"
        preserveAspectRatio="none"
        className="w-full h-full block"
        fill="none"
      >
        <defs>
          <linearGradient id={backId} x1="0%" y1="15%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#1F7BC4" stopOpacity="0.28" />
            <stop offset="48%" stopColor="#0EA5C6" stopOpacity="0.32" />
            <stop offset="82%" stopColor="#14A3A0" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0.16" />
          </linearGradient>
          <linearGradient id={mainId} x1="0%" y1="28%" x2="100%" y2="88%">
            <stop offset="0%" stopColor="#0B3A75" stopOpacity="0.90" />
            <stop offset="40%" stopColor="#1F7BC4" stopOpacity="0.86" />
            <stop offset="74%" stopColor="#0EA5C6" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#14A3A0" stopOpacity="0.74" />
          </linearGradient>
          <linearGradient id={deepId} x1="0%" y1="38%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#072956" stopOpacity="0.88" />
            <stop offset="46%" stopColor="#0B3A75" stopOpacity="0.76" />
            <stop offset="80%" stopColor="#0E7490" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#14A3A0" stopOpacity="0.20" />
          </linearGradient>
          <linearGradient id={sheenId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#BAE6FD" stopOpacity="0.34" />
            <stop offset="52%" stopColor="#67E8F9" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        {/* Layer 1: Soft translucent sky-cyan/teal veil flowing left-bottom to right */}
        <path
          d="M0 14 C64 2, 128 52, 206 72 C236 80, 256 82, 272 78 L272 118 L0 118 Z"
          fill={`url(#${backId})`}
        />

        {/* Layer 2: Main sweeping Deep Blue Corporate -> Bright Blue -> Cyan -> Teal wave */}
        <path
          d="M0 26 C72 16, 126 66, 204 86 C236 95, 256 97, 272 92 L272 118 L0 118 Z"
          fill={`url(#${mainId})`}
        />

        {/* Layer 3: Sculptural deep navy bottom-left fold */}
        <path
          d="M0 50 C62 42, 114 82, 184 102 C222 112, 250 113, 272 109 L272 118 L0 118 Z"
          fill={`url(#${deepId})`}
        />

        {/* Subtle luminous silk crest highlight */}
        <path
          d="M0 26 C72 16, 126 66, 204 86 C236 95, 256 97, 272 92 C255 100, 234 99, 200 91 C122 72, 68 24, 0 34 Z"
          fill={`url(#${sheenId})`}
        />
      </svg>
    </div>
  );
};

export const LayoutShell: React.FC<LayoutShellProps> = ({ children }) => {
  const {
    currentUser,
    activeModule,
    docSubTab,
    projectSubTab,
    setActiveModule,
    logout,
    resetDemoData,
    visibleDocuments,
  } = useAppStore();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [adminDbOpen, setAdminDbOpen] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [leftUnreadCount, setLeftUnreadCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bellShaking, setBellShaking] = useState(false);
  const [resetModalStep, setResetModalStep] = useState<0 | 1 | 2>(0);
  const [resetAckChecked, setResetAckChecked] = useState(false);
  const serverNow = useServerWibClock();

  const openResetConfirm = () => {
    setResetAckChecked(false);
    setResetModalStep(1);
  };

  const closeResetConfirm = () => {
    setResetModalStep(0);
    setResetAckChecked(false);
  };

  useEffect(() => {
    setLeftPanelOpen(false);
  }, [currentUser?.id]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLeftPanelOpen(false);
        setMobileMenuOpen(false);
        setCmdOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Sync browser tab title with live unread notification count (B6)
  useEffect(() => {
    const baseTitle = 'SiKENDI — Sistem Kendali Dokumen Terintegrasi | MHKN';
    if (currentUser && leftUnreadCount > 0) {
      document.title = `(${leftUnreadCount}) SiKENDI — Mayapada Hospital Kuningan`;
    } else {
      document.title = baseTitle;
    }
    return () => {
      document.title = baseTitle;
    };
  }, [currentUser, leftUnreadCount]);

  const handleBellPulse = React.useCallback(() => {
    setBellShaking(true);
    window.setTimeout(() => {
      setBellShaking(false);
    }, 850);
  }, []);

  if (!currentUser) return null;

  const navItems: MainModule[] = (
    [
      'dashboard',
      'documents',
      'review_dokumen',
      'project',
      'accounts',
      'timesheets',
      'audit_log',
      'sync_db',
    ] as MainModule[]
  ).filter((m) => canAccessModule(currentUser, m));

  const pendingWorkflowCount = visibleDocuments.filter(
    (d) =>
      d.stage === 'kadep_review' ||
      d.stage === 'kadiv_review' ||
      d.stage === 'qr_review' ||
      d.stage === 'ready_to_print' ||
      d.stage === 'pending_verification' ||
      (d.stage === 'draft' &&
        (d.workflowSubStatus === 'perlu_revisi' ||
          d.workflowSubStatus === 'revisi_kadep' ||
          d.workflowSubStatus === 'revisi_kadiv' ||
          d.workflowSubStatus === 'revisi_qr'))
  ).length;

  const breadcrumbTail =
    activeModule === 'documents'
      ? DOC_TAB_LABELS[docSubTab]
      : activeModule === 'project'
      ? PROJECT_TAB_LABELS[projectSubTab]
      : null;

  const ActiveModuleIcon = MODULE_META[activeModule].icon;
  const roleBadge = ROLE_BADGE_META[currentUser.role];

  return (
    <div className="min-h-screen bg-[#F0F6FC] relative flex flex-col lg:flex-row overflow-x-clip">
      {/* iOS Luminous Mesh Wallpaper */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#F0F6FC]"
      >
        <div
          className="animate-aurora-a absolute -top-28 -left-20 h-[34rem] w-[34rem] rounded-full blur-[100px]"
          style={{ backgroundColor: 'rgba(0, 101, 164, 0.22)' }}
        />
        <div
          className="animate-aurora-b absolute top-1/4 -right-24 h-[34rem] w-[34rem] rounded-full blur-[100px]"
          style={{ backgroundColor: 'rgba(0, 166, 62, 0.16)' }}
        />
        <div
          className="animate-aurora-c absolute -bottom-32 left-1/3 h-[36rem] w-[36rem] rounded-full blur-[100px]"
          style={{ backgroundColor: 'rgba(56, 189, 248, 0.18)' }}
        />
        <div
          className="animate-aurora-d absolute top-2/3 left-10 h-[24rem] w-[24rem] rounded-full blur-[100px]"
          style={{ backgroundColor: 'rgba(0, 101, 164, 0.12)' }}
        />
      </div>

      {/* Desktop Floating Light Frosted Glass Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[272px] lg:fixed lg:inset-y-3 lg:left-3 z-30 ios-glass rounded-[28px] overflow-hidden">
        <SidebarGradientWave />

        <div className="relative z-10 px-4 py-4 border-b border-white/70 shrink-0 bg-white/30">
          <MayapadaLogo variant="sidebar" />
        </div>

        <nav aria-label="Menu Utama" className="relative z-10 flex-1 px-3 py-4 space-y-1.5 overflow-y-auto no-scrollbar">
          <p className="px-3.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-500">
            Portal Quality &amp; Risk
          </p>
          {navItems.map((mod) => {
            const meta = MODULE_META[mod];
            const Icon = meta.icon;
            const isActive = activeModule === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => setActiveModule(mod)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative w-full flex items-center justify-between gap-2.5 rounded-full px-4 py-2.5 text-[13.5px] transition-all duration-200 whitespace-nowrap ${
                  isActive
                    ? 'sikendi-nav-active text-white font-semibold'
                    : 'text-slate-700 font-medium hover:bg-white/65 hover:text-[#0B3A75]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-[#145DA0]/85'
                    }`}
                  />
                  <span className="truncate">{meta.label}</span>
                </span>
                {mod === 'documents' && pendingWorkflowCount > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums px-2 py-0.5 rounded-full font-semibold ${
                      isActive
                        ? 'bg-white/25 text-white'
                        : 'bg-[#0B3A75]/10 text-[#0B3A75]'
                    }`}
                  >
                    {pendingWorkflowCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom-Left Authenticated Profile Card (NO Quick Role Switcher!) */}
        <div className="relative z-10 p-3 shrink-0 border-t border-white/70">
          <div className="rounded-[20px] bg-white/90 border border-white p-3.5 space-y-3 shadow-[0_6px_20px_rgba(11,58,117,0.08),inset_0_1px_1px_rgba(255,255,255,0.95)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-[14px] bg-gradient-to-br from-[#0B3A75] via-[#1F7BC4] to-[#14A3A0] flex items-center justify-center text-xs font-bold text-white shrink-0 font-mono shadow-sm">
                {getInitials(currentUser.name)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</p>
                <p className="text-[11px] text-slate-500 truncate">
                  {currentUser.title} · {currentUser.unit}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${roleBadge.classes}`}
              >
                <ShieldCheck className="w-3 h-3 shrink-0" />
                <span>{roleBadge.label}</span>
              </span>
              {(currentUser.role === 'kadep' || currentUser.role === 'kadiv') &&
                currentUser.managedUnits && (
                  <span className="text-slate-500 truncate">
                    {currentUser.managedUnits.length} unit binaan
                  </span>
                )}
              {currentUser.role === 'direktur' && (
                <span className="text-slate-500 font-medium truncate">Mode lihat saja</span>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
              {currentUser.role === 'admin_qr' ? (
                <button
                  type="button"
                  onClick={openResetConfirm}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B3A75] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Data</span>
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">Sesi Aktif</span>
              )}
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile & Tablet Slide-Out Sidebar Drawer (< lg) */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi Utama"
        >
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[288px] max-w-[85vw] h-full bg-white/95 backdrop-blur-2xl border-r border-slate-200/80 shadow-2xl flex flex-col overflow-hidden">
            <SidebarGradientWave />

            <div className="relative z-10 px-4 py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0 bg-white">
              <MayapadaLogo variant="sidebar" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav aria-label="Menu Utama Mobile" className="relative z-10 flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
              <p className="px-3.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-500">
                Portal Quality &amp; Risk
              </p>
              {navItems.map((mod) => {
                const meta = MODULE_META[mod];
                const Icon = meta.icon;
                const isActive = activeModule === mod;
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => {
                      setActiveModule(mod);
                      setMobileMenuOpen(false);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative w-full flex items-center justify-between gap-2.5 rounded-full px-4 py-2.5 text-[13.5px] transition-all whitespace-nowrap ${
                      isActive
                        ? 'sikendi-nav-active text-white font-semibold'
                        : 'text-slate-700 font-medium hover:bg-slate-100 hover:text-[#0B3A75]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-white' : 'text-[#145DA0]/85'
                        }`}
                      />
                      <span className="truncate">{meta.label}</span>
                    </span>
                    {mod === 'documents' && pendingWorkflowCount > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums px-2 py-0.5 rounded-full font-semibold ${
                          isActive
                            ? 'bg-white/25 text-white'
                            : 'bg-[#0B3A75]/10 text-[#0B3A75]'
                        }`}
                      >
                        {pendingWorkflowCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="relative z-10 p-3 shrink-0 border-t border-slate-200/80">
              <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 space-y-3 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-[14px] bg-gradient-to-br from-[#0B3A75] via-[#1F7BC4] to-[#14A3A0] flex items-center justify-center text-xs font-bold text-white shrink-0 font-mono shadow-sm">
                    {getInitials(currentUser.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 break-words leading-snug">
                      {currentUser.name}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {currentUser.title} · {currentUser.unit}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${roleBadge.classes}`}
                  >
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span>{roleBadge.label}</span>
                  </span>
                  {currentUser.role === 'direktur' && (
                    <span className="text-slate-500 font-medium truncate">Mode lihat saja</span>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                  {currentUser.role === 'admin_qr' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        openResetConfirm();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B3A75] transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Data</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Sesi Aktif</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      logout();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="relative z-10 flex-1 lg:pl-[288px] flex flex-col min-w-0">
        {/* Floating Frosted Glass Top Header Bar */}
        <header className="sticky top-2 lg:top-3 z-20 mx-2.5 sm:mx-4 lg:mx-6 mt-2 lg:mt-3 h-13 lg:h-[62px] rounded-2xl ios-glass px-2.5 sm:px-3.5 lg:px-5 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setLeftPanelOpen(false);
                setCmdOpen(false);
                setMobileMenuOpen(true);
              }}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl border border-white/90 bg-white/80 text-slate-700 hover:bg-white hover:text-[#0065A4] shrink-0 transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>

            <span className="lg:hidden inline-flex items-center gap-1.5 font-extrabold text-sm text-[#0065A4] whitespace-nowrap shrink-0">
              <span className="w-7 h-7 rounded-[10px] bg-white/95 border border-white flex items-center justify-center shadow-xs">
                <MayapadaWingMark className="w-5 h-4" />
              </span>
              <span className="hidden xs:inline sm:inline">QR MHKN</span>
            </span>
            <ChevronRight className="lg:hidden hidden sm:inline w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs lg:text-sm min-w-0">
              <span className="hidden lg:inline-flex items-center gap-1.5 text-slate-500 whitespace-nowrap">
                <span className="w-7 h-7 rounded-[10px] bg-[#0065A4]/10 flex items-center justify-center">
                  <ActiveModuleIcon className="w-3.5 h-3.5 text-[#0065A4] shrink-0" />
                </span>
                <span className="font-medium">MHKN QR</span>
              </span>
              <ChevronRight className="hidden lg:inline w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
              <span className="font-bold text-slate-900 truncate">
                {MODULE_META[activeModule].label}
              </span>
              {breadcrumbTail && (
                <>
                  <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
                  <span className="text-[#0065A4] font-semibold truncate hidden sm:inline">
                    {breadcrumbTail}
                  </span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setLeftPanelOpen(false);
                setCmdOpen(true);
              }}
              aria-label="Buka Pencarian Cepat (Cmd+K atau Ctrl+K)"
              className="inline-flex items-center gap-2 h-9 px-2.5 xl:px-3.5 rounded-full border border-white/90 bg-white/70 text-slate-600 hover:bg-white hover:text-[#0065A4] hover:shadow-sm transition-all whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4 text-[#0065A4] shrink-0" />
              <span className="hidden xl:inline text-xs font-medium text-slate-600">
                Search All Document
              </span>
              <kbd className="hidden md:inline-flex items-center rounded-full border border-slate-200/80 bg-white/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
                ⌘K
              </kbd>
            </button>

            <div className="hidden md:flex items-center gap-2 whitespace-nowrap">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${roleBadge.classes}`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{roleBadge.label}</span>
              </span>
              {currentUser.role === 'direktur' ? (
                <span className="text-xs font-medium text-slate-500">Mode lihat saja</span>
              ) : (
                <span className="text-xs text-slate-500 hidden 2xl:inline">
                  Unit <strong className="font-semibold text-slate-800">{currentUser.unit}</strong>
                </span>
              )}
            </div>

            {currentUser.role === 'admin_qr' && (
              <button
                type="button"
                onClick={() => {
                  setLeftPanelOpen(false);
                  setCmdOpen(false);
                  setAdminDbOpen(true);
                }}
                aria-label="Pengaturan Admin & Database Google Sheets"
                className="inline-flex items-center gap-1.5 h-9 px-2.5 xl:px-3.5 rounded-full border border-[#00A63E]/30 bg-emerald-50/90 text-[#008532] hover:bg-emerald-100/90 hover:border-[#00A63E]/50 text-xs font-bold shadow-2xs transition-all whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">Pengaturan Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setCmdOpen(false);
                setLeftPanelOpen((prev) => !prev);
              }}
              aria-label={`Buka Panel Notifikasi (${leftUnreadCount} belum dibaca)`}
              aria-expanded={leftPanelOpen}
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-full border border-[#DCE6F1] bg-[#FFFFFF] text-[#12263F] hover:text-[#0065A4] hover:bg-[#F4F8FD] shadow-xs transition-colors shrink-0"
            >
              <Bell className={`w-4 h-4 ${bellShaking ? 'animate-bell-ring text-[#0065A4]' : ''}`} />
              {leftUnreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold tabular-nums flex items-center justify-center ring-2 ring-white shadow-sm">
                  {leftUnreadCount > 9 ? '9+' : leftUnreadCount}
                </span>
              )}
            </button>

            <span
              aria-hidden="true"
              className="hidden sm:block h-6 w-px bg-slate-300/65 mx-0.5 shrink-0"
            />

            {/* Desktop Location, Full Indonesian Date & Real-Time WIB Clock */}
            <div
              aria-label={`Lokasi Jakarta Selatan, ${formatWibFullDate(serverNow)}, pukul ${formatWibLiveClock(serverNow)}`}
              className="hidden sm:flex items-center gap-2.5 rounded-2xl border border-white/90 bg-white/75 px-3 py-1.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.95)] whitespace-nowrap shrink-0"
            >
              <div className="flex flex-col items-end leading-tight">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                  <MapPin className="w-3 h-3 text-[#0065A4] shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-slate-700">Jakarta Selatan</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span>{formatWibFullDate(serverNow)}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[11.5px] font-mono font-bold text-[#004E82] tabular-nums">
                  <Clock className="w-3 h-3 text-[#00A63E] shrink-0" aria-hidden="true" />
                  <span>{formatWibLiveClock(serverNow)}</span>
                </div>
              </div>
            </div>

            {/* Compact Mobile WIB Clock + Short Date */}
            <div
              aria-label={`${formatWibShortDate(serverNow)}, ${formatWibCompactClock(serverNow)}`}
              className="flex sm:hidden items-center gap-1.5 rounded-xl border border-white/90 bg-white/75 px-2 py-1 leading-tight whitespace-nowrap shrink-0"
            >
              <Clock className="w-3 h-3 text-[#0065A4] shrink-0" aria-hidden="true" />
              <div className="flex flex-col items-end">
                <span className="font-mono text-[10.5px] font-bold text-[#004E82] tabular-nums">
                  {formatWibCompactClock(serverNow)}
                </span>
                <span className="text-[9.5px] font-medium text-slate-500">
                  {formatWibShortDate(serverNow)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              aria-label="Keluar dari akun"
              className="hidden sm:inline-flex lg:hidden items-center justify-center w-9 h-9 rounded-full text-slate-600 hover:bg-white hover:text-rose-600"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Viewport Content */}
        <main className="flex-1 min-w-0 px-2.5 sm:px-5 lg:px-6 py-4 sm:py-5 lg:py-6 pb-20 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile & Tablet Light Frosted Bottom Navigation */}
      <nav
        aria-label="Navigasi Bawah"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-[58px] bg-white/88 backdrop-blur-2xl border-t border-slate-200/80 shadow-[0_-6px_24px_rgba(0,101,164,0.08)] flex items-center justify-around gap-0.5 px-1.5 overflow-x-auto no-scrollbar"
      >
        {navItems.map((mod) => {
          const meta = MODULE_META[mod];
          const Icon = meta.icon;
          const isActive = activeModule === mod;
          return (
            <button
              key={mod}
              type="button"
              onClick={() => setActiveModule(mod)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex-1 min-w-[54px] flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-2xl text-[10px] font-medium transition-all ${
                isActive
                  ? 'text-[#0B3A75] font-bold bg-[#0B3A75]/10'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate w-full text-center">{meta.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <CommandPaletteModal open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <AdminDatabaseSettingsModal open={adminDbOpen} onClose={() => setAdminDbOpen(false)} />
      <LeftNotificationPanel
        panelOpen={leftPanelOpen}
        onPanelOpenChange={setLeftPanelOpen}
        onUnreadCountChange={setLeftUnreadCount}
        onBellPulse={handleBellPulse}
      />

      {resetModalStep > 0 &&
        currentUser.role === 'admin_qr' &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-data-modal-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeResetConfirm();
            }}
            className="fixed inset-0 z-[70] bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-amber-50/70">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3
                      id="reset-data-modal-title"
                      className="text-sm font-bold text-slate-900"
                    >
                      {resetModalStep === 1
                        ? 'Konfirmasi Reset Data (Langkah 1 dari 2)'
                        : 'Konfirmasi Akhir Reset Data (Langkah 2 dari 2)'}
                    </h3>
                    <p className="text-[11px] text-amber-800 font-medium">
                      Khusus Admin Departemen QR
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeResetConfirm}
                  aria-label="Tutup dialog konfirmasi reset data"
                  className="rounded-full p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {resetModalStep === 1 ? (
                <div className="p-5 space-y-3.5 text-xs text-slate-700">
                  <p className="leading-relaxed">
                    Tindakan <strong>Reset Data</strong> akan mengembalikan data demo non-akun
                    (daftar dokumen demo, log persetujuan demo, dan notifikasi) ke kondisi awal.
                  </p>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 text-emerald-900 space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>Seluruh Akun Pengguna Tetap Aman &amp; Permanen</span>
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      Reset Data <strong>tidak akan menghapus atau mengubah</strong> akun karyawan
                      yang telah dibuat Admin QR pada menu Daftar Akun.
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={closeResetConfirm}
                      className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetModalStep(2)}
                      className="rounded-full bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 shadow-sm"
                    >
                      Lanjutkan Konfirmasi
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-5 space-y-4 text-xs text-slate-700">
                  <p className="leading-relaxed text-slate-800">
                    Apakah Anda benar-benar yakin ingin mereset data demo non-akun sekarang?
                    Tindakan ini akan dicatat di Document Audit Log (waktu WIB).
                  </p>
                  <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetAckChecked}
                      onChange={(e) => setResetAckChecked(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0065A4] focus:ring-[#0065A4]"
                    />
                    <span className="text-[11px] leading-relaxed text-slate-700">
                      Saya mengerti bahwa hanya data demo non-akun yang direset dan seluruh akun
                      pengguna pada Daftar Akun tetap tersimpan permanen.
                    </span>
                  </label>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setResetModalStep(1)}
                      className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Kembali
                    </button>
                    <button
                      type="button"
                      disabled={!resetAckChecked}
                      onClick={() => {
                        resetDemoData();
                        closeResetConfirm();
                      }}
                      className="rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
                    >
                      Ya, Reset Data Demo
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          window.document.body
        )}
    </div>
  );
};
