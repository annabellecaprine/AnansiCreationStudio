# Anansi migration scope — Forge slim vs Gallery rev2093

Bradley backups Dec 27, 2026. Read-only comparison.

## Headlines

- Forge slim 24 MB despite covers excluded (`includeCovers:false`, covers list empty, zero `data:image`): component_versions 13.9 MB (2,081 versions), components 5.0 MB, projects 2.5 MB, tracker 1.3 MB. Slim is version-history-heavy, not cover-heavy.
- Gallery catalogue 2.4 MB, rev2093, schemaVersion 1.
- Characters: Forge 388 character components (344 base names) vs Gallery 353 (313 base names). Base-name matched 311; Forge-only 33 base names; Gallery-only 2 (Trash, Jervis Tetch).
- Exact-name matching only 171 because Forge uses 'Name / Alias (Variant)' and Gallery mostly 'Name' — normalization rule required, then match rate is high.
- Ambiguous/variant candidates: 37 base names with multiples on either side. Mostly per-universe clones in Gallery (same character, 2-3 universes) mirrored by duplicate Forge components.
- Projects: Forge 93 (84 unique names, 9 duplicate-name pairs) vs Gallery 91 unique; exact matched 28, Forge-only 56 names, Gallery-only 63 — project identity is the messy layer (renames, test bots, art projects vs bot projects).
- Universes: Forge 32 vs Gallery 28, matched 26; Forge-only Original Character/Star Trek/Mystical Arts/Gargoyles/Star Wars/Stargate; Gallery-only Original Content (=Original Character rename) + Trash It.
- Covers: slim contains none. Gallery coverAssetId set on 17/353 characters, 9/91 projects, 0/6 ensembles — cover linking is sparse; covers bridge must extract from full Forge backup/IndexedDB, count unknown from slim.

## Forge structure

- Components 667: character 388, scenario 92, initial_message 87, bio 51, organization 43, companion 6; templates 400; lorebookKeys nonempty 377
- Projects 93, 60 with compiledCard; personas 7; trackerRecords 178 (release 88, story 72, concept_stub 18); bioBuilderRecords 18; universes 32 (scenario rules in content)
- component_versions 2,081 across 671 componentIds, cap 10 each — 58% of slim file size. Version history policy is a migration decision.

## Gallery structure

- Characters 353, assets 713, placements 780, projects 91, ensembles 6, universes 28, wardrobe 5 universals, promptMigration reviewed 287
- Duplicate names inside Gallery: 28 names, 31 extra entries (per-universe clones). Inside Forge characters: 23 names, 26 extra.

## Forge-only characters (base name, 33)

- Generic Ensemble Personality Template
- Maggie Harper
- Elias Blackthorn
- Duncan “Pickaxe” McGraw
- Silas Thorne
- Eveline “Vee” Durant
- Delilah Belle Fontaine
- Katherine “Kit” McGraw
- Rosemary Cassidy
- Tamiya
- Kaia
- Ryn
- Nessa
- Elira
- Morgan Hale
- Rebecca Mercer
- Tabitha Reyes
- Claire Whitmore
- Cassavexarion the Unbound
- Victoria “Vex” Moreau
- Rika the Raccoon - Personality
- Baron Karl Mordo / Baron Mordo
- Brad
- Alicia Cromwell
- Vanessa Cromwell
- Hudson Cromwell
- King Aldric
- Samuel Edward Winchester
- Kelly Renee Martin
- Sally Cordelia Brown
- Khaji-Da / Blue Beetle Scarab
- Khaji-Var - {{User}}
- Khaji-Var

## Ambiguous / variant candidates (37)

