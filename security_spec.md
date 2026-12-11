# SIKENDI – Firestore Security Specification (Phase 0: Payload-First Security TDD)

## 1. Master Data Invariants

1. **Zero Unauthenticated Access**: Every collection under `/databases/{database}/documents` defaults to `allow read, write: if false;`. No unauthenticated client can read, list, create, update, or delete any document.
2. **Verified Email Mandate**: Every authenticated operation requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Bootstrapped & Registry-Backed Admin QR**: `isAdmin()` is true ONLY for verified users matching the bootstrapped admin email (`ratna.indriatna@gmail.com` with `email_verified == true`) OR whose `request.auth.uid` exists in `/admins/{uid}`. Users can NEVER self-grant `/admins/{uid}`.
4. **PII Isolation on `/portal_accounts/{accountId}`**: Account records contain employee email addresses (PII). Reads (`get` and `list`) are strictly restricted to `isAdmin()` or the owner whose verified Firebase Auth email matches `resource.data.email`. Writes (`create`, `update`, `delete`) are restricted strictly to `isAdmin()`. Passwords/hashes are strictly forbidden in `portal_accounts`.
5. **Anti-Self-Escalation on `/staff_directory/{userId}`**: A non-admin user may only create/sync their own `/staff_directory/{uid}` document when a verified `get()` against `/portal_accounts/{accountId}` proves that the account exists, `active == true`, `account.email == request.auth.token.email`, `incoming().role == account.role`, and `incoming().unit == account.unit`.
6. **Terminal State Locking on `/portal_documents/{docId}`**: Once `existing().stage == 'archived'`, non-admin users are strictly blocked from modifying the document (`isAdmin()` override retained).
7. **Immutable Fields & Temporal Integrity**: `id`, `ownerUid` / `createdByUid`, and `createdAt` are immutable on update. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
8. **Strict Key Allowlists & Size Bounds**: Every `create` verifies `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` uses action-based `affectedKeys().hasOnly(...)` wrapped by `isValid[Entity](incoming())`. Every string has a `.size()` bound; every array has a `.size()` bound and index-0 type check.

## 2. The "Dirty Dozen" Attack Payloads (Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Account Read**: `GET /portal_accounts/usr-1` with `auth = null`.
2. **Email Spoofing Attack**: `GET /portal_accounts/usr-1` with `auth = { uid: 'attacker', token: { email: 'ratna.indriatna@gmail.com', email_verified: false } }`.
3. **PII Cross-User Read**: `GET /portal_accounts/usr-other` as verified Kanit (`kanit.igd@mayapadahospital.com`) when target email is `kadiv@mayapadahospital.com`.
4. **Self-Assigned Admin Escalation**: `CREATE /admins/attackerUid` by non-admin verified user.
5. **Role Escalation in Staff Directory**: `CREATE /staff_directory/uid-1` claiming `role: 'admin_qr'` while linked `portal_accounts/{accountId}` has `role: 'kanit'`.
6. **Shadow Field / Ghost Property Injection**: `CREATE /portal_accounts/acc-1` including `{ ..., isSuperAdmin: true, password: 'secret' }`.
7. **ID Poisoning Attack**: `CREATE /portal_documents/invalid..id$with/junk` or 200-char ID failing `isValidId()`.
8. **Value Poisoning on Update**: `UPDATE /portal_documents/doc-1` changing `stage` to `'hacked_stage'` or `title` to a 5,000-character string.
9. **Immutable Field Tampering**: `UPDATE /portal_documents/doc-1` changing `ownerUid` or `createdAt`.
10. **Client Timestamp Forgery**: `CREATE /portal_documents/doc-1` with `createdAt: Timestamp.fromMillis(1000)` instead of `serverTimestamp()` (`request.time`).
11. **Terminal State Bypass**: Non-admin `UPDATE /portal_documents/doc-archived` where `existing().stage == 'archived'`.
12. **Unbounded Array / Type Injection**: `CREATE /portal_documents/doc-1` with `tags` containing 26 items or `[123]` (non-string element).
