# Household Assets — UX Audit & Redesign Spec (#102)

> Design audit and concrete specification for `/assets` (Property Assets registry) and `/assets/[id]` (Asset detail & care loop), across mobile (360–390px) and desktop (1024px+). Grounded in `docs/home-modules-prd.md` (§2, §7.2–7.5) and `AGENTS.md`.

---

## 1. Executive Summary

CribTracker already captures a rich data model for every household asset (`identity` quartet, residence `homeId`, `acquiredAt`, `purchasePrice`, `manualUrl`, `notes`, cover photo, meters with usage estimates, multi-trigger & seasonal schedules, maintenance log with stock consumption, receipts with OCR, and multi-year cost rollups). However, both asset surfaces currently under-deliver on that data:

- **`/assets` reads as a thin vertical list** where each card stacks unformatted grey lines and puts a mutating category `<select>` on every row. There is no sorting, no filter by home/category/status, and no visibility into *what* is due.
- **`/assets/[id]` reads as an undifferentiated stack** where stored fields (`serial`, `acquiredAt`, `purchasePrice`, `category`, `archivedAt`) vanish entirely, there is no Edit Asset action, Needs Attention sits *below* the photo gallery, Manuals are split between a tiny link and a generic file box, and the cost rollup is hidden as one sentence inside History.

The redesign restructures both pages around the **5-second caregiver questions**, surfaces every stored field cleanly, aligns spacing/tap targets/toasts with `AGENTS.md`, and splits execution cleanly into **Phase 1 (existing data & API, ship immediately)** and **Phase 2 (new schema/endpoints, tracked as follow-up issues)**.

---

## 2. Annotated UX Audit

### 2.1 Stored-but-Hidden Data Audit

| Stored field / API value | `/assets` (Registry) | `/assets/[id]` (Detail) | Friction |
| --- | --- | --- | --- |
| `identity.serial` (VIN / Serial) | Only shown if make, model & year are *all* blank | **Hidden** | Cannot read a VIN or appliance serial without navigating back and opening Edit |
| `acquiredAt` | Small `Since YYYY-MM-DD` line | **Hidden** | Ownership age / warranty context invisible on the asset page |
| `purchasePrice` | Small `Bought $X` line | **Hidden** | Cannot compare lifetime maintenance spend against purchase cost |
| `category` | Inline mutating `<select>` | **Hidden** | Risk of accidental category changes on mobile list; invisible on detail |
| `archivedAt` | Small `archived` text | **Hidden** | Opening an archived asset shows no indicator and offers no Unarchive action |
| `dueItems` (`assetsAPI.due()`) | Plain `N due` count only | Below photo gallery | Doesn't distinguish **Overdue** vs **Due**, nor name the task on registry cards |
| `entries[0]` (Last serviced) | Not shown | Buried inside History list | Caregiver must scroll past gallery, meters, and schedules to see when it was last serviced |
| `rollup` (`total`, `count`, `byYear`) | Not shown | 1 inline sentence below History search | Easy to miss; lacks yearly structure |
| `manualUrl` + asset files | Not shown | Tiny `Manual ↗` link above generic gallery | Violates PRD §7.4 ("one Manuals section on the asset page") |

### 2.2 Surface-by-Surface Friction Points

#### A. `/assets` (Mobile & Desktop)
1. **Dangerous inline category `<select>` on every card**: On mobile (360px), a `w-32` select competes with the asset name for horizontal width and silently persists a category change on accidental tap. Changing category belongs in Edit, while filtering by category belongs in the page toolbar.
2. **Missing list controls**: No way to filter the asset list by **Category**, **Home**, or **Due status** (the category `<select>` currently only filters search results, not the list!), and no **Sort** (e.g., Needs attention first vs A–Z vs Value). The `?homeId=` deep link from `/home` works, but users cannot switch homes on `/assets` itself.
3. **Weak status hierarchy**: `dueCounts[asset.id]` renders `1 due` even when an item is critically overdue, and never previews the task name ("Oil change overdue").
4. **Inconsistent feedback & tap targets**: Uses plain inline `<p>` text instead of `<FeedbackToasts />`. Card links/buttons (`Care & history`, `Edit`, `Archive`) are bare `text-sm underline` (~20px high), below the `AGENTS.md` `h-9` (36px) minimum.
5. **Single-column desktop stretch**: `max-w-4xl` single-column `<ul>` leaves wide whitespace on desktop while stretching card text awkwardly.

