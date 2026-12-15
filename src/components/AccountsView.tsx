import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../context/AppStore';
import {
  type HospitalUnit,
  type UnitMasterEntry,
  type UserAccount,
  type UserPositionLevel,
  type UserRole,
} from '../types/qr';
import { PageHeroBanner } from './PageHeroBanner';
import { HorizontalScrollContainer } from './HorizontalScrollContainer';
import {
  getDivisionUnits,
  groupMasterUnitsByDivision,
} from '../data/masterData';

const MHKN_DIVISIONS = ['Medical', 'Ancillary', 'Nursing', 'Komite', 'Management'] as const;

const ROLE_LABELS: Record<UserRole, string> = {
  admin_qr: 'Admin QR',
  kanit: 'Kanit (Kepala Unit)',
  kadep: 'Kadep (Kepala Departemen)',
  kadiv: 'Kadiv (Kepala Divisi)',
  direktur: 'Direktur',
};

const POSITION_LABELS: Record<UserPositionLevel, string> = {
  admin_qr: 'Admin QR',
  kanit: 'Kepala Unit (KANIT)',
  kadept: 'Kepala Departemen (KADEP)',
  kadiv: 'Kepala Divisi (KADIV)',
  direktur: 'Direktur Rumah Sakit',
  staff: 'Staf Pelaksana (View Only)',
};

