# Security Specification — Pnima Firestore Rules (Admin-Only Drop-Box)

## 1. Data Invariants
1. Default-deny catch-all closes all paths not explicitly matched.
2. Every submission in `/artifacts/{appId}/public/data/submissions/{docId}` must have valid alphanumeric/underscore/hyphen `appId` and `docId` (<= 128 chars), and `data.id == docId`.
3. Submissions are **write-only (create-only)** for visitors: strictly validated by `hasAll` + `hasOnly`, string/number bounds, `createdAtServer == request.time`, and optional `ownerUid == request.auth.uid` if signed in. No updates are allowed (`allow update: if false`).
4. **Only the verified admin** (`request.auth != null && request.auth.token.email_verified == true && request.auth.token.email == 'schain.david@gmail.com'`) may `get`, `list`, or `delete` submissions, ratings, or admin config.
5. Accuracy ratings in `/artifacts/{appId}/public/data/ratings/{docId}` are write-only (create-only), immutable (`allow update: if false`), validate `1 <= score <= 5`, `createdAtServer == request.time`, and verify the referenced `submissionId` exists in `submissions`.
6. `/artifacts/{appId}/public/data/admin_config/{docId}` is strictly readable and creatable only by the verified admin; updates and deletes are forbidden.

## 2. Attack Checks (must all return PERMISSION_DENIED)
1. Non-admin or unauthenticated user attempting `get` or `list` on `submissions`, `ratings`, or `admin_config`.
2. Unverified email matching admin address attempting any read/list/delete.
3. Anyone attempting `update` on `submissions`, `ratings`, or `admin_config`.
4. Non-admin attempting `delete` on any document.
5. Shadow field injection (`isAdmin: true`) on create.
6. Client-forged `createdAtServer` not equal to `request.time`.
7. Mismatched `data.id != docId` on submission create.
8. Oversized `name` (> 80 chars), `profileJson` (> 4000 chars), `answersJson` (> 20000 chars), or `analysisJson` (> 30000 chars).
9. Spoofed `ownerUid` when unauthenticated or mismatched with `request.auth.uid`.
10. Poisoned `docId` or `appId` with special chars or > 128 chars.
11. Rating with invalid `score` (`0`, `6`, or non-number).
12. Orphan rating pointing to a nonexistent `submissionId`.