- **Barbara Gordon** — Forge ×2: Barbara Gordon / Oracle; Barbara Gordon / Oracle | Gallery ×2: Barbara Gordon [Batman]; Barbara Gordon [Titans / Young Justice]
- **Billy Batson** — Forge ×2: Billy Batson / Captain Marvel / SHAZAM; Billy Batson / Captain Marvel / SHAZAM | Gallery ×2: Billy Batson / Captain Marvel / SHAZAM [JLA]; Billy Batson / Captain Marvel / SHAZAM [Titans / Young Justice]
- **Bruce Wayne** — Forge ×2: Bruce Wayne / Batman; Bruce Wayne / Batman | Gallery ×2: Bruce Wayne [JLA]; Bruce Wayne [Batman]
- **Callira** — Forge ×2: Callira; Callira (Ensemble Variant) | Gallery ×2: Callira [Hell of a Neighborhood]; Callira (Ensemble Variant) [Hell of a Neighborhood]
- **Clark Kent** — Forge ×3: Clark Kent / Superman; Clark Kent / Superman; Clark Kent / Superman | Gallery ×3: Clark Kent [Team Supergirl]; Clark Kent [JLA]; Clark Kent [Superfamily]
- **Conner Kent** — Forge ×2: Conner Kent / Superboy / Kon-El; Conner Kent / Superboy / Kon-El | Gallery ×2: Conner Kent / Superboy / Kon-El [Superfamily]; Conner Kent / Superboy / Kon-El [Titans / Young Justice]
- **Cori Meadows - Legacy** — Forge ×2: Cori Meadows - Legacy; Cori Meadows - Legacy | Gallery ×1: Cori Meadows [Original Content]
- **Damian Wayne** — Forge ×2: Damian Wayne / Robin; Damian Wayne / Robin | Gallery ×2: Damian Wayne [Batman]; Damian Wayne [Titans / Young Justice]
- **Dick Grayson** — Forge ×2: Dick Grayson / Nightwing; Dick Grayson | Gallery ×2: Dick Grayson [Titans / Young Justice]; Dick Grayson [Batman]
- **Gwen Stacy** — Forge ×2: Gwen Stacy / Spider-woman / Ghost Spider / Spider-Gwen; Gwen Stacy (Amazing) | Gallery ×2: Gwen Stacy / Spider-woman / Ghost Spider / Spider-Gwen [Spider-Verse]; Gwen Stacy (Amazing) [Spider-Verse]
- **Hal Jordan** — Forge ×2: Hal Jordan; Hal Jordan | Gallery ×2: Hal Jordan [Lantern Corp]; Hal Jordan [JLA]
- **Jason Todd** — Forge ×2: Jason Todd / Red Hood; Jason Todd | Gallery ×2: Jason Todd [Batman]; Jason Todd [Titans / Young Justice]
- **John Constantine** — Forge ×2: John Constantine; John Constantine | Gallery ×2: John Constantine [JLA]; John Constantine [Legends of Tomorrow]
- **John Stewart** — Forge ×2: John Stewart / Green Lantern; John Stewart / Green Lantern | Gallery ×2: John Stewart [Lantern Corp]; John Stewart [JLA]
- **Jonathan Samuel Kent** — Forge ×2: Jonathan Samuel Kent / Superboy; Jonathan Samuel Kent / Superboy | Gallery ×2: Jonathan Samuel Kent [Superfamily]; Jonathan Samuel Kent [Titans / Young Justice]
- **J'onn J'onzz** — Forge ×3: J'onn J'onzz / Martian Manhunter; J'onn J'onzz / Martian Manhunter; J'onn J'onzz / Martian Manhunter | Gallery ×3: J'onn J'onzz [Team Supergirl]; J'onn J'onzz [JLA]; J'onn J'onzz [Titans / Young Justice]
- **Kaelra** — Forge ×2: Kaelra; Kaelra (Ensemble Variant) | Gallery ×2: Kaelra [Hell of a Neighborhood]; Kaelra (Ensemble Variant) [Hell of a Neighborhood]
- **Kara Danvers** — Forge ×3: Kara Danvers / Supergirl; Kara Danvers / Supergirl; Kara Danvers / Supergirl | Gallery ×3: Kara Danvers [Team Supergirl]; Kara Danvers [Superfamily]; Kara Danvers [Titans / Young Justice]
- **Karen Starr** — Forge ×2: Karen Starr / Power Girl; Karen Starr / Power Girl | Gallery ×2: Karen Starr [Superfamily]; Karen Starr [JLA]
- **Kyle Rayner** — Forge ×2: Kyle Rayner / Green Lantern; Kyle Rayner / Green Lantern | Gallery ×2: Kyle Rayner [Lantern Corp]; Kyle Rayner [Titans / Young Justice]
- **Liora** — Forge ×2: Liora; Liora (Ensemble Variant) | Gallery ×2: Liora [Hell of a Neighborhood]; Liora (Ensemble Variant) [Hell of a Neighborhood]
- **Lysara** — Forge ×2: Lysara; Lysara (Ensemble Variant) | Gallery ×2: Lysara [Hell of a Neighborhood]; Lysara (Ensemble Variant) [Hell of a Neighborhood]
- **May Parker (MCU)** — Forge ×2: May Parker (MCU); May Parker / Aunt May | Gallery ×2: May Parker (MCU) [Avengers]; May Parker [Spider-Verse]
- **Michelle Jones-Watson** — Forge ×2: Michelle Jones-Watson; Michelle Jones-Watson | Gallery ×2: Michelle Jones-Watson [Spider-Verse]; Michelle Jones-Watson [Avengers]
- **Oliver Queen** — Forge ×2: Oliver Queen / Green Arrow (CW); Oliver Queen / Green Arrow | Gallery ×2: Oliver Queen [Team Arrow]; Oliver Queen [JLA]
- **Peter Parker** — Forge ×5: Peter Parker / Spider-Man (MCU); Peter Parker / Spider-Man (Amazing); Peter Parker / Spider-Man (MCU); Peter Parker / Spider-Man (Raimi); Peter Parker / Spider-Man  (Comics) | Gallery ×2: Peter Parker [Avengers]; Peter Parker [Spider-Verse]
- **Raven Darkholme** — Forge ×2: Raven Darkholme; Raven Darkholme / Mystique | Gallery ×2: Raven Darkholme [Golden Era]; Raven Darkholme [X-Men]
- **Ray Palmer** — Forge ×2: Ray Palmer / The ATOM; Ray Palmer / The ATOM | Gallery ×2: Ray Palmer [Legends of Tomorrow]; Ray Palmer [JLA]
- **Stephanie Brown** — Forge ×2: Stephanie Brown / Spoiler; Stephanie Brown / Spoiler | Gallery ×2: Stephanie Brown [Batman]; Stephanie Brown [Titans / Young Justice]
- **Tim Drake** — Forge ×2: Tim Drake / Red Robin; Tim Drake | Gallery ×2: Tim Drake [Batman]; Tim Drake [Titans / Young Justice]
- **Va’lyra** — Forge ×3: Va’lyra / Sunbeam; Valyra; Valyra (Ensemble Variant) | Gallery ×3: Va’lyra [DC Generic]; Valyra [Hell of a Neighborhood]; Valyra (Ensemble Variant) [Hell of a Neighborhood]
- **Vexara** — Forge ×2: Vexara; Vexara (Ensemble Variant) | Gallery ×2: Vexara [Hell of a Neighborhood]; Vexara (Ensemble Variant) [Hell of a Neighborhood]
- **Victor Stone** — Forge ×2: Victor Stone / Cyborg; Victor Stone / Cyborg | Gallery ×2: Victor Stone [JLA]; Victor Stone [Titans / Young Justice]
- **Wally West** — Forge ×2: Wally West / Kid Flash; Wally West / Kid Flash | Gallery ×2: Wally West [Team Flash]; Wally West [Titans / Young Justice]
- **Wilson Fisk** — Forge ×2: Wilson Fisk / Kingpin; Wilson Fisk / Kingpin | Gallery ×2: Wilson Fisk [Avengers]; Wilson Fisk [Defenders]
- **Zatanna Zatara** — Forge ×2: Zatanna Zatara; Zatanna Zatara | Gallery ×2: Zatanna Zatara [JLA]; Zatanna Zatara [Titans / Young Justice]
- **Zyphra** — Forge ×2: Zyphra; Zyphra (Ensemble Variant) | Gallery ×2: Zyphra [Hell of a Neighborhood]; Zyphra (Ensemble Variant) [Hell of a Neighborhood]

## Migration scope read

- Character identity: bounded. 311 base matches, 33 Forge-only (mostly OCs/story characters without art yet + template), 2 Gallery-only. Manual review queue ~37 ambiguous + 35 unmatched.
- Variant declaration: Peter Parker ×5 Forge (MCU×2/Amazing/Raimi/Comics) vs ×2 Gallery is worst case; Clark/Kara/J'onn ×3 each; Wally ×2 both sides (Team Flash + Titans/YJ) — fewer than feared, audit worked.
- Projects: largest manual surface — 28 exact matches of ~90 each side; renames and art-vs-bot project distinction need Bradley judgment.
- Covers: unmeasurable from slim; need full backup or IndexedDB export to count/size. Gallery cover links sparse (17 chars/9 projects).
- Version history: 13.9 MB decision — migrate, archive separately, or cap.
