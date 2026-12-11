import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DOCUMENT_CATEGORIES,
  HOSPITAL_UNITS,
  type DocumentAuditEntry,
  type DocumentCategory,
  type HospitalDocument,
  type ManualSignatureStatus,
  type UmandRecord,
} from '../types/qr';
import {
  analyzeDocumentHealth,
  buildDepartmentActivity12m,
  buildMonthlyUsageTrends,
} from './documentLogic';
import { formatWibDateOnly, formatWibDateTime, getWibDateKey } from './wibTime';

function formatManualSigStatus(status?: ManualSignatureStatus): string {
  if (status === 'sudah_ditandatangani') return 'Sudah Ditandatangani (Scan PDF Terverifikasi)';
  if (status === 'menunggu_ttd') return 'Menunggu Tanda Tangan Manual (Dokumen Cetak)';
  return 'Belum Diproses';
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = window.atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const SECTION_BODIES: Record<DocumentCategory, Array<{ heading: string; body: string }>> = {
  SPO: [
    {
      heading: '1. PENGERTIAN',
      body: 'Standar Prosedur Operasional (SPO) ini merupakan acuan langkah klinis dan operasional baku yang wajib dijalankan seluruh petugas terkait di Mayapada Hospital Kuningan (MHKN) untuk menjamin mutu layanan dan keselamatan pasien.',
    },
    {
      heading: '2. TUJUAN',
      body: 'Memastikan pelaksanaan tindakan pelayanan dilakukan secara konsisten, terukur, sesuai standar akreditasi STARKES, serta meminimalkan risiko Insiden Keselamatan Pasien (IKP) dan kejadian tidak diharapkan.',
    },
    {
      heading: '3. KEBIJAKAN TERKAIT',
      body: 'Mengacu pada Kebijakan Keselamatan Pasien & Pengendalian Dokumen Departemen Quality & Risk (QR) Mayapada Hospital Kuningan (MHKN) dan Keputusan Direktur yang berlaku.',
    },
    {
      heading: '4. PROSEDUR PELAKSANAAN',
      body: 'a. Lakukan identifikasi pasien menggunakan minimal dua identitas resmi (Nama Lengkap dan Tanggal Lahir / No. RM).\nb. Laksanakan kebersihan tangan (5 Momen WHO) dan gunakan APD sesuai indikasi klinis.\nc. Jalankan tahapan tindakan sesuai ruang lingkup dokumen ini dengan komunikasi efektif SBAR/TBaK.\nd. Dokumentasikan seluruh tindakan, observasi, dan eskalasi pada Rekam Medis Elektronik serta laporkan insiden ke Tim QR <= 2x24 jam bila ditemukan penyimpangan.',
    },
    {
      heading: '5. UNIT TERKAIT & EVALUASI BERKALA',
      body: 'Dokumen ini wajib ditinjau ulang minimal 1 (satu) tahun sekali dan dievaluasi menyeluruh sebelum masa kedaluwarsa (H-6, H-3, dan H-1 bulan) oleh unit pemilik bersama Departemen QR.',
    },
  ],
  Kebijakan: [
    {
      heading: '1. LATAR BELAKANG & DASAR HUKUM',
      body: 'Disusun berdasarkan regulasi Kementerian Kesehatan RI tentang Keselamatan Pasien Rumah Sakit, Standar Akreditasi Rumah Sakit (STARKES), dan tata kelola klinis Mayapada Hospital Kuningan (MHKN).',
    },
    {
      heading: '2. PERNYATAAN KEBIJAKAN',
      body: 'Rumah Sakit menetapkan komitmen penuh terhadap pengendalian risiko, mutu pelayanan, pelaporan insiden tanpa menyalahkan (no-blame culture), serta kepatuhan dokumen terkendali di seluruh unit kerja.',
    },
    {
      heading: '3. RUANG LINGKUP & PENERAPAN',
      body: 'Berlaku bagi seluruh staf medis, keperawatan, penunjang medis, farmasi, manajemen fasilitas, dan tenaga non-klinis di lingkungan Mayapada Hospital Kuningan (MHKN).',
    },
    {
      heading: '4. PENGAWASAN & EVALUASI',
      body: 'Departemen Quality & Risk (QR) bersama Komite Mutu melakukan pemantauan kepatuhan berkala melalui audit dokumen, telusur unit, dan pelaporan indikator mutu kepada Direktur.',
    },
  ],
  Pedoman: [
    {
      heading: '1. PENDAHULUAN & STANDAR PELAYANAN',
      body: 'Pedoman ini menjabarkan kerangka kerja manajerial dan teknis pelayanan unit secara terpadu untuk menjamin konsistensi mutu serta kesiapan sumber daya manusia dan fasilitas.',
    },
    {
      heading: '2. TATA LAKSANA & PENGENDALIAN MUTU',
      body: 'Setiap tahapan pelayanan mengutamakan keselamatan pasien, verifikasi ganda pada area berisiko tinggi, dan dokumentasi lengkap yang dapat diaudit kapan saja.',
    },
    {
      heading: '3. PENCATATAN, PELAPORAN & REVIEW',
      body: 'Hasil pelaksanaan dievaluasi minimal setiap triwulan di tingkat unit dan ditinjau resmi minimal 1 tahun sekali bersama Departemen Quality & Risk.',
    },
  ],
  Panduan: [
    {
      heading: '1. DEFINISI & RUANG LINGKUP',
      body: 'Panduan praktis lapangan untuk membantu petugas mengambil keputusan cepat, tepat, dan terkoordinasi dalam kondisi rutin maupun darurat rumah sakit.',
    },
    {
      heading: '2. ALUR TINDAKAN PRAKTIS & ESKALASI',
      body: 'Ikuti urutan prioritas keselamatan jiwa/pasien, aktivasi kode darurat unit apabila relevan, koordinasi antar-unit terkait, serta dokumentasi bukti sosialisasi (Portal UMAN).',
    },
    {
      heading: '3. DOKUMENTASI & SOSIALISASI',
      body: 'Setiap perubahan panduan wajib disosialisasikan kepada seluruh staf unit terdampak dengan kelengkapan Undangan, Materi, Absensi, dan Notulen di Portal UMAN (Dokumentasi Foto bersifat opsional).',
    },
  ],
  SK: [
    {
      heading: 'MENIMBANG & MENGINGAT',
      body: 'Bahwa dalam rangka menjamin tata kelola mutu, keselamatan pasien, dan manajemen risiko di Mayapada Hospital Kuningan (MHKN), dipandang perlu menetapkan Surat Keputusan Direktur tentang pengesahan struktur dan regulasi terkait.',
    },
    {
      heading: 'MEMUTUSKAN / MENETAPKAN',
      body: 'Kesatu: Memberlakukan ketentuan dan penugasan sebagaimana tercantum dalam ruang lingkup dokumen resmi ini.\nKedua: Segala pelaksanaan dievaluasi secara berkala oleh Departemen Quality & Risk.\nKetiga: Keputusan ini berlaku sejak tanggal ditetapkan hingga masa berlaku berakhir atau dilakukan revisi resmi.',
    },
  ],
  'Program Kerja': [
    {
      heading: '1. LATAR BELAKANG & TUJUAN PROGRAM',
      body: 'Program Kerja unit disusun sebagai rencana operasional tahunan untuk pencapaian indikator mutu, keselamatan pasien, dan target akreditasi STARKES di Mayapada Hospital Kuningan (MHKN).',
    },
    {
      heading: '2. KEGIATAN POKOK, JADWAL & ANGGARAN',
      body: 'Seluruh kegiatan dijadwalkan per triwulan dengan penanggung jawab unit, sasaran terukur, serta pemantauan pencapaian berkala oleh Kepala Unit dan Kepala Departemen/Divisi.',
    },
    {
      heading: '3. EVALUASI & PELAPORAN',
      body: 'Capaian program kerja dievaluasi setiap triwulan dan dilaporkan secara resmi kepada Departemen Quality & Risk serta Direktur Rumah Sakit.',
    },
  ],
  'Laporan Evaluasi': [
    {
      heading: '1. RINGKASAN PELAKSANAAN & INDIKATOR MUTU',
      body: 'Laporan Evaluasi ini merangkum capaian implementasi program kerja, tren kepatuhan prosedur, serta analisis insiden keselamatan pasien pada periode berjalan.',
    },
    {
      heading: '2. ANALISIS AKAR MASALAH & RENCANA TINDAK LANJUT (RTL)',
      body: 'Setiap deviasi dari target standar dianalisis menggunakan metode PDSA/RCA dan dilengkapi Rencana Tindak Lanjut (RTL) dengan batas waktu perbaikan yang jelas.',
    },
    {
      heading: '3. REKOMENDASI MANAJEMEN',
      body: 'Hasil evaluasi disampaikan kepada Kepala Departemen/Divisi, Departemen Quality & Risk, dan Direktur Rumah Sakit untuk penetapan perbaikan berkelanjutan.',
    },
  ],
};

/**
 * Generates an authentic multi-page hospital PDF binary (Uint8Array) for in-browser preview
 * using pdfjs-dist, prioritizing uploaded signed PDF scan or draft PDF if available.
 */
export function buildDocumentPreviewPdfBytes(
  doc: HospitalDocument,
  linkedUmand?: UmandRecord
): Uint8Array {
  const existingPdfBase64 = doc.signedPdfBase64 || doc.pdfFileBase64 || doc.uploadedPdfBase64;
  if (existingPdfBase64 && typeof window !== 'undefined') {
    try {
      return base64ToUint8Array(existingPdfBase64);
    } catch {
      // Fallback to generated PDF preview
    }
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const health = analyzeDocumentHealth(doc);

  // Page 1: Official Institutional Header Box (Mayapada Blue + Green Strip)
  pdf.setFillColor(0, 101, 164);
  pdf.rect(14, 14, 182, 12, 'F');
  pdf.setFillColor(0, 166, 62);
  pdf.rect(14, 26, 182, 1.4, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('MAYAPADA HOSPITAL KUNINGAN — DEPARTEMEN QUALITY & RISK (QR)', 18, 21.5);
  pdf.setFontSize(8.2);
  pdf.setFont('helvetica', 'normal');
  pdf.text('DOKUMEN TERKENDALI · MHKN', 192, 21.5, { align: 'right' });

  // Formal metadata header table
  autoTable(pdf, {
    startY: 28,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.8, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    body: [
      [
        { content: `${doc.category.toUpperCase()}\n${doc.title}`, colSpan: 2, styles: { fontStyle: 'bold', fontSize: 10 } },
        { content: `No. Dokumen:\n${doc.docNumber}\nVersi: ${doc.version}`, styles: { fontStyle: 'bold' } },
      ],
      [
        `Unit Pemilik: ${doc.unit}`,
        `Status: ${health.statusLabel}`,
        `Control Copy: ${doc.controlCopyStampCode ?? 'Proses Rilis'}`,
      ],
      [
        `Tanggal Berlaku: ${doc.effectiveDate}`,
        `Masa Berlaku s/d: ${doc.expiryDate}`,
        `Review Terakhir: ${doc.lastReviewedAt}`,
      ],
    ],
  });

  let cursorY = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 72;
  cursorY += 8;

  // Scope / Executive Description
  pdf.setTextColor(0, 101, 164);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('RINGKASAN & RUANG LINGKUP DOKUMEN', 14, cursorY);
  cursorY += 5;

  pdf.setTextColor(30, 41, 59);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  const descLines = pdf.splitTextToSize(doc.description, 182);
  pdf.text(descLines, 14, cursorY);
  cursorY += descLines.length * 4.8 + 6;

  // Structured Regulatory Content Sections
  const sections = SECTION_BODIES[doc.category] ?? SECTION_BODIES.SPO;
  for (const sec of sections) {
    if (cursorY > 255) {
      pdf.addPage();
      cursorY = 20;
    }
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.text(sec.heading, 14, cursorY);
    cursorY += 4.8;

    pdf.setTextColor(51, 65, 85);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const lines = pdf.splitTextToSize(sec.body, 182);
    pdf.text(lines, 14, cursorY);
    cursorY += lines.length * 4.5 + 5.5;
  }

  // Page 2: Verification, 3 Manual Signatures, CC Distribution & Portal UMAN
  pdf.addPage();
  pdf.setFillColor(248, 250, 252);
  pdf.rect(14, 14, 182, 14, 'F');
  pdf.setDrawColor(203, 213, 225);
  pdf.rect(14, 14, 182, 14, 'S');
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('LEMBAR PENGESAHAN (3 TTD MANUAL), DISTRIBUSI & PORTAL UMAN', 18, 22.5);

  autoTable(pdf, {
    startY: 34,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Persyaratan Tanda Tangan Manual', 'Pejabat Penandatangan', 'Status Verifikasi Scan PDF']],
    headStyles: { fillColor: [0, 101, 164], textColor: [255, 255, 255], fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 3 },
    body: [
      [
        '1. Tanda Tangan Kepala Unit (KANIT)',
        `${doc.manualSignatures?.kanit?.signerName ?? doc.createdBy} (${doc.manualSignatures?.kanit?.signerTitle ?? `Kanit ${doc.unit}`})`,
        formatManualSigStatus(doc.manualSignatures?.kanit?.status),
      ],
      [
        '2. Tanda Tangan KADEPT / KADIV',
        `${doc.manualSignatures?.kadeptKadiv?.signerName ?? doc.assignedApproverUnit} (${doc.manualSignatures?.kadeptKadiv?.signerTitle ?? 'KADEPT / KADIV'})`,
        formatManualSigStatus(doc.manualSignatures?.kadeptKadiv?.status),
      ],
      [
        '3. Tanda Tangan Direktur Rumah Sakit',
        `${doc.manualSignatures?.direktur?.signerName ?? 'Direktur Mayapada Hospital Kuningan'} (${doc.manualSignatures?.direktur?.signerTitle ?? 'Direktur RS'})`,
        formatManualSigStatus(doc.manualSignatures?.direktur?.status),
      ],
      [
        'Review Departemen QR',
        doc.qrReviewedBy ?? doc.assignedReviewer,
        doc.qrReviewedAt ? `Direview QR pada ${doc.qrReviewedAt}` : 'Menunggu Review QR',
      ],
    ],
  });

  const sigY = ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95) + 10;

  autoTable(pdf, {
    startY: sigY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Atribut Distribusi & Sosialisasi', 'Keterangan']],
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 3 },
    body: [
      [
        'Jenis Salinan (CC / UNCC)',
        doc.copyStampType === 'uncc'
          ? 'UNCC (Uncontrolled Copy)'
          : doc.ccCompleted
          ? 'CC (Controlled Copy)'
          : 'Belum Diberikan Copy',
      ],
      ['Unit Penerima Distribusi (CC)', doc.ccUnits.join(', ')],
      [
        'Bukti Sosialisasi (Portal UMAN)',
        linkedUmand
          ? `${linkedUmand.eventTitle} (${linkedUmand.eventDate} · ${linkedUmand.participantCount} peserta)`
          : doc.socialized
          ? `Tersosialisasi pada ${doc.socializedAt ?? '-'}`
          : 'Belum tertaut bukti Portal UMAN',
      ],
      ['Pasangan Berkas Word (.docx)', doc.finalWordFileName ?? doc.wordFileName ?? '-'],
      ['Pasangan Berkas PDF (.pdf)', doc.signedPdfFileName ?? doc.pdfFileName ?? doc.fileName],
      ['Kata Kunci Insiden (Smart Search)', doc.tags.join(', ') || '-'],
    ],
  });

  // Watermark/Footer on all pages
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Salinan Terkendali QR Portal MHKN · ${doc.docNumber} (${doc.version}) · Mayapada Hospital Kuningan`,
      14,
      287
    );
    pdf.text(`Halaman ${p} dari ${totalPages}`, 196, 287, { align: 'right' });
  }

  const arrayBuffer = pdf.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

/**
 * Exports a formatted Executive Management Review PDF report from Dashboard KPIs & Document Summary.
 */
export function exportDashboardSummaryPdf(params: {
  documents: HospitalDocument[];
  umands: UmandRecord[];
  generatedBy: string;
  generatedRole: string;
  referenceDate?: Date;
}): string {
  const { documents, umands, generatedBy, generatedRole, referenceDate = new Date() } = params;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateIso = getWibDateKey(referenceDate);
  const datePretty = referenceDate.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });

  const analyzed = documents.map((doc) => ({
    doc,
    health: analyzeDocumentHealth(doc, referenceDate),
  }));

  const nearExpiry = analyzed.filter(
    (a) => a.health.status === 'mendekati_expired' || a.health.status === 'expired'
  );
  const annualReviewDue = analyzed.filter(
    (a) => a.doc.stage === 'evaluation' && a.health.annualReviewDue
  );
  const waitingApproval = documents.filter(
    (d) =>
      d.stage === 'kadep_review' ||
      d.stage === 'kadiv_review' ||
      d.stage === 'qr_review' ||
      d.stage === 'ready_to_print' ||
      d.stage === 'pending_verification'
  );
  const activeCount = analyzed.filter((a) => a.health.status === 'berlaku').length;

  // Institutional Header Banner (Mayapada Blue + Green Accent)
  pdf.setFillColor(0, 101, 164);
  pdf.rect(0, 0, 210, 34, 'F');
  pdf.setFillColor(0, 166, 62);
  pdf.rect(0, 34, 210, 2.2, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text('LAPORAN RINGKASAN MUTU & PENGENDALIAN DOKUMEN', 14, 15);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(224, 242, 254);
  pdf.text('Mayapada Hospital Kuningan (MHKN) · Departemen Quality & Risk (QR) — Tinjauan Manajemen', 14, 22);
  pdf.setFontSize(8.5);
  pdf.text(`Tanggal Cetak: ${datePretty}   |   Disusun oleh: ${generatedBy} (${generatedRole})`, 14, 29);

  // Section 1: KPI Summary
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('1. Ringkasan KPI Kategori & Metrik Operasional', 14, 46);

  const categoryRows = DOCUMENT_CATEGORIES.map((cat) => [
    cat,
    String(documents.filter((d) => d.category === cat && d.stage !== 'archived').length),
    String(
      analyzed.filter((a) => a.doc.category === cat && a.health.status === 'berlaku').length
    ),
    String(
      analyzed.filter(
        (a) =>
          a.doc.category === cat &&
          (a.health.status === 'mendekati_expired' ||
            a.health.status === 'perlu_review' ||
            a.health.status === 'expired')
      ).length
    ),
  ]);
  categoryRows.push(['Portal UMAN (Kegiatan & Sosialisasi)', String(umands.length), String(umands.length), '0']);

  autoTable(pdf, {
    startY: 50,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    head: [['Kategori Dokumen', 'Total Aktif/Proses', 'Berlaku (Hijau)', 'Perlu Review / Expired']],
    headStyles: { fillColor: [0, 101, 164], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    body: categoryRows,
  });

  let y = ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 100) + 6;

  autoTable(pdf, {
    startY: y,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['Indikator Operasional Utama', 'Jumlah', 'Keterangan Tindak Lanjut']],
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    body: [
      ['Dokumen Berlaku Normal (Hijau)', String(activeCount), 'Sesuai masa berlaku dan siklus review'],
      [
        'Dokumen Mendekati Expired (< 6 Bulan) & Expired',
        String(nearExpiry.length),
        'Mencakup H-6, H-3, H-1 bulan & lewat jatuh tempo',
      ],
      [
        'Wajib Review Tahunan (>= 1 Tahun)',
        String(annualReviewDue.length),
        'Perlu verifikasi evaluasi berkala bersama QR',
      ],
      [
        'Antrean Review QR, Waiting Approval & Rilis',
        String(waitingApproval.length),
        'Sedang berjalan pada tahapan 2-4 siklus hidup',
      ],
    ],
  });

  y = ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 10;

  // Section 2: Breakdown per Unit
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('2. Breakdown Jumlah Dokumen per Unit Kerja', 14, y);

  const unitRows = HOSPITAL_UNITS.map((unit) => {
    const unitDocs = analyzed.filter((a) => a.doc.unit === unit && a.doc.stage !== 'archived');
    const aktif = unitDocs.filter((a) => a.health.status === 'berlaku').length;
    const perhatian = unitDocs.filter(
      (a) =>
        a.health.status === 'mendekati_expired' ||
        a.health.status === 'perlu_review' ||
        a.health.status === 'expired'
    ).length;
    const proses = unitDocs.filter((a) => a.health.status === 'dalam_proses').length;
    return [unit, String(aktif), String(perhatian), String(proses), String(unitDocs.length)];
  });

  autoTable(pdf, {
    startY: y + 4,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    head: [['Unit Kerja', 'Berlaku (Hijau)', 'Perlu Perhatian (Kuning/Merah)', 'Dalam Proses', 'Total']],
    headStyles: { fillColor: [3, 105, 161], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
    body: unitRows,
  });

  // Page 2: Early Warning Priority Action List
  pdf.addPage();
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('3. Daftar Peringatan Dini & Prioritas Evaluasi Berkala', 14, 20);

  const warningDocs = analyzed
    .filter(
      (a) =>
        a.doc.stage === 'evaluation' &&
        (a.health.expiryWindow !== null || a.health.annualReviewDue)
    )
    .sort((a, b) => a.health.daysUntilExpiry - b.health.daysUntilExpiry);

  autoTable(pdf, {
    startY: 25,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['No. Dokumen', 'Judul Dokumen', 'Unit', 'Tgl Expired', 'Status Peringatan']],
    headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.5 },
    body:
      warningDocs.length > 0
        ? warningDocs.map(({ doc, health }) => [
            doc.docNumber,
            doc.title,
            doc.unit,
            doc.expiryDate,
            health.statusLabel,
          ])
        : [['-', 'Seluruh dokumen aktif berada pada masa berlaku aman.', '-', '-', 'Aman']],
  });

  // Page footers
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `QR Portal Mayapada Hospital Kuningan (MHKN) · Laporan Tinjauan Manajemen (${dateIso})`,
      14,
      287
    );
    pdf.text(`Halaman ${p} dari ${pages}`, 196, 287, { align: 'right' });
  }

  const fileName = `Laporan_Ringkasan_Mutu_QR_MHKN_${dateIso}.pdf`;
  pdf.save(fileName);
  return fileName;
}

export interface MonthlyReportJsonPayload {
  reportTitle: string;
  hospitalName: string;
  periodLabel: string;
  generatedAt: string;
  generatedBy: string;
  generatedRole: string;
  metrics: {
    totalDocuments: number;
    activeDocuments: number;
    nearExpiryDocuments: number;
    annualReviewDue: number;
    waitingApproval: number;
    obsoleteDocuments: number;
    umandEvents: number;
    totalVisitors: number;
    totalAuditEvents: number;
    complianceRatePct: number;
  };
  categories: Array<{
    category: string;
    total: number;
    active: number;
    attention: number;
  }>;
  charts: {
    unitBreakdown: Array<{
      unit: string;
      aktif: number;
      perhatian: number;
      proses: number;
      total: number;
    }>;
    usageTrends12m: Array<{
      monthLabel: string;
      views: number;
      downloads: number;
      updates: number;
      total: number;
    }>;
    departmentActivity12m: Array<{
      unit: string;
      views: number;
      downloads: number;
      approvals: number;
      totalActivity: number;
    }>;
  };
  documentStatuses: Array<{
    docNumber: string;
    title: string;
    unit: string;
    category: string;
    version: string;
    expiryDate: string;
    statusLabel: string;
    colorTone: 'green' | 'amber' | 'red' | 'blue';
  }>;
}

/**
 * Builds the canonical JSON payload for the Monthly Management Report
 * covering current KPI metrics, chart datasets, and full document statuses.
 */
export function buildMonthlyReportJson(params: {
  documents: HospitalDocument[];
  umands: UmandRecord[];
  auditLogs: DocumentAuditEntry[];
  generatedBy: string;
  generatedRole: string;
  referenceDate?: Date;
}): MonthlyReportJsonPayload {
  const {
    documents,
    umands,
    auditLogs,
    generatedBy,
    generatedRole,
    referenceDate = new Date(),
  } = params;

  const analyzed = documents.map((doc) => ({
    doc,
    health: analyzeDocumentHealth(doc, referenceDate),
  }));

  const activeDocuments = analyzed.filter((a) => a.health.status === 'berlaku').length;
  const nearExpiryDocuments = analyzed.filter(
    (a) => a.health.status === 'mendekati_expired' || a.health.status === 'expired'
  ).length;
  const annualReviewDue = analyzed.filter(
    (a) => a.doc.stage === 'evaluation' && a.health.annualReviewDue
  ).length;
  const waitingApproval = documents.filter(
    (d) =>
      d.stage === 'kadep_review' ||
      d.stage === 'kadiv_review' ||
      d.stage === 'qr_review' ||
      d.stage === 'ready_to_print' ||
      d.stage === 'pending_verification'
  ).length;
  const obsoleteDocuments = documents.filter((d) => d.stage === 'archived').length;
  const nonArchived = Math.max(1, documents.length - obsoleteDocuments);
  const complianceRatePct = Math.round((activeDocuments / nonArchived) * 100);
  const totalVisitors = documents.reduce((acc, d) => acc + d.visitorsCount, 0);

  const categories: MonthlyReportJsonPayload['categories'] = DOCUMENT_CATEGORIES.map((cat) => ({
    category: cat,
    total: documents.filter((d) => d.category === cat && d.stage !== 'archived').length,
    active: analyzed.filter((a) => a.doc.category === cat && a.health.status === 'berlaku').length,
    attention: analyzed.filter(
      (a) =>
        a.doc.category === cat &&
        (a.health.status === 'mendekati_expired' ||
          a.health.status === 'perlu_review' ||
          a.health.status === 'expired')
    ).length,
  }));
  categories.push({
    category: 'Portal UMAN',
    total: umands.length,
    active: umands.length,
    attention: 0,
  });

  const unitBreakdown = HOSPITAL_UNITS.map((unit) => {
    const unitDocs = analyzed.filter((a) => a.doc.unit === unit && a.doc.stage !== 'archived');
    const aktif = unitDocs.filter((a) => a.health.status === 'berlaku').length;
    const perhatian = unitDocs.filter(
      (a) =>
        a.health.status === 'mendekati_expired' ||
        a.health.status === 'perlu_review' ||
        a.health.status === 'expired'
    ).length;
    const proses = unitDocs.filter((a) => a.health.status === 'dalam_proses').length;
    return { unit, aktif, perhatian, proses, total: unitDocs.length };
  });

  const usageTrends12m = buildMonthlyUsageTrends(documents, auditLogs, 'ALL', referenceDate).map(
    (pt) => ({
      monthLabel: pt.monthLabel,
      views: pt.views,
      downloads: pt.downloads,
      updates: pt.updates,
      total: pt.total,
    })
  );

  const departmentActivity12m = buildDepartmentActivity12m(documents, auditLogs).map((d) => ({
    unit: d.unit,
    views: d.views,
    downloads: d.downloads,
    approvals: d.approvals,
    totalActivity: d.totalActivity,
  }));

  const documentStatuses = analyzed.map(({ doc, health }) => ({
    docNumber: doc.docNumber,
    title: doc.title,
    unit: doc.unit,
    category: doc.category,
    version: doc.version,
    expiryDate: formatWibDateOnly(doc.expiryDate),
    statusLabel: health.statusLabel,
    colorTone: health.colorTone,
  }));

  const periodLabel = referenceDate.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });

  return {
    reportTitle: 'Monthly Quality & Document Control Report',
    hospitalName: 'Mayapada Hospital Kuningan (MHKN) · Departemen Quality & Risk (QR)',
    periodLabel,
    generatedAt: formatWibDateTime(referenceDate.toISOString()),
    generatedBy,
    generatedRole,
    metrics: {
      totalDocuments: documents.length,
      activeDocuments,
      nearExpiryDocuments,
      annualReviewDue,
      waitingApproval,
      obsoleteDocuments,
      umandEvents: umands.length,
      totalVisitors,
      totalAuditEvents: auditLogs.length,
      complianceRatePct,
    },
    categories,
    charts: {
      unitBreakdown,
      usageTrends12m,
      departmentActivity12m,
    },
    documentStatuses,
  };
}

/**
 * Generates a formatted multi-page Monthly Report PDF directly from the structured JSON payload,
 * including KPI boxes, vector-drawn charts (unit stacked bar + 12-month usage trend), and complete document statuses.
 */
export function exportMonthlyReportFromJsonPdf(
  report: MonthlyReportJsonPayload
): { fileName: string; payload: MonthlyReportJsonPayload } {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Page 1 Header Banner (Mayapada Blue + Mayapada Green Accent)
  pdf.setFillColor(0, 101, 164);
  pdf.rect(0, 0, 210, 38, 'F');
  pdf.setFillColor(0, 166, 62);
  pdf.rect(0, 38, 210, 2.5, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14.5);
  pdf.text(`MONTHLY REPORT — ${report.periodLabel.toUpperCase()}`, 14, 15);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(224, 242, 254);
  pdf.text(report.hospitalName, 14, 22.5);

  pdf.setFontSize(8.2);
  pdf.setTextColor(226, 232, 240);
  pdf.text(
    `Generated: ${report.generatedAt}   |   Disusun oleh: ${report.generatedBy} (${report.generatedRole})`,
    14,
    30.5
  );

  // Executive KPI Metric Cards (4 colored vector cards)
  const kpiCards = [
    {
      label: 'DOKUMEN BERLAKU',
      value: String(report.metrics.activeDocuments),
      sub: `Kepatuhan ${report.metrics.complianceRatePct}%`,
      fill: [0, 166, 62] as [number, number, number],
    },
    {
      label: 'MENDEKATI EXPIRED',
      value: String(report.metrics.nearExpiryDocuments),
      sub: 'H-6 / H-3 / H-1 / Exp',
      fill: [217, 119, 6] as [number, number, number],
    },
    {
      label: 'WAJIB REVIEW',
      value: String(report.metrics.annualReviewDue),
      sub: 'Evaluasi >= 1 Tahun',
      fill: [225, 29, 72] as [number, number, number],
    },
    {
      label: 'WAITING APPROVAL',
      value: String(report.metrics.waitingApproval),
      sub: 'Review, TTD & Rilis',
      fill: [0, 101, 164] as [number, number, number],
    },
  ];

  const cardW = 43;
  const cardGap = 3.3;
  kpiCards.forEach((card, idx) => {
    const x = 14 + idx * (cardW + cardGap);
    pdf.setFillColor(card.fill[0], card.fill[1], card.fill[2]);
    pdf.roundedRect(x, 46, cardW, 24, 2.5, 2.5, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.text(card.label, x + 3.5, 52.5);
    pdf.setFontSize(16);
    pdf.text(card.value, x + 3.5, 61.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(card.sub, x + 3.5, 67);
  });

  // Section 1: Category Breakdown Table
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('1. Ringkasan Kategori Dokumen & Aktivitas Portal', 14, 80);

  autoTable(pdf, {
    startY: 84,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    head: [['Kategori', 'Total Aktif/Proses', 'Berlaku Normal', 'Perlu Perhatian']],
    headStyles: { fillColor: [0, 101, 164], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.6 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    body: report.categories.map((c) => [
      c.category,
      String(c.total),
      String(c.active),
      String(c.attention),
    ]),
  });

  const yAfterCat =
    ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 138) + 10;

  // Section 2: Vector Chart — Stacked Bar Breakdown per Unit
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('2. Grafik Distribusi Dokumen per Unit Kerja', 14, yAfterCat);

  const chartBoxY = yAfterCat + 4;
  const chartBoxH = 68;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(226, 232, 240);
  pdf.roundedRect(14, chartBoxY, 182, chartBoxH, 2.5, 2.5, 'FD');

  // Legend inside chart box
  const legendY = chartBoxY + 6.5;
  const legendItems: Array<{ label: string; color: [number, number, number]; x: number }> = [
    { label: 'Aktif', color: [0, 166, 62], x: 132 },
    { label: 'Perhatian', color: [217, 119, 6], x: 150 },
    { label: 'Proses', color: [0, 101, 164], x: 174 },
  ];
  pdf.setFontSize(7.5);
  pdf.setFont('helvetica', 'normal');
  for (const item of legendItems) {
    pdf.setFillColor(item.color[0], item.color[1], item.color[2]);
    pdf.rect(item.x, legendY - 2.3, 3, 3, 'F');
    pdf.setTextColor(51, 65, 85);
    pdf.text(item.label, item.x + 4.2, legendY);
  }

  const maxUnitTotal = Math.max(1, ...report.charts.unitBreakdown.map((u) => u.total));
  const barAreaTop = chartBoxY + 13;
  const barAreaBottom = chartBoxY + chartBoxH - 12;
  const barMaxH = barAreaBottom - barAreaTop;
  const unitSlotW = 166 / report.charts.unitBreakdown.length;

  // Horizontal grid lines
  pdf.setDrawColor(226, 232, 240);
  for (let g = 0; g <= 3; g++) {
    const gy = barAreaBottom - (barMaxH * g) / 3;
    pdf.line(22, gy, 190, gy);
  }

  report.charts.unitBreakdown.forEach((u, idx) => {
    const bx = 24 + idx * unitSlotW + 2;
    const bw = Math.min(13, unitSlotW - 5);
    let currentY = barAreaBottom;

    const segments: Array<{ val: number; color: [number, number, number] }> = [
      { val: u.aktif, color: [0, 166, 62] },
      { val: u.perhatian, color: [217, 119, 6] },
      { val: u.proses, color: [0, 101, 164] },
    ];

    for (const seg of segments) {
      if (seg.val <= 0) continue;
      const sh = (seg.val / maxUnitTotal) * barMaxH;
      pdf.setFillColor(seg.color[0], seg.color[1], seg.color[2]);
      pdf.rect(bx, currentY - sh, bw, sh, 'F');
      currentY -= sh;
    }

    pdf.setFontSize(7);
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.text(String(u.total), bx + bw / 2, currentY - 1.5, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(71, 85, 105);
    const shortName = u.unit === 'Rekam Medis' ? 'R.Medis' : u.unit === 'Laboratorium' ? 'Lab' : u.unit;
    pdf.text(shortName, bx + bw / 2, barAreaBottom + 5.5, { align: 'center' });
  });

  // Page 2: 12-Month Usage Trend Vector Chart + Department Activity Table
  pdf.addPage();
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('3. Tren Pemakaian Dokumen 12 Bulan Terakhir (Chart JSON → PDF)', 14, 18);

  const trendY = 23;
  const trendH = 66;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(226, 232, 240);
  pdf.roundedRect(14, trendY, 182, trendH, 2.5, 2.5, 'FD');

  const maxTrend = Math.max(10, ...report.charts.usageTrends12m.map((m) => m.total));
  const tTop = trendY + 12;
  const tBottom = trendY + trendH - 12;
  const tMaxH = tBottom - tTop;
  const mCount = report.charts.usageTrends12m.length;
  const mStep = 166 / Math.max(1, mCount);

  pdf.setFontSize(7.2);
  pdf.setFillColor(0, 101, 164);
  pdf.rect(116, trendY + 4.5, 3, 3, 'F');
  pdf.setTextColor(51, 65, 85);
  pdf.text('Views/Pratinjau', 120.5, trendY + 7);
  pdf.setFillColor(0, 166, 62);
  pdf.rect(147, trendY + 4.5, 3, 3, 'F');
  pdf.text('Downloads', 151.5, trendY + 7);
  pdf.setFillColor(245, 158, 11);
  pdf.rect(172, trendY + 4.5, 3, 3, 'F');
  pdf.text('Updates', 176.5, trendY + 7);

  report.charts.usageTrends12m.forEach((pt, idx) => {
    const x = 22 + idx * mStep + 1.5;
    const bw = Math.min(8.5, mStep - 4);
    let cy = tBottom;

    const parts: Array<{ val: number; color: [number, number, number] }> = [
      { val: pt.views, color: [0, 101, 164] },
      { val: pt.downloads, color: [0, 166, 62] },
      { val: pt.updates, color: [245, 158, 11] },
    ];
    for (const part of parts) {
      const h = (part.val / maxTrend) * tMaxH;
      pdf.setFillColor(part.color[0], part.color[1], part.color[2]);
      pdf.rect(x, cy - h, bw, h, 'F');
      cy -= h;
    }

    pdf.setFontSize(6.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(pt.monthLabel, x + bw / 2, tBottom + 5, { align: 'center' });
  });

  // Department Activity Table on Page 2
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('4. Aktivitas Departemen (12 Bulan) & Total Kunjungan', 14, 100);

  autoTable(pdf, {
    startY: 104,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    head: [['Unit / Departemen', 'Views', 'Downloads', 'Approvals', 'Total Aktivitas']],
    headStyles: { fillColor: [0, 101, 164], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
    body: report.charts.departmentActivity12m.map((d) => [
      d.unit,
      String(d.views),
      String(d.downloads),
      String(d.approvals),
      String(d.totalActivity),
    ]),
  });

  // Page 3: Complete Document Status Roster
  pdf.addPage();
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('5. Status Seluruh Dokumen Terkendali Rumah Sakit', 14, 18);

  autoTable(pdf, {
    startY: 23,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    head: [['No. Dokumen', 'Judul Dokumen', 'Unit', 'Versi', 'Expired', 'Status']],
    headStyles: { fillColor: [0, 101, 164], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 7.6, cellPadding: 2.2 },
    body: report.documentStatuses.map((d) => [
      d.docNumber,
      d.title,
      d.unit,
      d.version,
      d.expiryDate,
      d.statusLabel,
    ]),
  });

  // Page footers
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `QR Portal Mayapada Hospital Kuningan (MHKN) · Monthly Management Report (${report.periodLabel}) · Total Audit: ${report.metrics.totalAuditEvents}`,
      14,
      287
    );
    pdf.text(`Halaman ${p} dari ${pages}`, 196, 287, { align: 'right' });
  }

  const slugDate = report.generatedAt.slice(0, 10);
  const fileName = `MHKN_QR_Monthly_Report_${slugDate}.pdf`;
  pdf.save(fileName);
  return { fileName, payload: report };
}
