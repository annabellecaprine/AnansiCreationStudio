# Anansi Creation Studio — Spec (Brainstorm)

*One creative ecosystem. Specialized tools.*

**Status:** Brainstorm consolidation, Dec 27, 2026. Nothing locked, nothing built.
This document integrates the unification brief, the suite spec draft, and all of
Bradley's steering answers and hole responses from Dec 27, 2026 into one body.
Where a later answer superseded an earlier draft point, the later answer wins and
the superseded point is gone.

Built for Bradley. All Anansi products are built for him; if he really enjoys the
Studio he may share it. Audience beyond Bradley is unknown (Puppy is the one known
other user), so decisions price for Bradley first and flag anything that would need
an SOP if that changes. AI assists, never drives. Manual-first spine throughout.

**Design method:** every feature traces to a named friction. Happy instead of
frustrated is the spec. Encouraging feel throughout — invitations, not workloads.

---

## 1. Vision

Forge designs them, Gallery dresses and depicts them, Workbench proves their
voice, Writer develops them in prose, Composer gives them songs, Bio Builder
presents them. One character flowing through every phase; each product still
largely its own thing — function isolation, benchmarking, its own release
cadence — all speaking the same language, with a front end that makes them work
together.

The mechanism is a **standard data format plus hooks**: migrate everything to the
standard, add the hooks, and it *functions* like one suite. But somebody who only
wants one product can still just use that product. Hooks are additive, never
required; solo use is never degraded. That is also the audience answer: solo
products for casual creators, suite emerges for power users, same code.

**Pipeline spine:**

> **Imagine → Build → Audit → Certify → Develop → Assemble → Schedule → Release → Track**

"That captures where I am imagining this going." (Bradley, Dec 27, 2026)

## 2. Federation, not merger

Merging everything into one product would not really be less work — it would be
the same work with a bigger blast radius: one bug takes the library, the bots,
and the voice tests down together, and every change needs suite-wide regression.
Gallery's filesystem safety model and Forge's IndexedDB model are genuinely
different; merging stores risks the library.

**Federation** instead: independent products, shared language, governed borders.

- Each product keeps its own storage, release cycle, and failure domain, and
  stays testable and benchmarkable alone (§15).
- What they share: vocabulary (the dictionary, §3), components and design tokens
  (**Shared**), the model registry (§13), and **Transport/Handler** as the only
  border crossing.
- **Single writer per domain.** Each component is authoritative in its own
  domain and handles its own writes: Forge is the authoritative character
  (personality), Gallery is the art relative to that character, Workbench owns
  evidence, Writer owns prose, Composer owns songs. Cross-domain influence
  arrives as *suggestions on what to write*; the owner writes. Write–write
  conflicts therefore barely exist by construction (§11).
- **Border rule:** no app writes another's data. It proposes; a human clicks
  when they decide to accept. Proposals wait without expiry pressure — the
  Hole-18 philosophy (§8) applied to sync. Transport detects and surfaces;
  it never auto-resolves.
- The front end — the suite management page (§12) — makes the federation *feel*
  like one studio. Underneath, isolation survives.

### Members

