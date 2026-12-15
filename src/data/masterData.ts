import type { HospitalDocument, HospitalUnit, UnitMasterEntry } from '../types/qr.ts';

export interface OfficialPokjaDefinition {
  code: string;
  name: string;
  standardCodes: string[];
}

export interface OfficialCodeRow {
  no: number;
  code: string;
  description: string;
}

/**
 * 15 Pokja • 222 Kode Tercatat
 * Sumber resmi: Timekeeper_Akreditasi_MHKN_A4_Portrait_2_Kolom.pdf
 */
export const OFFICIAL_POKJA_LIST: OfficialPokjaDefinition[] = [
  {
    code: 'AKP',
    name: 'Akses & Kesinambungan Pelayanan',
    standardCodes: [
      'AKP 1', 'AKP 1.1', 'AKP 1.2', 'AKP 1.3', 'AKP 2', 'AKP 2.1',
      'AKP 3', 'AKP 3.1', 'AKP 4', 'AKP 5', 'AKP 5.1', 'AKP 5.2',
      'AKP 5.3', 'AKP 5.4', 'AKP 5.5', 'AKP 5.6', 'AKP 5.7', 'AKP 6',
    ],
  },
  {
    code: 'HPK',
    name: 'Hak Pasien & Keluarga',
    standardCodes: [
      'HPK 1', 'HPK 1.1', 'HPK 1.2', 'HPK 1.3', 'HPK 1.4', 'HPK 1.5',
      'HPK 2', 'HPK 2.1', 'HPK 2.2', 'HPK 3', 'HPK 4', 'HPK 4.1', 'HPK 4.2',
    ],
  },
  {
    code: 'KE',
    name: 'Komunikasi & Edukasi',
    standardCodes: ['KE 1', 'KE 2', 'KE 3', 'KE 4', 'KE 5', 'KE 6', 'KE 7'],
  },
  {
    code: 'KPS',
    name: 'Kualifikasi & Pendidikan Staf',
    standardCodes: [
      'KPS 1', 'KPS 2', 'KPS 3', 'KPS 4', 'KPS 5', 'KPS 6', 'KPS 7',
      'KPS 8', 'KPS 8.1', 'KPS 9', 'KPS 10', 'KPS 10.1', 'KPS 11',
      'KPS 12', 'KPS 13', 'KPS 14', 'KPS 15', 'KPS 16', 'KPS 17',
      'KPS 18', 'KPS 19',
    ],
  },
  {
    code: 'MFK',
    name: 'Manajemen Fasilitas & Keselamatan',
    standardCodes: [
      'MFK 1', 'MFK 2', 'MFK 3', 'MFK 4', 'MFK 5', 'MFK 5.1', 'MFK 6',
      'MFK 7', 'MFK 8', 'MFK 8.1', 'MFK 8.2', 'MFK 8.2.1', 'MFK 8.3',
      'MFK 9', 'MFK 10', 'MFK 11',
    ],
  },
  {
    code: 'MRMIK',
    name: 'Manajemen Rekam Medis & Informasi Kesehatan',
    standardCodes: [
      'MRMIK 1', 'MRMIK 1.3', 'MRMIK 2', 'MRMIK 2.1', 'MRMIK 2.2',
      'MRMIK 3', 'MRMIK 4', 'MRMIK 5', 'MRMIK 6', 'MRMIK 7', 'MRMIK 8',
      'MRMIK 9', 'MRMIK 10', 'MRMIK 11', 'MRMIK 12', 'MRMIK 13', 'MRMIK 13.1',
    ],
  },
  {
    code: 'PAB',
    name: 'Pelayanan Anestesi & Bedah',
    standardCodes: [
      'PAB 1', 'PAB 2', 'PAB 3', 'PAB 3.1', 'PAB 3.2', 'PAB 4', 'PAB 5',
      'PAB 6', 'PAB 6.1', 'PAB 7', 'PAB 7.1', 'PAB 7.2', 'PAB 7.3', 'PAB 7.4',
    ],
  },
  {
    code: 'PAP',
    name: 'Pelayanan & Asuhan Pasien',
    standardCodes: [
      'PAP 1', 'PAP 1.1', 'PAP 1.2', 'PAP 2', 'PAP 2.1', 'PAP 2.2',
      'PAP 2.3', 'PAP 2.4', 'PAP 2.5', 'PAP 2.6', 'PAP 2.7', 'PAP 3',
      'PAP 4', 'PAP 5',
    ],
  },
  {
    code: 'PKPO',
    name: 'Pelayanan Kefarmasian & Penggunaan Obat',
    standardCodes: [
      'PKPO 1', 'PKPO 2', 'PKPO 3', 'PKPO 3.1', 'PKPO 3.2', 'PKPO 3.3',
      'PKPO 4', 'PKPO 4.1', 'PKPO 5', 'PKPO 5.1', 'PKPO 6', 'PKPO 6.1',
      'PKPO 7', 'PKPO 7.1',
    ],
  },
  {
    code: 'PMKP',
    name: 'Peningkatan Mutu & Keselamatan Pasien',
    standardCodes: [
      'PMKP 1', 'PMKP 2', 'PMKP 3', 'PMKP 4', 'PMKP 4.1', 'PMKP 5',
      'PMKP 6', 'PMKP 7', 'PMKP 8', 'PMKP 9', 'PMKP 10', 'PMKP 11',
    ],
  },
  {
    code: 'PP',
    name: 'Pengkajian Pasien',
    standardCodes: [
      'PP 1', 'PP 1.1', 'PP 1.2', 'PP 1.3', 'PP 2', 'PP 3', 'PP 3.1',
      'PP 3.2', 'PP 3.3', 'PP 3.4', 'PP 3.5', 'PP 3.6', 'PP 3.7',
      'PP 3.8', 'PP 3.9', 'PP 4', 'PP 4.1', 'PP 4.2', 'PP 4.3',
      'PP 4.4', 'PP 4.5',
    ],
  },
  {
    code: 'PPI',
    name: 'Pencegahan & Pengendalian Infeksi',
    standardCodes: [
      'PPI 1', 'PPI 1.1', 'PPI 2', 'PPI 3', 'PPI 4', 'PPI 4.1', 'PPI 5',
      'PPI 6', 'PPI 7', 'PPI 7.1', 'PPI 7.2', 'PPI 8', 'PPI 9', 'PPI 10',
      'PPI 10.1', 'PPI 11', 'PPI 11.1', 'PPI 12', 'PPI 13',
    ],
  },
  {
    code: 'PROGNAS',
    name: 'Program Nasional',
    standardCodes: [
      'PROGNAS 1', 'PROGNAS 1.1', 'PROGNAS 2', 'PROGNAS 2.1', 'PROGNAS 2.2',
      'PROGNAS 3', 'PROGNAS 4', 'PROGNAS 4.1', 'PROGNAS 5', 'PROGNAS 5.1',
      'PROGNAS 6', 'PROGNAS 6.1',
    ],
  },
  {
    code: 'SKP',
    name: 'Sasaran Keselamatan Pasien',
    standardCodes: [
      'SKP 1', 'SKP 2', 'SKP 3', 'SKP 3.1', 'SKP 4', 'SKP 5', 'SKP 6', 'SKP 6.1',
    ],
  },
  {
    code: 'TKRS',
    name: 'Tata Kelola Rumah Sakit',
    standardCodes: [
      'TKRS 1', 'TKRS 2', 'TKRS 3', 'TKRS 3.1', 'TKRS 4', 'TKRS 5',
      'TKRS 6', 'TKRS 7', 'TKRS 7.1', 'TKRS 8', 'TKRS 10', 'TKRS 11',
      'TKRS 12', 'TKRS 13', 'TKRS 14', 'TKRS 15',
    ],
  },
];

