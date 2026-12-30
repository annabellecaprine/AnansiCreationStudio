# Forge Overhaul — Registry / Identity Spec (draft)

Status: draft for Bradley review, 2026-12-29. Brainstorm notes Dec 28–29
folded in; nothing locked until Bradley says so. This gates Dashboard
real data: counts must rest on canonical identity, not duplicates.

## Problem

Forge never got representation, so it has duplicates instead. Same person
copied per universe/team; Gallery/Writer records attach to copies, not a
canonical identity. Dashboard standup on that base bakes in the mess.

## Model

- **Identity** — canonical person, Forge-owned: personality, history,
  abilities, behavioral anchors. Universe-agnostic by default.
- **Representation** — continuity-specific differences only when rules
  actually change there. Gallery visual representation and Forge
  personality representation vary independently. Variant ≠ appearance in
  another team/universe.
- **Membership** — relationships, affiliations, group dynamics. Team/
  universe representation is membership/reference, not a new variant.
- **Home vs represented** — home universe distinguished from represented-in
  universes; represented anywhere unless anchored variant exists.
- Preserve existing IDs, artwork associations, outfits, deliberate
  variations through migration. Manual review queue for ambiguous matches
  (~37 ambiguous + unmatched from Dec 27 migration scope).

## Ensembles and institutions

- Orgs split: **Locations/Institutions** (setting, culture, rules,
  facilities, atmosphere, associated characters; Gallery Institution Art,
  Composer soundtrack source) and **Ensembles** (teams + relationships).
  Ensembles affiliate with institutions (X-Men → Xavier Institute).
- Ensemble: overall explanation, listed members, one-way relationship box
  member→every other member. Empty boxes acceptable; asymmetry valuable.
- Relationship **existence** separate from **activation** per ensemble/
  build: always (Batfamily), present/contextual, keyword, archive.
  Dick→Damian maintained once, activated where relevant.
- Relationships extractable from current character `#relationships`.
- Ensemble tag when custom costume exists in Gallery; Gallery manages
  wardrobe, Forge decides use on build. Collective visual identity vs
  individual fit (Fantastic Four uniform).

## Registry at-a-glance

- Per identity: what exists in each tool (Forge personality, Gallery art/
  outfits, Writer prose, Composer songs), quick-nav to owning tool.
- Outfits: standard symbol vs custom symbol by name — wardrobe reflects
  personality. Profile pictures in Forge entries.
- Dashboard Metrics read registry: counts once, top groups by
  representation, drill-down links. Launchpad/Metrics top-layer + Forge
  surface, last manually saved change wins.

## Assembly consequences

- Bot assembly top-level (Dashboard Projects): references + choices +
  certification + receipts, never component bodies.
- Receipts: component revisions, reopen exact released build, rebuild
  latest certified, compare, preserve deliberate omissions.
- Templates → instances (Scenario/Opening/Bio/Ensemble/Wardrobe);
  template update never silently rewrites instances.
- Scenario/Initial Message/Bio bot-owned; reusable forms are templates.
- Gold Key certification per phase; readiness ≠ certification; Delphi
  flags are evidence, human decides.

## Migration order (proposed)

1. Identity records + representation/membership links in Forge (additive,
   duplicates untouched).
2. Match queue: exact/base-name auto-link, ambiguous manual (Peter Parker
   variants, Raven Darkholme, etc.), Gallery-only/Forge-only listed.
3. Gallery/Writer attach backwards to identity; cross-pollinator carries
   identity ID, not name matching.
4. Ensembles/institutions split; relationship extraction + activation.
5. Registry at-a-glance view; Dashboard Metrics switch to registry counts.
6. Duplicate retirement only after Bradley review per character —
   typed confirmation, backups first, nothing auto-deleted.

## Decisions (Bradley, 2026-12-29)

- **Forge owns the registry. Everyone else borrows it.**
- **Representation naming is open text** — not everyone is a comic book
  nerd; no fixed taxonomy imposed.
- **Profile picture = Gallery profile.** Doubles as at-a-glance signal:
  no picture means no Gallery profile yet. Blank profile image = the
  blank spiderweb Forge already uses on character cards with no cover —
  theme-consistent "no Gallery profile" marker.
- **Registry records carry explicit `type`** (character/scenario/bio/…):
  same name across types is normal (Scenario + Initial Message + Bio),
  never a duplicate. Learned Dec 29 from Iron Man: Howl at the Moon.
- **Identity ID = slug + UUID.** Slug for humans (readable in receipts/
  logs, assume people will use it), UUID for internal identity —
  renames/variants never break links. Exact-name duplicates share a slug
  until reviewed; UUIDs stay distinct, no auto-merge.
- **Relationship activation default = archive.** Great future feature;
  relationships exist, activation flips on deliberately.
- **No auto-merge ever.** Additive links first; duplicates stay until
  Bradley reviews each, typed confirmation. Almost all duplicates are
  literal duplicates; a **diff note** per duplicate pair (identical /
  differs in X) makes review trivial — Bradley knows which versions are
  unique.
