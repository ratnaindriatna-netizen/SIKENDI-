import type {
  DocumentCategory,
  HospitalDocument,
  HospitalUnit,
  LifecycleStage,
  WorkflowSubStatus,
} from '../types/qr.ts';
import rawRecordsJson from './mhknPenomoranRecords.json' with { type: 'json' };

export interface MhknPenomoranRecord {
  rowNo: string;
  title: string;
  mhgNumber: string;
  newDocNumber: string;
  oldDocNumber: string;
  issueDateRaw: string;
  revisionRaw: string;
  departmentRaw: string;
  statusFlag: string;
  notes: string;
}

/**
 * Referensi resmi dari MASTER LIST ALL SPO MHKN (dropdown / legenda status & revisi)
 */
export const MHKN_MASTER_SPO_LEGEND = {
  origins: ['MHG', 'MHKN'] as const,
  checkMarkers: ['✔', '✖', '?'] as const,
  docStates: ['BARU', 'LAMA'] as const,
  validityStatuses: ['EXPIRED', 'BERLAKU'] as const,
  revisions: ['Revisi 1', 'Revisi 2', 'Revisi 3', 'Revisi 4'] as const,
};

/**
 * 247 Data Resmi Master Penomoran Dokumen MHKN
 * Sumber: PENOMORAN DOKUMEN MHKN (Spreadsheet CSV/XLSX)
 */
export const MHKN_PENOMORAN_RECORDS: MhknPenomoranRecord[] = rawRecordsJson as MhknPenomoranRecord[];

const MONTH_MAP: Record<string, string> = {
  januari: '01',
  january: '01',
  jan: '01',
  februari: '02',
  february: '02',
  feb: '02',
  maret: '03',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  mei: '05',
  may: '05',
  juni: '06',
  june: '06',
  jun: '06',
  juli: '07',
  july: '07',
  jul: '07',
  agustus: '08',
  august: '08',
  agu: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  oktober: '10',
  october: '10',
  okt: '10',
  oct: '10',
  november: '11',
  nov: '11',
  desember: '12',
  december: '12',
  des: '12',
  dec: '12',
};