export const TOTAL_OFFICIAL_POKJA_STANDARDS: number = OFFICIAL_POKJA_LIST.reduce(
  (sum, pokja) => sum + pokja.standardCodes.length,
  0
);

/**
 * 8 Kode Divisi resmi MHKN (Sumber: Kode Divisi, Departemen dan Unit)
 */
export const OFFICIAL_DIVISIONS: OfficialCodeRow[] = [
  { no: 1, code: 'MED', description: 'Medical' },
  { no: 2, code: 'NUR', description: 'Nursing' },
  { no: 3, code: 'ANCL', description: 'Ancillary' },
  { no: 4, code: 'BO', description: 'Business Office' },
  { no: 5, code: 'CMR', description: 'Commercial' },
  { no: 6, code: 'FA', description: 'Finance Accounting' },
  { no: 7, code: 'FGA', description: 'FMS-GA' },
  { no: 8, code: 'MLN', description: 'Mayapada Laboratory Network' },
];

export const OFFICIAL_DIVISION_CODES: OfficialCodeRow[] = OFFICIAL_DIVISIONS;

/**
 * 40 Kode Departemen dan Unit resmi MHKN (Sumber: Kode Divisi, Departemen dan Unit)
 */
export const OFFICIAL_DEPARTMENT_UNIT_CODES: OfficialCodeRow[] = [
  { no: 1, code: 'ACC', description: 'Accounting' },
  { no: 2, code: 'ADM', description: 'Admission' },
  { no: 3, code: 'BD', description: 'Bank Darah' },
  { no: 4, code: 'CC', description: 'Customer Care' },
  { no: 5, code: 'CRU', description: 'Clinical Research Unit' },
  { no: 6, code: 'FIN', description: 'Finance' },
  { no: 7, code: 'FMS', description: 'Facility Management Safety' },
  { no: 8, code: 'GA', description: 'General Affair' },
  { no: 9, code: 'HCT', description: 'Human Capital' },
  { no: 10, code: 'HD', description: 'Haemodialysis' },
  { no: 11, code: 'HIV-AIDS', description: 'Tim HIV-AIDS (Prognas)' },
  { no: 12, code: 'HKP', description: 'Housekeeping' },
  { no: 13, code: 'ICA', description: 'Admission Corporate' },
  { no: 14, code: 'ICA', description: 'Insurance Corporate Account' },
  { no: 15, code: 'IT', description: 'Information Technology' },
  { no: 16, code: 'K3', description: 'K3 (Kesehatan dan Keselamatan Kerja)' },
  { no: 17, code: 'KEH', description: 'Komite Etik dan Hukum' },
  { no: 18, code: 'KL', description: 'Kesehatan Lingkungan' },
  { no: 19, code: 'KOMKEP', description: 'Komite Keperawatan' },
  { no: 20, code: 'KOMMED', description: 'Komite Medis' },
  { no: 21, code: 'KPRA', description: 'Komite Pengendalian Resistensi Antimikroba' },
  { no: 22, code: 'KSR', description: 'Kasir' },
  { no: 23, code: 'KTKL', description: 'Komite Tenaga Kesehatan lain' },
  { no: 24, code: 'LAB', description: 'Laboratorium' },
  { no: 25, code: 'LGL', description: 'Legal' },
  { no: 26, code: 'LOG', description: 'Logistik' },
  { no: 27, code: 'MER', description: 'Medical Rehabilitation' },
  { no: 28, code: 'MOD', description: 'Manager on Duty' },
  { no: 29, code: 'MR', description: 'Medical Record' },
  { no: 30, code: 'ND', description: 'Nutrition & Dietetics (Gizi)' },
  { no: 31, code: 'PCI', description: 'Komite Pencegahan dan Pengendalian Infeksi' },
  { no: 32, code: 'PDS', description: 'Patient Doctor Services' },
  { no: 33, code: 'PHA', description: 'Farmasi' },
  { no: 34, code: 'PR', description: 'Patient Relation' },
  { no: 35, code: 'PRM', description: 'Panitia Rekam Medis' },
  { no: 36, code: 'PUR', description: 'Procurement/Purchasing' },
  { no: 37, code: 'QRM', description: 'Quality and Risk Management' },
  { no: 38, code: 'RAD', description: 'Radiologi' },
  { no: 39, code: 'REG', description: 'Registrasi' },
  { no: 40, code: 'TB - DOTS', description: 'Tim TB DOTS (Prognas)' },
];