#### B. `/assets/[id]` (Mobile & Desktop)
1. **No Edit Asset or Archive action**: Users can change the photo, but fixing a typo, serial number, manual URL, home, or purchase price forces a round-trip back to `/assets`.
2. **Inverted priority order**: "Photos, manuals & files" appears *above* "Needs attention". When something is overdue, the urgent alert should sit immediately below the asset identity header.
3. **Buried primary actions**: `+ Log maintenance` and `+ Log from receipt` sit two-thirds of the way down the page in the History header, forcing heavy scrolling on mobile just to log work.
4. **No at-a-glance summary**: Answering "is anything due, what's the latest reading, when was it last serviced, and what has it cost?" requires reading four separate sections.
5. **Small tap targets & raw feedback**: `+ Add a meter`, `+ Add schedule`, `Log it`, `Edit`, `Archive`, `Add reading`, `Mark done` are all bare underlined text links instead of `h-9`/`h-11` controls. Uses local `notice`/`error` `<p>` tags instead of `<FeedbackToasts />`.
6. **Narrow single column on desktop**: `max-w-3xl` forces a long vertical scroll on desktop even though Reference data (Specs, Meters, Manuals) and the Active Care Loop (Schedules, History) pair naturally side by side.

---

## 3. Target Information Architecture & Wireframes

### 3.1 The 5-Second Questions (Detail Page `/assets/[id]`)

Every asset detail page answers five questions immediately above the fold:
1. **What is it & where does it live?** → Hero header (photo, name, identity, category pill, home pill, archived state).
2. **Does anything need attention right now?** → Needs Attention banner immediately under the hero (hidden when calm).
3. **What is its current state & spend?** → 4-tile At-a-Glance Summary Strip (Status / Next due, Latest meter or Age, Last serviced, Maintenance spend).
4. **Where are the specs, serial, and manual?** → Dedicated Details & Specs card + unified Manuals & Files card.
5. **How do I act right now?** → Hero action bar: primary `+ Log maintenance` (`h-11`), secondary `+ Log from receipt` (`h-11`), secondary `Edit` (`h-9`).

> **PRD Invariant preserved:** "Done" is always a logged maintenance entry — never a checkbox. Every "Log it" / "Mark done" action opens `MaintenanceForm` pre-linked to that schedule.

### 3.2 `/assets/[id]` Layout Wireframe