export const AccountsView: React.FC = () => {
  const {
    users,
    currentUser,
    allUnits,
    masterUnits,
    accountStorageStatus,
    refreshAccountsFromServer,
    createUserAccount,
    updateUserAccount,
    resetUserPassword,
    deleteUserAccount,
    toggleUserActive,
    addMasterUnit,
    updateMasterUnit,
    toggleMasterUnitActive,
  } = useAppStore();

  const [activeSubTab, setActiveSubTab] = useState<'accounts' | 'units'>('accounts');
  const [refreshingAccounts, setRefreshingAccounts] = useState(false);

  useEffect(() => {
    if (currentUser?.role === 'admin_qr') {
      void refreshAccountsFromServer();
    }
  }, [currentUser?.role, refreshAccountsFromServer]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | 'ALL'>('ALL');

  // Create account form state
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [title, setTitle] = useState('Kanit IGD');
  const [role, setRole] = useState<UserRole>('kanit');
  const [positionLevel, setPositionLevel] = useState<UserPositionLevel>('kanit');
  const [unit, setUnit] = useState<HospitalUnit>('IGD');
  const [managedUnits, setManagedUnits] = useState<HospitalUnit[]>(['IGD']);
  const [errorMsg, setErrorMsg] = useState('');

  // Edit account state
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('kanit');
  const [editPosition, setEditPosition] = useState<UserPositionLevel>('kanit');
  const [editTitle, setEditTitle] = useState('');
  const [editUnit, setEditUnit] = useState<HospitalUnit>('IGD');
  const [editManagedUnits, setEditManagedUnits] = useState<HospitalUnit[]>([]);
  const [editActive, setEditActive] = useState<boolean>(true);
  const [editError, setEditError] = useState('');

  // Reset password state
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [newResetPassword, setNewResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showConfirmResetPassword, setShowConfirmResetPassword] = useState(false);
  const [resetError, setResetError] = useState('');

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);

  // Master Data Unit state
  const [unitSearch, setUnitSearch] = useState('');
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newUnitDivision, setNewUnitDivision] = useState('');
  const [unitFormError, setUnitFormError] = useState('');
  const [editingMasterUnit, setEditingMasterUnit] = useState<UnitMasterEntry | null>(null);
  const [editUnitName, setEditUnitName] = useState('');
  const [editUnitCode, setEditUnitCode] = useState('');
  const [editUnitDivision, setEditUnitDivision] = useState('');
  const [editUnitError, setEditUnitError] = useState('');

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.title.toLowerCase().includes(q) ||
        u.unit.toLowerCase().includes(q) ||
        (ROLE_LABELS[u.role] ?? u.role).toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const groupedMasterUnits = useMemo(
    () => groupMasterUnitsByDivision(masterUnits),
    [masterUnits]
  );

  const ancillaryUnitNames = useMemo(
    () => getDivisionUnits('Ancillary', masterUnits).map((u) => u.name),
    [masterUnits]
  );

  const filteredMasterUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    if (!q) return masterUnits;
    return masterUnits.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.code.toLowerCase().includes(q) ||
        (u.division ?? '').toLowerCase().includes(q)
    );
  }, [masterUnits, unitSearch]);

  if (currentUser?.role !== 'admin_qr') {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-bold text-red-900">Akses Khusus Admin QR</h2>
          <p className="mt-1 text-xs text-red-700">
            Menu Daftar Akun &amp; Master Unit hanya dapat diakses oleh Admin Departemen Quality &amp; Risk.
          </p>
        </div>
      </div>
    );
  }

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    if (nextRole === 'admin_qr') {
      setPositionLevel('admin_qr');
      setTitle('Staf Departemen QR');
    } else if (nextRole === 'kadep') {
      setPositionLevel('kadept');
      setTitle(`Kadep ${unit}`);
      setManagedUnits((prev) => (prev.length > 0 ? prev : [unit]));
    } else if (nextRole === 'kadiv') {
      setPositionLevel('kadiv');
      setTitle(`Kadiv ${unit}`);
      setManagedUnits((prev) => (prev.length > 0 ? prev : [unit]));
    } else if (nextRole === 'direktur') {
      setPositionLevel('direktur');
      setTitle('Direktur Rumah Sakit');
    } else {
      setPositionLevel('kanit');
      setTitle(`Kanit ${unit}`);
    }
  };

  const toggleManagedUnit = (u: HospitalUnit) => {
    setManagedUnits((prev) =>
      prev.includes(u) ? prev.filter((item) => item !== u) : [...prev, u]
    );
  };

  const toggleEditManagedUnit = (u: HospitalUnit) => {
    setEditManagedUnits((prev) =>
      prev.includes(u) ? prev.filter((item) => item !== u) : [...prev, u]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim() || !email.trim() || !password.trim() || !title.trim()) {
      setErrorMsg('Semua kolom wajib diisi untuk membuat akun karyawan.');
      return;
    }
    if (password.trim().length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }
    if ((role === 'kadep' || role === 'kadiv') && managedUnits.length === 0) {
      setErrorMsg('Pilih minimal 1 unit wewenang untuk akun Kadep / Kadiv.');
      return;
    }
    const res = await createUserAccount({
      name: name.trim(),
      email: email.trim(),
      password: password.trim(),
      title: title.trim(),
      role,
      positionLevel,
      unit,
      managedUnits:
        role === 'kadep' || role === 'kadiv'
          ? managedUnits
          : role === 'kanit' && managedUnits.length > 0
          ? Array.from(new Set([unit, ...managedUnits]))
          : undefined,
    });
    if (!res.ok && res.error) {
      setErrorMsg(res.error);
      return;
    }
    setName('');
    setEmail('');
    setPassword('');
    setTitle('Kanit IGD');
    setRole('kanit');
    setPositionLevel('kanit');
    setManagedUnits(['IGD']);
    setShowCreate(false);
  };

  const openEditUser = (u: UserAccount) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditPosition(u.positionLevel);
    setEditTitle(u.title);
    setEditUnit(u.unit);
    setEditManagedUnits(u.managedUnits && u.managedUnits.length > 0 ? u.managedUnits : [u.unit]);
    setEditActive(u.active);
    setEditError('');
    setResetTarget(null);
    setDeleteTarget(null);
  };

  const handleEditRoleChange = (nextRole: UserRole) => {
    setEditRole(nextRole);
    if (nextRole === 'admin_qr') {
      setEditPosition('admin_qr');
    } else if (nextRole === 'kadep') {
      setEditPosition('kadept');
      if (editManagedUnits.length === 0) setEditManagedUnits([editUnit]);
    } else if (nextRole === 'kadiv') {
      setEditPosition('kadiv');
      if (editManagedUnits.length === 0) setEditManagedUnits([editUnit]);
    } else if (nextRole === 'direktur') {
      setEditPosition('direktur');
    } else {
      setEditPosition('kanit');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError('');
    if (!editName.trim() || !editEmail.trim() || !editTitle.trim()) {
      setEditError('Nama, email, dan jabatan wajib diisi.');
      return;
    }
    if ((editRole === 'kadep' || editRole === 'kadiv') && editManagedUnits.length === 0) {
      setEditError('Pilih minimal 1 unit wewenang untuk akun Kadep / Kadiv.');
      return;
    }
    const res = await updateUserAccount(editingUser.id, {
      name: editName.trim(),
      email: editEmail.trim(),
      role: editRole,
      positionLevel: editPosition,
      title: editTitle.trim(),
      unit: editUnit,
      active: editingUser.id === currentUser.id ? true : editActive,
      managedUnits:
        editRole === 'kadep' || editRole === 'kadiv'
          ? editManagedUnits
          : editRole === 'kanit' && editManagedUnits.length > 0
          ? Array.from(new Set([editUnit, ...editManagedUnits]))
          : undefined,
    });
    if (!res.ok) {
      setEditError(res.error ?? 'Gagal menyimpan perubahan akun.');
      return;
    }
    setEditingUser(null);
  };

  const handleSaveResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError('');
    if (newResetPassword.trim().length < 6) {
      setResetError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newResetPassword !== confirmResetPassword) {
      setResetError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    const res = await resetUserPassword(resetTarget.id, newResetPassword.trim());
    if (!res.ok) {
      setResetError(res.error ?? 'Gagal mereset kata sandi.');
      return;
    }
    setResetTarget(null);
    setNewResetPassword('');
    setConfirmResetPassword('');
  };

  const handleAddUnit = (e: React.FormEvent) => {
    e.preventDefault();
    setUnitFormError('');
    const res = addMasterUnit({
      name: newUnitName.trim(),
      code: newUnitCode.trim().toUpperCase(),
      division: newUnitDivision.trim() || undefined,
    });
    if (!res.ok) {
      setUnitFormError(res.error ?? 'Gagal menambahkan unit.');
      return;
    }
    setNewUnitName('');
    setNewUnitCode('');
    setNewUnitDivision('');
  };

  const openEditUnit = (entry: UnitMasterEntry) => {
    setEditingMasterUnit(entry);
    setEditUnitName(entry.name);
    setEditUnitCode(entry.code);
    setEditUnitDivision(entry.division ?? '');
    setEditUnitError('');
  };

  const handleSaveEditUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMasterUnit) return;
    setEditUnitError('');
    const res = updateMasterUnit(editingMasterUnit.id, {
      name: editUnitName.trim(),
      code: editUnitCode.trim().toUpperCase(),
      division: editUnitDivision.trim() || undefined,
    });
    if (!res.ok) {
      setEditUnitError(res.error ?? 'Gagal memperbarui data unit.');
      return;
    }
    setEditingMasterUnit(null);
  };

  const activeCount = users.filter((u) => u.active).length;
  const activeUnitCount = masterUnits.filter((u) => u.active).length;

  return (
    <div data-sikendi-corporate="true" className="space-y-6">
      <PageHeroBanner
        eyebrow="Manajemen Akses, RBAC 5 Peran & Master Unit"
        title="Daftar Akun Karyawan & Master Data Unit"
        subtitle="Kelola 5 peran terpisah (Admin QR, Kanit, Kadep, Kadiv, dan Direktur) serta master daftar unit rumah sakit Mayapada Hospital Kuningan. Kata sandi tersimpan aman dalam bentuk hash."
        pills={[
          { label: 'Total Akun', value: `${users.length} pengguna` },
          { label: 'Akun Aktif', value: `${activeCount} akun` },
          { label: 'Unit Aktif', value: `${activeUnitCount} unit` },
        ]}
        actions={
          activeSubTab === 'accounts' ? (
            <button
              type="button"
              onClick={() => {
                setShowCreate((v) => !v);
                setEditingUser(null);
                setResetTarget(null);
              }}
              className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#004E82] shadow-[0_8px_24px_rgba(0,40,80,0.18)] hover:bg-white transition-all whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4 text-[#00A63E]" />
              <span>{showCreate ? 'Tutup Form Akun' : 'Tambah Akun Baru'}</span>
            </button>
          ) : undefined
        }
      />

      {/* Sub-Tab Switcher: Akun Pengguna vs Master Data Unit */}
      <div className="ios-glass p-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('accounts')}
          aria-pressed={activeSubTab === 'accounts'}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
            activeSubTab === 'accounts'
              ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Akun Pengguna</span>
          <span
            className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
              activeSubTab === 'accounts'
                ? 'bg-white/25 text-white'
                : 'bg-[#0065A4]/10 text-[#004E82]'
            }`}
          >
            {users.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('units')}
          aria-pressed={activeSubTab === 'units'}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
            activeSubTab === 'units'
              ? 'bg-gradient-to-r from-[#0065A4] to-[#00A63E] text-white shadow-sm'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Master Data Unit</span>
          <span
            className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
              activeSubTab === 'units'
                ? 'bg-white/25 text-white'
                : 'bg-slate-200/80 text-slate-700'
            }`}
          >
            {masterUnits.length}
          </span>
        </button>
      </div>

      {activeSubTab === 'accounts' && (
        <>
          {accountStorageStatus && (
            <div
              role={accountStorageStatus.cloudSynced ? 'status' : 'alert'}
              className={`rounded-2xl border p-4 flex flex-wrap items-start justify-between gap-3 ${
                accountStorageStatus.cloudSynced
                  ? 'border-emerald-200 bg-emerald-50/90 text-emerald-950'
                  : 'border-amber-300 bg-amber-50/95 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                {accountStorageStatus.cloudSynced ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div className="text-xs space-y-1 min-w-0">
                  <p className="font-bold">{accountStorageStatus.label}</p>
                  {accountStorageStatus.detail && (
                    <p className="leading-relaxed opacity-90">{accountStorageStatus.detail}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={refreshingAccounts}
                onClick={async () => {
                  setRefreshingAccounts(true);
                  try {
                    await refreshAccountsFromServer();
                  } finally {
                    setRefreshingAccounts(false);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 disabled:opacity-60 ${
                  accountStorageStatus.cloudSynced
                    ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100'
                    : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingAccounts ? 'animate-spin' : ''}`} />
                <span>{refreshingAccounts ? 'Menyinkronkan...' : 'Sinkronkan Akun'}</span>
              </button>
            </div>
          )}

          {/* CREATE ACCOUNT FORM */}
          {showCreate && (
            <form onSubmit={handleSubmit} className="glass-panel p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-sm font-bold text-slate-900">Buat Akun Karyawan Baru</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700">
                    Nama Lengkap &amp; Gelar *
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: dr. Dimas Pratama, Sp.EM"
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="acc-email" className="block text-xs font-semibold text-slate-700">
                    Email Karyawan *
                  </label>
                  <input
                    id="acc-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="kanit.unit@mayapadahospital.com"
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="acc-pass" className="block text-xs font-semibold text-slate-700">
                    Kata Sandi Awal (Min. 6 karakter) *
                  </label>
                  <div className="mt-1 relative">
                    <input
                      id="acc-pass"
                      type={showCreatePassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-200/90 bg-white/85 pl-3 pr-10 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePassword((prev) => !prev)}
                      aria-label={showCreatePassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-[#0065A4] transition-colors"
                    >
                      {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="acc-role" className="block text-xs font-semibold text-slate-700">
                    Peran Login (5 Role Terpisah)
                  </label>
                  <select
                    id="acc-role"
                    value={role}
                    onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  >
                    <option value="kanit">Kanit (Kepala Unit)</option>
                    <option value="kadep">Kadep (Kepala Departemen)</option>
                    <option value="kadiv">Kadiv (Kepala Divisi)</option>
                    <option value="direktur">Direktur (Monitoring Read-Only)</option>
                    <option value="admin_qr">Admin QR</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="acc-pos" className="block text-xs font-semibold text-slate-700">
                    Tingkat Jabatan
                  </label>
                  <select
                    id="acc-pos"
                    value={positionLevel}
                    onChange={(e) => setPositionLevel(e.target.value as UserPositionLevel)}
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  >
                    {role === 'kanit' && (
                      <>
                        <option value="kanit">Kepala Unit (KANIT — Boleh Membuat Regulasi)</option>
                        <option value="staff">Staf Pelaksana (Hanya Lihat Dokumen Rilis)</option>
                      </>
                    )}
                    {role === 'kadep' && (
                      <option value="kadept">Kepala Departemen (KADEP)</option>
                    )}
                    {role === 'kadiv' && (
                      <option value="kadiv">Kepala Divisi (KADIV)</option>
                    )}
                    {role === 'direktur' && (
                      <option value="direktur">Direktur Rumah Sakit</option>
                    )}
                    {role === 'admin_qr' && <option value="admin_qr">Admin QR</option>}
                  </select>
                </div>

                <div>
                  <label htmlFor="acc-unit" className="block text-xs font-semibold text-slate-700">
                    Unit Induk
                  </label>
                  <select
                    id="acc-unit"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as HospitalUnit)}
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  >
                    {allUnits.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label htmlFor="acc-title" className="block text-xs font-semibold text-slate-700">
                    Nama Jabatan Lengkap *
                  </label>
                  <input
                    id="acc-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Kanit IGD / Kadep Keperawatan / Kadiv Farmasi / Direktur MHKN"
                    className="mt-1 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>
              </div>

              {(role === 'kanit' || role === 'kadep' || role === 'kadiv') && (
                <div className="rounded-2xl border border-[#0065A4]/20 bg-[#0065A4]/[0.04] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#004E82]">
                      Unit Wewenang ({role === 'kanit' ? 'Kanit / Multi-Unit Opsional' : role === 'kadep' ? 'Kadep' : 'Kadiv'}) *
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setManagedUnits((prev) =>
                            Array.from(new Set([...prev, ...ancillaryUnitNames]))
                          )
                        }
                        className="rounded-full border border-[#00A63E]/40 bg-[#00A63E]/10 px-3 py-1 text-[11px] font-bold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-colors"
                      >
                        Pilih Semua Unit Ancillary ({ancillaryUnitNames.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setManagedUnits([unit])}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Reset ke Unit Induk
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {groupedMasterUnits.map((group) => (
                      <div key={group.division} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Divisi {group.division} ({group.units.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setManagedUnits((prev) =>
                                Array.from(
                                  new Set([...prev, ...group.units.map((u) => u.name)])
                                )
                              )
                            }
                            className="text-[10.5px] font-semibold text-[#0065A4] hover:underline"
                          >
                            Pilih semua {group.division}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {group.units.map((u) => {
                            const checked = managedUnits.includes(u.name);
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => toggleManagedUnit(u.name)}
                                className={`rounded-full px-3 py-1 text-xs font-semibold border transition-all ${
                                  checked
                                    ? 'bg-[#0065A4] text-white border-[#0065A4]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-[#0065A4]/40'
                                }`}
                              >
                                {u.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {role === 'direktur' && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
                  Akun <strong>Direktur</strong> memiliki akses monitoring (read-only) untuk melihat seluruh dokumen di semua unit tanpa dapat mengubah atau menyetujui dokumen unit lain. Dokumen yang diinput sendiri oleh Direktur langsung masuk ke tahap Review QR.
                </div>
              )}

              {errorMsg && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white hover:opacity-95 shadow-sm transition-all"
                >
                  Simpan &amp; Aktifkan Akun
                </button>
              </div>
            </form>
          )}

          {/* EDIT ACCOUNT PANEL */}
          {editingUser && (
            <form onSubmit={handleSaveEdit} className="glass-panel p-5 space-y-4 border-2 border-[#0065A4]/30">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Edit Profil &amp; Kewenangan Akun — {editingUser.name}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Perubahan peran, unit induk, dan unit wewenang langsung berlaku.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nama Lengkap *</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Email Karyawan *</label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Jabatan Lengkap *</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Peran Login</label>
                  <select
                    value={editRole}
                    disabled={editingUser.id === currentUser.id}
                    onChange={(e) => handleEditRoleChange(e.target.value as UserRole)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    <option value="kanit">Kanit (Kepala Unit)</option>
                    <option value="kadep">Kadep (Kepala Departemen)</option>
                    <option value="kadiv">Kadiv (Kepala Divisi)</option>
                    <option value="direktur">Direktur (Monitoring Read-Only)</option>
                    <option value="admin_qr">Admin QR</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Tingkat Jabatan</label>
                  <select
                    value={editPosition}
                    onChange={(e) => setEditPosition(e.target.value as UserPositionLevel)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {editRole === 'kanit' && (
                      <>
                        <option value="kanit">Kepala Unit (KANIT)</option>
                        <option value="staff">Staf Pelaksana</option>
                      </>
                    )}
                    {editRole === 'kadep' && <option value="kadept">Kepala Departemen (KADEP)</option>}
                    {editRole === 'kadiv' && <option value="kadiv">Kepala Divisi (KADIV)</option>}
                    {editRole === 'direktur' && <option value="direktur">Direktur Rumah Sakit</option>}
                    {editRole === 'admin_qr' && <option value="admin_qr">Admin QR</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Unit Induk</label>
                  <select
                    value={editUnit}
                    onChange={(e) => setEditUnit(e.target.value as HospitalUnit)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {allUnits.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Status Akun</label>
                  <select
                    value={editActive ? 'active' : 'inactive'}
                    disabled={editingUser.id === currentUser.id}
                    onChange={(e) => setEditActive(e.target.value === 'active')}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    <option value="active">Aktif</option>
                    <option value="inactive">Nonaktif</option>
                  </select>
                </div>
              </div>

              {(editRole === 'kanit' || editRole === 'kadep' || editRole === 'kadiv') && (
                <div className="rounded-2xl border border-[#0065A4]/20 bg-[#0065A4]/[0.04] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#004E82]">
                      Unit Wewenang ({editRole === 'kanit' ? 'Kanit / Multi-Unit' : editRole === 'kadep' ? 'Kadep' : 'Kadiv'}) *
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditManagedUnits((prev) =>
                            Array.from(new Set([...prev, ...ancillaryUnitNames]))
                          )
                        }
                        className="rounded-full border border-[#00A63E]/40 bg-[#00A63E]/10 px-3 py-1 text-[11px] font-bold text-[#007E2E] hover:bg-[#00A63E] hover:text-white transition-colors"
                      >
                        Pilih Semua Unit Ancillary ({ancillaryUnitNames.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditManagedUnits([editUnit])}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Reset ke Unit Induk
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {groupedMasterUnits.map((group) => (
                      <div key={group.division} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Divisi {group.division} ({group.units.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditManagedUnits((prev) =>
                                Array.from(
                                  new Set([...prev, ...group.units.map((u) => u.name)])
                                )
                              )
                            }
                            className="text-[10.5px] font-semibold text-[#0065A4] hover:underline"
                          >
                            Pilih semua {group.division}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {group.units.map((u) => {
                            const checked = editManagedUnits.includes(u.name);
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => toggleEditManagedUnit(u.name)}
                                className={`rounded-full px-3 py-1 text-xs font-semibold border transition-all ${
                                  checked
                                    ? 'bg-[#0065A4] text-white border-[#0065A4]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-[#0065A4]/40'
                                }`}
                              >
                                {u.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {editError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                  {editError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-5 py-2 text-xs font-semibold text-white hover:bg-[#004E82]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          )}

          {/* RESET PASSWORD PANEL */}
          {resetTarget && (
            <form onSubmit={handleSaveResetPassword} className="glass-panel p-5 space-y-4 border-2 border-amber-300">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-600" />
                    <span>Reset Kata Sandi — {resetTarget.name}</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 font-mono">{resetTarget.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kata Sandi Baru (Min. 6 karakter) *
                  </label>
                  <div className="mt-1 relative">
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newResetPassword}
                      onChange={(e) => setNewResetPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-10 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      aria-label={
                        showResetPassword ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-[#0065A4] transition-colors"
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Konfirmasi Kata Sandi Baru *
                  </label>
                  <div className="mt-1 relative">
                    <input
                      type={showConfirmResetPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmResetPassword}
                      onChange={(e) => setConfirmResetPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-3 pr-10 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmResetPassword((prev) => !prev)}
                      aria-label={
                        showConfirmResetPassword
                          ? 'Sembunyikan konfirmasi kata sandi'
                          : 'Tampilkan konfirmasi kata sandi'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-[#0065A4] transition-colors"
                    >
                      {showConfirmResetPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {resetError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                  {resetError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-amber-600 px-5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Simpan Kata Sandi Baru
                </button>
              </div>
            </form>
          )}

          {/* DELETE CONFIRMATION BANNER */}
          {deleteTarget && (
            <div className="glass-panel p-4 border-2 border-rose-300 bg-rose-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-rose-900">
                <p className="font-bold">Konfirmasi Penghapusan Akun</p>
                <p className="mt-0.5">
                  Hapus akun <strong>{deleteTarget.name}</strong> ({deleteTarget.email})? Akun yang
                  dihapus tidak dapat login kembali ke portal.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await deleteUserAccount(deleteTarget.id);
                    if (res.ok) {
                      setDeleteTarget(null);
                    }
                  }}
                  className="rounded-full bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Ya, Hapus Akun
                </button>
              </div>
            </div>
          )}

          {/* Search & 5-Role Filter */}
          <div className="glass-panel p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, email, jabatan, peran, atau unit..."
                className="w-full rounded-full border border-slate-200 bg-white/90 pl-9 pr-4 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', 'Semua'],
                  ['admin_qr', 'Admin QR'],
                  ['kanit', 'Kanit'],
                  ['kadep', 'Kadep'],
                  ['kadiv', 'Kadiv'],
                  ['direktur', 'Direktur'],
                ] as Array<[UserRole | 'ALL', string]>
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRoleFilter(val)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                    roleFilter === val
                      ? 'bg-[#0065A4] text-white'
                      : 'bg-white/80 text-slate-600 border border-slate-200 hover:text-[#0065A4]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                disabled={refreshingAccounts}
                onClick={async () => {
                  setRefreshingAccounts(true);
                  await refreshAccountsFromServer();
                  setRefreshingAccounts(false);
                }}
                title="Muat ulang daftar akun terbaru dari server cloud"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0065A4]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#004E82] hover:bg-[#0065A4]/5 disabled:opacity-60 transition-all"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingAccounts ? 'animate-spin' : ''}`} />
                <span>Sinkronkan</span>
              </button>
            </div>
          </div>

          {/* Responsive Accounts Table */}
          <div className="glass-panel overflow-hidden">
            <HorizontalScrollContainer
              ariaLabel="Tabel daftar akun pengguna"
              hintLabel="Geser tabel daftar akun"
            >
              <table className="w-full min-w-[780px] text-left border-collapse">
                <thead className="bg-white/60 border-b border-slate-200/70 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Nama &amp; Email Karyawan</th>
                    <th className="py-3 px-3 font-semibold">Jabatan &amp; Peran</th>
                    <th className="py-3 px-3 font-semibold">Unit / Wewenang</th>
                    <th className="py-3 px-3 font-semibold">Keamanan Sandi</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi Manajemen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">
                            {u.name}
                            {isSelf && (
                              <span className="ml-1.5 rounded-full bg-[#0065A4]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0065A4]">
                                Anda
                              </span>
                            )}
                          </p>
                          <p className="text-xs font-mono text-slate-500">{u.email}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p className="text-xs font-semibold text-slate-800">{u.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {ROLE_LABELS[u.role] ?? u.role} · {POSITION_LABELS[u.positionLevel] ?? u.positionLevel}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-slate-700">
                          <p>{u.unit}</p>
                          {(u.role === 'kadep' || u.role === 'kadiv') &&
                            u.managedUnits &&
                            u.managedUnits.length > 0 && (
                              <p className="text-[11px] text-[#0065A4] mt-0.5 max-w-xs truncate" title={u.managedUnits.join(', ')}>
                                Binaan: {u.managedUnits.join(', ')}
                              </p>
                            )}
                          {u.role === 'direktur' && (
                            <p className="text-[11px] text-sky-700 mt-0.5">
                              Semua Unit (Monitoring Read-Only)
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            <Lock className="w-3 h-3 text-[#0065A4]" />
                            <span>Terenkripsi</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${
                              u.active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {u.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/8 px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setNewResetPassword('');
                                setConfirmResetPassword('');
                                setResetError('');
                                setEditingUser(null);
                                setDeleteTarget(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-600 hover:text-white transition-colors"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Reset Sandi</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => void toggleUserActive(u.id)}
                              className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors"
                            >
                              {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => {
                                setDeleteTarget(u);
                                setEditingUser(null);
                                setResetTarget(null);
                              }}
                              aria-label={`Hapus akun ${u.name}`}
                              className="rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-35 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </HorizontalScrollContainer>
          </div>
        </>
      )}

      {/* TAB 2: MASTER DATA UNIT (ADMIN QR CRUD) */}
      {activeSubTab === 'units' && (
        <div className="space-y-5">
          {/* Add New Unit Form */}
          <form onSubmit={handleAddUnit} className="glass-panel p-5 space-y-4">
            <div className="pb-2.5 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#00A63E]" />
                <span>Tambah Unit Baru ke Master Data Unit MHKN</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Unit yang ditambahkan otomatis muncul di Dashboard, Input Dokumen, Files, Proses Persetujuan, Daftar Akun, Project, dan Audit Log.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-2">
                <label htmlFor="new-unit-name" className="block text-xs font-semibold text-slate-700">
                  Nama Unit *
                </label>
                <input
                  id="new-unit-name"
                  type="text"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="Contoh: Endoskopi / Hemodialisa"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="new-unit-code" className="block text-xs font-semibold text-slate-700">
                  Kode Unit *
                </label>
                <input
                  id="new-unit-code"
                  type="text"
                  value={newUnitCode}
                  onChange={(e) => setNewUnitCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: END / HD"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase focus:border-[#0065A4] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="new-unit-div" className="block text-xs font-semibold text-slate-700">
                  Divisi
                </label>
                <select
                  id="new-unit-div"
                  value={newUnitDivision}
                  onChange={(e) => setNewUnitDivision(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#0065A4] focus:outline-none"
                >
                  <option value="">-- Pilih Divisi --</option>
                  {MHKN_DIVISIONS.map((div) => (
                    <option key={div} value={div}>
                      {div}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {unitFormError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                {unitFormError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0065A4] to-[#00A63E] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Unit Baru</span>
              </button>
            </div>
          </form>

          {/* Edit Unit Inline Form */}
          {editingMasterUnit && (
            <form onSubmit={handleSaveEditUnit} className="glass-panel p-5 space-y-4 border-2 border-[#0065A4]/30">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">
                  Edit Master Unit — {editingMasterUnit.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingMasterUnit(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nama Unit *</label>
                  <input
                    type="text"
                    value={editUnitName}
                    onChange={(e) => setEditUnitName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Kode Unit *</label>
                  <input
                    type="text"
                    value={editUnitCode}
                    onChange={(e) => setEditUnitCode(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Divisi</label>
                  <select
                    value={editUnitDivision}
                    onChange={(e) => setEditUnitDivision(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih Divisi --</option>
                    {MHKN_DIVISIONS.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {editUnitError && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                  {editUnitError}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMasterUnit(null)}
                  className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0065A4] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#004E82]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan Unit</span>
                </button>
              </div>
            </form>
          )}

          {/* Unit Search & Table */}
          <div className="glass-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="Cari nama unit, kode unit, atau divisi..."
                className="w-full rounded-full border border-slate-200 bg-white/90 pl-9 pr-4 py-2 text-xs text-slate-900 focus:border-[#0065A4] focus:outline-none"
              />
            </div>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums shrink-0">
              Menampilkan {filteredMasterUnits.length} dari {masterUnits.length} unit
            </span>
          </div>

          <div className="glass-panel overflow-hidden">
            <HorizontalScrollContainer
              ariaLabel="Tabel master data unit"
              hintLabel="Geser tabel master unit"
            >
              <table className="w-full min-w-[640px] text-left border-collapse">
                <thead className="bg-white/60 border-b border-slate-200/70 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Nama Unit</th>
                    <th className="py-3 px-3 font-semibold">Kode Unit</th>
                    <th className="py-3 px-3 font-semibold">Divisi</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {filteredMasterUnits.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <span>{entry.name}</span>
                        {entry.isLegacy && (
                          <span className="ml-2 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Unit Eksisting
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs font-bold text-[#004E82]">
                        {entry.code}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {entry.division || '-'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${
                            entry.active
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {entry.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUnit(entry)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#0065A4]/25 bg-[#0065A4]/8 px-2.5 py-1 text-[11px] font-semibold text-[#004E82] hover:bg-[#0065A4] hover:text-white transition-colors"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleMasterUnitActive(entry.id)}
                            className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                          >
                            {entry.active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </HorizontalScrollContainer>
          </div>
        </div>
      )}
    </div>
  );
};