/**
 * Daftar Master Unit Resmi MHKN (31 unit terstandar + kode resmi sesuai tabel Kode Divisi, Departemen dan Unit).
 * Unit lama pada dokumen eksisting (mis. ICU, Keperawatan, FMS/GA) tetap dipertahankan tanpa dihapus.
 */
export const DEFAULT_MASTER_UNITS: UnitMasterEntry[] = [
  { id: 'unit-legal', code: 'LGL', name: 'Legal', divisionCode: 'BO', division: 'Management', active: true },
  { id: 'unit-fms-ga', code: 'FGA', name: 'FMS & GA', divisionCode: 'FGA', division: 'Management', aliases: ['FMSGA', 'FMS/GA'], active: true },
  { id: 'unit-cssd', code: 'CSSD', name: 'CSSD', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-finance', code: 'FIN', name: 'Finance', divisionCode: 'FA', division: 'Management', active: true },
  { id: 'unit-rm', code: 'MR', name: 'Rekam Medis', divisionCode: 'ANCL', division: 'Ancillary', active: true },
  { id: 'unit-pr', code: 'PR', name: 'Patient Relation', divisionCode: 'CMR', division: 'Management', aliases: ['Public Relation'], active: true },
  { id: 'unit-it', code: 'IT', name: 'IT', divisionCode: 'BO', division: 'Management', active: true },
  { id: 'unit-commercial', code: 'CMR', name: 'Commercial', divisionCode: 'CMR', division: 'Management', active: true },
  { id: 'unit-farmasi', code: 'PHA', name: 'Farmasi', divisionCode: 'ANCL', division: 'Ancillary', active: true },
  { id: 'unit-nd', code: 'ND', name: 'Nutrition & Dietetic', divisionCode: 'ANCL', division: 'Ancillary', aliases: ['Gizi'], active: true },
  { id: 'unit-medis', code: 'MED', name: 'Medis', divisionCode: 'MED', division: 'Medical', aliases: ['IPD', 'CRITICAL', 'MCU'], active: true },
  { id: 'unit-radiologi', code: 'RAD', name: 'Radiologi', divisionCode: 'ANCL', division: 'Ancillary', active: true },
  { id: 'unit-rehab', code: 'MER', name: 'Rehabilitasi Medik', divisionCode: 'ANCL', division: 'Ancillary', aliases: ['Fisioterapi'], active: true },
  { id: 'unit-intensif', code: 'INT', name: 'Intensif', divisionCode: 'NUR', division: 'Nursing', aliases: ['Intensive', 'ICU'], active: true },
  { id: 'unit-nq', code: 'NQ', name: 'Nursing Quality', divisionCode: 'NUR', division: 'Nursing', aliases: ['Keperawatan', 'Komkep'], active: true },
  { id: 'unit-mmck', code: 'MMCK', name: 'MMCK', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-ldr', code: 'LDR', name: 'LDR', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-ipd8', code: 'IPD8', name: 'IPD 8', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-ipd7', code: 'IPD7', name: 'IPD 7', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-ipd5', code: 'IPD5', name: 'IPD 5', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-hd', code: 'HD', name: 'Hemodialisis', divisionCode: 'NUR', division: 'Nursing', aliases: ['HD'], active: true },
  { id: 'unit-cathlab', code: 'CATH', name: 'Cathlab', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-ot', code: 'OT', name: 'OT', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-igd', code: 'IGD', name: 'IGD', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-opd', code: 'OPD', name: 'OPD', divisionCode: 'NUR', division: 'Nursing', active: true },
  { id: 'unit-purchasing', code: 'PUR', name: 'Purchasing', divisionCode: 'FA', division: 'Management', active: true },
  { id: 'unit-hc', code: 'HCT', name: 'HC', divisionCode: 'BO', division: 'Management', aliases: ['Human Capital'], active: true },
  { id: 'unit-qr', code: 'QRM', name: 'QR', divisionCode: 'BO', division: 'Komite', aliases: ['QRM', 'QRM (Tim)'], active: true },
  { id: 'unit-cru', code: 'CRU', name: 'CRU', divisionCode: 'MED', division: 'Management', active: true },
  { id: 'unit-lab', code: 'LAB', name: 'Laboratorium', divisionCode: 'ANCL', division: 'Ancillary', active: true },
  { id: 'unit-ppi', code: 'PCI', name: 'PPI', divisionCode: 'MED', division: 'Komite', aliases: ['PPI (Tim)'], active: true },
];

export const OFFICIAL_UNIT_NAMES: string[] = DEFAULT_MASTER_UNITS.map((u) => u.name);

export const LEGACY_UNIT_CODES: Record<string, string> = {
  ICU: 'ICU',
  Keperawatan: 'KEP',
  'FMS/GA': 'FMS',
};

/**
 * Canonical unit alias groups so renamed/legacy units remain matched across
 * Files (Per Unit), Daftar Akun, Review Dokumen, filters, and Master Data without duplicates.
 */
export const UNIT_ALIAS_GROUPS: string[][] = [
  ['Fisioterapi', 'Rehabilitasi Medik'],
  ['Gizi', 'Nutrition & Dietetic'],
  ['Intensive', 'Intensif', 'ICU'],
  ['HD', 'Hemodialisis'],
  ['Human Capital', 'HC'],
  ['Public Relation', 'Patient Relation'],
  ['FMSGA', 'FMS & GA', 'FMS/GA'],
  ['QRM (Tim)', 'QRM', 'QR'],
  ['PPI (Tim)', 'PPI'],
  ['MMCK', 'Nursing Quality', 'Keperawatan'],
  ['IPD', 'Medis'],
];

/**
 * Checks whether two unit names refer to the same canonical unit (including Master Unit aliases).
 */
export function areUnitsEquivalent(
  unitA: string | undefined | null,
  unitB: string | undefined | null,
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): boolean {
  const a = stripUnitWordPrefix(String(unitA ?? '')).toLowerCase();
  const b = stripUnitWordPrefix(String(unitB ?? '')).toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;

  for (const entry of masterUnits) {
    const bucket = [entry.name, ...(entry.aliases ?? [])]
      .map((item) => stripUnitWordPrefix(item).toLowerCase())
      .filter(Boolean);
    if (bucket.includes(a) && bucket.includes(b)) return true;
  }

  for (const group of UNIT_ALIAS_GROUPS) {
    const lowerGroup = group.map((g) => stripUnitWordPrefix(g).toLowerCase());
    if (lowerGroup.includes(a) && lowerGroup.includes(b)) return true;
  }

  return false;
}

/**
 * Resolves a legacy or alias unit name to its current active name in Master Unit.
 */
export function resolveCanonicalUnitName(
  rawUnit: string,
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): string {
  const clean = (rawUnit ?? '').trim();
  if (!clean) return clean;
  const matched = masterUnits.find((entry) => areUnitsEquivalent(entry.name, clean, [entry]));
  if (matched) return matched.name;
  const matchedAlias = masterUnits.find((entry) => areUnitsEquivalent(entry.name, clean, masterUnits));
  return matchedAlias ? matchedAlias.name : clean;
}

/**
 * Returns ONLY active Master Units for input dropdowns (deduplicated, retired units excluded).
 */
export function getActiveMasterUnitNames(
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const entry of masterUnits) {
    if (!entry.active) continue;
    const clean = entry.name.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      ordered.push(clean);
    }
  }
  return ordered;
}

/**
 * Returns all active units belonging to a division (e.g., 'Ancillary' -> all 6 Ancillary units).
 */
export function getDivisionUnits(
  division: 'Medical' | 'Ancillary' | 'Nursing' | 'Komite' | 'Management',
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): UnitMasterEntry[] {
  const target = division.toLowerCase();
  return masterUnits.filter((entry) => {
    if (!entry.active) return false;
    const div = (entry.division ?? '').trim().toLowerCase();
    if (div === target) return true;
    if (target === 'ancillary' && (entry.divisionCode ?? '').toUpperCase() === 'ANCL') return true;
    return false;
  });
}

/**
 * Groups active Master Units by MHKN's 5 official divisions for Unit Wewenang & dropdown optgroups.
 */
export function groupMasterUnitsByDivision(
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): Array<{ division: string; units: UnitMasterEntry[] }> {
  const order = ['Medical', 'Ancillary', 'Nursing', 'Komite', 'Management'] as const;
  const grouped: Array<{ division: string; units: UnitMasterEntry[] }> = [];
  const usedIds = new Set<string>();

  for (const div of order) {
    const units = masterUnits.filter((u) => {
      if (!u.active) return false;
      const d = (u.division ?? '').trim().toLowerCase();
      if (d === div.toLowerCase()) return true;
      if (div === 'Ancillary' && (u.divisionCode ?? '').toUpperCase() === 'ANCL') return true;
      return false;
    });
    units.forEach((u) => usedIds.add(u.id));
    if (units.length > 0) {
      grouped.push({ division: div, units });
    }
  }

  const remaining = masterUnits.filter((u) => u.active && !usedIds.has(u.id));
  if (remaining.length > 0) {
    grouped.push({ division: 'Lainnya', units: remaining });
  }
  return grouped;
}

/**
 * Mengembalikan seluruh unit aktif dari master data + unit lama yang masih melekat
 * pada dokumen eksisting (tanpa menghapus atau memindahkan data lama, dan tanpa duplikasi alias).
 */
export function getAllAvailableUnits(
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS,
  documents: Pick<HospitalDocument, 'unit'>[] = []
): string[] {
  const ordered = getActiveMasterUnitNames(masterUnits);
  const seenLower = new Set(ordered.map((u) => u.toLowerCase()));

  for (const doc of documents) {
    const clean = (doc.unit ?? '').trim();
    if (!clean) continue;
    // Skip if already represented by an active canonical unit or alias
    const alreadyCovered = ordered.some((existing) =>
      areUnitsEquivalent(existing, clean, masterUnits)
    );
    if (!alreadyCovered && !seenLower.has(clean.toLowerCase())) {
      seenLower.add(clean.toLowerCase());
      ordered.push(clean);
    }
  }

  return ordered;
}

/**
 * Resolusi kode unit resmi berdasarkan Master Unit & Tabel Kode Divisi/Departemen/Unit MHKN.
 */
export function resolveUnitCode(
  unitName: string,
  masterUnits: UnitMasterEntry[] = DEFAULT_MASTER_UNITS
): string {
  const clean = (unitName ?? '').trim();
  if (!clean) return 'UNIT';

  const fromMaster = masterUnits.find(
    (u) => u.name.toLowerCase() === clean.toLowerCase() || u.code.toLowerCase() === clean.toLowerCase()
  );
  if (fromMaster) return fromMaster.code;

  if (LEGACY_UNIT_CODES[clean]) return LEGACY_UNIT_CODES[clean];

  const fromDeptTable = OFFICIAL_DEPARTMENT_UNIT_CODES.find(
    (row) =>
      row.description.toLowerCase() === clean.toLowerCase() ||
      row.code.toLowerCase() === clean.toLowerCase()
  );
  if (fromDeptTable) return fromDeptTable.code;

  const fromDivTable = OFFICIAL_DIVISIONS.find(
    (row) =>
      row.description.toLowerCase() === clean.toLowerCase() ||
      row.code.toLowerCase() === clean.toLowerCase()
  );
  if (fromDivTable) return fromDivTable.code;

  const fallback = clean
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 5);
  return fallback || 'UNIT';
}

