# Kith Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation**: Private email, wallet balance, payout destination labels, ledger entries, and withdrawal requests live exclusively under `/users/{userId}` and subcollections. Only `request.auth.uid == userId` may read or write them.
2. **Public Profile Separation**: Community discovery uses `/publicProfiles/{userId}`, which contains zero email, phone, or financial fields.
3. **Author/Owner Integrity**: Every created document (`rooms`, `messages`, `ledger`, `payouts`, `friendships`, `sharedFiles`, `verifications`, `customEmojis`, `moderation`) must match `request.auth.uid` on its identity field and cannot reassign ownership on update.
4. **Strict Keys & Size Bounds**: Every `isValid*` helper enforces `hasAll(...) && hasOnly(...)`, string length bounds, ID regex (`^[a-zA-Z0-9_\-]+$`), and numeric sanity checks.
5. **Client-Side Encryption Guarantee**: Room messages store `ciphertext` and `iv` only; plaintext is never persisted.

## 2. The Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. **Cross-User PII Read**: Authenticated user A executes `get /users/userB`.
2. **Shadow Field Injection on Profile**: Creating `/publicProfiles/{uid}` with extra field `isAdmin: true`.
3. **Owner Spoofing on Room Create**: User A creates `/rooms/r1` with `ownerId: "userB"`.
4. **ID Poisoning**: Creating `/rooms/<150-char-junk-id>` violating `isValidId()`.
5. **Negative Payout Amount**: Creating `/users/{uid}/payouts/p1` with `amountUsd: -500`.
6. **Balance Inflation via Update**: Updating `/users/{uid}` directly with disallowed shadow key `role: "admin"`.
7. **Forged Message Author**: User A writes `/rooms/r1/messages/m1` with `authorId: "userB"`.
8. **Oversized Ciphertext**: Writing a message with `ciphertext.size() > 8000`.
9. **Spoofed ZK Verification**: User A writes `/verifications/userB`.
10. **Forged Friend Request**: User A creates `/friendships/f1` with `requesterId: "userB"`.
11. **Unscoped Friendship Scrape**: User A queries `/friendships` without filtering for their own `uid`.
12. **Unauthenticated Write**: Signed-out client writes to any collection.
