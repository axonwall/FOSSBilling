# Findings: Bug-hunt Tier 2 fix batch (25 Mediums)

- Base: `ca1b238` (feat/nextjs-phase5-r1, K1 fix, pushed 2026-11-11).
- Branch: `fix/bughunt-tier2`. Head: the close-out commit (the parity46
  gate path fix + this findings doc), on top of `9b58a09` (merge W1
  money). (The head SHA is intentionally not printed here — amending
  this doc would change it.)
- Scope (Josh's tap, 2026-11-12): all 25 remaining CONFIRMED Mediums from the
  2026-11-04 hunt, exactly. Lows and suspects are OUT, except Low C-F3, which
  the item-driven `runBatchActivatePaid` rewrite necessarily carries (§1.7).
- Direction: "another fix batch before opening the PR" (2026-11-12). Push,
  PR-open, and merge remain separate explicit taps.

## §1 Per-item table

| Item | Fix (file) | Probe evidence |
|---|---|---|
| A-F5 refund note lines use `-Math.abs(price)` | `invoice.ts`: refund amounts and credit-note lines now NEGATE the price (`-item.price`) instead of abs-negating, so a −1 discount line contributes +1; credit-note lines copy the original line's `task` (was hardcoded `"void"`) | W1 s09 fresh re-run: invoice + invoice_item AGREE (baseline note −11 vs PHP −9). The s09 money flag is driven only by pre-existing setup-step divergences (A-S1 promo-commit suspect, `unpaid_invoice_id` clearing, lifecycle emails, invoice_event shape gap) — see §2.1 |
| A-F8 note series hardcoded CN-/DN- | `invoice.ts`: series from `invoice_cn_series` / `invoice_dn_series` config, `"CN-"` / `"DN-"` fallback | W1 s18/s19: env 0, money False, only the invoice_event shape gap; series now `CR-00003` / `DB-00002` matching PHP |
| A-F14 order cancel side effects | `order.ts`: new shared `cancelOrderFull` (service cancel FIRST — a throw aborts before any state change; then subs, status/reason/canceled_at + expires_at/suspended_at null, cancel_at_period_end meta delete, promo/stock release, status row). Admin order cancel + `runBatchCancelSuspended` route through it | W1 `out-a14/comparison.json`: 0 real observation diffs, money False; cancel state, reason, expiry/suspended null, promo release + `promo.used` decrement, stock release, meta delete, subscription cancel, status note, failed_setup guard leg all agree |
| C-F1 `batch_activate_paid` re-activates failed items | `invoice.ts`: `runBatchActivatePaid` rewritten item-driven; failed items excluded, `executePaidItem` re-reads status under claim, failures via `recordPaidItemFailure` (attempts+1, `failed` at ≥3 = PHP MAX_TASK_ATTEMPTS) | W1 cf1: env 0, money False, zero DB diffs |
| C-F2 `batch_activate_paid` skips NULL `unpaid_invoice_id` | Same rewrite: item-driven selection of non-executed/non-failed items of paid invoices with `(paid_at IS NULL OR paid_at <= cutoff)` ORDER BY item id | W1 cf2: env 0, money False; order → active, item → executed with no link; client_order, client_order_status, invoice_item, service_custom all agree in fixed, all differed in baseline. The PHP-only activation email row is the KNOWN lifecycle-emails gap, not a C-F2 divergence |
| C-F7 cron expired-unpaid void/delete must release reserved promos | `invoice.ts`: new shared `cancelInvoiceShared` (void + promo release + stock release + transaction detach + journal "canceled" event + cancel email only when `invoice_send_cancel_email === "1"`); admin invoice cancel and cron `removeExpiredUnpaidInvoices` void path use it; draft-delete path releases promo/stock FIRST with reason `"invoice_deleted"` | W1 `out-c7/comparison.json`: 0 real observation diffs, money False; void leg, draft-delete leg, admin-cancel leg all release promo + stock exactly |
| C-F8a `batch_cancel_suspended` must attempt service cancel | `order.ts`: `cancelOrderFull` calls `callServiceCancel` first; service-less orders throw and stay `suspended` per PHP | W1 `out-c8-nosvc/comparison.json` (0 observation diffs, 0 db diffs, money False, PROVEN) + `out-c8-svc/comparison.json` (0 real observation diffs, money False); service-less stays `suspended`, with-service cancels with promo release |
| B-M1 seam runs CSRF before identity | `seam-call.ts` / guards: identity 201 first; PHP throws 201 for an unlogged role before CSRF | W2 probe: cases agree (see §2.2) |
| B-M2 cross-login drops the other identity | Session bag keeps both identities across cross-login | W2 probe: identity preserved (see §2.2) |
| B-M3 no Origin/Sec-Fetch-Site check | `seam-call.ts` + coordinator plumbing: Origin/Sec-Fetch-Site into the seam context; mismatched guest login/cart → 403 "Invalid request origin" | W2 probe-w2.py P4/P4b re-run on the pristine batch build: evil Origin + cross-site 403 on login and cart, controls succeed, envelopes match PHP |
| B-M4 `passphrase()` env-only | Config.php `info.salt` fallback, like `ratelimit.ts` | W2 probe: cases agree (see §2.2) |
| C-F5 finalization gate must 503 EVERY non-allowed admin call while pending | `guards.ts`: `enforceDispatcherGates` 503s non-allowed admin calls (allowlist from PHP `UpdateFinalization.php`: `system_update_finalization_status`, `system_finalize_update`, `system_complete_update_finalization`, `profile_logout`), after identity 201s, before activation 715, admin-only; allowed calls skip the 725 module-access check | W3 probe on disposable stacks: pending admin/cron/info, admin/cron/run, admin/invoice/batch_generate, admin/system/get_params all 503 identically on both stacks; allowed profile/logout succeeds and destroys the session on both; client/guest/unauthenticated unaffected; gate re-opens on complete state |
| D-1 GeoIP drops PS/AQ/GS | `geoip.ts`: PS/AQ/GS returned with empty currency lists, like PHP | W4 probe: byte-equal incl. a U+202F normalization catch (see §2.4) |
| D-2 template_send `"0"` routing | `has()` vs PHP `empty()` routing fixed | W4 probe: byte-equal |
| D-3 twig `daysleft` ceil vs trunc | Trunc, matching PHP | W4 probe: byte-equal |
| D-4 strict twig renderer rejects guarded echoes | Guarded echoes accepted | W4 probe: byte-equal |
| D-5 twig `is defined` always false | Implemented | W4 probe: byte-equal |
| D-6 twig `\|period_title` unimplemented | Implemented | W4 probe: byte-equal |
| D-7 twig `\|format_datetime` unimplemented | Implemented | W4 probe: byte-equal |
| E-3 php-serialize parser slices by code units | Parser slices by bytes (PHP lengths are bytes) | W5 probe: 25/25 incl. emoji/CJK round-trips |
| E-4 finalize ignores string `db.port` | String port honored | W5: proof is refusal at the right port — no PG server in sandbox (see §4) |
| E-5 stale complete-for-older-version finalization state must not silently succeed | Stale state refused | W5 probe + installer-test 119/0/2 SKIP |
| E-6 finalize fabricates schema on typo'd sqlite path + reports success | DB-exists guard (CLI only) | W5: guard is existence + non-empty in the CLI only (see §4) |
| E-7 finalization lock staleness | Killed process no longer leaves the lock forever (PHP flock is OS-released) | W5 probe + installer-test 119/0/2 SKIP |
| F2 guest purchase flow (FEATURE BUILD) | Minimal complete guest purchase: product list/detail → cart → checkout → pay, via existing guest APIs (`guest/product/get_list`, `guest/cart/*`, `guest/invoice/payment`, `guest/invoice/gateways`), reusing `fbPost`/`ensureCsrf`; no admin CRUD | W6 flow probe: 57/57. Honest gaps: browser-render open, PHP IPN not compared, gateway list order differs [1,2,3] vs [3,2,1] (see §4) |

### §1.7 C-F3 fold-in (Low, carried by the C-F1/C-F2 rewrite)

The item-driven `runBatchActivatePaid` rewrite also applies the 10-minute cutoff
to custom/deposit items, folding in Low C-F3's blanket-update gap — same
mechanism, same query (PHP's `getAllNotExecutePaidItems` applies the cutoff to
all types). Disclosed by the W1 worker, verified by the parent from the diff.
Recorded here, not as a scope expansion: no other Low was touched.

### §1.8 Batch addition: finalization state path (post-chain fix)

The Tier 2 chain (2026-11-12) came back with parity46 at 16 passed / 5 failed
(B1–B4 + C5) and parity39 timing out. The parity46 failures were all the C-F5
gate: `finalizationStatePath()` in `modules/cron.ts` derived the state file
from `FB_DATABASE_PATH`, assuming the DB always lives under a `data/` directory.
A fresh install keeps its DB at `<installRoot>/fresh.sqlite`, so the server
looked in the install root's PARENT and never saw the complete state file the
installer had written — every admin call 503'd. Proven against the PHP oracle
first: a real copy of the runtime with the state file removed creates a
pending→finalized state and puts the whole app into maintenance on first
request, so the gate closing on a missing file matches PHP; only the path was
wrong. (Two probe traps on the way: a symlink farm silently served the
reference tree because PHP resolves `__DIR__` through symlinks, and a bare
`src/` copy broke composer's `$baseDir.'/src/library/...'` classmap — the
decisive probe used a real copy of the whole runtime tree.)

Fix (`apps/nextjs/src/server/modules/cron.ts`, uncommitted, part of this batch):
`finalizationStatePath()` now reads the state file from the config's
`path_data`, exactly like PHP (`PATH_DATA = Config::getProperty('path_data')`),
falling back to the DB-path derivation when the config has no `path_data`.
The missing-file policy is unchanged (gate closed — PHP's ensure creates
pending and closes the gate). Verification: parity46 re-run 21 passed / 0
failed / 2 skipped; gate negative control 4/4 (pending state 503s
`ip_lookup`, `cron/run`, `batch_generate`; the allowed system call passes
through to the removed-endpoint hoist as 9999; `profile/logout` succeeds;
flipping the file to complete reopens the gate with no restart).

## §2 Probe evidence per workstream

### §2.1 W1 money/cron (`fix/tier2-w1` @ `38de24f`, merged as `9b58a09`)

- Commit: 2 files, +329/−119, authored Josh Cox with `-s`. Parent read the full
  diff `ca1b238..38de24f` and confirmed each hunk against the cited PHP
  semantics (invoice.ts in two chunks, order.ts first 230 lines + structure).
- s09 (A-F5) fresh re-run (`tier2/w1-probes/out-fixed3/report.json`): env 0;
  invoice + invoice_item AGREE (baseline had note −11 vs PHP −9). The s09
  money_diff flag is driven ONLY by pre-existing divergences in the
  checkout/pay SETUP steps, byte-identical in substance between baseline and
  fixed runs: `promo_redemption` PHP `committed`+`committed_at` vs TS
  `reserved`/null = SUSPECT A-S1 (out of scope); `client_order.unpaid_invoice_id`
  PHP null vs TS 489 (PHP clears the link on payment; not a hunt finding);
  `email_queue` PHP-only "[Company Name] New Order Placed" row = KNOWN
  lifecycle-emails gap (the 3 shared bodies identical modulo invoice hash);
  `invoice_event` = known triaged shape gap. No scope expansion into A-S1 or
  the email gap.
- A-F8 (s18/s19): env 0, money False, only the invoice_event shape gap.
- A-F14 (`out-a14/comparison.json`), C-F7 (`out-c7/comparison.json`),
  C-F8a (`out-c8-nosvc/comparison.json`, `out-c8-svc/comparison.json`),
  C-F1 (w1-cf1), C-F2 (w1-cf2): all PROVEN, observation_real_diffs 0,
  money False. Logs: `my-tier2-w1-harness.log`, `my-tier2-w1-probes.log`,
  `my-tier2-w1-compare.log`; comparison driver
  `tier2/w1-probes/my-compare-w1.py`.
- W1 residuals (all pre-existing KNOWN gaps, evidence in the comparison
  files): a14 `client_order_status` — TS writes one extra "Order Created" row
  at create (known extra-row gap; cancel sequence then aligns exactly modulo
  the id shift); a14/c8-svc PHP-only order Activated/Canceled emails
  (lifecycle gap); c7 `email_queue` 463–467 — PHP leaves `sending`/tries 0, TS
  marks `failed`/tries 1 (known cron send-status transport diff; no SMTP in
  disposable env; `email.ts` untouched); c7 `invoice_event` 897/898 — same
  canceled events both sides, only `admin_id` (php 1 vs ts null) + snapshot
  richness (shape gap); c7 `setting` 73 `last_cron_exec` wall-clock only +
  `public` NULL vs 0 pre-existing writer typing nuance; a14/c8-svc observation
  diffs wall-clock only; c7/c8-nosvc zero observation diffs.
- W1 renew-task PINNED GAP (reconfirmed): PHP renews in `batch_activate_paid`,
  TS leaves the item untouched rather than marking executed for work it did
  not do; documented in code + the W1 commit message.

### §2.2 W2 seam/auth (B-M1..B-M4, merged `9678588` + coordinator `47d4cdf`)

- B-M3 probe-w2.py P4/P4b re-run by the coordinator on the pristine batch
  build: TS 403 "Invalid request origin" for evil Origin + cross-site on login
  and cart, controls succeed, envelopes match PHP.
- Flags for §4: `pending_messages` key not preserved across cross-login — out
  of scope, identity preserved; B-M3 removed-endpoint/ordering nuances per the
  W2 report.

### §2.3 W3 finalization gate (C-F5 ONLY, merged `f81534c`)

- Probed on disposable stacks: pending admin/cron/info, admin/cron/run,
  admin/invoice/batch_generate, admin/system/get_params all 503 identically on
  both stacks; allowed profile/logout succeeds and destroys the session on
  both; client/guest/unauthenticated calls unaffected; gate re-opens on
  complete state.
- Flags for §4: 3 allowed system calls are R1-removed in TS → 9999 vs PHP
  success while pending; removed endpoints bypass the new gate because
  seam-call hoists isRemoved first; 725-bypass not live-probed for restricted
  staff; gate sits after post-auth limiter vs PHP's 503-before.

### §2.4 W4 twig/GeoIP (D-1..D-7, merged `2d1f491`)

- All probed byte-equal, incl. a U+202F normalization catch found and fixed
  in-probe.
- Flag for §4: `format_datetime` TZ follows server local TZ, same as
  `format_date`.

### §2.5 W5 installer/finalize (E-3..E-7, merged `826f3e5`)

- E-3 probe 25/25 incl. emoji/CJK round-trips; installer-test 119/0/2 SKIP.
- Notes for §4: E-4 proof is refusal at the right port — no PG server in
  sandbox; E-6 guard is existence + non-empty in the CLI only.

### §2.6 W6 guest purchase flow (F2, merged `2a0d254` + `4e3557e`)

- Flow probe 57/57.
- Honest gaps for §4: browser-render open, PHP IPN not compared, gateway list
  order differs [1,2,3] vs [3,2,1].

### §2.7 Parent re-verification of the gate fix (2026-11-20)

- Fresh `npm run build` exit 0 on `fix/bughunt-tier2`; both reference servers
  restarted + 200/200; invariants clean before the re-runs (invoice 323,
  invoice_event 776, email_queue 67, setting 38, extension_meta 3, client 3,
  cart 283, config hash `6e3c529673c1d089`).
- parity46 full-output re-run (`my-parity46-tier2-fixed.log`): 21 passed,
  0 failed, 2 skipped.
- Gate negative control (`my-gate-negctl.py`): PASS 4/4 — pending state 503s
  `admin/security/ip_lookup`, `admin/cron/run`, `admin/invoice/batch_generate`
  with the dispatcher message; `admin/system/update_finalization_status`
  passes through to the removed-endpoint hoist (9999, the known R1-removed
  divergence); `admin/profile/logout` succeeds; flipping the state file to
  complete reopens the gate with no restart.
- PHP-oracle probes for the missing-file question
  (`my-php-missing-state-probe.py`, real whole-runtime copy on :8109):
  missing state file → PHP creates pending→finalized state (source
  `missing-finalization-state`) and puts the app into maintenance on first
  request — the TS gate closing on a missing file matches PHP's observable
  outcome; only the derivation was wrong.

## §3 Verification chain

Chain script `my-tier2-chain.sh` (copy of the Tier 1 chain script, parity48-B
log repointed to `my-parity48-tier2-B.log`), log `my-tier2-chain.log`,
run 2026-11-12 on the merged batch branch (pre-gate-fix tree).

- parity47 86/0; parity46 **16 passed, 5 failed, 2 skipped** (B1–B4 + C5 —
  the gate-derivation bug, fixed in §1.8; parent re-run 21/0/2);
  parity45 171/0; parity44 77/77; parity43 16/0; parity42 73/73;
  parity41 130/130; parity40 120/120; parity39 **TimeoutError — see below**;
  parity37 restored, config hash OK, invariants OK, :3001 prime 200;
  parity36 51 checks / 0 failures; parity35 211 checks / 0 failures (the
  date-windowed 211 — correct); parity34 164/0; parity33 77/0; parity32 65/0;
  parity31 63/0; parity30 179/0; parity29 62/0; parity28 128/0; parity27 27/0;
  parity26 62/0; parity25 ALL GREEN (the `admin/support/canned_delete`
  php=403 ts=200 line is the known pre-existing divergence, not a failure);
  installer-test 119 PASS / 0 FAIL / 2 SKIP; parity38 86 checks / 0 failures
  (oracle 200, config hash PASS); parity21 203 cases, 194 match, 9 diff —
  exactly the known 9; fixtures 13/13 BOTH stacks, 0 failures; accounting
  548+31+0, still proxied 0; parity48 second run 19/19 MATCH, 201/0, SCOPE
  lines present. Sequences advanced (email_queue 558, client 695, invoice 488,
  cart 346); counts invariant (invoice 323, email_queue 67, cart 283); config
  hash unchanged.
- parity39: the chain run ended in `TimeoutError: timed out` (the chain log
  holds only the tail, so the failing section is not visible there). The
  close-out ran it standalone twice; see §3.1.

## §3.1 parity39 close-out

Two standalone runs, both unbuffered with full output to disk.

**Run 1 — drifted baseline (`my-parity39-tier2c.log`, finished 2026-11-20
14:09 UTC): 212 checks, 182 PASS, 30 FAIL, zero PHP-vs-TS divergences.**
Every failure is reference-DB drift from two earlier runs that died
mid-section without running `restore()` (see §3.3), never a stack
disagreement — each comparative failure is mirrored identically on both
stacks. Breakdown: §0 (4) + §13 (6) absolute baseline counts; §1 (8) +
§2 (1) + §11 (4) heal/sendmail/queue expectations calibrated to the clean
baseline; §5 (2) fresh-invoice id landing in the orphaned-events range;
§8 (4) pre-existing client_balance rows + pay_with_credits consuming the
scenario balance on a drift invoice first. §3, §4, §6, §7, §9, §10, §12
fully PASS — §12 (expired-unpaid removal, 10 checks) green even on the
drifted DB. §2's C-F5 gate checks all PASS on both stacks (the only §2
fail is the finalize heal count). The run's `finally: restore()` left the
DB at its starting snapshot.

