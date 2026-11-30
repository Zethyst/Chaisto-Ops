# Shree Ram Hardware — Shop Management System

> Counter billing, GST invoices, stock and staff records for Shree Ram Hardware,
> 14 Old, Katra, Prayagraj - 211002.

---

## 🔐 SIGNING IN

The shop has **one shared account**. Everyone who opens the till uses it, and
everyone has the same access — there are no roles and nothing to authorise
beyond being signed in.

```
Phone:    +91 8318876136
Password: ShreeRam@Admin2026   (or whatever ADMIN_DEFAULT_PASSWORD is in .env)
```

> ⚠️ Change this immediately after the first login, under Settings → Change Password.

People who *work* at the shop are tracked separately, as **employees** — a
register that carries a name, a salary and an attendance record. An employee
has no login and grants no access.

---

## 🧾 What the app does

**Billing.** Build a bill at the counter by tapping products out of the shop's
catalogue, then save it. The server numbers it in a gapless GST series
(`SRH/2026-27/0001`), works the tax out of the rates, and returns a printable
copy. The bill prints from any browser — A4 tax invoice or 80mm counter roll —
and the same link can be sent to the customer on WhatsApp.

**Stock.** Invoice lines draw inventory down by SKU. Deliveries are recorded
against the same racks, and anything at or under its reorder level raises a
low-stock notice.

**Money.** Expenses, damaged goods and a month-by-month P&L sit alongside
analytics drawn straight from the bills: what sold, what it earned, what is
still owed on udhaar, and how much GST was collected.

**People.** An employee register, an attendance calendar, and payroll that
takes each salary and deducts what the attendance says.

---

## 📁 Project Structure

```
ShreeRamHardware/       ← React Native app (frontend)
  App.tsx
  src/
    screens/            One flat folder — there is no admin/staff split
      auth/             LoginScreen
      DashboardScreen, CounterSaleScreen, InvoiceListScreen, InvoiceDetailScreen,
      ProductCatalogScreen, InventoryManagementScreen, AnalyticsScreen,
      PnLReportScreen, ExpenseTrackerScreen, WastageLogScreen,
      EmployeesScreen, AttendanceScreen, PayrollScreen,
      ShopManagementScreen, NotificationsScreen, SettingsScreen
    store/slices/       authSlice, catalogSlice (products + cart)
    services/           authService, invoiceService, employeeService, …
    navigation/         AppNavigator (one stack, one set of tabs)
    constants/          Colors, BRAND, default products
    types/              TypeScript interfaces
  scripts/
    generate_icons.py   App icon, generated from code for every platform size

backend/                ← Node.js/Express API
  src/
    models/             User, Employee, Shop, ShopConfig, Invoice,
                        InvoiceCounter, InventoryItem, Attendance,
                        Expense, Wastage, Notification
    routes/             auth, invoices, employees, attendance, payroll,
                        inventory, expenses, wastage, shops, shop-config, ai
    middleware/         auth (JWT only)
    services/           notificationService, scheduledJobs
    utils/              invoiceTotals, invoiceHtml, defaultProducts, seed.js
  .env.example          ← Copy to .env and fill in your values
```

---

## 🚀 Setup Guide

### Backend

```bash
cd backend
npm install
cp .env.example .env
# Fill in MongoDB URI, Firebase credentials, Cloudinary keys
npm run seed          # Shop, sign-in account, product catalogue, inventory lines
npm run dev           # Development server on port 8000
```

### Frontend (React Native)

```bash
npm install
# iOS
cd ios && pod install && cd ..
npx react-native run-ios

# Android
npx react-native run-android
```

### App icon

The icon — a crossed hammer and spanner on the brand amber — is generated from
code, so there is no binary design source to keep in sync:

```bash
python3 scripts/generate_icons.py   # needs Pillow
```

It writes every Android mipmap density (including round and adaptive
foreground), the notification silhouette, every iOS AppIcon size, and the
in-app logo mark.

### Required services to set up

1. **MongoDB Atlas** — create cluster, get connection URI
2. **Firebase** — create project, enable FCM, download Admin SDK key
3. **Cloudinary** — create account, get cloud name + API keys
4. Update `src/constants/index.ts` → `API_CONFIG.BASE_URL` with your backend URL
5. Set `PUBLIC_BASE_URL` in the backend `.env` so printable invoice links
   resolve from outside your network