#### Desktop (`lg`, `max-w-5xl`, 12-column grid)
```text
← All assets

┌──────────────────────────────────────────────────────────────────────┐
│ [Photo 88×88]  The Mazda                  [Vehicle] [Primary Home]   │
│  Change photo  2019 Mazda CX-5 GT                                    │
│                ┌──────────────────┐ ┌────────────────┐ ┌──────┐      │
│                │+ Log maintenance │ │+ Log receipt   │ │ Edit │      │
│                └──────────────────┘ └────────────────┘ └──────┘      │
└──────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────┐
│ ⚠ Needs attention (1)                                                │
│   Oil change — 45 days overdue                         [  Log it  ]  │
└──────────────────────────────────────────────────────────────────────┘

┌───────────────┐ ┌───────────────┐ ┌───────────────┐ ┌───────────────┐
│ Status        │ │ Odometer      │ │ Last serviced │ │ Total spend   │
│ 1 overdue     │ │ 80,000 km     │ │ 2026-04-12    │ │ $1,240.00     │
│ Oil change    │ │ ≈ 82.4k today │ │ Oil change    │ │ 4 entries     │
└───────────────┘ └───────────────┘ └───────────────┘ └───────────────┘

┌─────────────────────────────────────────┐ ┌──────────────────────────┐
│ LEFT COLUMN (lg:col-span-7) — CARE      │ │ RIGHT (lg:col-span-5)    │
│                                         │ │                          │
│ [This season] (only when seasonal)      │ │ [Details & specs]        │
│   Swap to winter tires  [Open]          │ │  Serial / VIN  JM3K... 📋│
│   [Mark done] [reason...] [Skip]        │ │  Category      Vehicle   │
│                                         │ │  Lives at      Primary   │
│ [Schedules]           [+ Add schedule]  │ │  Acquired      2019-06-15│
│   • Oil change · every 8,000 km  [Over] │ │  Purchase      $27,400   │
│     [Log it] [Edit] [Archive]           │ │  Notes  "VIN ends 4417"  │
│   • Tire rotation · 6 mo         [OK]   │ │                          │
│                                         │ │ [Meters]   [+ Add meter] │
│ [History & spend]                       │ │  Odometer · 80,000 km    │
│   (MaintenanceForm mounts inline here)  │ │  ≈ 82,400 km today       │
│   [Filter history & receipt OCR...]     │ │  [Add reading]           │
│   Yearly spend: 2026 $420 · 2025 $820   │ │                          │
│   • Brake pads · 2026-08-01 · $540      │ │ [Manuals & files]        │
│     [Receipts gallery]  [Edit] [Delete] │ │  ┌────────────────────┐  │
│   [Show all 24 entries] (when > 10)     │ │  │ Manufacturer manual↗│ │
│                                         │ │  │ mazda.ca/...       │  │
│                                         │ │  └────────────────────┘  │
│                                         │ │  [AttachmentGallery]     │
└─────────────────────────────────────────┘ └──────────────────────────┘
```

#### Mobile (`< lg`, single column, `max-w-5xl px-4`)
Order optimizes for scan-then-act on a phone without hiding any section behind tabs (preserving Cmd+F and keeping `asset-meters`, `asset-schedules`, `asset-history` mounted):
1. Back link (`← All assets`)
2. **Hero Header Card** (photo + title + category/home badges + full-width/wrapped action row: `+ Log maintenance` `h-11`, `+ Log from receipt` `h-11`, `Edit` `h-9`)
3. **Inline `AssetForm`** (only when `Edit` is toggled open, including Archive/Unarchive at the bottom)
4. **Needs Attention Card** (only when `dueSchedules.length > 0`)
5. **At-a-Glance Summary Strip** (2×2 grid)
6. **Details & Specs Card** (compact 2-col key/value grid; empty state collapses to a 1-line prompt)
7. **Meters Card**
8. **This Season Card** (only when seasonal schedules exist)
9. **Schedules Card**
10. **Manuals & Files Card**
11. **History & Spend Card**

### 3.3 `/assets` (Registry List) Wireframe