**Run 2 — repaired baseline (`my-parity39-tier2-final.log`, started
2026-11-21 15:54 UTC): §0–§10, 189 checks, 189 PASS, 0 FAIL — then the
run was killed by a VM replacement after §10, before §11–§13.** The log
ends at the last §10 check with no summary line; the suite prints
`\n{CHECKS} checks, {len(FAILURES)} failures` only on completion, and
§11 (4 checks), §12 (10), §13 (9) never printed. Present this as 189
PASS / 0 FAIL over §0–§10, NOT as a 212/212 clean run: §11–§13 were not
re-proven on the repaired baseline. What covers them instead: Run 1's
comparative evidence (§12 fully green even drifted; §11's 4 fails and
§13's 6 fails are the same drift-calibrated count class as §1's, which
pass clean in Run 2; §13's remaining 3 checks — config hash, state file
— pass in both runs), plus the mechanisms §11–§13 assert (prod-oracle
sendmail delivery, expired-unpaid removal, final invariants) already
proven on the clean baseline by §1/§10. The interrupted run also left
the DB in a post-cron state; repair 2 (§3.3) restored the baseline
afterward, and the DB is verified back at the Nov-21 baseline now.

**§9b NULL-service_type — KNOWN divergence, adjudicated, not new.**
Log line 179: `PASS 9b TS NULL-service_type: DIVERGENCE, TS activates
where PHP fails`. This is documented in parity39.py's own header
("service_type-NULL activation: PHP fails the attempt (attempts 1 +
note, stays pending_setup); TS activates. Asserted per-stack.") and in
findings-r5f.md, and the check PASSES precisely when the divergence is
observed — the suite asserts it per-stack, never fakes equality. PHP's
activation tries to load the order's service class; with service_type
NULL there is no class, so the attempt fails (attempts 1, stays
pending_setup, order note "does not have a service class"). TS's
`executePaidItem` activates the `activate` task without resolving a
service class, so the order goes active and the item executed. It
pre-dates Tier 2 (the pre-Tier-2 blanket-update TS code also marked
such items executed) and the C-F1/C-F2 rewrite did not touch
service-class resolution; the W1 C-F1/C-F2 probes used service-backed
orders and did not cover it. Real behavioral gap — orders PHP would
hold get activated in TS — but known since R5f, out of Tier 2 scope,
carried forward in §4. No parity39 re-run was done after the §9b
adjudication (per Josh's "Finish it" tap: no re-run; Run 2 stands as
§0–§10).

