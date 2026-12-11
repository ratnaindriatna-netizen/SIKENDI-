/**
 * ============================================================================
 * SIKENDI – SISTEM KENDALI DOKUMEN
 * Mayapada Hospital Kuningan (MHKN)
 * Google Apps Script Database & File Sync Engine (Code.gs)
 * ============================================================================
 * Mengelola sinkronisasi dua arah antara Website SIKENDI – Sistem Kendali Dokumen
 * dengan Google Sheets (7 tabel terstruktur) & Google Drive (arsip Word, PDF,
 * dan berkas hasil scan TTD manual).
 *
 * Cara Deploy:
 * 1. Buka https://script.google.com -> Buat proyek baru.
 * 2. Salin seluruh kode ini ke Code.gs, lalu buat file HTML bernama "Index"
 *    dan salin seluruh kode Index.html ke dalamnya.
 * 3. (Opsional) Atur Project Settings -> Script Properties:
 *    - SPREADSHEET_ID : ID Google Sheet target (kosongkan agar dibuat otomatis)
 *    - DRIVE_FOLDER_ID: ID Folder Google Drive arsip (kosongkan agar dibuat otomatis)
 *    - SYNC_SECRET    : Token rahasia sinkronisasi (cocokkan dengan GAS_SYNC_SECRET di server)
 * 4. Klik Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Salin Web App URL (/exec) ke menu "Sinkronisasi Database" pada SIKENDI – Sistem Kendali Dokumen.
 */

