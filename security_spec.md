# Security Specification — Asfi Telecom

## 1. Data Invariants
1. **Catalog Integrity**: `products` and `services` are publicly readable (no PII) and may only be created, modified, or deleted by a verified shop admin (`isAdmin()`). Stock and prices are non-negative numbers, `sku` / `priceCode` follow bounded alphanumeric patterns, and compressed `imageUrl` thumbnails are bounded to `<= 45000` chars.
2. **Customer Order & Repair Ownership**: Every `Order` and `RepairTicket` created by a customer MUST carry `customerUid == request.auth.uid`, initial `status == 'pending'`, verified email (`request.auth.token.email_verified == true`), and server timestamp `request.time`.
3. **PII Isolation**: Customer phone numbers and addresses in `orders` and `repairs` are strictly readable ONLY by the owning customer (`resource.data.customerUid == request.auth.uid`) or `isAdmin()`.
4. **Financial & Operational Ledger Isolation**: `transactions`, `dues`, `recharges`, `cashClosings`, `restockBatches`, and `admins` are strictly accessible (`read` and `write`) ONLY to `isAdmin()`. `cashClosings` and `restockBatches` updates are permanently disabled (`allow update: if false`), and deletions on `cashClosings`, `restockBatches`, `admins`, and `staffInvites` are restricted exclusively to `isBootstrappedOwner()`.
5. **Terminal State & Warranty Locking**: Once an `Order` reaches `completed` or `cancelled`, or a `RepairTicket` reaches `completed` or `cancelled`, or a `CustomerDue` reaches `settled`, non-admin mutations are impossible, and updates only allow explicitly listed fields. Customer-created `RepairTicket` documents are locked to `warrantyDays == 0` and `warrantyExpiresAt == ''`; only `isAdmin()` may assign `warrantyDays` (`0..365`) and `warrantyExpiresAt`.
6. **Temporal Integrity & Path Hardening**: All `createdAt` and `updatedAt` timestamps must match `request.time` on write, `createdAt` is immutable on update, standard document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`, `staffInvites` document IDs must match `isValidEmailId`, and `coupons` document IDs must match `^[A-Z0-9_\-]{3,24}$`.
7. **Marketplace Offers, Reviews & Profile Isolation**: `deals`, `banners`, and `coupons` are publicly readable (no PII) and writable ONLY by `isAdmin()`. `reviews` are publicly readable, creatable ONLY by verified signed-in users (`customerUid == request.auth.uid`), immutable (`allow update: if false`), and deletable only by the author or `isAdmin()`. `customerProfiles/{uid}` (addresses & synced wishlist) is strictly readable/writable only by the owning user (`request.auth.uid == uid`) or `isAdmin()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Catalog / Promo Write**: Guest attempts to create `/products/p1`, `/deals/d1`, `/banners/b1`, or `/coupons/FREE100` -> `PERMISSION_DENIED`.
2. **Unverified Email Order / Review**: Signed-in user with `email_verified: false` attempts to create `/orders/o1` or `/reviews/r1` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Order / Review / Profile**: User A creates `/orders/o1`, `/reviews/r1`, or `/customerProfiles/userB` with `customerUid`/`uid: "userB"` -> `PERMISSION_DENIED`.
4. **Status Shortcutting or Self-Warranty on Create**: Customer creates `/repairs/r1` with `status: "completed"` or `warrantyDays: 30` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Customer includes `isPaid: true` or `adminBonus: 999` in `/orders/o1` -> `PERMISSION_DENIED`.
6. **Email Spoofing Admin Bypass**: Attacker signs in with `mrfay.fahim@gmail.com` or invited staff email where `email_verified: false` -> `PERMISSION_DENIED`.
7. **PII Blanket Read / Scraping**: Customer B calls `get` or `list` on `/orders`, `/repairs`, or `/customerProfiles` without owning `customerUid == userB` -> `PERMISSION_DENIED`.
8. **Financial Ledger Read by Customer**: Signed-in customer attempts to read `/transactions`, `/dues`, `/recharges`, or `/cashClosings` -> `PERMISSION_DENIED`.
9. **Self-Assigned Staff/Admin Escalation**: Invited staff member attempts to write `/staffInvites/{email}` or `/admins/{uid}` -> `PERMISSION_DENIED`.
10. **Path Variable ID Poisoning**: Attacker passes a 200-char, lowercase coupon ID, or slash/dot-injected document ID to `/orders/{id}` or `/coupons/{id}` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery & Cash Closing Tampering**: Client submits `createdAt` as a past client date or attempts to `update` an existing `/cashClosings/{id}` or `/reviews/{id}` record -> `PERMISSION_DENIED`.
12. **Terminal State Tampering**: Customer attempts to update a `completed` or `confirmed` order back to `pending` -> `PERMISSION_DENIED`.