export function parseIndonesianDateFromRaw(raw: string): string | null {
  if (!raw) return null;
  const lines = raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const candidates: string[] = [];
  for (const line of lines) {
    const slashMatch = line.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (slashMatch) {
      const dd = slashMatch[1].padStart(2, '0');
      const mm = slashMatch[2].padStart(2, '0');
      const yyyy = slashMatch[3];
      if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
        candidates.push(`${yyyy}-${mm}-${dd}`);
        continue;
      }
    }

    const textMatch = line.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
    if (textMatch) {
      const dd = textMatch[1].padStart(2, '0');
      const monthKey = textMatch[2].toLowerCase();
      const mm = MONTH_MAP[monthKey];
      const yyyy = textMatch[3];
      if (mm && Number(dd) >= 1 && Number(dd) <= 31) {
        candidates.push(`${yyyy}-${mm}-${dd}`);
        continue;
      }
    }

    const isoMatch = line.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      candidates.push(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`);
    }
  }

  if (candidates.length === 0) return null;
  return candidates[candidates.length - 1];
}

function addYearsIso(isoDate: string, years: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '2029-01-01';
  const y = parts[0] + years;
  const m = String(parts[1]).padStart(2, '0');
  const d = String(Math.min(parts[2], 28)).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function inferMhknCategory(
  record: Pick<MhknPenomoranRecord, 'title' | 'newDocNumber' | 'mhgNumber' | 'oldDocNumber'>
): DocumentCategory {
  const titleUpper = record.title.toUpperCase();
  const numUpper = `${record.newDocNumber} ${record.mhgNumber} ${record.oldDocNumber}`.toUpperCase();

  if (titleUpper.startsWith('SPO') || /\bSPO\b/.test(titleUpper) || /\/SPO\//.test(numUpper)) {
    return 'SPO';
  }
  if (titleUpper.includes('PROGRAM KERJA') || titleUpper.startsWith('PROGRAM ')) {
    return 'Program Kerja';
  }
  if (titleUpper.includes('LAPORAN EVALUASI')) {
    return 'Laporan Evaluasi';
  }
  if (
    titleUpper.includes('KEBIJAKAN') ||
    /^POL\//.test(numUpper.trim()) ||
    /\bPOL\/MH/.test(numUpper) ||
    /\/KEB\//.test(numUpper)
  ) {
    return 'Kebijakan';
  }
  if (titleUpper.includes('PEDOMAN') || /\/PDM\//.test(numUpper) || /\/PED\//.test(numUpper)) {
    return 'Pedoman';
  }
  if (titleUpper.includes('PANDUAN') || /\/PND\//.test(numUpper) || /\/PAN\//.test(numUpper)) {
    return 'Panduan';
  }
  if (titleUpper.startsWith('SK ') || titleUpper.includes('SURAT KEPUTUSAN') || /\/SK\//.test(numUpper)) {
    return 'SK';
  }
  return 'SK';
}

export function inferMhknUnit(departmentRaw: string, title: string): HospitalUnit {
  const d = departmentRaw.toUpperCase().trim();
  const t = title.toUpperCase();

  if (d) {
    if (d.includes('LEGAL')) return 'Legal';
    if (d.includes('FARMASI') || d.includes('PKPO') || d === 'PPRA') return 'Farmasi';
    if (d.includes('LABORATORIUM') || d.includes('LAB')) return 'Laboratorium';
    if (d.includes('RADIOLOGI')) return 'Radiologi';
    if (d.includes('REHAB')) return 'Rehabilitasi Medik';
    if (d.includes('MRMIK') || d.includes('REKAM MEDIS')) return 'Rekam Medis';
    if (d.includes('HUMAN CAPITAL') || d === 'HC' || d === 'KPS') return 'HC';
    if (d.includes('FMS') || d === 'GA' || d.includes('K3L') || d.includes('MFK')) return 'FMS & GA';
    if (d === 'IT') return 'IT';
    if (d.includes('CSSD')) return 'CSSD';
    if (d.includes('PPI')) return 'PPI';
    if (d.includes('KOMKEP') || d.includes('NURSING')) return 'Nursing Quality';
    if (d.includes('OT') || d.includes('PAB')) return 'OT';
    if (d.includes('CRU')) return 'CRU';
    if (d.includes('DIVISI FA') || d.includes('FINANCE')) return 'Finance';
    if (d.includes('BO ') || d === 'ICA' || d.includes('REGIS')) return 'Patient Relation';
    if (
      d.includes('PMKP') ||
      d.includes('QRM') ||
      d.includes('PSQRM') ||
      d === 'SKP' ||
      d === 'TKRS' ||
      d === 'KE'
    ) {
      return 'QR';
    }
    if (
      d.includes('MEDIS') ||
      d.includes('AKP') ||
      d.includes('PP') ||
      d.includes('PAP') ||
      d.includes('HPK') ||
      d.includes('PONEK') ||
      d.includes('PROGNAS') ||
      d.includes('TB DOTS')
    ) {
      return 'Medis';
    }
  }

  if (t.includes('FARMASI') || t.includes('OBAT') || t.includes('FORMULARIUM')) return 'Farmasi';
  if (t.includes('LABORATORIUM') || t.includes('BANK DARAH')) return 'Laboratorium';
  if (t.includes('RADIOLOGI')) return 'Radiologi';
  if (t.includes('REHABILITASI') || t.includes('FISIOTERAPI')) return 'Rehabilitasi Medik';
  if (t.includes('REKAM MEDIS') || t.includes('MRMIK')) return 'Rekam Medis';
  if (t.includes('CSSD') || t.includes('STERILISASI')) return 'CSSD';
  if (t.includes('PPI') || t.includes('INFEKSI')) return 'PPI';
  if (t.includes('KAMAR BEDAH') || t.includes('OPERASI') || t.includes('ANESTESI')) return 'OT';
  if (t.includes('ICU') || t.includes('NICU') || t.includes('PICU') || t.includes('INTENSIF')) return 'Intensif';
  if (t.includes('IGD') || t.includes('GAWAT DARURAT') || t.includes('CODE BLUE')) return 'IGD';
  if (t.includes('CATHLAB') || t.includes('KATETERISASI')) return 'Cathlab';
  if (t.includes('HEMODIALIS')) return 'Hemodialisis';
  if (t.includes('KEBIDANAN') || t.includes('LDR') || t.includes('PONEK') || t.includes('VK')) return 'LDR';
  if (t.includes('IPD 8')) return 'IPD 8';
  if (t.includes('IPD 7')) return 'IPD 7';
  if (t.includes('IPD') || t.includes('RAWAT INAP')) return 'IPD 5';
  if (t.includes('OPD') || t.includes('RAWAT JALAN')) return 'OPD';
  if (t.includes('GIZI') || t.includes('NUTRITION')) return 'Nutrition & Dietetic';
  if (t.includes('KEPERAWATAN') || t.includes('NURSING')) return 'Nursing Quality';
  if (t.includes('HUMAN CAPITAL') || t.includes('SDM') || t.includes('DIKLAT') || t.includes('KREDENSIAL')) {
    return 'HC';
  }
  if (t.includes('LEGAL') || t.includes('ETIK') || t.includes('HUKUM')) return 'Legal';
  if (t.includes('FINANCE') || t.includes('KEUANGAN') || t.includes('KASIR')) return 'Finance';
  if (t.includes('PURCHASING') || t.includes('PENGADAAN')) return 'Purchasing';
  if (t.includes('COMMERCIAL') || t.includes('MARKETING')) return 'Commercial';
  if (t.includes('PATIENT RELATION') || t.includes('ADMISSION') || t.includes('REGISTRASI')) {
    return 'Patient Relation';
  }
  if (t.includes('IT') || t.includes('SIMRS') || t.includes('SISTEM INFORMASI')) return 'IT';
  if (
    t.includes('K3') ||
    t.includes('FMS') ||
    t.includes('FASILITAS') ||
    t.includes('SANITAS') ||
    t.includes('LIMBAH') ||
    t.includes('B3') ||
    t.includes('KEBAKARAN')
  ) {
    return 'FMS & GA';
  }
  if (
    t.includes('KOMITE MEDIS') ||
    t.includes('DOKTER') ||
    t.includes('MEDIS') ||
    t.includes('PPRA') ||
    t.includes('TB') ||
    t.includes('HIV')
  ) {
    return 'Medis';
  }

  return 'QR';
}

function cleanDocNumberCandidate(raw: string): string {
  const firstLine =
    raw
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)[0] || '';
  return firstLine.replace(/\s+/g, ' ').trim();
}

function resolveMhknDocNumber(
  record: MhknPenomoranRecord,
  index: number,
  category: DocumentCategory
): string {
  const newCand = cleanDocNumberCandidate(record.newDocNumber);
  const mhgCand = cleanDocNumberCandidate(record.mhgNumber);
  const oldCand = cleanDocNumberCandidate(record.oldDocNumber);

  if (newCand && (newCand.includes('/') || newCand.length >= 6)) {
    return newCand.endsWith('/') ? `${newCand}2026` : newCand;
  }
  if (mhgCand && (mhgCand.includes('/') || mhgCand.length >= 6)) {
    return mhgCand;
  }
  if (oldCand && (oldCand.includes('/') || oldCand.length >= 6)) {
    return oldCand;
  }

  const catCode =
    category === 'Pedoman'
      ? 'PDM'
      : category === 'Panduan'
        ? 'PND'
        : category === 'Kebijakan'
          ? 'KEB'
          : category === 'Program Kerja'
            ? 'PROKER'
            : category === 'SPO'
              ? 'SPO'
              : 'SK';
  const seq = String(index + 1).padStart(3, '0');
  return `${seq}/${catCode}/MHKN/2026`;
}

function resolveVersion(record: MhknPenomoranRecord): string {
  const revRaw = record.revisionRaw.trim();
  if (/^\d+$/.test(revRaw)) {
    return `v${Number(revRaw) + 1}.0`;
  }
  const dateLower = record.issueDateRaw.toLowerCase();
  const revMatch = dateLower.match(/rev[\s._-]*0?(\d+)/);
  if (revMatch) {
    return `v${Number(revMatch[1]) + 1}.0`;
  }
  return 'v1.0';
}

function sanitizeFilename(input: string): string {
  return (
    input
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56) || 'Dokumen_MHKN'
  );
}

export function mapPenomoranRecordToDocument(
  record: MhknPenomoranRecord,
  index: number,
  idPrefix = 'mhkn-reg'
): HospitalDocument {
  const category = inferMhknCategory(record);
  const unit = inferMhknUnit(record.departmentRaw, record.title);
  const isAnnualCategory = category === 'Program Kerja' || category === 'Laporan Evaluasi';
  const docNumber = isAnnualCategory ? '' : resolveMhknDocNumber(record, index, category);
  const version = resolveVersion(record);
  const parsedDate = parseIndonesianDateFromRaw(record.issueDateRaw);
  // 1B: Never fabricate effectiveDate or expiryDate when missing from Master Data
  const effectiveDate = parsedDate || '';
  const expiryDate =
    !effectiveDate || isAnnualCategory ? '' : addYearsIso(effectiveDate, 3);
  const documentYear = effectiveDate ? Number(effectiveDate.slice(0, 4)) : undefined;
  const fallbackCreatedDate = effectiveDate || '2026-01-15';

  const isReleased = record.statusFlag === 'TRUE' || record.statusFlag === 'BERLAKU';
  const hasOfficialNumber =
    record.newDocNumber.includes('/') ||
    record.mhgNumber.includes('/') ||
    record.oldDocNumber.includes('/');

  let stage: LifecycleStage;
  let workflowSubStatus: WorkflowSubStatus;
  if (isReleased) {
    stage = 'evaluation';
    workflowSubStatus = 'rilis';
  } else if (hasOfficialNumber) {
    stage = 'qr_review';
    workflowSubStatus = 'review_qr';
  } else {
    stage = 'draft';
    workflowSubStatus = 'draft_unit';
  }

  const safeSlug = sanitizeFilename(record.title);
  const seqNum = 1000 + index + 1;
  const ccCode = isReleased ? `CC-MHKN-${String(index + 1).padStart(4, '0')}` : undefined;

  const metaParts: string[] = [`Master Penomoran Dokumen MHKN (#${record.rowNo})`];
  if (record.departmentRaw) metaParts.push(`Divisi/Pokja: ${record.departmentRaw}`);
  if (record.mhgNumber) metaParts.push(`No. MHG: ${record.mhgNumber.replace(/\n+/g, ' / ')}`);
  if (record.newDocNumber) metaParts.push(`No. Baru: ${record.newDocNumber.replace(/\n+/g, ' / ')}`);
  if (record.oldDocNumber) metaParts.push(`No. Lama: ${record.oldDocNumber.replace(/\n+/g, ' / ')}`);
  if (record.issueDateRaw) metaParts.push(`Terbit: ${record.issueDateRaw.replace(/\n+/g, ' | ')}`);
  if (record.notes) metaParts.push(`Keterangan: ${record.notes.replace(/\n+/g, ' ')}`);

  const tagsSet = new Set<string>(['Master Penomoran MHKN', category, unit]);
  if (record.departmentRaw) {
    record.departmentRaw
      .split(/[,/()]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 28)
      .forEach((t) => tagsSet.add(t));
  }
  if (record.mhgNumber) tagsSet.add(cleanDocNumberCandidate(record.mhgNumber));
  if (record.oldDocNumber) tagsSet.add(cleanDocNumberCandidate(record.oldDocNumber));
  if (isReleased) tagsSet.add('Rilis Aktif');

  return {
    id: `${idPrefix}-${String(index + 1).padStart(3, '0')}`,
    docNumber,
    sequenceNumber: isAnnualCategory ? 0 : seqNum,
    title: record.title,
    category,
    unit,
    version,
    inputType: 'migrasi',
    description: metaParts.join(' · '),
    additionalNotes: record.notes || undefined,
    tags: Array.from(tagsSet).slice(0, 8),
    fileName: `${safeSlug}.pdf`,
    fileType: 'PDF',
    wordFileName: `${safeSlug}.docx`,
    pdfFileName: `${safeSlug}.pdf`,
    hasUploadedPdf: false,
    fileRevisions: [
      {
        id: `rev-${idPrefix}-${index + 1}`,
        version,
        stageLabel: isReleased
          ? 'Migrasi Master Penomoran MHKN (Rilis)'
          : 'Migrasi Master Penomoran MHKN',
        wordFileName: `${safeSlug}.docx`,
        pdfFileName: `${safeSlug}.pdf`,
        uploadedBy: 'Departemen Quality & Risk (MHKN)',
        uploadedAt: `${fallbackCreatedDate} 09:00`,
        note: record.notes || 'Data terimpor dari Master Penomoran Dokumen MHKN',
      },
    ],
    createdAt: fallbackCreatedDate,
    documentDate: effectiveDate || undefined,
    documentYear,
    effectiveDate,
    expiryDate,
    lastReviewedAt: effectiveDate,
    reviewHistory: [],
    effectiveDateHistory: [],
    createdBy: 'dr. Hendra Wijaya, MARS',
    createdByUserId: 'usr-admin-qr',
    submittedByRole: 'admin_qr',
    picInputName: 'Departemen Quality & Risk (MHKN)',
    stage,
    workflowSubStatus,
    assignedReviewer: 'dr. Hendra Wijaya, MARS',
    assignedApproverUnit: `Kepala Unit ${unit}`,
    manualSignatures: {
      kanit: {
        roleLabel: 'Disusun oleh (KANIT)',
        signerName: `Kepala Unit ${unit}`,
        signerTitle: `Kepala Unit ${unit}`,
        status: isReleased ? 'sudah_ditandatangani' : 'belum_diproses',
        verifiedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
        verifiedAt: isReleased ? `${effectiveDate} 10:00` : undefined,
      },
      kadeptKadiv: {
        roleLabel: 'Diperiksa oleh (KADEPT / KADIV)',
        signerName: `Kepala Departemen / Divisi ${unit}`,
        signerTitle: `Kepala Departemen ${unit}`,
        status: isReleased ? 'sudah_ditandatangani' : 'belum_diproses',
        verifiedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
        verifiedAt: isReleased ? `${effectiveDate} 10:15` : undefined,
      },
      direktur: {
        roleLabel: 'Ditetapkan oleh (DIREKTUR)',
        signerName: 'dr. Direktur Mayapada Hospital Kuningan',
        signerTitle: 'Direktur Rumah Sakit',
        status: isReleased ? 'sudah_ditandatangani' : 'belum_diproses',
        verifiedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
        verifiedAt: isReleased ? `${effectiveDate} 10:30` : undefined,
      },
    },
    approverWorkflowApproved: isReleased || stage === 'qr_review',
    approverWorkflowBy:
      isReleased || stage === 'qr_review' ? 'Admin QR (Migrasi Master)' : undefined,
    approverWorkflowAt:
      isReleased || stage === 'qr_review' ? `${effectiveDate} 09:30` : undefined,
    qrReviewedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
    qrReviewedAt: isReleased ? `${effectiveDate} 10:45` : undefined,
    qrVerifiedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
    qrVerifiedAt: isReleased ? `${effectiveDate} 11:00` : undefined,
    ccCompleted: isReleased,
    copyStampType: isReleased ? 'cc' : undefined,
    ccAppliedAt: isReleased ? `${effectiveDate} 11:10` : undefined,
    ccAppliedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
    distributed: isReleased,
    controlCopyStampCode: ccCode,
    ccUnits: isReleased ? [unit, 'QR'] : [unit],
    distributedAt: isReleased ? `${effectiveDate} 11:15` : undefined,
    socialized: isReleased,
    socializedAt: isReleased ? `${effectiveDate} 14:00` : undefined,
    socializedBy: isReleased ? 'Departemen QR MHKN' : undefined,
    releasedAt: isReleased ? `${effectiveDate} 11:15` : undefined,
    releasedBy: isReleased ? 'dr. Hendra Wijaya, MARS' : undefined,
    visitorsCount: isReleased ? 12 + (index % 25) : 0,
    accessLogs: [],
    history: [
      {
        stage,
        actorName: 'dr. Hendra Wijaya, MARS',
        actorRole: 'Admin QR',
        timestamp: `${effectiveDate} 09:00`,
        note: isReleased
          ? 'Terimpor dari Master Penomoran Dokumen MHKN — status Rilis & Berlaku.'
          : 'Terimpor dari Master Penomoran Dokumen MHKN — menunggu verifikasi / penomoran lanjutan.',
      },
    ],
  };
}

export function createMhknPenomoranDocuments(): HospitalDocument[] {
  return MHKN_PENOMORAN_RECORDS.map((record, index) =>
    mapPenomoranRecordToDocument(record, index, 'mhkn-reg')
  );
}
