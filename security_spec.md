# Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Bootstrapped Super Admin Verification**: Email `fitotonomos@gmail.com` is granted super admin access ONLY when `request.auth.token.email_verified == true`.
2. **No Self-Assigned Roles**: Customers creating `/users/{uid}` cannot assign `super_admin` or `vendor_admin` roles or write to `/admins/{uid}`.
3. **Store Ownership Gate**: A vendor admin can only create, update, or delete `/products/{productId}` if they own the parent `/stores/{storeId}` document verified via `get()`.
4. **PII Isolation**: User email, phone, shipping address, and postal code live in `/users/{uid}/private/info` and are strictly restricted to the owner and super admin.
5. **Bounded Arrays & Strict Keys**: Every collection validates `hasAll` + `hasOnly` on `create`, `affectedKeys().hasOnly(...)` on `update`, `.size()` limits on every string, and `items.size() <= 20` / `storeIds.size() <= 10` on orders.
6. **Temporal Integrity**: `createdAt == request.time` on creation and immutable on update; `updatedAt == request.time` on every write.
7. **Terminal State Locking**: Cancelled or delivered orders cannot be mutated by non-admins.
8. **Zero Secrets in Firestore**: API keys for Gemini, Telegram, ZarinPal, and Kavenegar stay strictly in server `process.env`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Role Escalation on User Signup**: `{ "uid": "u1", "displayName": "Hacker", "role": "super_admin", "createdAt": "<now>", "updatedAt": "<now>" }` -> Denied.
2. **Spoofed Unverified Admin Email**: Authenticated with `email: "fitotonomos@gmail.com"`, `email_verified: false` reading `/integrationConfigs/admin` -> Denied.
3. **Shadow Field Injection on Product**: Valid product create plus `"isFeaturedByHack": true` -> Denied.
4. **Cross-Vendor Product Hijack**: Vendor A creating product with `"storeId": "store-b"` -> Denied.
5. **Poisoned Document ID**: Creating `/products/` with 200-char or special-char ID `bad$id!` -> Denied.
6. **Blanket Order Scraping**: Customer listing `/orders` without `where('customerUid', '==', uid)` -> Denied.
7. **Other User PII Read**: User B reading `/users/userA/private/info` -> Denied.
8. **Fake Timestamp Creation**: Order create with client-backdated `createdAt` -> Denied.
9. **Overlapping Terminal Order Update**: Vendor updating status of a `cancelled` order back to `processing` -> Denied.
10. **Vendor Self-Approval**: Applicant updating `/vendorApplications/{id}` setting `status: "approved"` -> Denied.
11. **Oversized Order Line Items Array**: Order create with `items` containing 25 elements -> Denied.
12. **Unauthorized Branding Override**: Non-admin writing `/siteSettings/global` -> Denied.