var SHEET_CONFIG = {
  USERS: {
    name: 'Users_Roles_Units',
    headers: [
      'id', 'name', 'email', 'role', 'positionLevel', 'title',
      'unit', 'managedUnits', 'active', 'createdAt', 'updatedAt',
    ],
  },
  DOCUMENTS: {
    name: 'Master_Dokumen_Regulasi',
    headers: [
      'id', 'docNumber', 'sequenceNumber', 'title', 'category', 'unit', 'version',
      'inputType', 'description', 'tags', 'createdAt', 'effectiveDate', 'expiryDate',
      'lastReviewedAt', 'createdBy', 'stage', 'workflowSubStatus', 'assignedReviewer',
      'assignedApproverUnit', 'distributed', 'controlCopyStampCode', 'ccUnits',
      'ccCompleted', 'ccAppliedAt', 'ccAppliedBy',
      'socialized', 'linkedUmandId', 'releasedAt', 'releasedBy',
      'visitorsCount', 'obsoleteReason', 'updatedAt',
    ],
  },
  WORKFLOWS: {
    name: 'Proses_Persetujuan_TTD_Manual',
    legacyNames: ['Alur_Persetujuan_TTD_Manual'],
    headers: [
      'docId', 'docNumber', 'unit', 'stage', 'workflowSubStatus',
      'approverWorkflowApproved', 'approverWorkflowBy', 'approverWorkflowAt',
      'kanitSignerName', 'kanitStatus', 'kanitVerifiedAt',
      'kadeptSignerName', 'kadeptStatus', 'kadeptVerifiedAt',
      'direkturSignerName', 'direkturStatus', 'direkturVerifiedAt',
      'qrApprovalDate', 'updatedAt',
    ],
  },
  QR_REVIEWS: {
    name: 'Hasil_Review_QR',
    headers: [
      'docId', 'docNumber', 'unit', 'version', 'stage', 'workflowSubStatus',
      'qrReviewedBy', 'qrReviewedAt', 'qrReviewNote', 'qrApprovalDate',
      'returnedBy', 'feedbackReviewer', 'feedbackDate', 'feedbackNote', 'updatedAt',
    ],
  },
  FILE_METADATA: {
    name: 'Metadata_Berkas_Word_PDF',
    headers: [
      'docId', 'docNumber', 'version', 'unit', 'wordFileName', 'pdfFileName',
      'finalWordFileName', 'signedPdfFileName', 'signedPackageUploadedAt',
      'signedPackageUploadedBy', 'signedPackageUploadedByRole',
      'preCcWordFileName', 'preCcPdfFileName',
      'postCcWordFileName', 'postCcPdfFileName', 'ccAssetFileName',
      'revisionCount', 'driveFileId', 'driveFileUrl',
      'signedDriveFileId', 'signedDriveFileUrl', 'driveFolderUrl', 'updatedAt',
    ],
  },
  CC_UMAN: {
    name: 'Data_ControlCopy_Portal_UMAN',
    headers: [
      'id', 'eventTitle', 'unit', 'eventDate', 'location', 'relatedDocId',
      'relatedDocNumber', 'relatedDocTitle', 'relatedDocCategory', 'relatedDocVersion',
      'inputMode', 'ccStatusSnapshot', 'undanganFile', 'materiFile', 'absensiFile',
      'notulenSummary', 'dokumentasiFile', 'participantCount', 'submittedBy',
      'createdAt', 'cancelledAt', 'updatedAt',
    ],
  },
  AUDIT_TRAIL: {
    name: 'Riwayat_Revisi_Audit_Trail',
    headers: [
      'id', 'docId', 'docNumber', 'docTitle', 'docUnit', 'action', 'actionLabel',
      'actorId', 'actorName', 'actorRole', 'actorUnit', 'timestamp',
      'details', 'previousStatus', 'newStatus',
    ],
  },
};

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.format === 'json' || params.action) {
    return handleApiGet_(params);
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('SIKENDI – Sistem Kendali Dokumen | Sinkronisasi Database')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);
    verifySecret_(payload.secret);
    var action = payload.action || 'push';
    var allowedEmailRoles = {
      admin_qr: true,
      kanit: true,
      kadep: true,
      kadiv: true,
      direktur: true,
    };
    if (action === 'send_email') {
      var roleKey = String(payload.actorRole || '').trim();
      if (!allowedEmailRoles[roleKey]) {
        return jsonResponse_({
          ok: false,
          error: 'Akses pengiriman notifikasi email ditolak: peran tidak valid.',
        });
      }
      return jsonResponse_(sendNotificationEmail_(payload.email || {}));
    }

    if (payload.actorRole && String(payload.actorRole) !== 'admin_qr') {
      return jsonResponse_({
        ok: false,
        error: 'Akses sinkronisasi ditolak: hanya Admin QR yang diizinkan.',
      });
    }

    var options = {
      spreadsheetId: payload.spreadsheetId || '',
      spreadsheetName: payload.spreadsheetName || 'DB_SIKENDI_Mayapada_Hospital_Kuningan',
      driveFolderId: payload.driveFolderId || '',
      driveFolderName: payload.driveFolderName || 'Arsip_Dokumen_SIKENDI_MHKN',
    };

    if (action === 'auth_load') {
      return jsonResponse_(loadAuthVault_());
    }
    if (action === 'auth_save') {
      return jsonResponse_(saveAuthVault_(payload.accounts, options));
    }
    if (action === 'test') {
      return jsonResponse_(getDatabaseSummary(options));
    }
    if (action === 'pull') {
      return jsonResponse_(pullAllDatasets(options));
    }
    if (action === 'push') {
      var result = pushAllDatasets(payload.data || {}, payload.actorName || 'Admin QR', options);
      return jsonResponse_(result);
    }
    return jsonResponse_({ ok: false, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function handleApiGet_(params) {
  try {
    verifySecret_(params.secret);
    var action = params.action || 'status';
    var options = {
      spreadsheetId: params.spreadsheetId || '',
      driveFolderId: params.driveFolderId || '',
    };
    if (action === 'pull') {
      return jsonResponse_(pullAllDatasets(options));
    }
    return jsonResponse_(getDatabaseSummary(options));
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function verifySecret_(incomingSecret) {
  var expected = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
  if (expected && expected.trim() !== '') {
    if (!incomingSecret || String(incomingSecret).trim() !== expected.trim()) {
      throw new Error('Autentikasi token sinkronisasi gagal (SYNC_SECRET tidak sesuai).');
    }
  }
}

function getOrCreateSpreadsheet_(options) {
  var opts = options || {};
  var props = PropertiesService.getScriptProperties();
  var ssId = String(opts.spreadsheetId || props.getProperty('SPREADSHEET_ID') || '').trim();
  var ss = null;
  if (ssId) {
    try {
      ss = SpreadsheetApp.openById(ssId);
      if (opts.spreadsheetId) {
        props.setProperty('SPREADSHEET_ID', ss.getId());
      }
    } catch (e) {
      ss = null;
    }
  }
  if (!ss) {
    var ssName = String(opts.spreadsheetName || 'DB_SIKENDI_Mayapada_Hospital_Kuningan').trim();
    ss = SpreadsheetApp.create(ssName);
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  ensureAllSheets_(ss);
  return ss;
}

function getOrCreateDriveFolder_(options) {
  var opts = options || {};
  var props = PropertiesService.getScriptProperties();
  var folderId = String(opts.driveFolderId || props.getProperty('DRIVE_FOLDER_ID') || '').trim();
  var folder = null;
  if (folderId) {
    try {
      folder = DriveApp.getFolderById(folderId);
      if (opts.driveFolderId) {
        props.setProperty('DRIVE_FOLDER_ID', folder.getId());
      }
    } catch (e) {
      folder = null;
    }
  }
  if (!folder) {
    var folderName = String(opts.driveFolderName || 'Arsip_Dokumen_SIKENDI_MHKN').trim();
    var existing = DriveApp.getFoldersByName(folderName);
    if (existing.hasNext()) {
      folder = existing.next();
    } else {
      folder = DriveApp.createFolder(folderName);
    }
    props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  }
  return folder;
}

function getOrCreateSubfolder_(parentFolder, name) {
  var safeName = String(name || 'Umum').replace(/[\\/:*?"<>|]/g, '_').trim() || 'Umum';
  var existing = parentFolder.getFoldersByName(safeName);
  if (existing.hasNext()) {
    return existing.next();
  }
  return parentFolder.createFolder(safeName);
}

function ensureAllSheets_(ss) {
  var keys = Object.keys(SHEET_CONFIG);
  for (var i = 0; i < keys.length; i++) {
    var cfg = SHEET_CONFIG[keys[i]];
    var sheet = ss.getSheetByName(cfg.name);

    // Non-destructive migration from legacy sheet name if present
    if (!sheet && Array.isArray(cfg.legacyNames)) {
      for (var j = 0; j < cfg.legacyNames.length; j++) {
        var legacy = ss.getSheetByName(cfg.legacyNames[j]);
        if (legacy) {
          legacy.setName(cfg.name);
          sheet = legacy;
          break;
        }
      }
    }

    if (!sheet) {
      sheet = ss.insertSheet(cfg.name);
    }

    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, cfg.headers.length).setValues([cfg.headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, cfg.headers.length)
        .setFontWeight('bold')
        .setBackground('#0065A4')
        .setFontColor('#FFFFFF');
    } else {
      // Safely append any newly introduced columns without touching existing data
      var lastCol = Math.max(1, sheet.getLastColumn());
      var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
        return String(h || '').trim();
      });
      var missingHeaders = [];
      for (var h = 0; h < cfg.headers.length; h++) {
        if (currentHeaders.indexOf(cfg.headers[h]) === -1) {
          missingHeaders.push(cfg.headers[h]);
        }
      }
      if (missingHeaders.length > 0) {
        var startCol = lastCol + 1;
        sheet.getRange(1, startCol, 1, missingHeaders.length).setValues([missingHeaders]);
        sheet.getRange(1, startCol, 1, missingHeaders.length)
          .setFontWeight('bold')
          .setBackground('#0065A4')
          .setFontColor('#FFFFFF');
      }
    }
  }
}

function upsertRowsByKey_(sheet, defaultHeaders, keyColName, records) {
  if (!records || !records.length) return 0;
  var lastCol = Math.max(defaultHeaders.length, sheet.getLastColumn());
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var keyIndex = headers.indexOf(keyColName);
  if (keyIndex === -1) throw new Error('Kolom kunci tidak ditemukan: ' + keyColName);

  var lastRow = sheet.getLastRow();
  var existingMap = {};
  if (lastRow > 1) {
    var existingKeys = sheet.getRange(2, keyIndex + 1, lastRow - 1, 1).getValues();
    for (var r = 0; r < existingKeys.length; r++) {
      var k = String(existingKeys[r][0] || '').trim();
      if (k) existingMap[k] = r + 2;
    }
  }

  var rowsToAppend = [];
  var updatedCount = 0;

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var keyVal = String(rec[keyColName] || '').trim();
    if (!keyVal) continue;

    var rowValues = [];
    for (var c = 0; c < headers.length; c++) {
      var val = rec[headers[c]];
      if (val === undefined || val === null) {
        rowValues.push('');
      } else if (Array.isArray(val) || typeof val === 'object') {
        rowValues.push(JSON.stringify(val));
      } else {
        rowValues.push(val);
      }
    }

    if (existingMap[keyVal]) {
      sheet.getRange(existingMap[keyVal], 1, 1, headers.length).setValues([rowValues]);
      updatedCount++;
    } else {
      rowsToAppend.push(rowValues);
      existingMap[keyVal] = lastRow + rowsToAppend.length;
      updatedCount++;
    }
  }

  if (rowsToAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAppend.length, headers.length).setValues(rowsToAppend);
  }
  return updatedCount;
}

function readSheetObjects_(sheet, fallbackHeaders) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  var lastCol = Math.max(fallbackHeaders.length, sheet.getLastColumn());
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var result = [];
  for (var r = 0; r < values.length; r++) {
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = values[r][c];
    }
    result.push(obj);
  }
  return result;
}

