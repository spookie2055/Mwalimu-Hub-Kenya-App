# Firestore Security Specification (Phase 0)

## Data Invariants
1. Default-deny catch-all at root (`match /{document=**} { allow read, write: if false; }`).
2. `test/connection` allows read-only connectivity verification (`allow get: if true;`), zero writes.
3. `userProfiles/{userId}` and `userPreferences/{userId}` are strictly owner-scoped (`userId == request.auth.uid`), require `email_verified == true` for writes, enforce server timestamps (`createdAt == request.time`, `updatedAt == request.time`), lock immutable fields (`uid`, `createdAt`), and have no `list` access.
4. PII (`email`) is strictly isolated in `/users/{userId}/private/account`, readable/writable only by verified owner (`isOwner(userId)`) or verified bootstrapped admin (`isAdmin()`).
5. `personalNotes/{noteId}` enforces `ownerId == request.auth.uid` on `create`, `get`, `list`, `update`, and `delete`, locks `id`, `ownerId`, and `createdAt` as immutable, bounds `tags` (`size() <= 5`, first element `string` <= 24 chars), and enforces exact `maxLength` and `pattern` bounds matching `firebase-blueprint.json`.
6. `admins/{adminId}` cannot be self-created or modified by non-admins (`isAdmin()` only).
7. Admin identity requires both `request.auth.token.email_verified == true` and either an `/admins/$(request.auth.uid)` record or verified bootstrap email `heskeyhamstring84@gmail.com`.

## Dirty Dozen Payloads (Must All Be Rejected)
1. Unauthenticated write to `/userProfiles/u1` -> `PERMISSION_DENIED`.
2. Unverified email (`email_verified: false`) writing `/userProfiles/u1` -> `PERMISSION_DENIED`.
3. Spoofed `uid` or `ownerId` (`uid: 'victim'` inside `/userProfiles/attacker`) -> `PERMISSION_DENIED`.
4. Shadow ghost field (`isAdmin: true` or `extra: 1`) on create -> `PERMISSION_DENIED`.
5. Client-forged timestamp (`createdAt` != `request.time`) -> `PERMISSION_DENIED`.
6. Overlong path ID (`isValidId` > 128 chars or containing `/`, spaces, `$`) -> `PERMISSION_DENIED`.
7. Blanket list query on `/userProfiles` or `/userPreferences` or `/personalNotes` without `ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
8. Non-owner reading `/users/victim/private/account` PII document -> `PERMISSION_DENIED`.
9. Unbounded `tags` array (`tags.size() == 6`) or non-string tag element -> `PERMISSION_DENIED`.
10. Overlong `body` (> 2000 chars) or invalid `category` enum (`'hack'`) on `/personalNotes/{noteId}` -> `PERMISSION_DENIED`.
11. Mutating immutable `ownerId` or `createdAt` during `update` -> `PERMISSION_DENIED`.
12. Self-elevation write to `/admins/attacker` -> `PERMISSION_DENIED`.