## §3.2 Parent verification on the final tree

Run by the parent (not the workstream workers) on `fix/bughunt-tier2` at
`9b58a09` + the uncommitted `cron.ts` gate fix, after a fresh
`npm run build` (exit 0) and server restarts (200/200):

- parity48 (`my-parity48-tier2-verify4.log`): **19/19 MATCH, 201 passed,
  0 failed**, SKIPs 0. This is the goldens replay against the repaired
  baseline; it only went green after the invoice_item sequence (489) and
  the 106-item `pending_setup` restoration (§3.3) — the comparison does
  not remap `result.lines[].id`, so the seed's invoice_item sequence
  must match the golden's.
- parity48 `--negative-control` (`my-parity48-negctl-tier2.log`): 4/4
  PASS (a–d).
- parity48 `--cron-money-control` (`my-parity48-cronctl-tier2.log`):
  PASS (i + ii — corrupting invoice_item 1's status is still caught as
  MONEY-DIFF).
- Gate negative control (`my-gate-negctl.py`,
  `my-gate-negctl-tier2-final.log`): PASS 4/4 on the final build.

## §3.3 Reference-DB drift and repair (two repairs)

The reference DB is a test fixture; the suites snapshot-and-restore it,
so a run that dies mid-section leaves its cron side effects behind.
Two such interruptions hit this close-out.