function archiveFilesToDrive_(rootFolder, filesToArchive) {
  var archived = [];
  if (!Array.isArray(filesToArchive) || filesToArchive.length === 0) {
    return archived;
  }

  for (var i = 0; i < filesToArchive.length; i++) {
    var item = filesToArchive[i];
    if (!item || !item.docId || !item.fileName || !item.base64) continue;
    try {
      var unitFolder = getOrCreateSubfolder_(rootFolder, 'Unit_' + String(item.unit || 'Umum'));
      var safeName = String(item.fileName).replace(/[\\/:*?"<>|]/g, '_');
      var bytes = Utilities.base64Decode(String(item.base64));
      var mimeType = String(item.mimeType || 'application/octet-stream');
      var blob = Utilities.newBlob(bytes, mimeType, safeName);

      // Avoid duplicate filenames inside the same unit folder
      var existingFiles = unitFolder.getFilesByName(safeName);
      while (existingFiles.hasNext()) {
        existingFiles.next().setTrashed(true);
      }

      var createdFile = unitFolder.createFile(blob);
      archived.push({
        docId: String(item.docId),
        fileKind: String(item.fileKind || 'pdf'),
        fileName: safeName,
        driveFileId: createdFile.getId(),
        driveFileUrl: createdFile.getUrl(),
      });
    } catch (err) {
      // Skip individual file error without blocking dataset sync
    }
  }
  return archived;
}

function pushAllDatasets(data, actorName, options) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = getOrCreateSpreadsheet_(options);
    var folder = getOrCreateDriveFolder_(options);
    var now = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB';

    var users = Array.isArray(data.users) ? data.users : [];
    var documents = Array.isArray(data.documents) ? data.documents : [];
    var umands = Array.isArray(data.umands) ? data.umands : [];
    var auditLogs = Array.isArray(data.auditLogs) ? data.auditLogs : [];
    var filesToArchive = Array.isArray(data.filesToArchive) ? data.filesToArchive : [];

    var archivedFiles = archiveFilesToDrive_(folder, filesToArchive);
    var archivedByDoc = {};
    for (var af = 0; af < archivedFiles.length; af++) {
      var entry = archivedFiles[af];
      if (!archivedByDoc[entry.docId]) archivedByDoc[entry.docId] = {};
      if (entry.fileKind === 'signed_pdf') {
        archivedByDoc[entry.docId].signedDriveFileId = entry.driveFileId;
        archivedByDoc[entry.docId].signedDriveFileUrl = entry.driveFileUrl;
      } else {
        archivedByDoc[entry.docId].driveFileId = entry.driveFileId;
        archivedByDoc[entry.docId].driveFileUrl = entry.driveFileUrl;
      }
    }

    var userRows = users.map(function (u) {
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        positionLevel: u.positionLevel || '',
        title: u.title,
        unit: u.unit,
        managedUnits: Array.isArray(u.managedUnits) ? u.managedUnits.join(', ') : '',
        active: Boolean(u.active),
        createdAt: u.createdAt || '',
        updatedAt: now,
      };
    });

    var docRows = documents.map(function (d) {
      return {
        id: d.id,
        docNumber: d.docNumber,
        sequenceNumber: d.sequenceNumber,
        title: d.title,
        category: d.category,
        unit: d.unit,
        version: d.version,
        inputType: d.inputType,
        description: d.description,
        tags: Array.isArray(d.tags) ? d.tags.join(', ') : '',
        createdAt: d.createdAt,
        effectiveDate: d.effectiveDate,
        expiryDate: d.expiryDate,
        lastReviewedAt: d.lastReviewedAt,
        createdBy: d.createdBy,
        stage: d.stage,
        workflowSubStatus: d.workflowSubStatus || '',
        assignedReviewer: d.assignedReviewer || '',
        assignedApproverUnit: d.assignedApproverUnit || '',
        distributed: Boolean(d.distributed),
        controlCopyStampCode: d.controlCopyStampCode || '',
        ccUnits: Array.isArray(d.ccUnits) ? d.ccUnits.join(', ') : '',
        ccCompleted: Boolean(d.ccCompleted),
        ccAppliedAt: d.ccAppliedAt || '',
        ccAppliedBy: d.ccAppliedBy || '',
        socialized: Boolean(d.socialized),
        linkedUmandId: d.linkedUmandId || '',
        releasedAt: d.releasedAt || '',
        releasedBy: d.releasedBy || '',
        visitorsCount: Number(d.visitorsCount || 0),
        obsoleteReason: d.obsoleteReason || '',
        updatedAt: now,
      };
    });

    var workflowRows = documents.map(function (d) {
      var sigs = d.manualSignatures || {};
      var kbDate = (d.kebijakanData && d.kebijakanData.qrApprovalDate) || '';
      return {
        docId: d.id,
        docNumber: d.docNumber,
        unit: d.unit,
        stage: d.stage,
        workflowSubStatus: d.workflowSubStatus || '',
        approverWorkflowApproved: Boolean(d.approverWorkflowApproved),
        approverWorkflowBy: d.approverWorkflowBy || '',
        approverWorkflowAt: d.approverWorkflowAt || '',
        kanitSignerName: (sigs.kanit && sigs.kanit.signerName) || '',
        kanitStatus: (sigs.kanit && sigs.kanit.status) || 'belum_diproses',
        kanitVerifiedAt: (sigs.kanit && sigs.kanit.verifiedAt) || '',
        kadeptSignerName: (sigs.kadeptKadiv && sigs.kadeptKadiv.signerName) || '',
        kadeptStatus: (sigs.kadeptKadiv && sigs.kadeptKadiv.status) || 'belum_diproses',
        kadeptVerifiedAt: (sigs.kadeptKadiv && sigs.kadeptKadiv.verifiedAt) || '',
        direkturSignerName: (sigs.direktur && sigs.direktur.signerName) || '',
        direkturStatus: (sigs.direktur && sigs.direktur.status) || 'belum_diproses',
        direkturVerifiedAt: (sigs.direktur && sigs.direktur.verifiedAt) || '',
        qrApprovalDate: kbDate,
        updatedAt: now,
      };
    });

    var qrReviewRows = documents.map(function (d) {
      var fb = d.reviewFeedback || {};
      var kbDate = (d.kebijakanData && d.kebijakanData.qrApprovalDate) || '';
      return {
        docId: d.id,
        docNumber: d.docNumber,
        unit: d.unit,
        version: d.version,
        stage: d.stage,
        workflowSubStatus: d.workflowSubStatus || '',
        qrReviewedBy: d.qrReviewedBy || '',
        qrReviewedAt: d.qrReviewedAt || '',
        qrReviewNote: d.qrReviewNote || '',
        qrApprovalDate: kbDate,
        returnedBy: fb.returnedBy || '',
        feedbackReviewer: fb.reviewerName || '',
        feedbackDate: fb.date || '',
        feedbackNote: fb.note || '',
        updatedAt: now,
      };
    });

    var fileMetaRows = documents.map(function (d) {
      var driveInfo = archivedByDoc[d.id] || {};
      return {
        docId: d.id,
        docNumber: d.docNumber,
        version: d.version,
        unit: d.unit,
        wordFileName: d.wordFileName || '',
        pdfFileName: d.pdfFileName || '',
        finalWordFileName: d.finalWordFileName || '',
        signedPdfFileName: d.signedPdfFileName || '',
        signedPackageUploadedAt: d.signedPackageUploadedAt || '',
        signedPackageUploadedBy: d.signedPackageUploadedBy || '',
        signedPackageUploadedByRole: d.signedPackageUploadedByRole || '',
        preCcWordFileName: d.preCcWordFileName || '',
        preCcPdfFileName: d.preCcPdfFileName || '',
        postCcWordFileName: d.postCcWordFileName || '',
        postCcPdfFileName: d.postCcPdfFileName || '',
        ccAssetFileName: d.ccAssetFileName || '',
        revisionCount: Array.isArray(d.fileRevisions) ? d.fileRevisions.length : 0,
        driveFileId: driveInfo.driveFileId || d.driveFileId || '',
        driveFileUrl: driveInfo.driveFileUrl || d.driveFileUrl || '',
        signedDriveFileId: driveInfo.signedDriveFileId || d.signedDriveFileId || '',
        signedDriveFileUrl: driveInfo.signedDriveFileUrl || d.signedDriveFileUrl || '',
        driveFolderUrl: folder.getUrl(),
        updatedAt: now,
      };
    });

    var umanRows = umands.map(function (u) {
      return {
        id: u.id,
        eventTitle: u.eventTitle,
        unit: u.unit,
        eventDate: u.eventDate,
        location: u.location,
        relatedDocId: u.relatedDocId || '',
        relatedDocNumber: u.relatedDocNumber || '',
        relatedDocTitle: u.relatedDocTitle || '',
        relatedDocCategory: u.relatedDocCategory || '',
        relatedDocVersion: u.relatedDocVersion || '',
        inputMode: u.inputMode || 'input',
        ccStatusSnapshot: u.ccStatusSnapshot || '',
        undanganFile: u.undanganFile,
        materiFile: u.materiFile,
        absensiFile: u.absensiFile,
        notulenSummary: u.notulenSummary,
        dokumentasiFile: u.dokumentasiFile || '',
        participantCount: Number(u.participantCount || 0),
        submittedBy: u.submittedBy,
        createdAt: u.createdAt,
        cancelledAt: u.cancelledAt || '',
        updatedAt: now,
      };
    });

    var counts = {
      users: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.USERS.name), SHEET_CONFIG.USERS.headers, 'id', userRows),
      documents: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.DOCUMENTS.name), SHEET_CONFIG.DOCUMENTS.headers, 'id', docRows),
      workflows: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.WORKFLOWS.name), SHEET_CONFIG.WORKFLOWS.headers, 'docId', workflowRows),
      qrReviews: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.QR_REVIEWS.name), SHEET_CONFIG.QR_REVIEWS.headers, 'docId', qrReviewRows),
      fileMetadata: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.FILE_METADATA.name), SHEET_CONFIG.FILE_METADATA.headers, 'docId', fileMetaRows),
      umans: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.CC_UMAN.name), SHEET_CONFIG.CC_UMAN.headers, 'id', umanRows),
      auditLogs: upsertRowsByKey_(ss.getSheetByName(SHEET_CONFIG.AUDIT_TRAIL.name), SHEET_CONFIG.AUDIT_TRAIL.headers, 'id', auditLogs),
    };

    return {
      ok: true,
      syncedAt: now,
      actorName: actorName,
      spreadsheetUrl: ss.getUrl(),
      spreadsheetName: ss.getName(),
      driveFolderName: folder.getName(),
      driveFolderUrl: folder.getUrl(),
      archivedFiles: archivedFiles,
      archivedCount: archivedFiles.length,
      recordCounts: counts,
      message:
        'Sinkronisasi 7 tabel database SIKENDI – Sistem Kendali Dokumen ke Google Sheets' +
        (archivedFiles.length > 0 ? ' & arsip ' + archivedFiles.length + ' berkas ke Google Drive' : '') +
        ' berhasil tanpa duplikasi.',
    };
  } finally {
    lock.releaseLock();
  }
}

