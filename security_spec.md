# Security Specification — Asfi Telecom

## 1. Data Invariants
1. **Catalog Integrity**: `products` and `services` are publicly readable (no PII) and may only be created, modified, or deleted by a verified shop admin (`isAdmin()`). Stock and prices are non-negative numbers.
2. **Customer Order & Repair Ownership**: Every `Order` and `RepairTicket` created by a customer MUST carry `customerUid == request.auth.uid`, initial `status == 'pending'`, verified email (`request.auth.token.email_verified == true`), and server timestamp `request.time`.
3. **PII Isolation**: Customer phone numbers and addresses in `orders` and `repairs` are strictly readable ONLY by the owning customer (`resource.data.customerUid == request.auth.uid`) or `isAdmin()`.
4. **Financial Ledger Isolation**: `transactions`, `dues`, and `admins` are strictly accessible (`read` and `write`) ONLY to `isAdmin()`.
5. **Terminal State Locking**: Once an `Order` reaches `completed` or `cancelled`, or a `RepairTicket` reaches `completed` or `cancelled`, or a `CustomerDue` reaches `settled`, non-admin mutations are impossible, and updates only allow explicitly listed fields.
6. **Temporal Integrity & Path Hardening**: All `createdAt` and `updatedAt` timestamps must match `request.time` on write, `createdAt` is immutable on update, and all document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Catalog Write**: Guest attempts to create a product in `/products/p1` -> `PERMISSION_DENIED`.
2. **Unverified Email Order**: Signed-in user with `email_verified: false` attempts to create `/orders/o1` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Order**: User A creates `/orders/o1` with `customerUid: "userB"` -> `PERMISSION_DENIED`.
4. **Status Shortcutting on Create**: Customer creates `/orders/o1` with `status: "completed"` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Customer includes `isPaid: true` or `discountOverride: 999` in `/orders/o1` -> `PERMISSION_DENIED`.
6. **Email Spoofing Admin Bypass**: Attacker signs in with `mrfay.fahim@gmail.com` where `email_verified: false` -> `PERMISSION_DENIED`.
7. **PII Blanket Read / Scraping**: Customer B calls `get` or `list` on `/orders` without filtering `customerUid == userB` -> `PERMISSION_DENIED`.
8. **Financial Ledger Read by Customer**: Signed-in customer attempts to read `/transactions` or `/dues` -> `PERMISSION_DENIED`.
9. **Self-Assigned Admin Escalation**: Customer writes `/admins/{uid}` with `role: "owner"` -> `PERMISSION_DENIED`.
10. **Path Variable ID Poisoning**: Attacker passes a 200-char or slash/dot-injected document ID to `/orders/{id}` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery / Backdating**: Client submits `createdAt` as a past client date instead of server `request.time` -> `PERMISSION_DENIED`.
12. **Terminal State Tampering**: Customer attempts to update a `completed` or `confirmed` order back to `pending` -> `PERMISSION_DENIED`.