#### Desktop (`md+`, `max-w-5xl`, 2-column card grid) & Mobile (1-column)
```text
[HouseholdNav: Residences & Upkeep | Property Assets]

┌──────────────────────────────────────────────────────────────────────┐
│ [Search assets, maintenance & scanned receipts...]     [ Search ]    │
│                                                                      │
│ Home: [All homes ▾]  Category: [All ▾]  Status: [All ▾]              │
│ Sort: [Needs attention ▾]  [ ] Show archived        [+ Add asset]    │
└──────────────────────────────────────────────────────────────────────┘
  (When ?homeId= active: "Showing assets at Primary Home  [Show all]")

┌─────────────────────────────────┐ ┌─────────────────────────────────┐
│ [Img] The Mazda      [1 overdue]│ │ [Icon] Basement Furnace    [OK] │
│       2019 Mazda CX-5 GT        │ │        Carrier 59TP6            │
│       [Vehicle] Lives at Primary│ │        [HVAC] Lives at Primary  │
│ ─────────────────────────────── │ │ ─────────────────────────────── │
│ ⚠ Overdue: Oil change           │ │ Since 2021-03-10 · $6,200.00    │
│ Serial: JM3KE0DY4KU4417         │ │ Manual linked                   │
│ Bought $27,400 on 2019-06-15    │ │                                 │
│ "VIN ends 4417"                 │ │                                 │
│ ─────────────────────────────── │ │ ─────────────────────────────── │
│ Care & history →   Edit Archive │ │ Care & history →   Edit Archive │
└─────────────────────────────────┘ └─────────────────────────────────┘
```

### 3.4 Empty, Partial & Data-Heavy States

| State | Behaviour |
| --- | --- |
| **Zero assets** (`/assets`) | Centered card with friendly prompt and primary `+ Add asset` CTA; toolbar filters hide until at least 1 asset exists (keeping search available only when assets exist). |
| **Filters return 0 matches** (`/assets`) | Distinct card: *"No assets match these filters."* with a `Reset filters` (`h-9`) button — never shows "No assets yet". |
| **Bare asset** (`/assets/[id]` — name + category only) | KPI strip shows `No schedules` / `No meters` / `Never logged` / `No spend yet`. Details & Specs shows Category + Home and a single subtle `Add make, model, serial or purchase details` button that opens Edit. Manuals card still shows the `+ Add` gallery uploader. |
| **Data-heavy asset** (30+ entries, 5+ archived schedules, 3 meters) | History displays the 10 most recent entries by default with a `Show all N entries` (`h-9`) button (automatically shows *all* matches while `historyQuery` is active). Archived schedules stay collapsed behind `Show N archived`. Yearly spend shows compact per-year pills inside History. |
| **Archived asset** (`/assets/[id]`) | Banner/pill in hero (`Archived on YYYY-MM-DD`) with an `Unarchive` button (`h-9`). All history and receipts remain readable. |

---

## 4. Consistency & Accessibility Checklist (`AGENTS.md`)

- **Theme tokens only**: Zero hardcoded hex or raw Tailwind colours. Overdue uses `bg-danger text-danger-text border-danger-line`; Due uses `bg-accent-soft text-ink border-accent`; OK uses `bg-ok text-ok-text border-ok-line`; neutral cards use `bg-surface rounded-xl shadow-sm border border-line-soft p-4`; inset panels use `bg-surface2` or `bg-page`.
- **Typography**: `font-display` (Lora) for page/section headings and KPI numbers; `font-sans` (Inter) for UI/body; `font-mono` for Serial/VIN values.
- **Controls**: Native `<select>` for Home, Category, Status, and Sort filters (never wrapped pill rows).
- **Tap targets**: Primary actions (`+ Add asset`, `+ Log maintenance`, `+ Log from receipt`) at `h-11` (44px); secondary actions (`Edit`, `Archive`, `Log it`, `Add reading`, `+ Add schedule`, `+ Add a meter`, `Copy serial`) at `h-9` (36px) minimum.
- **Feedback**: Both `/assets` and `/assets/[id]` mount `<FeedbackToasts />` and use `notify()` / `fail()` from `$lib/stores/feedback`.
- **Accessibility**: Proper `<dl>/<dt>/<dd>` for specs; `aria-label` on icon-only/copy buttons and filter selects; clear text labels alongside colour on every Overdue/Due/OK badge; logical DOM focus order.

---

## 5. Prioritised Change List

### Phase 1 — Can Ship Now (Existing Data & API Only)
No database migrations, no new backend endpoints.

