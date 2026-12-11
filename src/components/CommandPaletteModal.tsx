import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  Database,
  FilePlus2,
  FileText,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  ScrollText,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import {
  analyzeDocumentHealth,
  canAccessModule,
  canCreateRegulation,
  searchGlobalEntities,
} from '../utils/documentLogic';
import type { MainModule } from '../types/qr';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
}

type ScopeFilter = 'all' | 'documents' | 'projects' | 'users' | 'navigation';

interface PaletteActionItem {
  id: string;
  group: 'documents' | 'projects' | 'users' | 'navigation';
  title: string;
  subtitle: string;
  meta: string;
  tone?: 'green' | 'amber' | 'red' | 'blue' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  admin_qr: 'Admin QR',
  approver: 'Approver',
  user_unit: 'User Unit',
};

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({ open, onClose }) => {
  const {
    currentUser,
    visibleDocuments: documents,
    accreditation,
    umands,
    trainings,
    users,
    setActiveModule,
    jumpToDocuments,
    jumpToProject,
    openDocumentById,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setScope('all');
      setActiveIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 15);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const searchHits = useMemo(
    () =>
      searchGlobalEntities({
        query,
        documents,
        accreditation,
        umands,
        trainings,
        users,
      }),
    [query, documents, accreditation, umands, trainings, users]
  );

  const navItems = useMemo<PaletteActionItem[]>(() => {
    if (!currentUser) return [];
    const candidates: Array<{
      id: string;
      module: MainModule;
      title: string;
      subtitle: string;
      keywords: string;
      icon: React.ComponentType<{ className?: string }>;
      onSelect: () => void;
    }> = [
      {
        id: 'nav-dashboard',
        module: 'dashboard',
        title: 'Dashboard Ringkasan Mutu',
        subtitle: 'KPI dokumen, grafik per unit, dan ekspor laporan PDF',
        keywords: 'dashboard kpi ringkasan pdf grafik',
        icon: LayoutDashboard,
        onSelect: () => setActiveModule('dashboard'),
      },
      {
        id: 'nav-doc-files',
        module: 'documents',
        title: 'Direktori Dokumen per Unit',
        subtitle: 'Telusuri SPO, Kebijakan, Pedoman, Panduan, dan SK',
        keywords: 'dokumen files folder unit spo kebijakan pedoman',
        icon: FileText,
        onSelect: () => jumpToDocuments('files'),
      },
      {
        id: 'nav-doc-smart-search',
        module: 'documents',
        title: 'Smart Document Search (Insiden)',
        subtitle: 'Cari panduan & tindakan cepat berdasarkan skenario klinis',
        keywords: 'smart search insiden pasien jatuh kebakaran listrik jarum',
        icon: Sparkles,
        onSelect: () => jumpToDocuments('smart-search'),
      },
      {
        id: 'nav-doc-input',
        module: 'documents',
        title: 'Input Dokumen & Buat SPO Langsung',
        subtitle: 'Buat SPO template resmi (.docx/.pdf) atau unggah pasangan Word + PDF',
        keywords: 'input tambah dokumen baru migrasi upload spo docx pdf',
        icon: FilePlus2,
        onSelect: () => jumpToDocuments('input'),
      },
      {
        id: 'nav-doc-approvals',
        module: 'documents',
        title: 'Waiting for Approval & Verifikasi 3 TTD Manual',
        subtitle: 'Alur 6 tahap: Approver KADEPT/KADIV, Review QR, Siap Dicetak & Verifikasi Scan',
        keywords: 'approval ttd manual kanit kadept kadiv direktur review tinjauan distribusi',
        icon: CheckSquare,
        onSelect: () => jumpToDocuments('approvals'),
      },
      {
        id: 'nav-doc-analytics',
        module: 'documents',
        title: 'Analitik & Tren Dokumen 12 Bulan',
        subtitle: 'Tren akses bulanan dan aktivitas per departemen',
        keywords: 'analitik tren statistik grafik 12 bulan recharts',
        icon: BarChart3,
        onSelect: () => jumpToDocuments('analytics'),
      },
      {
        id: 'nav-proj-akreditasi',
        module: 'project',
        title: 'Project · Checklist Akreditasi',
        subtitle: 'Pemetaan elemen standar TKRS, SKP, MFK, PKPO',
        keywords: 'project akreditasi standar pokja tkrs skp mfk',
        icon: ClipboardCheck,
        onSelect: () => jumpToProject('akreditasi'),
      },
      {
        id: 'nav-proj-umand',
        module: 'project',
        title: 'Project · Portal UMAN',
        subtitle: 'Undangan, Materi, Absensi, Notulen, dan Dokumentasi Foto (Opsional)',
        keywords: 'project uman portal sosialisasi rapat notulen absensi',
        icon: FolderKanban,
        onSelect: () => jumpToProject('umand'),
      },
      {
        id: 'nav-proj-training',
        module: 'project',
        title: 'Project · Training dari QR',
        subtitle: 'Jadwal pelatihan mutu dan keselamatan pasien',
        keywords: 'project training pelatihan diklat qr',
        icon: GraduationCap,
        onSelect: () => jumpToProject('training'),
      },
      {
        id: 'nav-timesheets',
        module: 'timesheets',
        title: 'Timesheets & Pengingat Evaluasi',
        subtitle: 'Pemantauan H-6, H-3, H-1 bulan & kirim reminder email',
        keywords: 'timesheets jadwal expired evaluasi reminder email',
        icon: CalendarClock,
        onSelect: () => setActiveModule('timesheets'),
      },
      {
        id: 'nav-accounts',
        module: 'accounts',
        title: 'Daftar Akun & Hak Akses RBAC',
        subtitle: 'Kelola akun Admin QR, Approver (KADEPT/KADIV), dan User Unit',
        keywords: 'akun user karyawan rbac role login',
        icon: Users,
        onSelect: () => setActiveModule('accounts'),
      },
      {
        id: 'nav-audit',
        module: 'audit_log',
        title: 'Document Audit Log',
        subtitle: 'Jejak audit lengkap akses, pratinjau, edit, dan perubahan status',
        keywords: 'audit log riwayat jejak aktivitas keamanan',
        icon: ScrollText,
        onSelect: () => setActiveModule('audit_log'),
      },
      {
        id: 'nav-sync-db',
        module: 'sync_db',
        title: 'Sinkronisasi Database (Google Apps Script)',
        subtitle: 'Sinkronkan 7 tabel ke Google Sheets serta unduh Code.gs & Index.html',
        keywords: 'sinkronisasi database google sheets apps script code.gs index.html sync',
        icon: Database,
        onSelect: () => setActiveModule('sync_db'),
      },
    ];

    const q = query.trim().toLowerCase();
    return candidates
      .filter((item) => canAccessModule(currentUser, item.module))
      .filter((item) => item.id !== 'nav-doc-input' || canCreateRegulation(currentUser))
      .filter((item) => {
        if (!q) return true;
        return `${item.title} ${item.subtitle} ${item.keywords}`.toLowerCase().includes(q);
      })
      .slice(0, q ? 6 : 4)
      .map((item) => ({
        id: item.id,
        group: 'navigation',
        title: item.title,
        subtitle: item.subtitle,
        meta: 'Menu',
        tone: 'neutral',
        icon: item.icon,
        onSelect: () => {
          item.onSelect();
          onClose();
        },
      }));
  }, [currentUser, query, setActiveModule, jumpToDocuments, jumpToProject, onClose]);

  const docItems = useMemo<PaletteActionItem[]>(() => {
    return searchHits.documents.map((doc) => {
      const health = analyzeDocumentHealth(doc);
      return {
        id: `cmd-doc-${doc.id}`,
        group: 'documents',
        title: doc.title,
        subtitle: `${doc.docNumber} · ${doc.category} · Unit ${doc.unit}`,
        meta: health.statusLabel,
        tone: health.colorTone,
        icon: FileText,
        onSelect: () => {
          openDocumentById(doc.id);
          onClose();
        },
      };
    });
  }, [searchHits.documents, openDocumentById, onClose]);

  const projectItems = useMemo<PaletteActionItem[]>(() => {
    return searchHits.projects.map((hit) => ({
      id: `cmd-proj-${hit.subType}-${hit.id}`,
      group: 'projects',
      title: hit.title,
      subtitle: `${hit.subTypeLabel} · ${hit.subtitle}`,
      meta: hit.meta,
      tone: 'neutral',
      icon:
        hit.subType === 'akreditasi'
          ? ClipboardCheck
          : hit.subType === 'training'
          ? GraduationCap
          : FolderKanban,
      onSelect: () => {
        jumpToProject(hit.subType);
        onClose();
      },
    }));
  }, [searchHits.projects, jumpToProject, onClose]);

  const userItems = useMemo<PaletteActionItem[]>(() => {
    const canManageAccounts = currentUser ? canAccessModule(currentUser, 'accounts') : false;
    return searchHits.users.map((u) => ({
      id: `cmd-user-${u.id}`,
      group: 'users',
      title: u.name,
      subtitle: `${u.title} · Unit ${u.unit} · ${u.email}`,
      meta: `${ROLE_LABELS[u.role] ?? u.role}${u.active ? '' : ' · Nonaktif'}`,
      tone: u.active ? 'green' : 'red',
      icon: User,
      onSelect: () => {
        if (canManageAccounts) {
          setActiveModule('accounts');
        } else {
          jumpToDocuments('files', {
            unit: u.unit,
            category: 'ALL',
            statusFilter: 'ALL',
          });
        }
        onClose();
      },
    }));
  }, [searchHits.users, currentUser, setActiveModule, jumpToDocuments, onClose]);

  const groupedSections = useMemo(() => {
    const sections: Array<{
      key: PaletteActionItem['group'];
      label: string;
      items: PaletteActionItem[];
    }> = [];

    if (scope === 'all' || scope === 'documents') {
      if (docItems.length > 0) sections.push({ key: 'documents', label: 'Dokumen Rumah Sakit', items: docItems });
    }
    if (scope === 'all' || scope === 'projects') {
      if (projectItems.length > 0) sections.push({ key: 'projects', label: 'Project, Akreditasi & Portal UMAN', items: projectItems });
    }
    if (scope === 'all' || scope === 'users') {
      if (userItems.length > 0) sections.push({ key: 'users', label: 'Pengguna & Kepala Unit', items: userItems });
    }
    if (scope === 'all' || scope === 'navigation') {
      if (navItems.length > 0) sections.push({ key: 'navigation', label: 'Navigasi Cepat', items: navItems });
    }

    return sections;
  }, [scope, docItems, projectItems, userItems, navItems]);

  const flatItems = useMemo(
    () => groupedSections.flatMap((section) => section.items),
    [groupedSections]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope]);

  useEffect(() => {
    if (!open) return;
    const activeEl = itemRefs.current[activeIndex];
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (flatItems.length === 0 ? 0 : (prev + 1) % flatItems.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          flatItems.length === 0 ? 0 : (prev - 1 + flatItems.length) % flatItems.length
        );
        return;
      }
      if (e.key === 'Enter' && flatItems[activeIndex]) {
        e.preventDefault();
        flatItems[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, flatItems, activeIndex, onClose]);

  if (!open || !currentUser) return null;

  const scopeTabs: Array<{ id: ScopeFilter; label: string; count: number }> = [
    {
      id: 'all',
      label: 'Semua',
      count: docItems.length + projectItems.length + userItems.length + navItems.length,
    },
    { id: 'documents', label: 'Dokumen', count: docItems.length },
    { id: 'projects', label: 'Project', count: projectItems.length },
    { id: 'users', label: 'Pengguna', count: userItems.length },
    { id: 'navigation', label: 'Menu', count: navItems.length },
  ];

  let runningIndex = -1;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#003254]/25 backdrop-blur-md px-4 pt-12 sm:pt-20 pb-6"
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Cepat Global QR Portal MHKN"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: -10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        className="w-full max-w-2xl ios-sheet rounded-[28px] overflow-hidden flex flex-col max-h-[82vh]"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/80 bg-white/55">
          <Search className="w-4.5 h-4.5 text-[#0065A4] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari dokumen MHKN, nomor SPO, proyek akreditasi, Portal UMAN, pengguna, atau menu..."
            aria-label="Kata kunci pencarian global"
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Hapus kata kunci"
              className="rounded-full p-1 text-slate-400 hover:text-slate-700 hover:bg-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/90 bg-white/85 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-500 hover:text-[#0065A4] hover:bg-white transition-colors whitespace-nowrap"
          >
            Esc
          </button>
        </div>

        {/* Scope Filter Bar */}
        <div className="px-4 py-2.5 border-b border-white/80 bg-white/40 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {scopeTabs.map((tab) => {
            const isActive = scope === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-[#0065A4] font-semibold shadow-sm'
                    : 'text-slate-600 hover:text-[#0065A4] hover:bg-white/60'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/50">
          {flatItems.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-900">
                Tidak ada hasil untuk &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-slate-500">
                Coba cari nomor dokumen (mis. SPO/IGD/MHKN), nama unit, pokja akreditasi, atau nama petugas.
              </p>
            </div>
          ) : (
            groupedSections.map((section) => (
              <div key={section.key} className="py-2">
                <div className="px-5 py-1.5 text-xs font-semibold text-slate-500">
                  {section.label}
                </div>
                <div className="px-2.5 space-y-1">
                  {section.items.map((item) => {
                    runningIndex += 1;
                    const idx = runningIndex;
                    const isSelected = idx === activeIndex;
                    const Icon = item.icon;
                    const toneText =
                      item.tone === 'red'
                        ? 'text-rose-700'
                        : item.tone === 'amber'
                        ? 'text-amber-700'
                        : item.tone === 'green'
                        ? 'text-[#008532]'
                        : item.tone === 'blue'
                        ? 'text-[#0065A4]'
                        : 'text-slate-500';

                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.onSelect}
                        className={`w-full text-left rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'bg-[#0065A4]/10 text-[#004E82]'
                            : 'hover:bg-white/70 text-slate-900'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span
                            className={`mt-0.5 w-8 h-8 rounded-[12px] flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-gradient-to-br from-[#0065A4] to-[#0284C7] text-white shadow-sm'
                                : 'bg-white/85 border border-white text-[#0065A4]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate leading-snug">
                              {item.title}
                            </p>
                            <p className="text-xs text-slate-500 truncate mt-0.5 font-mono">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`text-xs font-medium whitespace-nowrap ${toneText}`}>
                            {item.meta}
                          </span>
                          <ArrowRight
                            className={`w-3.5 h-3.5 transition-transform ${
                              isSelected ? 'text-[#0065A4] translate-x-0.5' : 'text-slate-300'
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-5 py-2.5 border-t border-white/80 bg-white/55 flex items-center justify-between gap-3 text-[11px] text-slate-500">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                ↑↓
              </kbd>
              <span>Navigasi</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                ↵
              </kbd>
              <span>Buka</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                Esc
              </kbd>
              <span>Tutup</span>
            </span>
          </div>
          <span className="font-mono tabular-nums text-slate-500">
            {flatItems.length} hasil
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
};
