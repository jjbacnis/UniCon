# Local authentication characterization (06G.2 B)

Manual local experiments only. This harness uses the compiled application, real MongoDB time/transactions, synthetic `.invalid` accounts and Fake Email. It cannot accept an application URL, MongoDB URI, database name, credentials or production configuration. No real operator promotion or provider call is involved. VUs are workload executors, not estimates of real users.

## Tool and target

Build with `npm run build` from backend. Use the standalone **k6 v2.4.0 darwin/arm64** executable described by [k6-pin.json](k6-pin.json). The archive SHA-256 was verified against the official [release checksums](https://github.com/grafana/k6/releases/tag/v2.4.0) and release asset digest before extraction; the runner also verifies the extracted executable hash and version before execution. No package/global install or auto extension download is required. Other platforms need a separately reviewed pin.

Run `node load/run.cjs plan` offline to inspect base manifests and digests. For a default-policy smoke:

```sh
node load/run.cjs smoke --k6 /tmp/unicon-k6-v2.4.0
```

The runner creates one digest-pinned MongoDB 8.0.17 single-node replica set through the existing isolation infrastructure. Exact container ID/name/image/label, loopback mapping, tmpfs mounts, replica-set identity and derived database are verified. The load worker establishes an ownership marker, explicitly prepares indexes/fixtures and verifies aggregate readiness before listening. It never drops a database/container. The parent alone removes the verified run-owned container; partial-startup cleanup checks the exact run label/name/image. No existing database is borrowed. This preparation worker differs from Part A's strictly read-only borrowed app workers; those workers and their guards are unchanged.

Per-run budgets: 240s watchdog, 60s app preparation, 40s replica-set readiness; MongoDB 2 CPU cores/1GiB RAM/1GiB data tmpfs/32MiB config tmpfs/256MiB WiredTiger cache; application 512MiB V8 heap and 768MiB observed RSS ceiling; generator GOMAXPROCS=2 and 1GiB observed RSS ceiling. Driver defaults match current application startup (observed pool maximum 100); integration runner remains pool two/deadline 90s. The load harness changes neither runtime nor integration configuration. Memory samples occur approximately every two seconds and are observations, not OS memory enforcement for app/k6. MongoDB limits are container-enforced. Cleanup waits 5.5s for app shutdown, then forces termination; each container removal is bounded to 10s. A failed/unconfirmed cleanup fails the report.

## Workloads and interpretation

`default-read` measures protected Event detail (current Session/User authorization plus resource read); `default-self` measures current-account DTO reads. Both default to 10 VUs, 1s iteration-start pacing, 10s warmup and 60s measurement. `default-activity` is one concurrent wave over genuinely due historical synthetic Sessions: it measures the real activity predicate/write without resetting clocks/state during measurement. Its wave RPS is not sustained capacity.

`default-refresh` uses 10 independent Sessions, 11s pacing, 10s warmup and 60s measurement. `default-refresh-burst` sends an initial wave from 200 Sessions under unchanged IP admission; rate denials are expected and separate from admitted rotations. Requests remain serial within each VU and update both Access/refresh after each success. The five-second burst window does not establish sustained throughput. `smoke` sends two Event reads, four self reads and two rotations, plus one separately reported real OTP-request/verification/logout journey through Fake Email; OTP/email observations are functional only.

06G.2 C final-policy checks use `final-refresh-paced` and the existing `default-refresh-burst`, both in default mode with no AUTH_POLICIES_JSON override. The paced manifest has 44 Sessions, 11s per-Session pacing, 15s warmup and 60s measurement. Its optional `staggerStart` phase spreads initial starts evenly across 11s (4 nominal offered RPS) while preserving the default 6/60s Session policy. Existing manifests omit that field and retain their original digests/behavior; this manifest rejects profile overrides. This is one targeted final-policy run, not a repeated capacity campaign. Run:

```sh
node load/run.cjs final-refresh-paced --k6 /tmp/unicon-k6-v2.4.0
node load/run.cjs default-refresh-burst --k6 /tmp/unicon-k6-v2.4.0
```

Profiles (`--profile baseline|normal|high|stress|spike`) select 10/50/100/200 VUs. Baseline/normal/high use 60s measurement after the manifest's warmup; stress uses 30s. Spike uses 15s at 10, 10s ramp to 200 and 35s ramp back to 10, with 5s graceful ramp-down; its first 10s are excluded from outcome measurements. These are closed-loop paced workloads: actual RPS falls when operation duration exceeds pacing. Theoretical VU/pacing arithmetic is offered load guidance, never an observed throughput result. One-shot activity waves do not acquire duration merely by selecting a profile.

Every report includes outcome sample counts, actual wall-time RPS (including graceful drain/idle tail in the denominator) and p50/p95/p99 separately for admitted, rate-denied, conflict, delivery refusal, unavailable, transport error and other server/client errors. Unavailability is not automatically classified as saturation: correlate admitted-throughput flattening, latency, CPU/memory, pool wait/failures and MongoDB write conflicts/aborts/queue observations. Reports retain cumulative before/after counters and sampled process/container resources, so use deltas; monitoring/setup overhead is not subtracted from CPU. Warmup excludes outcome measurements, not cumulative resource observations. Authentication errors/conflicts/5xx/transport failures fail the HTTP run while preserving its numeric summary. A 429 is an observed admission result, not a security failure or successful admitted work.

A harness-only observer delegates original connection/session methods unchanged and counts transaction starts, work retries, commit calls/retries/errors and post-abort wait time. Completed transaction elapsed time is grouped by retry count (0–31); it excludes HTTP/JWT work outside the transaction and does not attribute total latency causally to retries. These are coordinator method-level attempts, not a claim to observe every internal driver wire retry. No identifiers, command payloads or error objects enter telemetry. MongoDB write conflicts/aborts remain separate counters; they are not substituted for work retries.

All prepared Sessions are schema-checked afterward; identity/scope/epoch/sign-in/cooldown/metadata remain stable, ring size is bounded, generations cannot roll back, active membership never exceeds 20 and normal traffic produces no alerts/email. Confirmed refresh responses (including warmup) must match persisted generation increments. These checks complement, rather than replace, the existing correctness/race suites.

## Capacity approval checkpoint

The resolved selections and exact digests are published in [capacity-campaign.json](capacity-campaign.json), now owner-approved for this campaign. Capacity runs require explicit owner approval of the final manifest and smoke evidence. Passing a matching digest is an invocation guard, not a substitute for that approval. Nothing in this README authorizes a campaign.

Only disposable capacity targets receive these test-only settings:

| Policy | Requests / period | Burst |
| --- | --- | --- |
| refreshIp | 60,000 / 60s | 400 |
| refreshSession | 60 / 60s | 2 |

All other default policies and security invariants remain unchanged, including grace five seconds/eight entries, maximum 20 active Sessions, issuance/commit guards, key binding and lock order. The Session admission bound is 2 + ceil(5 × 60 / 60) = 7 ≤ 8. This does not propose production policy values. Any further override needs a new reviewed manifest/digest.

The owner-approved campaign was executed serially on fresh targets without concurrent quality tests:

| Manifest | Profile | Pace | Purpose |
| --- | --- | --- | --- |
| capacity-refresh | baseline, normal, high, stress, spike | 1s | Full rotation cost and throughput envelope, distributed Users |
| capacity-contention | base: 100 VUs/60s + 10s warmup | 1s | Same traffic with 20 Sessions/User; compare User-fence contention |
| capacity-limiter-shared | base: 100 executors/60s + 10s warmup | 1s | Existing limiter reservation path on one hot IP key, without HTTP/business work |
| capacity-limiter-distributed | same | 1s | Compare independent IP keys against the shared-key reservation path |

Component probes report executor counts, actual RPS, outcome latency and the same resources; they are not HTTP throughput. They invoke the existing limiter directly without a new endpoint, coordinator or retry design. Each is bounded to 20,000 measured samples. Default protected reads use the same profiles as needed for a comparable authorization baseline. Stop escalation when measurements suffice for C; no extra repetitions/experiments without a demonstrated question. The owner-approved eight selections are complete; [measured results and proposals for C](../../docs/P5_LOAD_CHARACTERIZATION.md) preserve failed overload profiles.

Use `loadManifest(name, profile)` and `digest(manifest)` from manifest.cjs to inspect a profile offline. Execute an approved selection with:

```sh
node load/run.cjs capacity-refresh --profile normal --k6 /tmp/unicon-k6-v2.4.0 --approved-capacity REVIEWED_SHA256
```

## Artifacts and acceptance

Only a numeric/fixed-label report and empty k6 config are written in a private temporary directory. Credentials enter the generator through stdin, never arguments/environment/files. Built-in URL/error metric tags are disabled; request names are fixed operation labels. Raw stdout/stderr, HTTP bodies, cookies, dynamic resource IDs, URLs and driver/provider errors are neither persisted nor printed. Custom summaries are allowlisted again by the parent, and artifact scanning rejects known private fixture values. No raw k6 output exporter is enabled. Reports include source digest, HEAD and manifest digest; HEAD alone does not identify uncommitted harness changes.

Accept each useful run only with confirmed cleanup, preserved storage invariants, accounted sample counts and no unexpected failures. Record host/resource restrictions, pacing, admitted/rejected traffic and uncertainty explicitly; no predeclared latency SLO or local-to-production capacity extrapolation. OTP/email production limits cannot be chosen from this smoke. B/C changes require successful remote CI acceptance before acceptance; this manual harness does not alter root CI. C separately agrees final baseline rates, implements approved values and rechecks the system. Real hosting/deployment/provider characterization remains P14.
