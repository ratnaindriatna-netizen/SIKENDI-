import React from 'react';
import type { KebijakanDocumentData } from '../../types/qr';
import { OFFICIAL_MHKN_LOGO_URL } from '../../utils/kebijakanGenerator';
import { parseIndentedLine } from '../../utils/formalListHelper';
import {
  formatIsoDateToSlash,
  resolveKebijakanApprovalDates,
} from '../../utils/submissionValidation';
import { HorizontalScrollContainer } from '../HorizontalScrollContainer';

interface KebijakanOfficialPreviewProps {
  data: KebijakanDocumentData;
  zoomPct?: number;
}

function formatSlashDateDisplay(isoOrText?: string, emptyPlaceholder = '[Belum diisi]'): string {
  const raw = (isoOrText ?? '').trim();
  if (!raw || raw === '-') return emptyPlaceholder;
  if (raw.toLowerCase() === 'nil') return 'Nil';
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return raw;
}

function CheckboxGlyph({ checked }: { checked: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      className="inline-block shrink-0"
    >
      <rect
        x="0.75"
        y="0.75"
        width="10.5"
        height="10.5"
        fill="#FFFFFF"
        stroke="#000000"
        strokeWidth="1.15"
      />
      {checked && (
        <path
          d="M2.6 6.2L5.0 8.8L9.6 3.1"
          fill="none"
          stroke="#000000"
          strokeWidth="1.5"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  );
}

/**
 * 1:1 faithful multi-page A4 document preview matching the official MHKN Kebijakan Word/PDF template
 * (POL_NUR_016_00 / CONTOH_TEMPLATE_KEBIJAKAN_BESAR) with exact official logo, tables, borders,
 * vector square checkboxes for TINGKAT, KATEGORI & SIKLUS REVIEW, Times New Roman 12pt typography,
 * 2.5cm margins, and ZERO Kode Divisi table.
 */
export const KebijakanOfficialPreview: React.FC<KebijakanOfficialPreviewProps> = ({
  data,
  zoomPct = 100,
}) => {
  const rawTitle = data.title.trim();
  const displayTitle = rawTitle || '[Judul Kebijakan belum diisi]';
  const bannerTitle = rawTitle
    ? rawTitle.toUpperCase()
    : 'KEBIJAKAN ... (JUDUL KEBIJAKAN BELUM DIISI)';
  const docNo = data.docNumber.trim() || 'Diisi oleh QRM';
  const revNo = data.revisionNumber?.trim() || '00';

  const isOneYear = data.reviewCycle?.trim() === '1 Tahun';
  const isThreeYear = !isOneYear;
  const rawLastReview = data.lastReviewDate?.trim() || '';
  const hasLastReview = Boolean(rawLastReview && rawLastReview !== '-');
  const rawReplacesTitle = data.replacesTitle?.trim() || '';
  const rawReplacesDate = data.replacesDate?.trim() || data.replacesEffectiveDate?.trim() || '';
  const hasReplacesDate = Boolean(rawReplacesDate && rawReplacesDate !== '-');

  const revRows =
    data.revisionHistory && data.revisionHistory.length > 0
      ? data.revisionHistory.map((row, idx) => ({
          no: String(idx + 1),
          docNumber: row.docNumber.trim() || docNo,
          revisionNumber: row.revisionNumber.trim() || revNo,
          changeSummary: row.changeSummary.trim() || '—',
        }))
      : [
          {
            no: '1',
            docNumber: docNo,
            revisionNumber: revNo,
            changeSummary: 'Diisi oleh Admin QR pada tahap Review QR.',
          },
        ];
  const paddedRevRows = [
    ...revRows,
    ...Array.from({ length: Math.max(0, 7 - revRows.length) }).map(() => ({
      no: '',
      docNumber: '',
      revisionNumber: '',
      changeSummary: '',
    })),
  ];

  const responsibilityText = (data.responsibilities ?? data.responsibility ?? '').trim();

  const bodySections: Array<{ num: string; title: string; value: string; placeholder: string }> = [
    {
      num: '1',
      title: 'PERNYATAAN KEBIJAKAN',
      value: data.policyStatement.trim(),
      placeholder: '[Pernyataan Kebijakan belum diisi]',
    },
    {
      num: '2',
      title: 'TUJUAN',
      value: data.purpose.trim(),
      placeholder: '[Tujuan Kebijakan belum diisi]',
    },
    {
      num: '3',
      title: 'CAKUPAN',
      value: data.scope.trim(),
      placeholder: '[Ruang Lingkup / Cakupan belum diisi]',
    },
    {
      num: '4',
      title: 'DEFINISI',
      value: data.definition.trim(),
      placeholder: '[Definisi belum diisi]',
    },
    {
      num: '5',
      title: 'TANGGUNG JAWAB',
      value: responsibilityText,
      placeholder: '[Tanggung Jawab belum diisi]',
    },
    {
      num: '6',
      title: 'PROSEDUR',
      value: data.procedure.trim(),
      placeholder: '[Ketentuan / Prosedur Pelaksanaan belum diisi]',
    },
    {
      num: '7',
      title: 'REFERENSI',
      value: data.references.trim(),
      placeholder: '—',
    },
    {
      num: '8',
      title: 'LAMPIRAN',
      value: data.attachments.trim(),
      placeholder: '—',
    },
  ];

  const scale = Math.max(0.45, Math.min(1.25, zoomPct / 100));
  const scaledWidthPx = Math.round(794 * scale);
  const paperFontStyle: React.CSSProperties = {
    fontFamily: '"Times New Roman", Times, Georgia, serif',
    color: '#000000',
  };

  return (
    <HorizontalScrollContainer
      className="rounded-2xl border border-slate-300/80 bg-slate-200/70 overflow-hidden"
      scrollerClassName="p-3 sm:p-6"
      ariaLabel="Pratinjau Dokumen Resmi Kebijakan A4"
      hintLabel="Geser kanan/kiri atau atur zoom untuk melihat halaman A4 secara utuh"
    >
      <div className="mx-auto" style={{ width: `${scaledWidthPx}px` }}>
        <div
          className="space-y-6 origin-top-left transition-transform"
          style={{
            width: '794px', // Standard A4 width at 96 DPI (210mm)
            transform: scale !== 1 ? `scale(${scale})` : undefined,
          }}
        >
        {/* ==================== HALAMAN 1: IDENTITAS & RIWAYAT PERUBAHAN ==================== */}
        <article
          aria-label="Halaman 1 Pratinjau Template Resmi Kebijakan MHKN"
          style={paperFontStyle}
          className="w-[794px] min-h-[1123px] bg-white border border-slate-300 shadow-[0_6px_24px_rgba(15,23,42,0.12)] px-[94px] py-[94px] flex flex-col justify-between"
        >
          <div>
            {/* Dark Navy Full-Width Banner (#0B2154) */}
            <div className="w-full bg-[#0B2154] border border-black px-4 py-3.5 text-center">
              <p className="text-[19px] font-bold tracking-[0.01em] text-white leading-snug uppercase break-words">
                {bannerTitle}
              </p>
            </div>

            {/* Exact 4-Column Bordered Header Metadata Table (31% / 20% / 21% / 28%) */}
            <table className="w-full border-collapse border border-black mt-3.5 text-[13px] leading-[1.3] table-fixed">
              <colgroup>
                <col style={{ width: '31%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '21%' }} />
                <col style={{ width: '28%' }} />
              </colgroup>
              <tbody>
                {/* Row 1: Official Logo | JUDUL (colSpan=2) | No */}
                <tr>
                  <td className="border border-black p-2.5 align-middle text-center h-[78px]">
                    <img
                      src={OFFICIAL_MHKN_LOGO_URL}
                      alt="Logo Resmi Mayapada Hospital Kuningan"
                      className="w-[154px] max-w-full h-auto object-contain mx-auto block"
                    />
                  </td>
                  <td colSpan={2} className="border border-black p-2 align-top">
                    <p className="font-bold text-[12.5px]">JUDUL :</p>
                    <p
                      className={`mt-2 text-center text-[13px] leading-snug break-words ${
                        rawTitle ? 'text-black' : 'italic text-slate-500'
                      }`}
                    >
                      {displayTitle}
                    </p>
                  </td>
                  <td className="border border-black p-2 align-top">
                    <p className="font-bold text-[12.5px]">No:</p>
                    <p className="mt-1.5 text-[12.5px] break-words">{docNo}</p>
                  </td>
                </tr>

                {/* Row 2: KEBIJAKAN | TINGKAT | KATEGORI | TANGGAL TERBIT & EFEKTIF */}
                <tr>
                  <td className="border border-black p-2.5 align-middle text-center h-[112px]">
                    <p className="text-[18px] font-bold tracking-wide">KEBIJAKAN</p>
                  </td>
                  <td className="border border-black p-2 align-top">
                    <p className="font-bold text-[12.5px] mb-1.5">TINGKAT :</p>
                    <div className="space-y-1 text-[12.5px]">
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.level === 'System'} />
                        <span>System</span>
                      </div>
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.level === 'Organization'} />
                        <span>Organization</span>
                      </div>
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.level === 'Division'} />
                        <span>Division</span>
                      </div>
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.level === 'Department'} />
                        <span>Departement</span>
                      </div>
                    </div>
                  </td>
                  <td className="border border-black p-2 align-top">
                    <p className="font-bold text-[12.5px] mb-1.5">KATEGORI:</p>
                    <div className="space-y-1 text-[12.5px]">
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.kebijakanCategory === 'Clinical'} />
                        <span>Clinical</span>
                      </div>
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.kebijakanCategory === 'Manajemen'} />
                        <span>Manajemen</span>
                      </div>
                      <div className="flex items-center gap-1.5 leading-tight">
                        <CheckboxGlyph checked={data.kebijakanCategory === 'Regulatory'} />
                        <span>Regulatory</span>
                      </div>
                    </div>
                  </td>
                  <td className="border border-black p-2 align-top text-[12.5px]">
                    <p className="font-bold">TANGGAL TERBIT:</p>
                    <p className={`mt-0.5 mb-2.5 ${data.issueDate ? '' : 'italic text-slate-500'}`}>
                      {formatSlashDateDisplay(data.issueDate, '[Belum diisi]')}
                    </p>
                    <p className="font-bold">TANGGAL EFEKTIF:</p>
                    <p className={`mt-0.5 ${data.effectiveDate ? '' : 'italic text-slate-500'}`}>
                      {formatSlashDateDisplay(data.effectiveDate, '[Belum diisi]')}
                    </p>
                  </td>
                </tr>

                {/* Row 3: SIKLUS REVIEW + TANGGAL REVIEW TERAKHIR (colSpan=2) | MENGGANTIKAN JUDUL + TANGGAL EFEKTIF (colSpan=2) */}
                <tr>
                  <td colSpan={2} className="border border-black p-2 align-top h-[68px] text-[12.5px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                      <span className="font-bold">SIKLUS REVIEW</span>
                      <span className="inline-flex items-center gap-1.5">
                        <CheckboxGlyph checked={isOneYear} />
                        <span>1 Tahun</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <CheckboxGlyph checked={isThreeYear} />
                        <span>3 Tahun</span>
                      </span>
                    </div>
                    <p>
                      <span className="font-bold">TANGGAL REVIEW TERAKHIR: </span>
                      <span className={hasLastReview ? '' : 'italic text-slate-500'}>
                        {formatSlashDateDisplay(rawLastReview, '[Belum diisi]')}
                      </span>
                    </p>
                  </td>
                  <td colSpan={2} className="border border-black p-2 align-top h-[68px] text-[12.5px]">
                    <p className="mb-2 break-words">
                      <span className="font-bold">MENGGANTIKAN JUDUL: </span>
                      <span className={rawReplacesTitle ? '' : 'italic text-slate-500'}>
                        {rawReplacesTitle || '[Belum diisi]'}
                      </span>
                    </p>
                    <p>
                      <span className="font-bold">TANGGAL EFEKTIF: </span>
                      <span className={hasReplacesDate ? '' : 'italic text-slate-500'}>
                        {formatSlashDateDisplay(rawReplacesDate, '[Belum diisi]')}
                      </span>
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Riwayat Perubahan Heading & Exact 4-Column 7-Row Table */}
            <p className="mt-7 mb-2 text-[14.5px] font-normal">Riwayat Perubahan:</p>
            <table className="w-full border-collapse border border-black text-[12.5px] table-fixed">
              <colgroup>
                <col style={{ width: '9%' }} />
                <col style={{ width: '21%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '54%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="border border-black px-2 py-2.5 text-center font-bold">No.</th>
                  <th className="border border-black px-2 py-2.5 text-center font-bold">
                    Nomor Dokumen
                  </th>
                  <th className="border border-black px-2 py-2.5 text-center font-bold">
                    Nomor Revisi
                  </th>
                  <th className="border border-black px-2 py-2.5 text-center font-bold">
                    Isi Perubahan
                  </th>
                </tr>
              </thead>
              <tbody>
                {paddedRevRows.map((row, idx) => (
                  <tr key={`rev-preview-${idx}`} className="h-[34px]">
                    <td className="border border-black px-2 py-1.5 text-center align-top">
                      {row.no || '\u00A0'}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center align-top break-words">
                      {row.docNumber || '\u00A0'}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center align-top">
                      {row.revisionNumber || '\u00A0'}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-left align-top break-words">
                      {row.changeSummary || '\u00A0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-4 text-right text-[11px] text-slate-500">
            Halaman 1 · Template Resmi Kebijakan Mayapada Hospital Kuningan
          </div>
        </article>

        {/* ==================== HALAMAN 2: DAFTAR ISI ==================== */}
        <article
          aria-label="Halaman 2 Daftar Isi Kebijakan MHKN"
          style={paperFontStyle}
          className="w-[794px] min-h-[1123px] bg-white border border-slate-300 shadow-[0_6px_24px_rgba(15,23,42,0.12)] px-[94px] py-[94px] flex flex-col justify-between"
        >
          <div>
            <div className="flex items-baseline justify-between mb-6">
              <h2 className="text-[17px] font-bold tracking-wide">DAFTAR ISI</h2>
              <span className="text-[14.5px] font-bold">Hal</span>
            </div>
            <div className="space-y-3 text-[14.5px]">
              {bodySections.map((sec) => (
                <div key={sec.num} className="flex items-baseline justify-between pl-4">
                  <span className="font-bold">
                    {sec.num}.&nbsp;&nbsp;{sec.title}
                  </span>
                  <span>3</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 text-right text-[11px] text-slate-500">
            {docNo} &nbsp;|&nbsp; Halaman 2
          </div>
        </article>

        {/* ==================== HALAMAN 3: ISI KEBIJAKAN (TANPA TABEL KODE DIVISI) ==================== */}
        <article
          aria-label="Halaman 3 Isi Dokumen Kebijakan MHKN"
          style={paperFontStyle}
          className="w-[794px] min-h-[1123px] bg-white border border-slate-300 shadow-[0_6px_24px_rgba(15,23,42,0.12)] px-[94px] py-[94px] flex flex-col justify-between"
        >
          <div className="space-y-5 text-[16px] leading-[1.15]">
            {bodySections.map((sec) => {
              const hasValue = Boolean(sec.value);
              const lines = hasValue ? sec.value.split('\n') : [];
              return (
                <section key={sec.num}>
                  <h3 className="font-bold text-[16px] mb-1.5">
                    {sec.num}. {sec.title}
                  </h3>
                  {hasValue ? (
                    <div className="text-black text-justify space-y-1">
                      {lines.map((rawLine, lineIdx) => {
                        if (!rawLine.trim()) {
                          return <div key={`${sec.num}-line-${lineIdx}`} className="h-2" />;
                        }
                        const parsed = parseIndentedLine(rawLine);
                        const padLeftPx = parsed.indentLevel * 20;
                        return (
                          <div
                            key={`${sec.num}-line-${lineIdx}`}
                            style={padLeftPx > 0 ? { paddingLeft: `${padLeftPx}px` } : undefined}
                            className="flex items-start gap-1.5"
                          >
                            {parsed.marker && (
                              <span className="shrink-0">{parsed.marker}</span>
                            )}
                            <span className="flex-1 break-words">{parsed.content}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="italic text-slate-500">{sec.placeholder}</div>
                  )}
                </section>
              );
            })}
          </div>

          <div className="pt-6 text-right text-[11px] text-slate-500">
            {docNo} &nbsp;|&nbsp; Halaman 3
          </div>
        </article>

        {/* ==================== HALAMAN TERAKHIR: TABEL APPROVAL ==================== */}
        <article
          aria-label="Halaman Pengesahan Kebijakan MHKN"
          style={paperFontStyle}
          className="w-[794px] min-h-[1123px] bg-white border border-slate-300 shadow-[0_6px_24px_rgba(15,23,42,0.12)] px-[94px] py-[94px] flex flex-col justify-between"
        >
          <div>
            <table className="w-full border-collapse border border-black text-[13.5px] table-fixed">
              <colgroup>
                <col style={{ width: '17%' }} />
                <col style={{ width: '25%' }} />
                <col style={{ width: '26%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '17%' }} />
              </colgroup>
              <tbody>
                <tr className="bg-[#1C3B6E] text-white h-[34px]">
                  <td className="border border-black px-2.5 py-1.5 font-bold text-left">
                    APPROVAL:
                  </td>
                  <td className="border border-black px-2.5 py-1.5">&nbsp;</td>
                  <td colSpan={3} className="border border-black px-2.5 py-1.5">
                    &nbsp;
                  </td>
                </tr>
                <tr className="h-[32px] font-bold text-center">
                  <td className="border border-black px-2 py-1.5">&nbsp;</td>
                  <td className="border border-black px-2 py-1.5">Name</td>
                  <td className="border border-black px-2 py-1.5">Title</td>
                  <td className="border border-black px-2 py-1.5">Signature</td>
                  <td className="border border-black px-2 py-1.5">Date</td>
                </tr>
                {(() => {
                  const resolvedDates = resolveKebijakanApprovalDates(data);
                  const signers = [
                    {
                      role: 'Prepared by',
                      name: data.preparedBy.name?.trim(),
                      title: data.preparedBy.title?.trim(),
                      date: formatIsoDateToSlash(resolvedDates.preparedDate),
                    },
                    {
                      role: 'Reviewed by',
                      name: data.reviewedBy.name?.trim(),
                      title: data.reviewedBy.title?.trim(),
                      date: formatIsoDateToSlash(resolvedDates.reviewedDate),
                    },
                    {
                      role: 'Approved by',
                      name: data.approvedBy.name?.trim(),
                      title: data.approvedBy.title?.trim(),
                      date: formatIsoDateToSlash(resolvedDates.approvedDate),
                    },
                  ];
                  return signers.map((signer) => (
                    <tr key={signer.role} className="h-[78px] text-center align-middle">
                      <td className="border border-black px-2 py-2">{signer.role}</td>
                      <td
                        className={`border border-black px-2 py-2 break-words ${
                          signer.name ? '' : 'italic text-slate-400 text-xs'
                        }`}
                      >
                        {signer.name || '[Belum diisi]'}
                      </td>
                      <td
                        className={`border border-black px-2 py-2 break-words ${
                          signer.title ? '' : 'italic text-slate-400 text-xs'
                        }`}
                      >
                        {signer.title || '[Belum diisi]'}
                      </td>
                      <td className="border border-black px-2 py-2">&nbsp;</td>
                      <td className="border border-black px-2 py-2 whitespace-nowrap">
                        {signer.date || '\u00A0'}
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>

          <div className="pt-4 text-right text-[11px] text-slate-500">
            {docNo} &nbsp;|&nbsp; Halaman 4
          </div>
        </article>
        </div>
      </div>
    </HorizontalScrollContainer>
  );
};
