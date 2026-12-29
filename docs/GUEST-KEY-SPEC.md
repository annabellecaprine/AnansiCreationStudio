# Guest Keys — Credential Lifecycle Spec

Status: architectural requirement, established 2026-12-29. Feature-complete
fold-in: implement when Transport lands, design against this now.
Owner: Bradley.

## Principle

**Trust the creator's intentions. Never assume their technical expertise.**

Everyone manages their own installation. Assume operator error is inevitable
and make the safest behavior the easiest behavior. Protections must not
depend on someone reading documentation. An experienced operator can expand
access deliberately; a new operator following the obvious workflow must not
accidentally expose their machine, library, or GPU.

You own the studio. You issue the keys. Even the studio doesn't keep a
readable copy.

## Guest record vs key secret

| Guest record (owner-visible) | Key secret (never recoverable) |
|---|---|
| Username and label | Cryptographically random |
| Permissions and scopes | Displayed once at creation |
| Expiration date | Copyable during creation only |
| Usage history | Stored server-side as a secure hash |
| Remaining allowances | Never recoverable through the UI |
| Revoke / Regenerate controls | Previous secret invalidated on regeneration |

Regenerating a key rotates the credential, not the identity: permissions,
allowances, and activity history survive regeneration.

Lifecycle: **Create → Copy once → Active → Expired / Revoked → Regenerate**

## Hard requirements

- Owner cannot retrieve the secret after leaving the creation page.
  Lost key = regenerate, never "show key".
- Keys never appear in library backups or scoped exports.
- Status logs identify guests by username + key fingerprint, never secret.
- Expiration and revocation enforced by Courier, not the guest's client.
- Regeneration immediately invalidates the previous credential.
- Keys transmitted exclusively over encrypted connections.
- Authentication required regardless of network configuration; Courier is
  the only exposed surface, engines (ComfyUI/ACE) stay localhost.
- Imported content cannot grant permissions or execute code.
- Reissue/renew and revoke follow the suite typed-confirmation style
  (DELETE / PURGE / IMPORT): type `REGENERATE` to rotate a key (old secret
  dies immediately), type `REVOKE` to kill access. No one-click credential
  destruction.

## Safe defaults (operator-error table)

| Potential mistake | Built-in protection |
|---|---|
| Screenshot of settings | Existing secrets cannot be displayed |
| Shares a complete backup | Credentials excluded from exports |
| Gives guest too much access | Minimum permissions default, explicit scope expansion |
| Forgets an old guest | Default key expiration |
| Guest overwhelms GPU | Enforced job quotas + concurrency limits |
| Exposes Courier publicly | Auth required regardless of network config |
| Loses track of shared credential | Immediate revocation + regeneration |
| Imports somebody else's library | Imports cannot grant permissions or execute code |

## Scopes (initial set)

Engine/job type (image.generate, song.generate), queue + duration limits,
view / propose / generate / edit-draft, scoped library copy (entire library,
one ensemble, art only, songs only — filtered at export, never client-trusted),
bulk transfer/migration window codes. Same protocol serves guest generation,
collaboration proposals (owner inbox accept), and host migration.

Prefer Tailscale / Cloudflare Access over raw public port-forward; the key
system must still be safe if the operator port-forwards anyway.