function pullAllDatasets(options) {
  var ss = getOrCreateSpreadsheet_(options);
  var folder = getOrCreateDriveFolder_(options);
  return {
    ok: true,
    spreadsheetUrl: ss.getUrl(),
    spreadsheetName: ss.getName(),
    driveFolderName: folder.getName(),
    driveFolderUrl: folder.getUrl(),
    data: {
      users: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.USERS.name), SHEET_CONFIG.USERS.headers),
      documents: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.DOCUMENTS.name), SHEET_CONFIG.DOCUMENTS.headers),
      workflows: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.WORKFLOWS.name), SHEET_CONFIG.WORKFLOWS.headers),
      qrReviews: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.QR_REVIEWS.name), SHEET_CONFIG.QR_REVIEWS.headers),
      fileMetadata: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.FILE_METADATA.name), SHEET_CONFIG.FILE_METADATA.headers),
      umans: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.CC_UMAN.name), SHEET_CONFIG.CC_UMAN.headers),
      auditLogs: readSheetObjects_(ss.getSheetByName(SHEET_CONFIG.AUDIT_TRAIL.name), SHEET_CONFIG.AUDIT_TRAIL.headers),
    },
  };
}

function getDatabaseSummary(options) {
  var ss = getOrCreateSpreadsheet_(options);
  var folder = getOrCreateDriveFolder_(options);
  var counts = {
    users: Math.max(0, ss.getSheetByName(SHEET_CONFIG.USERS.name).getLastRow() - 1),
    documents: Math.max(0, ss.getSheetByName(SHEET_CONFIG.DOCUMENTS.name).getLastRow() - 1),
    workflows: Math.max(0, ss.getSheetByName(SHEET_CONFIG.WORKFLOWS.name).getLastRow() - 1),
    qrReviews: Math.max(0, ss.getSheetByName(SHEET_CONFIG.QR_REVIEWS.name).getLastRow() - 1),
    fileMetadata: Math.max(0, ss.getSheetByName(SHEET_CONFIG.FILE_METADATA.name).getLastRow() - 1),
    umans: Math.max(0, ss.getSheetByName(SHEET_CONFIG.CC_UMAN.name).getLastRow() - 1),
    auditLogs: Math.max(0, ss.getSheetByName(SHEET_CONFIG.AUDIT_TRAIL.name).getLastRow() - 1),
  };
  return {
    ok: true,
    status: 'connected',
    systemName: 'SIKENDI – Sistem Kendali Dokumen',
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    driveFolderName: folder.getName(),
    driveFolderUrl: folder.getUrl(),
    recordCounts: counts,
    checkedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB',
  };
}