**Drift sources.** (a) The Nov 12–13 chain parity39 run (TimeoutError)
and the aborted 2026-11-20 09:00 UTC run (died after a cron run at
09:09:14–09:09:22 UTC), plus a killed ~07:56 CST run on 2026-11-20.
(b) Run 2 above, killed by a VM replacement after §10 on 2026-11-21.

**Repair 1 (2026-11-21, `my-repair-drift.py`, single transaction,
consistent backup first via the sqlite backup API).** Deleted drift
invoices 489–495 + their 8 items; deleted 65 invoice_events (the 62
heal backfills, identified by the heal's snapshot fingerprint
`"subtotal":null`, + the 3 paid events 835/836/837); deleted queue rows
559/560 and restored rows 463–467 to `pending` (proven the baseline
pending set by the cron-run golden); deleted client_balance rows 56–59;
deleted `last_cron_exec`; restored `invoice_overdue_invoked` to
`2026-10-24 05:31:25`; restored cart from the Nov-4 bughunt backup
minus stray row 340 → 283 rows; reset sequences (invoice 488,
invoice_event 834, email_queue 558, invoice_item 489 — the item
sequence was fixed after the parity48 `result.lines[].id` diagnosis);
stripped one trailing `\n` from queue rows 463–467 (TS `sendFromQueue`
appends PHP_EOL on every attempt and persists it on failure; the extra
newline came from the Nov 12–13 chain run's failed send attempt).
Post-repair verified counts = Nov-12 baseline: invoice 323,
invoice_event 776, email_queue 67 (5 pending + 62 sending), setting 38,
cart 283, client_balance 4, client_order 11, service_custom 17,
extension 6, admin 2, client 3, currency 1 (USD), config hash
`6e3c529673c1d089` unchanged. The `cp` backup taken 2026-11-20 07:58 CST
is NOT a restore point (copied mid-run; contents = drifted state).
Backup: `reference-before-tier2-repair-2026-11-21.sqlite`.

**Repair 2 (2026-11-23, `my-repair-drift2.py`, single transaction,
backup `reference-before-tier2-repair2-2026-11-23.sqlite` first).**
Run 2's kill left the DB in the §10/§11 cron post-state: the 106 golden
items re-executed (verified: zero other item status/attempts diffs vs
the repair-1 backup, so the executable set is exactly the 106);
`invoice_overdue_invoked` advanced to 2026-11-21 16:09:48; cart purged
283 → 25 by expire-carts; activity_admin_history +2 and
activity_system +120 run-log rows (no baseline activity rows pruned
anywhere — verified against the backup). Repaired: 106 items →
`pending_setup`; overdue → `2026-10-24 05:31:25`; cart restored from
the Nov-4 backup minus 340 → 283; the 122 run-log activity rows
deleted by exact id. Post-repair backup:
`reference-after-tier2-closeout-2026-11-23.sqlite`. Verified back at
the Nov-21 baseline on every checkable invariant (counts, sequences,
config hash, `last_cron_exec` absent, queue content endings).

**Approximations, stated plainly.** Cart members are approximate: the
Nov-4 backup's 283 rows are restored at exact count, but Tier 1/K1
chains churned cart rows Nov 4–12 at the same count; no suite asserts
cart contents, and parity48's cron-run SCOPE line tolerates the
purge-count difference. Activity rows are restored to the Nov-21
backup state, not a proven Nov-12 baseline (no suite asserts activity
counts; §10 crafts its own rows).

## §4 Residuals (not fixed, not blockers unless noted)

- Coordinator-flagged (W3): 3 allowed system calls R1-removed in TS (9999 vs
  PHP success while pending); removed endpoints bypass the gate (seam-call
  hoists isRemoved first); 725-bypass not live-probed for restricted staff;
  gate sits after post-auth limiter vs PHP's 503-before.
- Coordinator-flagged (W2): `pending_messages` key not preserved across
  cross-login (identity preserved); B-M3 removed-endpoint/ordering nuances.
- Coordinator-flagged (W4): `format_datetime` TZ follows server local TZ.
- Coordinator-flagged (W5): E-4 proof is refusal at the right port — no PG
  server in sandbox, live-PG execution unproven; E-6 guard is CLI-only.
- Coordinator-flagged (W6): browser-render open; PHP IPN not compared;
  gateway list order differs [1,2,3] vs [3,2,1].
- W1 PINNED GAP (reconfirmed): renew task in `batch_activate_paid` — PHP
  renews, TS leaves the item untouched rather than marking executed for work
  it did not do; documented in code + W1 commit message.
- Pre-existing KNOWN gaps reconfirmed by the W1 comparisons (not regressions):
  invoice_event shape gap; order lifecycle emails; cron send-status transport
  diff; `last_cron_exec` NULL-vs-0; extra `client_order_status` "Order Created"
  row; SUSPECT A-S1 promo-commit-on-mark_as_paid; `unpaid_invoice_id` clearing
  on payment.
- Known divergence carried forward (§9b, R5f, asserted per-stack in
  parity39.py): NULL-service_type activation — PHP fails the attempt
  (attempts 1, stays pending_setup, note names the missing service
  class); TS activates (order active, item executed). Pre-dates Tier 2;
  the C-F1/C-F2 rewrite did not touch service-class resolution.
- Out of scope, unchanged: all Lows except C-F3 (§1.7); all 32 suspects; all
  KNOWN gaps listed in the hunt report; live-PG execution (R3c); Stripe
  success + Stripe JSON webhook goldens; live eNom / live currency refresh.
- Cutover as a whole is still NOT approved (G2 NOT-MET, G4 INFRA-TAP, G3
  conditional, TZ, D6-6). Oracle deletion is a separate later decision.