---

## 🧾 Invoicing

| Thing | How it works |
|---|---|
| Numbering | `SRH/<financial year>/<0001>`, one atomic counter per shop per FY — gapless, never reused |
| Tax | Counter rates include GST by default; the tax is worked backwards out of the rate |
| CGST / SGST / IGST | Decided from the customer's GSTIN state code against the shop's |
| Rounding | Grand total rounded to the rupee, with the difference carried as an explicit round-off |
| Credit (udhaar) | Anything unpaid becomes a balance on the bill; `POST /invoices/:id/settle` records payments later |
| Cancelling | A bill is never deleted — it keeps its number, is marked cancelled, and its stock goes back on the rack |
| Printing | `GET /invoices/:id/print?token=…` renders a self-contained HTML invoice. A4 and 80mm layouts in one page, print button included |
| Sharing | The print link carries its own token, so a customer opens it without an account |
| Stock | Invoice lines draw inventory down by SKU where a rack exists; a sale never fails because a SKU was not set up |

---

## 👥 Employees, Attendance & Payroll

An employee record is a name, a phone number, what they do, and a monthly
salary. It is not a login.

Attendance is marked per employee per day: **present**, **absent**, **half
day**, or **leave** (sick, casual or unpaid).

Payroll then takes the monthly salary and deducts what the register says:

- A day is worth one calendar day's share of the salary.
- An absence costs a day; a half day costs half.
- Sick and casual leave are **paid** — that is the point of calling them leave.
  Only leave explicitly marked unpaid is deducted.
- Days nobody marked are **not** deducted. A blank means "not filled in", not
  "did not turn up", and docking pay for a gap in the register would punish
  whoever forgot to fill it in.

There is no sales commission: the shop bills from one shared account, so no
bill belongs to any one person.

---

## 🔐 Security

- **JWT** authentication; the session does not expire, but every request loads
  the account fresh, so disabling it takes effect at once
- **Bcrypt** password hashing (12 rounds)
- **Login lockout** — 5 failed attempts → 15-minute lock
- **Rate limiting** — 100 req/15min globally, 10 login attempts/15min
- **Server-side totals** — every figure on an invoice is recomputed on the
  server; client values are never trusted
- **Invoice share links** — a random 24-byte token per bill, not a guessable id

---

## 📱 Push Notifications (Firebase FCM)

| Trigger | Recipients |
|---|---|
| Low stock on a rack | The shop |

Notifications are stored in-app regardless of whether a push can be delivered,
so the Notifications screen is the source of truth.

---

## 🗓️ Scheduled Jobs (IST Timezone)

- **8:00 AM** — yesterday's bills summarised to the server log

---

## 🔧 Environment Variables (.env)

```env
PORT=8000
MONGODB_URI=mongodb+srv://...
JWT_SECRET=your-secret-key
PUBLIC_BASE_URL=https://your-api-host      # used to build printable invoice links
FIREBASE_PROJECT_ID=...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----..."
FIREBASE_CLIENT_EMAIL=firebase-adminsdk@...
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
OPENAI_API_KEY=...                         # optional: dashboard tips and pricing hints
ADMIN_PHONE=8318876136
ADMIN_DEFAULT_PASSWORD=ShreeRam@Admin2026
```

---

## 🧪 Tests

```bash
npx jest                 # frontend suites
cd backend && npx jest   # backend suites
npx tsc --noEmit         # typecheck the app
```

**Known failure:** `__tests__/App.test.tsx` does not run — Jest has no native
module mocks for `react-native-toast-message`, `react-native-keychain` and
friends. It has failed since before the hardware conversion; fixing it needs a
Jest setup file, not a code change.

---

## 🏗️ Architecture notes

- **Multi-shop ready** — every model carries `shopId`, and invoice series are
  per shop, so a second branch needs no schema change.
- **Supplier tracking** — the inventory transaction model already records
  supply, sale and return movements.
- **GST filing** — tax is broken out per slab on every invoice and totalled in
  analytics.
- **AI pricing** — sales velocity per SKU comes off the invoices, so the
  pricing assistant works from what actually sold.

---

## 📞 Support

Admin contact: **+91 83188 76136**

Shree Ram Hardware v1.0 · 14 Old, Katra, Prayagraj - 211002
