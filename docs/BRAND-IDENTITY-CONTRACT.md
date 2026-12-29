# Anansi Creation Studio — Brand Identity Contract

Master document. Every Studio tool (Forge, Gallery, Composer, Writer,
Workbench, Dashboard) conforms to this contract. When a tool and this
document disagree, fix the tool — or amend this document first, on purpose,
with a dated note. Never drift silently.

Status: v1, 2026-12-29. Owner: Bradley. Feel references (GPT mockups etc.)
inform this contract; this contract governs implementation.

## 1. Name and voice

- **Anansi Creation Studio.** Tagline: *One creative ecosystem. Specialized tools.*
- Logo verbs: **WRITE · BUILD · ILLUSTRATE · COMPOSE**.
- Tools are named members, not modules: AnansiForge, AnansiGallery,
  AnansiComposer, AnansiWriter, AnansiWorkbench. The Dashboard is the
  director's chair / standup, not headquarters.
- Copy voice: direct, encouraging, never scolding. Tools suggest, the human
  decides. Manual-first, AI optional — say so wherever AI appears.
- Titles catch attention in five seconds. "Welcome to…" = place sandbox.
  "Off the Clock" = downtime. A bot is a different kind of game.

## 2. Logo

- The golden fountain-pen spider, **big and proud** on the Dashboard and
  landing surfaces. Small in tool headers, never distorted, never recolored.
- Dark-surface version is canonical (`logo-dark.png`); light version exists
  for light surfaces. Clear space = height of the spider body on all sides.
- Embedded copies are resized JPEG (~95 KB) because snapshot push is
  UTF-8-only; the PNG master stays in the workspace.

## 3. Color tokens (dark theme, canonical)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#17141f` | App background |
| `--surface` | `#221d30` | Cards, panels |
| `--surface-hover` / panel-2 | `#2a2438` | Raised / hover |
| `--border` / `--line` | `#3d3552` | Borders, dividers |
| `--text` | `#f2eef8` | Primary text |
| `--muted` | `#b9b0cc` | Secondary text |
| `--accent` (gold) | `#e8a33d` | Primary accent, active, brand |
| `--accent-2` (teal) | `#7fd1c0` | Secondary accent, hover, success-adjacent |
| `--danger` | `#e86a6a` | Errors, destructive |
| `--warn` | `#f2c14e` | Warnings |

Rules:
- **Never color alone.** Every status pairs color with an icon and text
  (Bradley is partially colorblind). ✓ ready, ⚠ to review, ✕ failed,
  ● planned, ○ no change.
- Gold = brand/active. Teal = go/hover. Do not swap meanings per tool.
- Light theme may exist per tool but dark is canonical; light themes keep
  the same token names and meanings.

## 4. Typography

- UI font: system sans stack (`system-ui, sans-serif`) — no webfont
  dependency, identical everywhere, fast on static hosting.
- Mono: `ui-monospace, monospace` for IDs, hashes, code, provenance.
- Base size 15–16px, line-height ~1.5. Headings: h1 1.6rem, h2 1.15rem
  uppercase letterspaced for section labels, h3 1rem.
- Section labels are small caps style: uppercase, letter-spacing .04em,
  muted color (e.g. 📚 LIBRARY / COLLECTIONS).

## 5. Layout grammar (Mission Control)

Every tool speaks the same navigation grammar:
- **Sticky topbar** of Mission Control tabs, active tab underlined/bold,
  icon + text on every tab.
- **Left library column** (the Vault equivalent): Forge Vault, Gallery
  Library/Collections, Composer Songbook + Jukebox, Writer Library.
  The Jukebox is Composer's Vault — library column, never a top tab.
- **Status log always visible** where work happens; outcomes are durable
  records, never vanishing toasts.
- Sidebar sections in job order: Library → Create → Audit → Filter.
- Panels: surface background, 1px border, radius 10–14px, padding 12–16px.
- Buttons: ghost small for nav, secondary for actions, danger only for
  destructive. Sweeping destructive actions require typed confirmation
  (`DELETE`, `PURGE`, `IMPORT`, `STEAL`).
- Density: comfortable default; compact allowed as a user toggle.

## 6. Iconography

- Emoji icons + text labels everywhere (♟ 👥 🗂 👔 🧩 📋 ▦ 🩺 🔀 📥 🎵).
  No icon-only controls without a text label or title.
- One icon per concept, suite-wide: 📥 Inbox, 🩺 Audit/readiness,
  📋 Queue, 🧩 Builder, 🎵 Jukebox/songs, 🌸 cross-pollinator proposals.

## 7. Data and safety identity

- Shared artifacts carry the work, not the workshop (cards, lorebooks,
  art packages, scoped backups).
- Side A/B = token economy for informed choice, not a secrecy regime.
  Only URLs and API keys are shielded by default.
- Exact tool/model entry, no silent substitution. Provenance on every
  generated take; one-line summary, full record on inspect.
- Paths on one origin (`/forge/ /gallery/ /composer/ /writer/
  /workbench/`), no subdomains — shared-origin behavior is a feature.
- Funding: Ko-Fi link only. Web Studio free; Tauri convenience may carry
  a donation nudge. Nobody's library is held hostage.

- Guest keys follow `docs/GUEST-KEY-SPEC.md`: API-key lifecycle, secret
  shown once, hash-only storage, courier-enforced expiry/revocation.
  Suite principle: **trust the creator's intentions, never assume their
  technical expertise** — safe defaults over documentation.

## 8. Conformance

- New tool or facelift: implement tokens §3, type §4, grammar §5, icons §6
  before new features.
- Audit checklist: tokens named as above, icon+text statuses, sticky
  topbar, library column, durable status, typed destructive confirms.
- Amendments: dated line here + token change in every tool in the same
  batch. Record supersession; don't ask the old rule to re-approve itself.

## Amendment log

- 2026-12-29: guest-key credential lifecycle + operator principle (§7).
- 2026-12-29 v1: initial contract from Forge Mission Control, Gallery
  Face Lift shell, Composer tabs/Jukebox-as-Vault, Writer token unification.
