# P5 local load characterization and final-policy acceptance

Status: B/31de59f is finally owner-accepted, with all three jobs successful in [CI run 49798444561](https://github.com/jjbacnis/UniCon/actions/runs/49798444561). C implements only the subsequently approved Refresh IP 300/60s burst 20 default and targeted verification below. Final C/P5 owner and remote CI acceptance remain required; P6 and production activation have not started.

## Method and measured default-policy results

Commands ran from backend against fresh guarded disposable MongoDB targets, one run at a time, without concurrent quality suites:

```sh
node load/run.cjs smoke --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-read --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-refresh --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-activity --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-refresh-burst --k6 /tmp/unicon-k6-v2.4.0
```

macOS/arm64, standalone k6 2.4.0, MongoDB 8.0.17 single-node replica set, 2 CPU/1GiB MongoDB container, 256MiB WiredTiger cache, application driver default maximum pool 100. Integration pool two/deadline 90s are unchanged. See [runbook](../backend/load/README.md) for exact checksum pins, guards, telemetry and resource budgets. Harness code was uncommitted on HEAD e362ac4; later reports contain an independent harness source digest. No runtime source or production-policy changes were made.

Measured RPS is sample count divided by actual generator wall duration minus warmup, including graceful drain/idle tail. In particular the 70s refresh executor remains alive for a five-second graceful tail: 75.002s actual total minus 10s warmup gives a 65.002s denominator. These finite-window measurements differ from a theoretical VU/pacing ratio. VUs are virtual executors, not real-user estimates.

| Run/outcome | Executors / pacing | Measured samples | Measurement wall time | Actual RPS | p50 / p95 / p99 ms |
| --- | --- | --- | --- | --- | --- |
| Protected Event read, admitted | 10 / 1s | 600 | 60.064s | 9.989 | 11.33 / 31.04 / 63.37 |
| Refresh, admitted | 10 / 11s | 60 | 65.002s | 0.923 | 67.40 / 144.81 / 238.81 |
| Due-activity Event read, admitted | 10 / one wave | 10 | 0.04878s | 205.002 wave-only | 38.96 / 44.35 / 44.53 |
| Initial refresh burst, admitted | 200 / initial wave, 11s pace | 23 | 10.002s | 2.300 window-only | 509.87 / 940.49 / 1688.41 |
| Same burst, rate-denied | same | 177 | same | 17.696 window-only | 638.84 / 809.15 / 974.85 |

The short wave RPS values are not sustained capacity. The burst's 23 admissions are compatible with burst 20 plus elapsed refill while concurrent requests resolve; there is no assertion of precisely 20 admissions across a nonzero interval. All other listed runs had zero rate denials; all runs had zero conflicts/unavailability/transport errors/unexpected server errors. The burst is predominantly rejected traffic, not 200 admitted refreshes.

Final functional smoke: two Event reads, four self reads and two refreshes, all admitted in 51.673ms total; sample p95 9.92/5.06/31.02ms respectively. One separate real HTTP OTP request and verification returned 200/onboarding, then logout returned 204, with Fake Email only. These eight HTTP samples and one email journey do not establish OTP/email limits, deliverability, sustained latency or throughput. No OTP/email production-limit recommendation is inferred.

## Resource and contention evidence

Counters below are after-minus-before and include warmup plus observation overhead; they are not per-measured-request attribution. Snapshots occur around every two seconds. Wave runs are too short for useful periodic CPU/RAM samples; no zero-resource-cost claim follows.

| Observation | Protected reads | Paced refresh | Initial refresh burst |
| --- | --- | --- | --- |
| Application CPU delta | 2,562.728ms | 1,497.578ms | 1,393.799ms |
| Pool checkouts delta / failures | 2,137 / 0 | 1,879 / 0 | 4,849 / 0 |
| Maximum observed checkout wait | 14ms | 8ms | 54ms |
| Sum of checkout waits (overlapping calls) | 118ms | 90ms | 52,992ms |
| MongoDB write conflicts delta | 0 | 128 | 967 |
| Transactions aborted delta | 0 | 128 | 1,144 |
| Transactions committed delta | 0 | 140 | 46 |
| Periodic resource samples | 35 | 38 | 5 |

Protected reads observed peak app RSS 125.3MiB and peak MongoDB RSS approximately 365.4MiB; peak sampled MongoDB CPU was 3.87% by Docker's CPU convention. These baseline observations do not establish a resource ceiling. Aborted transactions are not synonymous with storage faults: expected denied inner reservations can abort; write-conflict retries also abort. No naive abort-count-to-failed-request conversion is made.

The read baseline requires current Session/User reads plus the Event read and creates no rotation transaction. Refresh already exhibits contention on the shared loopback IP limiter key despite independent Users/Sessions. Its 70 total successful responses (10 warmup + 60 measured) exactly match 70 persisted generation increments. The burst's 23 successful responses match 23 increments across 200 checked Sessions. Activity wave updates exactly ten due Sessions and no refresh generation. Every run preserved Session identity/scope/epoch/sign-in/cooldown/metadata, bounded ring/hard-20 membership and no unexpected security-event/email effects. Cleanup was confirmed for all runs.

These results justify separating hot-key limiter work from User-fence contention in the proposed capacity comparison. They do not yet demonstrate application saturation: the burst is admission-limited and the paced baseline deliberately offers little work. No runtime optimization or policy change is proposed from these measurements alone.

## Approved capacity manifest

The exact eight executable selections, resolved manifests and SHA-256 digests are in [capacity-campaign.json](../backend/load/capacity-campaign.json); a unit guard checks that every published selection matches the executable configuration. The owner explicitly approved these eight selections and test-only overrides before execution. The published status now records that approval; resolved policies and digests are unchanged.

Only capacity targets change refreshIp to 60,000/60s burst 400 and refreshSession to 60/60s burst two. All other settings/security invariants remain default. These values were preliminarily agreed and are not production candidates by implication. Ring bound remains seven live consumptions at the approved admission bound, within eight slots.

Five distributed-User refresh profiles: baseline 10/60s, normal 50/60s, high 100/60s, stress 200/30s and spike 10→200→10 over 60s; 1s pacing and 10s warmup (spike excludes its first ten seconds). One shared-User comparison uses 100 executors/60s + 10s warmup, maximum 20 Sessions/User. Two direct existing-limiter comparisons use 100 executors, same duration/pacing, shared versus distributed IP keys. No HTTP endpoint or retry architecture is added for the component probe. Default-policy read profile comparisons remain separate and use no override.

Run serially, inspect reports between profiles and stop escalation once evidence suffices for C. The eight capacity selections take approximately nine minutes of generator time before startup/cleanup, at most eight separately enforced 240s run watchdogs; complementary default read normal/high/stress/spike profiles add approximately four minutes of generator time. No repeat campaign or extra experiment is planned without a measured unresolved question. Preserve no-unexpected-failure/invariant/cleanup gates; retain failed numeric reports and diagnose unavailability separately from saturation.

## Campaign results

All profiles used fresh disposable targets, unchanged runtime and the approved test-only capacity settings. Host: macOS arm64, eight logical CPUs, 24GiB RAM, Node v22.19.0. Runs were serial without concurrent quality suites. The read comparison used default policies; refresh/component comparisons used the approved capacity overrides. All profiles retain 1s iteration-start pacing; VUs/executors are not real users. Counts use completion-time warmup exclusion; finite windows can include an operation started before the cutoff and completed afterward. RPS denominators include actual graceful drain/idle tail, not nominal requested duration.

| Authenticated Event reads | Measured samples | Actual RPS | p95 / p99 ms | Errors |
| --- | --- | --- | --- | --- |
| Baseline 10 VUs | 600 | 9.989 | 31.04 / 63.37 | 0 |
| Normal 50 VUs | 3,000 | 49.959 | 56.75 / 72.85 | 0 |
| High 100 VUs | 6,000 | 99.912 | 83.10 / 93.41 | 0 |
| Stress 200 VUs | 6,000 | 199.399 | 154.79 / 167.86 | 0 |
| Spike 10→200→10 | 4,880 | 97.162 average | 16.56 / 22.20 | 0 |

Read profiles had zero transaction attempts, write conflicts and pool failures. At 200 synchronized VUs the observed sum of concurrent checkout waits reached 229,302ms and maximum checkout wait 80ms; peak app RSS was 160.6MiB. MongoDB queue samples remained zero. The spike's staggered arrivals had just 191ms summed checkout wait and 12ms maximum; its lower latency is consistent with arrival shape rather than a faster deployment. These closed-loop measurements do not identify maximum read capacity.

| Refresh capacity profile | Measured successes / 503 | Successful actual RPS | Success p95 / p99 ms | Harness gate |
| --- | --- | --- | --- | --- |
| Baseline 10 VUs | 600 / 0 | 9.988 | 122.57 / 179.73 | passed |
| Normal 50 VUs | 2,999 / 1 | 49.737 | 399.38 / 689.52 | failed |
| High 100 VUs | 5,968 / 33 | 97.956 | 472.99 / 863.60 | failed |
| Stress 200 VUs | 5,964 / 39 | 192.407 | 208.84 / 673.24 | failed |
| Spike 10→200→10 | 4,868 / 8 | 96.709 average | 91.55 / 261.82 | failed |
| Shared Users: 100 Sessions / five Users | 5,958 / 44 | 98.048 | 545.05 / 844.90 | failed |

No measured capacity request was 429-denied, conflict, delivery-refused, transport-failed or another server/client error. The 503s are separately measured storage/admission unavailability, not rate denials or successful work. Harness failure thresholds remain unchanged; failed capacity profiles are diagnostic evidence and are not relabeled as passing. Successful throughput still increased through stress; a maximum-throughput plateau was not demonstrated. Retry exhaustion under contention appears before a proven host-wide CPU/memory ceiling. A lower stress p95 than the high profile is not a monotonic scaling guarantee: retries/jitter desynchronize the original wave, warmup excludes its early failures and measurements are a single run per profile.

### Retry evidence and User comparison

Telemetry delegates original connection/session methods; retry logic, budgets and callbacks are unchanged. Counts cover the full run including warmup, while the HTTP table excludes warmup. They observe coordinator method-level attempts, not every internal driver wire retry. Completed transaction elapsed time includes its work, retries and scheduling but excludes HTTP/issuance outside the transaction. Post-abort wait sums overlap across concurrent transactions and are not wall-clock campaign duration.

| Profile | Logical transactions | Work attempts / retries | Mongo write conflicts | Post-abort wait sum |
| --- | --- | --- | --- | --- |
| Refresh baseline | 1,400 | 2,651 / 1,251 | 1,251 | 20.876s |
| Refresh normal | 6,999 | 18,511 / 11,512 | 11,513 | 417.578s |
| Refresh high | 13,945 | 29,674 / 15,729 | 15,784 | 757.757s |
| Refresh stress | 15,775 | 29,623 / 13,848 | 14,045 | 735.717s |
| Refresh spike | 9,944 | 16,390 / 6,446 | 6,454 | 114.617s |
| Shared Users | 13,942 | 34,125 / 20,183 | 20,241 | 967.978s |

All these profiles had zero commit-method retries/errors. A final failed work attempt creates a conflict/abort without another work retry, explaining the difference between conflicts and retries. Normal profile transaction mean durations by retry count: zero 7.62ms, one 29.29ms, two 56.84ms, three 98.95ms, four 168.59ms, five 287.89ms, six 487.28ms, seven 772.75ms. This is an observational grouping, not randomized attribution or a sum to HTTP p95. Of its 6,999 transactions, 3,233 retried at least once. There were 3,499 successful responses including warmup, 6,998 commits and one failed logical transaction; together with the outer-before-inner source order, counts locate that failure in outer IP admission rather than a committed rotation.

The shared-User pair preserves successful throughput near 98 RPS, increases observed retries by 28.3% and p95 by 15.2%, and has a similar p99. This is consistent with additional User-fence contention but does not isolate all conflicts to a collection: both runs still share one outer IP key and have randomized retries. There is no basis for bypassing either fence or changing transaction boundaries.

### Shared limiter hot key

These are direct existing-limiter operations, not HTTP requests; unavailable has no fabricated HTTP status. Both probes use 100 executors, 1s pacing, 10s warmup and approximately 60s measurement, with unchanged coordinator and capacity refresh-IP policy.

| Key shape | Admitted / unavailable samples | Admitted actual ops/s | p95 / p99 ms | Full-run work retries | Gate |
| --- | --- | --- | --- | --- | --- |
| Shared | 5,957 / 45 | 97.664 | 440.13 / 827.95 | 17,888 | failed |
| Distributed | 6,000 / 0 | 99.805 | 33.58 / 58.93 | 187 | passed |

Neither probe rate-denied traffic. Shared-key logical transactions: 7,000, work attempts 24,888, post-abort wait sum 811.724s, zero commit retries/errors. Distributed-key transactions: 7,000, attempts 7,187, wait sum 2.271s, zero commit retries/errors. The distributed probe already had all 187 retries/conflicts in its first 2.036s snapshot; every later sample and the final total remained 187. This localizes them to startup, consistent with cold transactional key insertion, rather than ongoing independent-key contention. The experiment does not identify every individual conflict cause.

Shared-key p95 is about 13.1 times the distributed result and reproduces much of the full refresh tail without HTTP, Session or User work. Do not subtract percentiles to invent a marginal cost. The distributed probe's greater aggregate pool wait (18.178s versus 13.280s) alongside much better tail/retries also shows why a single pool metric cannot diagnose the bottleneck.

### Resource envelope, storage and limits

Refresh capacity profiles observed peak app RSS 132.6–158.6MiB, MongoDB RSS 368.1–495.3MiB, and no pool checkout failures; maximum checkout wait was 55ms. Peak sampled MongoDB CPU reached 92.88% in stress under Docker's convention where 100% is one core, below the two-core container allowance. That snapshot does not establish unused capacity for a serialized hot key. Generator peak RSS remained below 180MiB in the measured campaign; the separate component probes have no generator process. No measured RSS guard/container-memory limit was reached; no sampled MongoDB queue was nonzero. Short spikes between samples and real hosting behavior remain unmeasured.

All eight capacity selections completed their storage verification with confirmed cleanup; six retained failed harness status because of measured unavailable outcomes. Every confirmed refresh response, including warmup, matches a persisted generation increment: baseline 700, normal 3,499, high 6,945, stress 7,789, spike 4,968, shared Users 6,942. All prepared Sessions passed schema/stable-field/ring checks; hard-20 membership remained valid, and no alert/email effects occurred. The four new default read profiles also passed all gates. The [numeric evidence artifact](../backend/load/results/campaign.json) preserves all eight capacity results, four new default read results and five preceding default-policy/smoke context runs, including failures, sample counts, measured durations, manifest/source digests, resources and transaction aggregates. It contains no target/resource IDs, URLs or credentials. Raw private reports remain outside the repository; source digests distinguish instrumented campaign evidence from earlier baseline runs.

No more experiments are justified for the current decision. The workload demonstrates shared-key contention, retry-driven tail and additional User contention, but not an absolute saturation plateau, an SLO, real-user capacity or hosting readiness. Single runs, closed-loop pacing, synchronized starts, limited durations and warmup exclusion constrain extrapolation. No collector/runtime/test-runner optimization, pool/deadline/security change or additional traffic override was applied.

## B proposals for C (historical; now approved)

Recommend one small candidate adjustment: **refreshIp 300 requests/60s, burst 20**, retaining **refreshSession 6 requests/60s, burst two**. The IP steady rate would rise from two to five admissions/s for a shared NAT, while burst concurrency remains unchanged. Five/s is a conservative engineering candidate below the observed ten/s no-error paced baseline, not a statistically validated safe rate or a fix for arbitrary synchronized traffic. Current default-policy initial-burst evidence already shows why increasing burst is unattractive: admitted p99 reached 1.69s. Capacity settings 60,000/60s and Session 60/60s are experimental only and are explicitly rejected as production defaults.

| Policy family | Candidate for C | Basis / restriction |
| --- | --- | --- |
| Refresh IP | 300/60s, burst 20 | Modest NAT headroom; exact final candidate must pass C retest with rate-denied traffic separated from 503 |
| Refresh Session | Keep 6/60s, burst two | No ordinary browser need for one rotation/s; preserve anti-abuse and ring bound 2 + ceil(5 × 6/60) = 3 ≤ 8 |
| Request-code email | Keep 5/hour, burst two | No representative OTP/email load evidence to change it |
| Request/resend IP | Keep 30/600s, burst ten each | Preserve abuse resistance; do not infer OTP throughput from refresh or one Fake send |
| Verify IP | Keep 100/600s, burst twenty | Same evidence boundary |
| Failed proof / sending rolling windows | Keep 15/hour/email, 10/hour/email OTP sends, 5/hour/User security sends | No relaxation of failed-proof or delivery controls |
| Email quotas/provider admission | Keep total 30/90/2700 and OTP 24/72/2160 per hour/day/month; current provider HTTP configuration and burst one | Requires representative delivery/provider evidence, separate from refresh capacity |

Keep every OTP lifetime/attempt/cooldown, access/idle/onboarding deadline, activity threshold, Session cap, grace/key/epoch/issuance rule and operational retry/retention budget unchanged. No generic limiter is proposed for ordinary authenticated reads from these measurements. If the owner prefers the more conservative existing refreshIp 120/60s burst 20, retaining it is also defensible; the measurements establish performance concerns, not a product-required minimum rate.

C starts only after the owner agrees the final baseline. Then implement only approved default/configuration changes and recheck exact candidate behavior under admitted and rejected traffic, all correctness/security suites and quality gates. A successful capacity baseline with test overrides is not final-policy validation. Preserve policy IDs/key bindings and fail-closed live-signature compatibility: no deletion/reset/namespace change or live-state bypass to apply rates. Any actual production rollout remains a separately authorized operation; local C changes do not deploy. Successful remote CI remains mandatory before B/C acceptance; actual hosting/provider checks stay P14.

## Verification and remaining acceptance

Harness unit guards cover offline selection, exact capacity binding, immutable security settings, executable pin rejection, fixed metric names/private-data exclusion and published-manifest consistency. Local gates pass: 372/372 network-blocked unit tests, 276/276 full guarded integration scenarios, backend lint/format/typecheck/clean build and frontend lint/format/build. Final integration Node duration was 27.02s within the unchanged 90s runner deadline. Frontend lint excludes only the pre-existing untracked dist-demo directory; the known Vite large-chunk advisory remains. git diff --check passes. No remote CI run for these uncommitted changes is claimed. Existing correctness/security tests are reused, not duplicated by a second race suite. Frontend source/root CI/dependencies/lockfiles, integration runner and runtime remain unchanged. Commit/push are not performed.

B/C changes require successful remote CI acceptance. Final baseline policy agreement, approved implementation and retest remain C; real hosting/provider/deployment characterization remains P14. At the B checkpoint no C implementation or production operation had been performed; the following section supersedes its pending-C status.

## 06G.2 C final-policy verification

The owner finally accepted B/31de59f and approved exactly Refresh IP **300 requests/60s, burst 20**; Refresh Session remains **6 requests/60s, burst two**, with every other policy/security invariant unchanged. The only application-source diff is the Refresh IP numeric default 120→300 in authentication-policies.ts. Existing settings contract assertions now pin the approved default and retained Session policy. No limiter/coordinator/store/index/key/readiness/runtime algorithm is modified; shared-key optimization remains deferred.

Only two final-policy runs were executed, serially on fresh disposable targets with Fake Email and no capacity override. The full B campaign was not repeated. Commands from backend:

```sh
node load/run.cjs final-refresh-paced --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-refresh-burst --k6 /tmp/unicon-k6-v2.4.0
```

The paced manifest spreads 44 initial Session starts evenly across 11s: four nominal offered RPS, 11s per-Session pacing, 15s warmup, 60s nominal measurement. Its optional staggerStart field changes only load arrivals; old manifests omit it and retain original digests/behavior. Profile overrides are rejected for this exact final-policy selection. The final [numeric evidence](../backend/load/results/final-policy.json) captures the complete effective baseline policies, policy-source SHA-256, harness source digest, actual durations/resources, counts/retries and storage/cleanup outcomes. No IDs, URLs or credentials enter it; B evidence remains unchanged historical data.

| Final-policy traffic/outcome | Measured samples | Actual denominator | Actual RPS | p50 / p95 / p99 ms |
| --- | --- | --- | --- | --- |
| Paced admitted | 240 | 64.998s | 3.692 | 48.31 / 63.24 / 71.38 |
| Shared-IP initial burst admitted | 25 | 10.002s | 2.499 window-only | 343.52 / 793.38 / 1081.82 |
| Same burst, 429 rate-denied | 175 | 10.002s | 17.496 window-only | 451.77 / 654.14 / 875.04 |

Both runs had **zero 503**, conflict, transport, delivery or other unexpected outcomes. Paced traffic had zero 429. Its actual denominator includes the five-second graceful idle/drain tail after the nominal measurement window: 79.998s total minus 15s warmup. Burst requests form one initial wave, not sustained traffic for ten seconds; its short-window RPS must not be extrapolated to capacity. More than 20 total burst admissions are compatible with refill during nonzero request resolution, not a larger configured burst.

Paced work: 300 total confirmed responses including warmup, exactly 300 persisted generation increments, 600 logical transactions/attempts/commits, zero work or commit retries/errors/write conflicts. Burst work: 25 confirmed responses/increments, 225 logical transactions, 808 work attempts, 583 work retries/write conflicts, 50 commits and 758 aborts (583 conflicts plus 175 rate-denied transactions). There were zero commit retries/errors. These results separate deliberately rejected traffic from storage/admission uncertainty without weakening failure thresholds.

All 44 paced and 200 burst Sessions passed schema, stable-field, bounded-ring and hard-20 checks; no unexpected email/security effects occurred. Both cleanups were confirmed. Observed app CPU deltas were 6,141.421ms/1,227.924ms; peak app RSS 122.3/142.8MiB and MongoDB RSS approximately 365.5/372.7MiB respectively. Pool failures were zero; maximum observed checkout waits 2/30ms. Sampling can miss the brief burst's CPU peak; no host-capacity guarantee follows. Arrival shape/runtime noise differ from B's synchronized profiles, so the lower measured tails do not demonstrate a runtime optimization or universal improvement.

### Persisted compatibility and acceptance boundary

The existing policy-continuity regression is strengthened for the exact old/new policies, rather than duplicated. It proves same key ID, exhausted old burst, unchanged complete bucket and binding after replacement-key denial and new-policy rejection at initial time and cleanupAt−1ms, and successful atomic expired-state replacement at cleanupAt on the same document ID with one version increment. The signature changes, the stable non-TTL binding does not, and a stale old-policy writer is rejected without changing the new state. The test does not delete any bucket/binding or depend on TTL removing it.

Consequently the numerical change is **not transparently compatible with active old-signature state**: it intentionally fails 503 until the persisted cleanup horizon. [Activation restrictions](RATE_LIMITING.md#06g2-c-policy-transition-and-activation-boundary) require coordinated writers, stable key/namespace/IDs and DB-time horizon handling; no deletion/reset, migration bypass, actual production access or rollout is authorized. Explicit configured policy overrides still override code defaults and require review for any later deployment.

C local correctness/security checks, exact final-policy admitted/rejected behavior, storage compatibility and both application builds are prepared for final remote CI acceptance. Local acceptance does not erase B overload failures, establish public-production readiness or complete the academic frontend journey. P6 remains blocked on the owner's final P5 acceptance; P7/P13/P14 deferred boundaries from the acceptance matrix remain unchanged.

Final local checks: 373/373 network-blocked unit tests and 276/276 full guarded integration scenarios pass (26.35s integration Node duration); backend lint/format/typecheck/clean builds, frontend lint/format/build and git diff --check pass. Unit/default-policy evidence guards and OpenAPI/race/storage suites are retained. Frontend lint excludes only the preserved untracked dist-demo directory and the known build chunk-size advisory remains. No final C remote CI result or owner/P5 acceptance is inferred from B's green CI. Final C commit must receive its own remote acceptance.
