# Alignment Audit — 2026-12-29

Pause-and-check: does everything line up after Dec 25–29 build marathon?
Verdict: **architecture lines up; documents lag implementation in known
places; no contradictions that block.** Holes below are named, not hidden.

## What lines up (verified against repos, Dec 29)

| Area | State |
|---|---|
| Federation, not merger | Forge/Gallery/Composer/Writer/Workbench independent, Dashboard standup |
| Domain | anansicreationstudio.com live, paths one origin, no subdomains |
| Brand | Contract v1 pushed; Gallery topbar, Composer tabs, Writer tokens conforming |
| Gallery→Krea | Verified desktop→Titan LAN, batch, review lightbox, Wakanda complete |
| Composer→ACE | Verified Titan Booth end-to-end, download successful, mock:false |
| Sleep-wake gate | Bradley confirmed Dec 29: Titan asleep, job lands, fan spins up |
| Transport | Front door :8767 image/song routing + guest-key auth core pushed |
| Guest keys | Spec + lifecycle + typed REGENERATE/REVOKE; implementation core tested |
| Profiles | v8 done; OC polish parked least-priority (Bradley Dec 29) |
| Covers/slim | Steal/references/purge built; Forge+Gallery slim pushed |
| Cross-pollinator | Direct inbox built; fixes pushed, browser verification pending |
| Jukebox | Composer Vault equivalent, Songbook column (not top tab) |
| Funding | Ko-Fi only; web free; Tauri donation nudge possible |

Repo mains at audit: CreationStudio 0fdd60d, Forge def9af2, Gallery 31ed8bf,
Composer e433ecc, Writer 0191f97 (+gh-pages dist), Workbench c0a72a8.

## Document lag (known, fix in batch)

1. `docs/SPEC.md` (Dec 27) predates: bridge verification, profile v8,
   covers/slim, Dashboard frame, cross-pollinator, guest keys, domain/paths,
   Booth verification, Jukebox, Brand Contract, Transport courier.
2. Gallery V1.1/V1.2 specs predate Prompt Builder 4–6, trait fields,
   generation bridge, batch review, Face Lift shell.
3. Composer SPEC predates ACE tool selection, Booth, Mission Control, Jukebox.
4. Writer product spec predates theme unification + Pages dist deploy.
5. Ensemble/identity/Dashboard brainstorm + guest-keys brainstorm live in
   workspace notes, not yet folded into SPEC.md.

## Holes (real gaps, ranked)

1. **Dashboard real data** — frame + simulated standup only; guest-key
   manager panel not built; assembly references/receipts not built.
2. **Transport completion** — front door exists; Dashboard issuance UI,
   Gallery/Composer presenting guest keys, encrypted-connection story
   (Tailscale/Cloudflare Access), quotas/concurrency enforcement pending.
3. **Identity/representation/membership** — brainstormed, cross-pollinator
   is first bridge; registry conformance not built.
4. **Verification queue** — cross-pollinator fixes, Gallery thumbnails/
   orphan pending, pose Clear/polling resume, Composer Jukebox, Forge
   DB v16/PURGE TRASH, slim restores: pushed, Bradley browser check pending.
5. **Writer in bundle** — built dist exists; domain bundle refresh batched,
   daily reminder set. Pages iteration is the working surface meanwhile.
6. **Face Lift depth** — Gallery shell only; Characters coverage table,
   configurable categories, priority-field decision pending. Workbench
   conformity untouched.
7. **Composer depth** — library export, deterministic audit, LLM assist,
   inference audit/recipes pending (spec slices 2/3/5/6).
8. **Slim remainder** — Composer export, Writer snapshot classes,
   Workbench separate export, suite package v1.
9. **Translator** — IcehellionX/JessicaAI JSON map awaited from him.
10. **Tauri** — endgame wrapper, after Face Lift + testing per roadmap.

## Roadmap position (Bradley Dec 29 order)

1. Remaining Gallery slices — mostly done; OC polish parked by choice.
2. Composer development — ACE/Booth/Jukebox done; depth slices remain.
3. Transport for Composer/testing — front door + guest auth done; UI pending.
4. Dashboard — frame done; real data + key manager next.
5. Cross-federation Transport — not started beyond front door.
6. Face Lift — shell/token slices done across Gallery/Composer/Writer.
7. Testing — verification queue above.
8. Tauri — not started.

## Working agreements confirmed

- Facelift/conformity iterates on GitHub Pages tabs; domain bundle batched.
- Brainstorm ≠ ruling unless Bradley says lock/decided/ruling.
- Test-first artifacts; Bradley browser test is UI verification.
- Trust creator intentions, never assume technical expertise (security).
- OC overhaul least priority; whenever-work.
