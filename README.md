# PaletteCraft Studio — Paint-by-Numbers Angular 19 Frontend

A complete, clean-room, mobile-responsive **Paint-by-Numbers (PBN)** interactive studio and 4-role commerce frontend built with **Angular 19 (standalone components + signals)**, a real deterministic **TypeScript Web Worker PBN engine**, and lazy-loaded auth-gated portals.

Runs **100% locally** out of the box using seeded `localStorage` data, structured so you can swap directly into **Firebase Auth + Cloud Functions (2nd gen) + PostgreSQL**.

---

## Quick Start (Local)

**Prerequisites:** Node.js **18.19+** (recommended **20 LTS** or **22 LTS**) and `npm`.

```bash
# 1. Unzip and enter the project folder
cd palettecraft-pbn-studio

# 2. Install dependencies
npm install

# 3. Start the local dev server (opens http://localhost:4200)
npm start
```

Production build (for Firebase Hosting):

```bash
npm run build
# Output: dist/palettecraft-studio/browser
```

---

## Demo Accounts (`/login`)

Every role portal is **code-split and lazy-loaded** behind `roleGuard` so customers never download admin/staff/partner bundles.

| Role | Route | Identifier | Password |
| :--- | :--- | :--- | :--- |
| **Customer** | `/` | Public (no login) | — |
| **Admin Studio** | `/admin` | `admin@palettecraft.demo` | `Admin@123` |
| **Staff (Maker)** | `/staff` | `staff@palettecraft.demo` | `Staff@123` |
| **Reseller Partner** | `/partner` | `PC-RSL-101` | `Partner@123` |

> Tip: Test affiliate attribution end-to-end by visiting `http://localhost:4200/?ref=PC-RSL-101`, generating a preview, simulating checkout, and opening `/partner` or `/admin`.
> Test order lookup from the top navbar using seeded order reference **`PC-842190`**.

---

## What's Inside

```text
src/app/
├── app.routes.ts                     # Lazy-loaded routes for /, /login, /admin, /staff, /partner
├── core/
│   ├── guards/role.guard.ts          # RBAC route protection
│   ├── models/studio.models.ts       # Shared TypeScript contracts
│   ├── pbn/
│   │   ├── pbn-core.ts               # Pure TS engine (browser + Worker + Node Cloud Functions)
│   │   ├── pbn.worker.ts             # Off-main-thread Web Worker wrapper
│   │   └── sample-images.ts          # 3 procedural sample artworks (zero external URLs)
│   └── services/
│       ├── auth.service.ts           # Swap point -> Firebase Auth + Custom Claims
│       ├── pbn-engine.service.ts     # Worker orchestration, portrait focus blur, JPEG export
│       ├── studio-store.service.ts   # Swap point -> Cloud Functions REST API + Postgres
│       └── toast.service.ts          # Global notification toast
└── features/
    ├── studio/                       # Customer PBN studio (sticky mobile viewport + bottom tabs)
    ├── auth/                         # Unified login page with quick demo buttons
    ├── admin/                        # Locked palettes, pot estimator, SVG export, pricing, orders
    ├── staff/                        # Individual-account Maker queue + CSV import
    └── partner/                      # Referral link, IST windows, 20% commission ledger
```

---

## Key Features Implemented

* **Deterministic CIELAB PBN Engine (`pbn-core.ts`):** Seeded Mulberry32 PRNG, edge-preserving denoise, K-means++ clustering in perceptual CIELAB space, 4-connected flood-fill facet labeling, 3-stage cleanup (*Colour Merge*, *Thin Line Merge*, *Minimum Number Size*), two-pass Chamfer distance transform for guaranteed interior number placement, and Chaikin-smoothed shared-border SVG path tracing (no double overlapping strokes).
* **True Physical `mm` / `in` Readouts:** Cleanup sliders calculate physical dimensions from the *selected canvas size* rather than a fixed 96 DPI assumption.
* **Fulfillment Upgrade:** Admin Studio unlocks mapped stock shade codes (`PC-XXX`), `% canvas area`, and **estimated 3 ml paint-pot counts** per colour, plus one-click print-ready `.svg` and `.csv` exports.
* **Mobile-First Studio UX:** Sticky top viewport (`100dvh`), tabbed bottom controls (*Photo · Canvas · Cleanup*), `touch-action: none` Pointer Events for drag-panning and the split comparison slider, `createImageBitmap` EXIF auto-orientation, and a fixed mobile checkout bar.
* **Net vs. Gross Commission Rule:** Admin settings default to net pre-tax kit subtotal (protecting margin) while allowing toggle to gross total if desired.

---

## Connecting Firebase Auth + Cloud Functions Later

1. Update `src/environments/environment.ts` and `environment.prod.ts` with your Firebase web config.
2. Replace mock `login()` / `logout()` inside `src/app/core/services/auth.service.ts` with `firebase/auth` (`signInWithEmailAndPassword` + reading `role` from ID token Custom Claims).
3. Replace `localStorage` calls inside `src/app/core/services/studio-store.service.ts` with Angular `HttpClient` calls to your 2nd gen Cloud Functions endpoints.
4. Reuse **`src/app/core/pbn/pbn-core.ts`** directly inside your Node.js print-rendering Cloud Function so high-resolution 300 DPI print SVGs match the browser preview pixel-for-pixel.
5. Deploy frontend hosting with `firebase deploy --only hosting` using the included `firebase.json`.
