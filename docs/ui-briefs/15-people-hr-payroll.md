# 15 — People: HR, targets, incentives, payroll

**Users:** HR, BH, Accounts; Outlet Heads (read their branch); every employee sees "My incentive".
**Goal:** keep staff records, logins and pay correct with as little manual work as possible.

## How it works today (~130 employees)

- **Employees** (`/hr`, `/hr/new`, `/hr/:id`): details (code, role, branch, department, designation,
  reports to, CTDMS sales-officer name, joining date), CRM login (send invite / set-password link,
  blocked on exit), private details (PAN, Aadhaar last 4, bank, personal email — HR/BH/self only),
  document uploads, onboarding checklist (documents, letters, bank, CRM login, CTDMS ID, SIM, laptop,
  ID card, uniform, training), assets issued/returned, **offboarding** (shows open enquiries / quotes
  / bookings / reports / assets → reassign to a colleague → exit date & reason → checklist: hand-over,
  login closed, assets returned, CTDMS ID, full & final, relieving letter).
- **Targets** (`/targets`): monthly car target per consultant (and per model) vs retail.
- **Incentive Schemes** (`/incentives/schemes`): rules as versions (per-car, slabs, focus models,
  gates such as digital check-in / leads checked / learning assessment, TL share, GM/SM split,
  finance penetration, accessories %, used cars).
- **Incentive Runs** (`/incentives`): per month calculate → check → approve → release held amounts.
- **Bank Payouts to CA**, **My Incentive** (each employee).
- **Payroll** (`/payroll`) tabs: salary types, attendance (present / leave in 0.5 days; 4 paid leaves),
  advances (lump / EMI / custom with schedule), incentive rules, processing (locks, overrides with
  reason, lock & finalize), salary slips, NEFT / DCR bank file.

## What to design

1. **People directory** with role / branch / status filters and an org-chart view.
2. **Employee page** with tabs (Profile, Login & access, Documents, Onboarding, Assets, Pay, Exit).
3. **Offboarding wizard**: what they hold → reassign → exit → checklist.
4. **Month-end payroll flow**: attendance → incentives → review exceptions → lock → slips + bank file,
   as a stepper with checks at each step.
5. **My incentive** (mobile): target vs achieved, earned, held, gates met / missed, what to do to earn more.