| Member | Domain |
|---|---|
| **Forge** | Character design: Vault, Projects, Mission Control, Bio Builder/Assistant, Delphi. Senior product; its layout and cleaner universe organization/filter (months of refinement vs Gallery's days) are the standard others converge toward. |
| **Gallery** | Artwork library, wardrobe, Prompt Builder, Art Department. Filesystem catalogue; safety model (gated saves, typed DELETE, rollback) preserved. The old AnansiStudio concept has merged into Gallery. |
| **Workbench** | Evidence collection; human decides meaning. Self-judging loop still declined — only human-gated propose-and-approve. |
| **Writer** | Full member. Half its stories are bot ideas too big, too cool, too compelling to leave on the cutting-room floor. Personality aspects export from Forge into Writer for expanded prose development. |
| **Composer** | Full member. Straightforward on its own; only the Studio portion gets wonky. Song assets: Lyrics, Song Brief, eventually audio files (§10). |
| **Shared** | Dictionary/ontology, UI components (icons, clear labels, hover text — the Bio Builder polish features, suite-wide), design tokens, model registry, Guide/documentation. Redundant shared components become Shared. |
| **Transport/Handler** | Technically shared, one specific function: identity resolution, sync, conflict detection, asset/cover references, propose/accept queues, external-provider adapters, version refereeing, Side-B fetching (§10 privacy pattern). Kills periodic exports, structured rebuilds of modified-data gaps, and legacy-vs-current conflict archaeology. |

### Outside the federation

- **External providers** — ComfyUI, Tensor, Krea, Ollama, Chutes, JanitorAI —
  stay outside, reached through Transport adapters. Their release cycles, node
  ecosystems, and GPU assumptions don't dictate suite architecture. Transport
  speaks "generate with these fields"; a provider swap doesn't change the fields.
- **AnansiArcade** remains its own beast, outside the suite. When it is
  developed and working it could use the same pipeline for game cover assets;
  it is not on that radar yet.

### Current state (why now)

Writer is essentially frozen. Gallery is solid. Forge hasn't required big
updates recently. Composer is straightforward alone. Federation is not competing
with four active fires — it is the next focus *because* the products stabilized.
The change of focus is from building products to connecting them, and
standardizing them should *reduce* the maintenance budget in the long run: one
dictionary, one registry, one logging format, Shared components — fix once
instead of per product. Short-term cost is migration and bridges; with products
stable, now is when that cost is affordable. Bradley's time is not infinite, so
rollout is phased with each phase independently valuable (§16).

## 3. Dictionary / ontology

Shared's first deliverable, before any bridge. Defined once; front-end labels
and back-end schema agree. The dictionary matters because its absence put the
proto-gallery image-pipeline discussion going in circles — "asset," "placement,"
"category" meant different things mid-conversation. Every migration argument
resolves against definitions, not vibes.

| Term | Definition |
|---|---|
| **Character** | The personality is the character. Canonical identity, the atom. One record, referenced — never duplicated per universe. |
| **Variant** | Declared divergence where representation truly changes, flagged cleanly: Wally West is four characters (CW, DCAU, Young Justice, standard DC); Logan Golden Era is a different personality than Logan Modern. Duplication is a deliberate declaration, not an accident of organization. |
| **Universe** | Membership by reference (Stephanie Brown once, referenced in four universes) using Forge's team-based organization/filter as standard — **plus optional scenario rules** (§5). Assignable common team affiliations. |
| **Ensemble / Org** | Named cast grouping; members ≠ depicted cast. |
| **Project** | Bot/series/manuscript unit. Has thumbnail, cover, cast, phase status. |
| **Asset** | File + placements + prompt + promptParts + metadata. Clear separation of art types: image / audio / text classes distinct in library and dashboard. |
| **Outfit** | Nameable, described, selectable wardrobe entry; scopes Universal / Team / Character, resolution character > team > universal, shadowed flagged. Infinitely modular (seasonal casuals, Dick Grayson variants). |
| **Stub** | Brainstorm seed. Standard display sorted by category — "Feel like building a thing instead of a story? That's here." Invitation, not designated workload. |
| **Build List** | Saved, named generation list (e.g. "Carebear Build List"). Batch uploads tag to it; click list item ↔ image auto-fills prompt/fields; review-and-confirm only (§10). |
| **Certification / Gold Key** | Per-phase tested state (voice, appearance, outfit, bio). Golden Template becomes a Gold Key: it bypasses the warning gate where applicable — certified = trusted, warnings silenced (§8). |
| **Description** | One record, two projections: *what they're like* (personality/voice) and *what they look like* (Appearance/Signature/Palette). Each informs the other — the visual Signature is often the personality tell; Palette feeds Bio Theme. |

**Guide philosophy suite-wide:** clean documentation maintained as a product
feature, manual-first, AI-optional; dictionary, hover text, and Guide speaking
one defined language. Layout familiar to a Forge user in every product:
Library → Mission Control → AI Tools below the line.

## 4. Pipeline phases

1. **Imagine** — stubs, library-aware brainstorming assistant, gap analysis (§12).
2. **Build** — character profile (target 1050–1250 tokens by the Forge
   calculator, which runs ~20–25% heavy vs JanitorAI — the leftover headroom on
   JAI is a feature, not a bug; Forge budget is canonical), description fields,
   outfits, team affiliations.
3. **Audit** — lazy-word detection, Delphi diagnostics, token threshold (§9).
4. **Certify** — voice batch, appearance consistency, Gold Key per phase (§8, §9).
5. **Develop** — Writer prose, songs, deeper lore.
6. **Assemble** — bot composition by either path (§7), Bio Builder presentation,
   art exhibits selected by content.
7. **Schedule** — planned-generation queue, build lists, staleness timers,
   release planning.
8. **Release** — JanitorAI export (bot + lorebook pair), covers, title doctrine
   (catch attention in the five seconds before they swipe onward).
9. **Track** — analytics, usage, trends, tagging/keywords, maintenance nudges.
   Released bot reception informs which characters get depth next.

## 5. Data, identity, variants, universes

- **Identity problem first:** Forge component IDs, Gallery character IDs, Writer
  lore IDs are three namespaces for mostly the same 353 people. Name-matching
  is how duplicates are born. Durable cross-reference required, owned by
  Transport.
- **Personality is the character; art is a visual element.** Forge's record is
  authoritative for who the character is; Gallery's art attaches to a variant.
  Transport notices and mentions variant mismatch — "Stephanie who is also a
  lemur" art paired with a non-Lemur Stephanie personality gets flagged, never
  silently paired.
- **Conflict rule:** Transport detects and identifies; Bradley either uses the
  Gallery record or builds a new variation and populates it. No silent
  overwrite, no auto-merge (§11 for mechanism).
- **Universe scenario rules:** a universe stores rules where the setting
  matters — effectively a Scenario rule that always applies and gets baked into
  bots from that universe at Assemble. Example, Marvel Golden Era: retrofuturistic
  pulp adventure; the Strategic Scientific Reserve investigates extraordinary
  threats; Red Skull and HYDRA operate as an independent organization with their
  own personnel, resources, facilities, and objectives; all hostile forces
  belong to fictional organizations. Written once per universe, inherited by
  every bot in it.
- **Projections:** bot personality, visual identity, voice evidence, bio
  presentation, prose development — one character, five views.
- **Writer ↔ Vault:** likely organizing a way to sync when condensing. Backflow
  from Writer to Forge stays manual — what is valid for a story may not matter
  for a bot.
- **Workbench evidence** attaches at the level most applicable to the test:
  single character → character, multi-character → bot, and so on.

### Standard data format and versioning

Build a standard format for everything. It will likely evolve from the more
comprehensive Gallery JSON; how similar it remains by the time it's done is to
be seen. Storage moves toward the directory structure Gallery uses — logging,
voice records, build lists included — reducing the splash zone that shared
IndexedDB access created (§14). IndexedDB's shared access has proven both a
benefit (bridges are possible today) and a hindrance (one bad write, origin-wide
keys); directory storage shrinks the blast radius: files per domain, gated
writes, per-catalogue locking (§11), slim backups (§6).

Versioning is the hole that bites first if ignored, because independent
products release at different cadences against one standard:

- Schema version field in every catalogue/record.
- Backwards compatibility watched; break it only with a damn good reason to
  make the forced march forward. Older app reading newer data and newer app
  reading older data both have defined behavior (ignore-unknown / migrate).
- Transport acts as version referee: detects mismatch, proposes migration,
  human clicks — the review-queue pattern already proven in Gallery migration.

### Migration

Much of it is Bradley manually dealing with it, as he has done several times
now — but the recent audit means far fewer conflicts. The real work is a small
handful of characters like Wally across CW/DCAU/YJ/standard DC, and legacy
per-universe clones that did diverge: collapsing them is manual judgment, done
with the identity work. Scope the migration level by comparing a slim backup
and a Gallery backup before estimating anything. Covers extraction count is
unknown until scoped; sort covers like images (§6).

## 6. Covers bridge, exports, backups

**First bridge: covers out of backups.** Covers currently ride inside Forge
backups as embedded data — every backup carries every cover, file size balloons,
and Bradley can't even see what covers he has. Pull covers into the Gallery
filesystem; Forge keeps references (ID/hash). Covers become browsable,
dedupeable, Drive-mirrorable files. Huge, measurable savings; proves Transport
safely. **Then identity cross-referencing**, which cleans up universes nicely.

Failover by construction: IndexedDB (app state) and the broader local filesystem
(assets/logs) as independent copies; either dies, the other reconstructs.

### Exports: work, not workshop

Shared artifacts carry the work, not the workshop. Structural boundary, not a
filter that can be forgotten:

- **Export Cover** — clean image, no metadata payload.
- **Export Character Card** — the assembled bot in PNG (Character Card
  encoding, the SillyTavern way). The card carries *that* and only that: never
  Delphi notes, voice records, prompting details, or unpublished lore. Those
  live in the directory structure. Card scraping is a known, accepted risk
  vector — if Bradley is sharing, somebody could steal it; that's what the
  convention is. A scrub option exists for when it matters.
- **Cast lorebook export** — personalities only, no Delphi, no notes (§7).
- **Art package export** — images, no prompting details.

Projects have thumbnails. **Density toggle** everywhere: thumbnails off for
information density, on for inspiration — the casting-sheet view. Same data, two
moods, per-surface remembered.

### Backups: slim, and slim-in-zip

- Logging in Gallery-style file structure keeps backups always slim.
- **Slim backup** = data + references.
- **Zipped backup** = the slim backup inside the zip with assets/logs — one
  package ready to move to safe storage. Restore either tier: slim alone
  re-links to existing files; zip alone rebuilds everything.
- Encryption is an option, **none by default**.

## 7. Assemble: two bot build paths

Lorebooks have become reliable, so larger casts use them. Assemble supports both:

- **Old way:** assemble everything into the bot.
- **New way:** cast exported as a Lorebook (or an existing lorebook relied on)
  plus a Universal Template — the Generic Ensemble Personality Template:
  `{{char}}` is the Narrator portraying ___; established characters portrayed
  per their individual definitions with distinct personalities, voices,
  motivations, abilities, relationships, knowledge, and perspectives; characters
  hold independent interests and judgment, a living world beyond `{{User}}`'s
  circumstances; never dictate `{{User}}`'s dialogue, actions, thoughts, or
  identity. Names plug in; bot and lorebook deliver as a pair. Character
  records export directly as lorebook entries, and Gold Key certification
  travels with each character into the ensemble. Universe scenario rules (§5)
  bake in on either path.

**Lorebook contract:** the format in Forge. Keyword conflicts are the individual
creator's decision — shared keywords (Parker ×4, Robin ×5) are deliberate for
standalone use, and not everyone is doing a Spider-verse where Peter is actually
a problem.

### Bio ↔ art interplay (both directions, same bridge)

- **Art-aware Bio Builder:** prompt data saved on images (appearance / outfit /
  pose / setting / text) means Bio Builder/Assistant can know what artwork
  exists and what's featured in it — select exhibits by content, sequence the
  narrative, spot missing shots. What it needs to know is what the art *is*, not
  where it is (§10 privacy pattern): it works from tags/descriptions, and
  Transport replaces the tag with any saved URL on completion, as BioAssistant
  does today.
- **Asset shopping list:** a bio draft parsed into needed images by
  character/category, diffed against Gallery coverage. Then it *asks*:
  "Do you want to go ahead and queue? Do you want to do it manually? Improvise
  without it?" — shopping list plus a choice, never silent auto-queue.

## 8. Gold Key certification and freshness

Golden Template philosophy at each phase: appearance treated as its own testable
thing, certifiable because it has been confirmed to produce recognizable,
consistent art; personality/voice, outfit, and bio likewise — tested, known-good,
regression-checked on change, in the spirit of Delphi's calibration pairs.

**Golden Template becomes a Gold Key:** it bypasses the warning gate where
applicable. Uncertified work warns; certified work flows. The dashboard shows
phase certification status per character/project.

Underneath is the philosophy that governs the whole Studio (Hole 18): **every
tool is just data for a human to make the decision with. A Gold Key award is a
human saying "and I trust this now."** Bradley frequently reaches the point of
"That's nice, Delphi. I'm certifying it anyway" — tools advise, the human
certifies.

- **Modified since certified:** edit an entry after certifying and it carries a
  flag, just so you know. The Gold Key does not auto-revoke; the human
  re-certifies or accepts.
- **Freshness Timer:** optional tool, off by default, configurable. It can
  either flag *or* revoke, as chosen — including revoking a Gold Key after a
  set time, if Bradley tells it to.
- **Staleness timers and flags** generally (§12) are user-configurable tools to
  help, not gates on their own.

## 9. Audit and voice: lazy words, Delphi, batch testing

**Lazy-word detection:** flags profile statements that give zero new
information. "Dislikes betrayal" — right, of course they do; calling out
someone who *likes* betrayal is more informative. A massive audit already
addressed this, but some slipped through the cracks. The detector is a
Delphi-adjacent diagnostic: flags prompting a citation check, not verdicts.

**Delphi refinement pass:** slightly paranoid, likes moving the goalposts, solid
diagnostics. Deliberately pessimistic/provisional; calibration pair (Malcolm
Reynolds known-good, Kaelith the Peaceful broken) rerun on prompt/model/verdict
change; providers only Chutes/Ollama.

**Voice testing — the Workbench integration goal.** How it works today: profile
finished in the 1050–1250 token range, Delphi pass, then key emphasis items are
identified and prompts formulated to test reactions to them — typically 5–10
prompts. Because opening Workbench is friction, they are usually done in Forge
Voice Test instead: one-offs, no follow-up response, no repeated voicing, no
multi-LLM checking, no record of what was being tested. Batch operation missing
is friction; no record is friction.

Target: batch voice suite per character, Workbench depth inside the Forge flow
(or a frictionless handoff) — each record carries prompt + what it tests +
model(s) + response + follow-up turns + verdict, logged to the file structure.
Pass everything and the character is certified for voice (Gold Key, §8).

## 10. Art Department, build lists, songs, privacy pattern

**The Art Department is a whole thing:** characters, scenery, item/prop art, and
songs, with clear separation of art types. Clean exportable batch prompting for
external services across all of them — songs, characters, scenery, items —
through Transport adapters (§2). Prompt Builder slices 4–6 (ensemble/prop, queue
management, LLM polish) remain Gallery work feeding this domain.

**Build lists:** the bulk builder's build list is a saved, named list. Upload a
batch of images, declare "this batch is the Carebear Build List images," click
the relevant image to its list item, and it auto-fills everything about prompt
and fields — Bradley just reviews and confirms. The marathon workflow,
formalized; no retyping what the build list already knows. The
planned-generation queue feeds the Art Department; coverage gaps (§7) can queue
into it on Bradley's say-so.

**Song assets:** Lyrics, Song Brief, and eventually audio files — a distinct
asset class, separated like the others. Composer is a full member (§2);
song-brief export/import is required. Pipelining everything through ComfyUI
(songs and the new art model) is a dedicated sprint unto itself, not yet done.

**Privacy pattern, suite-wide:** the AI gets Side A and a key. When it finishes
and gives its order form, the Transport layer fetches the relevant Side Bs and
plugs them in locally. The data never leaves local. This generalizes Bio
Assistant's placeholder discipline (model never sees real image URLs) to every
AI surface: art descriptions instead of paths, tags instead of URLs, keys
instead of records.

## 11. Conflicts and catalogue locking

**Conflict mechanism = the Delphi flag pattern applied across everything:**
detect, flag with evidence, human decides; never auto-resolve. Single-writer
per domain (§2) means most conflicts never arise; what remains is detectable:

1. Variant mismatch — art variant ≠ personality variant (§5).
2. Stale proposal — target record edited since the proposal was made.
3. Identity ambiguity — same name, different characters; duplicate detection.
4. Format version mismatch — app older than data (§5).
5. Modified since certified — Gold Key flag (§8).

Mechanism: every record carries `id`, `variantId`, `schemaVersion`,
`modifiedAt`, and `contentHash`. Proposals carry the `baseHash` of the record
they were made against; if the current hash differs, the proposal is flagged
stale with a diff shown, and the human decides. Diagnostic saves stamp
`diagnosedAt`, never `modifiedAt` — Delphi touching a record is not a content
edit. Proposals wait for a human click, mirroring §8: Gallery suggests it to
Forge, a human clicks when they decide to.

**Catalogue locking** (Gallery's gated-save model, generalized):

- Single writer per catalogue; others propose.
- Atomic write: temp file, flush, rename over the catalogue — a crash mid-write
  leaves old or new, never torn.
- Revision counter on every save (the rev2093 habit, formalized); the writer
  checks the revision is unchanged since load, else flags Delphi-style.
- Rollback copy of the previous revision kept; restore is one click.
- Advisory lock file with owner/timestamp; a stale lock is flagged and a human
  breaks it.
- Typed confirmation for sweeping writes, per Gallery safety doctrine.
- Tauri later replaces advisory locks with native ones (§14).

## 12. Dashboard, stubs, timers, brainstorming, analytics

**Suite management page** as front door: it feels like opening a suite
management page because it is one. Configurable dashboard, design-your-own flow
(phases/widgets user-arranged over the Imagine→Track spine), pipeline and
certification status, analytics, then drop into whichever product the work
needs. **The dashboard owns very little:** it reads everything and writes only
its own layout/config. Anything needing records belongs to a product or
Transport. That rule is what keeps it from becoming a fourth product to
maintain. Icons, clear labels, hover text, density toggle (§6) — Bio Builder
polish as Shared components.

**Stubs** in standard display sorted by category, encouraging feel, intuitive
linking — seeds to develop or discard, including brainstorming suggestions.

**Not-yet-updated timer:** configurable per category — staleness thresholds,
periodic prompts to check different things, dashboard nudges instead of manual
editing. Tools to help, not gates (§8).

**Library-aware brainstorming assistant:** it knows Bradley likes using Young
Justice / Teen Titans, knows who he has, knows the tagged scenario plots he has
used, and has the analytics to know how frequently all of that is utilized. So
it can extrapolate: "Well, if we generated Garth, we could do an Original Titans
bot. And one of your story hook ideas would be a perfect theme fit." Gap
analysis plus taste, possible only because the data is structured and shared —
a siloed Forge can't know Garth is the missing piece; a siloed Gallery can't
know the hook exists. It proposes; Bradley decides; suggestions land as stubs.
Preferences menu for how it behaves. Model: Forge standard (§13), usually
Chutes, could be local.

**Smarter analytics:** character usage, seeing, tagging, keywords — trends
easier to notice across the whole pipeline, impossible while siloed. Art load
could get substantial, but a reference table for it is much more manageable than
loading the art itself.

## 13. Multi-model standard

Where possible, any AI usage uses the Forge multi-model format: central "All
configured models" registry, Chutes with a collection of savable models or
selected local options, active + test model selected from the registry.
Providers only Chutes/Ollama. Ideally everything can be pipelined; ComfyUI
setup for songs and the new art model is its own sprint (§10).

## 14. Packaging and security decisions

**Port juggling is the friction to fix early:** Forge on localhost:5000 for
Ollama CORS, Gallery on Pages with File System Access rituals, Workbench
elsewhere, ComfyUI on 8188, Ollama on 11434 — every product its own origin/port
ritual, and a shared-origin bridge only works when they actually share an
origin.

Path: **one local server, one port, routes per product** (`/forge`, `/gallery`,
`/workbench`, `/writer`, …) — same origin by construction, providers proxied
through Transport adapters so CORS juggling dies. **Tauri is the goal**
(Bradley's early Anansi choice, proven ground, not a new-stack gamble): wrap it
when everything works, updates delivered as smaller deliverables along the way.
A Tauri .exe removes localhost challenges entirely — native filesystem access
scoped to suite folders, small binary, system webview. Packaging is packaging,
not architecture: standard format and Transport first, wrap later. Hosted Pages
versions remain the solo-product path.

**Security decisions, as settled Dec 27, 2026:**

- **Shared-origin API keys:** a local user risk. Bradley really only runs his
  own stuff, so minimal risk. Directory storage (§5) shrinks the splash zone;
  Tauri keychain is the eventual strong posture.
- **Local server gating:** valid concern (localhost reachability, DNS-rebinding
  class), somewhat edge at the moment. Token-gating is the design when the
  server arrives; Tauri removes the surface entirely.
- **Catalogue locking:** atomic/gated per domain (§11).
- **Character Card scraping:** accepted known risk, structural boundary (§6).
- **Backup encryption:** optional, none by default (§6).
- **Privacy:** Side A / key / order form / Side B pattern (§10); shared
  artifacts carry work, not workshop (§6).
- Posture ladder: hosted federation accepts shared-origin risk as today; local
  server is the stepping stone; Tauri strongest (keychain, scoped filesystem,
  no localhost).

## 15. Testing isolation

Each product still testable on its own, so a bug isolates where to look.
Transport and Shared get contract tests against standard-format fixtures; each
product tests against fixture catalogues, not live sibling apps. Solo mode —
product working with no siblings present, hooks degrading gracefully — *is* the
isolation test. Current practice already points this way (Gallery's standalone
test suite, Delphi calibration pairs, test-first slices); federation formalizes
the fixture standard format as a shared test asset. Golden Template/Gold Key
regression follows the calibration pattern per phase (§8).

## 16. Phased rollout

Each phase independently valuable; stop anywhere and what exists still helps.

1. **Dictionary/ontology** (Shared) — vocabulary before bridges (§3).
2. **Covers out of backups** — first bridge, measurable, proves Transport (§6).
3. **Identity cross-referencing** — cleans up universes, unlocks the rest (§5).
   Scope migration by comparing slim vs Gallery backup first.
4. **Deep links + vocabulary alignment** both directions; Gallery layout
   converges on Forge's (§3).
5. **Read-only bridge slices** — Gallery←Forge roster; Bio Builder←Gallery
   asset index (art-aware, §7); bio→asset shopping-list diff (§7); voice batch
   in Forge flow (§9). Propose/accept queues as the only write path across
   borders (§11).
6. **Shared model registry** suite-wide (§13).
7. **Suite management page / configurable dashboard** (§12) — owns very little.
8. **Local server → Tauri packaging** (§14), smaller deliverables along the way.
9. **Re-evaluate** anything further with evidence, not appetite.

Explicitly not now: full merge/monolith rewrite (§2). ComfyUI pipeline and
Composer Studio are separate sprints feeding the federation. Arcade stays out
(§2). Prompt Builder slices 4–6 continue as Gallery work (§10).

---

## Remaining open items

Only what Dec 27, 2026 did not settle:

1. **Standard schema shape.** Evolves from Gallery JSON; final similarity TBD.
   Version-compat behavior per direction (§5) needs writing down when the
   schema does.
2. **Migration scope, measured.** Slim-vs-Gallery backup comparison (§5) to
   count: ambiguous identity matches, divergent legacy clones, cover count and
   orphan covers. Manual review is expected; the queue/undo shape follows
   existing Gallery review patterns.
3. **Proposal diff UX detail.** Human-click, no expiry is settled (§11); the
   diff view and batch-accept shape are not designed.
4. **Local server gating design.** Token auth / rebinding protection (§14) —
   valid, edge, undesigned until the server is built.
5. **Scale mechanics.** Thousands of assets plus audio weight: indexing/
   pagination for analytics and coverage diffs, retrieval design so
   library-aware ≠ library-in-prompt for the brainstorming assistant, and zip
   backup size (incremental/deduped vs full snapshot — "a nasty problem of
   data storage," acknowledged).
6. **Calibration fixtures beyond Delphi.** Appearance/voice/bio equivalents of
   the Malcolm/Kaelith pair; lazy-word detector false-positive boundary on
   genre-conventional traits; how much a voice Gold Key earned against one
   model should say about another (human certification and Freshness Timer
   mitigate, §8).
7. **Transport test harness.** The border crossing is the highest-risk
   component and the only one without an existing test precedent (§15).
8. **Nudge tuning.** Encouraging feel vs warning gates: how many dashboard
   prompts before it feels like workload again (§12). Configurable timers are
   the lever; defaults are taste, to be tuned in use.
9. **Writer sync design** when condensing (§5), and sequencing of federation
   phases against Prompt Builder slices 4–6, Composer Studio, and the ComfyUI
   sprint (§16) — Bradley's time is the scarcest resource.
10. **Name.** "Anansi Creation Studio — One creative ecosystem. Specialized
    tools." is the leading candidate, not locked. (AnansiWeb read as online;
    AnansiSuite was clear but plainer; Studio was freed when its concept merged
    into Gallery.)

*Brainstorm. Nothing here is locked until Bradley says "lock it," "decided,"
or "ruling:" — or confirms when asked.*