export interface FilesDivisionUnitSlot {
  /** Unique React key across sections (e.g. 'Medical::OPD' vs 'Nursing::OPD') */
  slotKey: string;
  /** Clean display label without the word "Unit" */
  displayName: string;
  /** Primary canonical unit name stored in documents */
  primaryUnit: HospitalUnit;
  /** All canonical/legacy unit names mapped into this folder slot so zero documents are lost */
  matchUnits: HospitalUnit[];
}

export interface FilesDivisionSection {
  id: 'Medical' | 'Ancillary' | 'Nursing' | 'Komite' | 'Management' | 'Lainnya';
  title: string;
  subtitle: string;
  slots: FilesDivisionUnitSlot[];
}

/**
 * Strips any leading "Unit " prefix from unit display labels (Files Per Unit rule)
 * without altering underlying document data or document codes.
 */
export function stripUnitWordPrefix(name: string): string {
  return name.replace(/^\s*unit\s+/i, '').trim() || name.trim();
}

interface RawDivisionUnitDef {
  displayName: string;
  primaryUnit: HospitalUnit;
  matchUnits: HospitalUnit[];
}

const CORE_FILES_DIVISIONS: Array<{
  id: 'Medical' | 'Ancillary' | 'Nursing' | 'Komite' | 'Management';
  title: string;
  subtitle: string;
  units: RawDivisionUnitDef[];
}> = [
  {
    id: 'Medical',
    title: 'Medical',
    subtitle: 'Pelayanan Medis',
    units: [
      { displayName: 'IPD', primaryUnit: 'IPD', matchUnits: ['IPD', 'Medis'] },
      { displayName: 'OPD', primaryUnit: 'OPD', matchUnits: ['OPD'] },
      { displayName: 'CRITICAL', primaryUnit: 'CRITICAL', matchUnits: ['CRITICAL'] },
      { displayName: 'MCU', primaryUnit: 'MCU', matchUnits: ['MCU'] },
    ],
  },
  {
    id: 'Ancillary',
    title: 'Ancillary',
    subtitle: 'Penunjang Medis',
    units: [
      { displayName: 'Farmasi', primaryUnit: 'Farmasi', matchUnits: ['Farmasi'] },
      { displayName: 'Laboratorium', primaryUnit: 'Laboratorium', matchUnits: ['Laboratorium'] },
      { displayName: 'Radiologi', primaryUnit: 'Radiologi', matchUnits: ['Radiologi'] },
      {
        displayName: 'Fisioterapi',
        primaryUnit: 'Rehabilitasi Medik',
        matchUnits: ['Fisioterapi', 'Rehabilitasi Medik'],
      },
      {
        displayName: 'Gizi',
        primaryUnit: 'Nutrition & Dietetic',
        matchUnits: ['Gizi', 'Nutrition & Dietetic'],
      },
      { displayName: 'Rekam Medis', primaryUnit: 'Rekam Medis', matchUnits: ['Rekam Medis'] },
    ],
  },
  {
    id: 'Nursing',
    title: 'Nursing',
    subtitle: 'Keperawatan',
    units: [
      { displayName: 'IPD 5', primaryUnit: 'IPD 5', matchUnits: ['IPD 5'] },
      { displayName: 'IPD 7', primaryUnit: 'IPD 7', matchUnits: ['IPD 7'] },
      { displayName: 'IPD 8', primaryUnit: 'IPD 8', matchUnits: ['IPD 8'] },
      { displayName: 'LDR', primaryUnit: 'LDR', matchUnits: ['LDR'] },
      {
        displayName: 'Intensive',
        primaryUnit: 'Intensif',
        matchUnits: ['Intensive', 'Intensif', 'ICU'],
      },
      { displayName: 'Cathlab', primaryUnit: 'Cathlab', matchUnits: ['Cathlab'] },
      { displayName: 'OPD', primaryUnit: 'OPD', matchUnits: ['OPD'] },
      { displayName: 'IGD', primaryUnit: 'IGD', matchUnits: ['IGD'] },
      { displayName: 'OT', primaryUnit: 'OT', matchUnits: ['OT'] },
      { displayName: 'HD', primaryUnit: 'Hemodialisis', matchUnits: ['HD', 'Hemodialisis'] },
      { displayName: 'CSSD', primaryUnit: 'CSSD', matchUnits: ['CSSD'] },
      {
        displayName: 'MMCK',
        primaryUnit: 'MMCK',
        matchUnits: ['MMCK', 'Nursing Quality', 'Keperawatan'],
      },
    ],
  },
  {
    id: 'Komite',
    title: 'Komite',
    subtitle: 'Komite & Tim Mutu',
    units: [
      { displayName: 'PPI (Tim)', primaryUnit: 'PPI', matchUnits: ['PPI', 'PPI (Tim)'] },
      { displayName: 'PPRA', primaryUnit: 'PPRA', matchUnits: ['PPRA'] },
      { displayName: 'QRM (Tim)', primaryUnit: 'QR', matchUnits: ['QR', 'QRM', 'QRM (Tim)'] },
      { displayName: 'Komkep', primaryUnit: 'Komkep', matchUnits: ['Komkep'] },
      { displayName: 'KTKL', primaryUnit: 'KTKL', matchUnits: ['KTKL'] },
      { displayName: 'Komite Etik', primaryUnit: 'Komite Etik', matchUnits: ['Komite Etik'] },
      { displayName: 'Medik', primaryUnit: 'Medik', matchUnits: ['Medik'] },
    ],
  },
  {
    id: 'Management',
    title: 'Management',
    subtitle: 'Manajemen & Operasional',
    units: [
      {
        displayName: 'Business Office',
        primaryUnit: 'Business Office',
        matchUnits: ['Business Office'],
      },
      { displayName: 'Finance', primaryUnit: 'Finance', matchUnits: ['Finance'] },
      { displayName: 'Purchasing', primaryUnit: 'Purchasing', matchUnits: ['Purchasing'] },
      { displayName: 'Commercial', primaryUnit: 'Commercial', matchUnits: ['Commercial'] },
      { displayName: 'Human Capital', primaryUnit: 'HC', matchUnits: ['HC', 'Human Capital'] },
      {
        displayName: 'Public Relation',
        primaryUnit: 'Patient Relation',
        matchUnits: ['Public Relation', 'Patient Relation'],
      },
      { displayName: 'Legal', primaryUnit: 'Legal', matchUnits: ['Legal'] },
      {
        displayName: 'FMSGA',
        primaryUnit: 'FMS & GA',
        matchUnits: ['FMSGA', 'FMS & GA', 'FMS/GA'],
      },
      { displayName: 'IT', primaryUnit: 'IT', matchUnits: ['IT'] },
      { displayName: 'CRU', primaryUnit: 'CRU', matchUnits: ['CRU'] },
    ],
  },
];

