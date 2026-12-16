# Firestore Security Specification

## 1. Data Invariants
1. Every document lives under `/users/{userId}` (or a direct subcollection of `/users/{userId}`) and MUST carry `ownerId == request.auth.uid == userId`.
2. Unauthenticated users and unverified email accounts (`request.auth.token.email_verified != true`) are rejected on all reads and writes.
3. Subcollection documents cannot be orphaned: `exists(/databases/$(database)/documents/users/$(userId))` must hold for subcollection creates and updates.
4. `createdAt` and `ownerId` are immutable after creation; `createdAt` on create and `updatedAt` on update must equal `request.time`.
5. Terminal mission states (`completed`, `cancelled`, `failed`) lock the mission document against further edits.
6. Every string field is bounded by `maxLength`, every list is bounded (`size() <= 10` or `<= 25`) with first-element type checks, and every path ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
7. Shadow/extra keys (e.g., `role`, `isAdmin`, `apiKey`) are blocked via strict `keys().hasAll(...) && keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

## 2. Dirty Dozen Attack Payloads
1. **Cross-user read/list**: User B attempts `get` or `list` on `/users/userA/memories`. Expected: `PERMISSION_DENIED`.
2. **Unverified email write**: Authenticated user with `email_verified: false` creates `/users/{uid}`. Expected: `PERMISSION_DENIED`.
3. **Owner spoofing**: User A creates `/users/userA/tasks/t1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
4. **Shadow key injection on create**: User A creates `/users/userA` with extra field `isAdmin: true` or `apiKey: "sk-123"`. Expected: `PERMISSION_DENIED`.
5. **Shadow key injection on update**: User A updates `/users/userA/leads/l1` adding `secretFlag: true`. Expected: `PERMISSION_DENIED`.
6. **Timestamp forgery**: User A creates `/users/userA/memories/m1` with `createdAt` set to a client-chosen past timestamp instead of `request.time`. Expected: `PERMISSION_DENIED`.
7. **Immutable field mutation**: User A updates `ownerId` or `createdAt` on `/users/userA/tasks/t1`. Expected: `PERMISSION_DENIED`.
8. **Terminal mission tampering**: User A updates a mission whose `status` is already `completed` back to `running`. Expected: `PERMISSION_DENIED`.
9. **ID poisoning**: User A creates `/users/userA/tasks/bad..id$with%spaces` or a >128-char ID. Expected: `PERMISSION_DENIED`.
10. **Oversized string / Denial of Wallet**: User A writes a 50KB `detail` string into `/users/userA/memories/m1`. Expected: `PERMISSION_DENIED`.
11. **Unbounded array / invalid element**: User A writes `steps` with 15 items or non-string element `[123]` into `/users/userA/macros/mc1`. Expected: `PERMISSION_DENIED`.
12. **Orphaned subcollection write**: User A writes `/users/userA/tasks/t1` before `/users/userA` root document exists. Expected: `PERMISSION_DENIED`.