1. **Pure view helpers (`web/src/lib/assets/view.ts` + unit tests)**:
   - Asset filtering (home, category, status: due/overdue/ok) & sorting (needs attention first, name A–Z, newest acquired, highest purchase price).
   - Due summary per asset (`overdueCount`, `dueCount`, `topDueItem`) derived from `assetsAPI.due()`.
   - Detail-page KPI derivation (`statusSummary`, `lastServiced`, `ownershipAge`, `primaryMeter`) and safe URL host formatting for `manualUrl`.
2. **Detail page `/assets/[id]` redesign**:
   - Upgrade container to `max-w-5xl` with desktop 2-column grid (`lg:grid-cols-12`) and `<FeedbackToasts />`.
   - Hero header card with cover photo, identity, category/home/archived badges, action bar (`+ Log maintenance` `h-11`, `+ Log from receipt` `h-11`, `Edit` `h-9`, `Archive`/`Unarchive` `h-9`), and inline `AssetForm` for editing in place.
   - Elevate Needs Attention card directly below Hero.
   - Add 4-tile At-a-Glance KPI strip.
   - Add **Details & Specs** card surfacing `serial` (with copy button), `category`, `home`, `acquiredAt` (+ ownership age), `purchasePrice`, and `notes`.
   - Unify **Manuals & files** card pairing `manualUrl` link card + `AttachmentGallery`.
   - Upgrade Meters, This Season, Schedules, and History cards to standard card shells, `h-9` buttons, yearly spend chips, and 10-entry progressive disclosure (`Show all N entries`).
3. **Registry page `/assets` redesign**:
   - Upgrade container to `max-w-5xl` and `<FeedbackToasts />`.
   - Add native-select Filter & Sort bar (Home synced with `?homeId=`, Category shared with search, Status, Sort, Show archived).
   - Replace single-column list with responsive 2-column card grid (`md:grid-cols-2`).
   - Remove the accidental-edit inline category `<select>` from each card; replace with a category badge.
   - Surface Overdue vs Due severity, top due task preview, `serial` (always when set), `purchasePrice`/`acquiredAt`, `manualUrl` indicator, clamped notes, and `h-9` action controls.

### Phase 2 — Needs New Schema or Endpoints (Follow-up Issues)
Tracked outside this PR so Phase 1 ships cleanly without schema risk:

1. **Warranty metadata on assets & maintenance entries** (#110, PRD §7.3): `warranty_expires_at`, `warranty_notes`, expiry badge on Details & Specs, and a reminder condition ("warranty expires in 60 days").
2. **Service providers integration** (#70): link preferred provider to an asset and performed-by provider to each maintenance entry.
3. **Category templates & add-an-asset populate moment** (#71): suggest default meters & schedules when adding a vehicle/HVAC/appliance.
4. **Server-side registry summary fields on `GET /home-assets`** (#108): include `lastServicedAt`, `totalSpendCents`, `latestMeter`, and `attachmentCount` on list rows so `/assets` cards can show spend and last service without N+1 requests.
5. **Typed asset attachments (`kind: 'manual' | 'photo' | 'document'`)** (#109): let the Manuals & Files section separate PDF manuals from general photos cleanly.

---

## 6. Success Measures

1. **5-second test**: On `/assets/[id]`, a caregiver can answer (a) is anything due, (b) what is the serial/VIN, (c) where is the manual, (d) when was it last serviced, and (e) total spend — without clicking Edit or scrolling past History.
2. **Zero round-trips to edit**: Fixing any asset field (name, serial, home, acquisition date, purchase price, manual link, notes) or archiving happens directly on `/assets/[id]`.
3. **Zero accidental category mutations**: Removing the inline `<select>` from `/assets` cards eliminates unintentional mobile category edits while adding true list filtering by Home, Category, and Status.
4. **Full compliance with `AGENTS.md` and existing e2e suites**: All existing `assets.spec.ts` and `care.spec.ts` assertions continue to pass; zero hardcoded colours; all interactive controls meet `h-9`/`h-11` minimums.