/**
 * Resolves the clean Files (Per Unit) display label (without "Unit" prefix)
 * for any canonical unit name.
 */
export function getFilesUnitDisplayName(unit: HospitalUnit): string {
  const lower = unit.trim().toLowerCase();
  for (const div of CORE_FILES_DIVISIONS) {
    for (const u of div.units) {
      if (u.matchUnits.some((m) => m.toLowerCase() === lower)) {
        return u.displayName;
      }
    }
  }
  return stripUnitWordPrefix(unit);
}

/**
 * Builds the 5-division folder sections (Medical, Ancillary, Nursing, Komite, Management)
 * matching MHKN's official organizational table, while keeping any custom/legacy units
 * that hold documents visible so zero existing documents are hidden or lost.
 */
export function buildFilesDivisionSections(
  extraUnitsWithDocs: HospitalUnit[] = []
): FilesDivisionSection[] {
  const mappedLower = new Set<string>();
  const sections: FilesDivisionSection[] = CORE_FILES_DIVISIONS.map((div) => {
    const slots: FilesDivisionUnitSlot[] = div.units.map((u) => {
      u.matchUnits.forEach((m) => mappedLower.add(m.toLowerCase()));
      return {
        slotKey: `${div.id}::${u.displayName}`,
        displayName: u.displayName,
        primaryUnit: u.primaryUnit,
        matchUnits: u.matchUnits,
      };
    });
    return {
      id: div.id,
      title: div.title,
      subtitle: div.subtitle,
      slots,
    };
  });

  const unmatched: FilesDivisionUnitSlot[] = [];
  const seenUnmatched = new Set<string>();
  for (const rawUnit of extraUnitsWithDocs) {
    const clean = rawUnit.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (mappedLower.has(lower) || seenUnmatched.has(lower)) continue;
    seenUnmatched.add(lower);
    const displayName = stripUnitWordPrefix(clean);
    unmatched.push({
      slotKey: `Lainnya::${displayName}`,
      displayName,
      primaryUnit: clean,
      matchUnits: [clean],
    });
  }

  if (unmatched.length > 0) {
    sections.push({
      id: 'Lainnya',
      title: 'Bagian Lainnya',
      subtitle: 'Bagian Tambahan',
      slots: unmatched,
    });
  }

  return sections;
}