var AUTH_VAULT_CHUNK_SIZE = 7500;
var AUTH_VAULT_COUNT_KEY = 'SIKENDI_AUTH_VAULT_CHUNKS';
var AUTH_VAULT_PREFIX = 'SIKENDI_AUTH_VAULT_';
var AUTH_SESSION_SECRET_KEY = 'SIKENDI_SESSION_SECRET_V1';

function getOrCreateAuthSessionSecret_(props) {
  var existing = props.getProperty(AUTH_SESSION_SECRET_KEY);
  if (existing && existing.length >= 32) {
    return existing;
  }
  var generated = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty(AUTH_SESSION_SECRET_KEY, generated);
  return generated;
}

function loadAuthVault_() {
  var props = PropertiesService.getScriptProperties();
  var sessionSecret = getOrCreateAuthSessionSecret_(props);
  var chunkCount = Number(props.getProperty(AUTH_VAULT_COUNT_KEY) || '0');
  if (!chunkCount || chunkCount <= 0) {
    return {
      ok: true,
      accounts: [],
      sessionSecret: sessionSecret,
    };
  }
  var parts = [];
  for (var i = 0; i < chunkCount; i++) {
    var piece = props.getProperty(AUTH_VAULT_PREFIX + i);
    if (piece !== null && piece !== undefined) {
      parts.push(piece);
    }
  }
  var raw = parts.join('');
  var accounts = [];
  if (raw) {
    try {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        accounts = parsed;
      }
    } catch (e) {
      accounts = [];
    }
  }
  return {
    ok: true,
    accounts: accounts,
    sessionSecret: sessionSecret,
  };
}

function saveAuthVault_(accounts, options) {
  if (!Array.isArray(accounts)) {
    return { ok: false, error: 'Daftar akun tidak valid untuk disimpan ke vault.' };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var props = PropertiesService.getScriptProperties();
    var sessionSecret = getOrCreateAuthSessionSecret_(props);
    var serialized = JSON.stringify(accounts);
    var prevCount = Number(props.getProperty(AUTH_VAULT_COUNT_KEY) || '0');
    var nextCount = Math.ceil(serialized.length / AUTH_VAULT_CHUNK_SIZE);
    var toSet = {};
    toSet[AUTH_VAULT_COUNT_KEY] = String(nextCount);
    for (var i = 0; i < nextCount; i++) {
      toSet[AUTH_VAULT_PREFIX + i] = serialized.substring(
        i * AUTH_VAULT_CHUNK_SIZE,
        (i + 1) * AUTH_VAULT_CHUNK_SIZE
      );
    }
    props.setProperties(toSet, false);
    for (var j = nextCount; j < prevCount; j++) {
      props.deleteProperty(AUTH_VAULT_PREFIX + j);
    }

    // Best-effort sync of non-sensitive public profile columns to Users_Roles_Units sheet
    // (never writes passwords or password hashes to Google Sheets)
    try {
      var ss = getOrCreateSpreadsheet_(options);
      var now = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB';
      var publicRows = accounts.map(function (u) {
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          positionLevel: u.positionLevel || '',
          title: u.title || '',
          unit: u.unit || '',
          managedUnits: Array.isArray(u.managedUnits) ? u.managedUnits.join(', ') : '',
          active: Boolean(u.active),
          createdAt: u.createdAt || '',
          updatedAt: now,
        };
      });
      upsertRowsByKey_(
        ss.getSheetByName(SHEET_CONFIG.USERS.name),
        SHEET_CONFIG.USERS.headers,
        'id',
        publicRows
      );
    } catch (sheetErr) {
      // Non-fatal: ScriptProperties vault is already persisted safely
    }

    return {
      ok: true,
      count: accounts.length,
      sessionSecret: sessionSecret,
    };
  } finally {
    lock.releaseLock();
  }
}

function sendNotificationEmail_(emailPayload) {
  var to = String(emailPayload.to || 'dewi.waruwu@mayapadahospital.com')
    .replace(/[\r\n\0\s<>]/g, '')
    .trim();
  if (!to || to.indexOf('@') < 1 || to.length > 254) {
    return { ok: false, error: 'Alamat email tujuan tidak valid.' };
  }
  var subject = String(emailPayload.subject || '[SiKENDI MHKN] Notifikasi Dokumen')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .substring(0, 180);
  var textBody = String(emailPayload.textBody || 'Notifikasi dokumen SiKENDI MHKN.').substring(0, 8000);
  var htmlBody = String(emailPayload.htmlBody || '').substring(0, 24000);

  MailApp.sendEmail({
    to: to,
    subject: subject,
    body: textBody,
    htmlBody: htmlBody || undefined,
    name: 'Mayapada Hospital – SiKENDI',
  });

  return {
    ok: true,
    transport: 'gas_mailapp',
    recipient: to,
    sentAt: new Date().toISOString(),
  };
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
