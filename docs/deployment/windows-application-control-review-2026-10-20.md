# Windows execution-policy review — 2026-10-20

Status: diagnosis complete; execution recovery requires administrator review or an explicitly approved environment. This document is a review request, not authorization to change device security or launch another environment. No Go test binary was executed again during this diagnostic task.

## Confirmed mechanism

Windows Code Integrity blocked the generated Go application test executable under **Smart App Control's enforced inbox App Control policy**, `VerifiedAndReputableDesktop`, GUID `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`. This is not an inference from the generic Go error alone: both enforced-denial events identify the policy; policy activation event 3099 identifies the same GUID/name/hash with status `0x0`. Microsoft's inbox policy catalog explicitly identifies this GUID as Smart App Control. App Control for Business is the underlying policy technology; the observed policy is the Smart App Control inbox policy, not evidence of a separately authored enterprise rule.

Authoritative vendor references:
- https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/inbox-appcontrol-policies
- https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations
- https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/test-your-app-with-smart-app-control

Do not follow policy-changing examples from vendor documentation as part of this request. Diagnosis only.

## Exact denials

Times below are local Asia/Bangkok, UTC+07:00, on October 20, 2026. The Go process reported the DOS paths; the event XML records corresponding device paths.

| Attempt | Executable blocked | CodeIntegrity records |
| --- | --- | --- |
| 19:44:05 | `D:\!Project\StockSense-NTT\.local\tmp\go-build148904543\b001\application.test.exe` | 3077 record 4213; 3033 record 4211; correlated 3089 signature records 4212/4214 |
| 19:44:43 | `D:\!Project\StockSense-NTT\.local\tmp\go-build3012850437\b001\application.test.exe` | 3077 record 4217; 3033 record 4215; correlated 3089 signature records 4216/4218 |

Device prefix for these targets: `\Device\HarddiskVolume5\!Project\StockSense-NTT\`. Initiator: `C:\Program Files\Go\bin\go.exe`, recorded as `\Device\HarddiskVolume3\Program Files\Go\bin\go.exe`. The denied object is **application.test.exe**, not gcc.exe or go.exe. The selected failure window contains no compiler denial. It does not establish that every possible subprocess is always allowed.

Both 3077 records report:
- Policy name: `VerifiedAndReputableDesktop`.
- Policy GUID: `{0283ac0f-fff1-49ae-ada1-8a933130cad6}` (message and activation XML).
- XML `PolicyID` display/version identifier: `27555.1000.240208`; do not confuse this with the GUID.
- Status: `0xc0e90002`; requested signing level `2`, validated signing level `1`.
- Event policy hash: `2668895A5B233A80432D00D67251D7B7F52686A3FB13780F4B242C5A1F937A01`.
- Event SHA256 image hash: `0D83EC558AAE0FFD6DD7B0ED7289DBFDCB3A40668E6D5071E7CB2FA0E1F7880C`.
- Event SHA256 **flat file** hash: `71B0E96C839FC1BDD8F4FCCAB0C05ABB75EF7A82EC7DAF5695F97376994DB132`.

The two attempts therefore targeted the same event-recorded binary hashes at different Go-generated temporary paths; they are not two different code failures. Correlated event 3089 records zero signatures and unknown publisher/issuer. This supports a signing/trust rejection; it does not reveal Microsoft's cloud reputation decision or prove malware. The temporary files are no longer present, so hashes are attributed to the event records, not a fresh file hash. No files were recreated for inspection.

Activation event 3099 record 4195 at 13:03:52 identifies this policy and the same policy hash, with status `0x0`, options `0xb18c2714`, OptionsV2 `0x0`. The policy file exists at `C:\Windows\System32\CodeIntegrity\CiPolicies\Active\{0283ac0f-fff1-49ae-ada1-8a933130cad6}.cip`. Read-only registry observation: `HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy\VerifiedAndReputablePolicyState = 1`. Activation plus enforced denial, rather than file presence alone, establishes enforcement for these attempts. No individual custom allow/deny rule ID was available.

## AppLocker and access limitations

`Microsoft-Windows-AppLocker/EXE and DLL` is enabled. All 48 available records were inspected, spanning October 7 through October 20 at 13:06:15. There were **zero events in 19:30–19:50**, and zero project-path matches. IDs observed were 8001, 8043 and 8044; no AppLocker executable-rule denial was correlated with these attempts. This is bounded negative evidence, not a claim that AppLocker never applies on this device.

`CiTool.exe --list-policies --json` returned `0x80070005` access denied both inside and outside the sandbox; `Get-MpComputerStatus` also returned access denied. No administrator token was requested or assumed. The diagnostic collector's file-based `.ps1` invocation was separately denied by PowerShell script execution policy (`20261020T200717-26ca6a42`); this is not the Go blocker. No execution-policy override was used. Already permitted read-only command invocations collected the event evidence; the script was not rerun with bypass flags.

## Existing environments: candidates, not approvals

Read-only WSL inventory outside the sandbox found `docker-desktop`, `Studio-Gateway`, and `Studio-Acceptance`. None was launched. Names, installation and enumeration access do not establish authorization, workload isolation, compiler availability or Go compatibility. No project instruction identifies these distributions as approved StockSense execution targets. Docker CLI was not found on the current PATH; that does not prove there is no installed Docker component.

The repository defines Ubuntu GitHub Actions API/integration jobs with PostgreSQL 16 in `.github/workflows/ci.yml`. `docs/deployment/ci.md` records that a remote run has not been observed. Definition is not proof of available credentials, runner permission, successful execution or approval to send the current uncommitted source to a third party. No push, workflow dispatch, remote source transfer, VM/distro launch or software installation occurred.

**No administrator-approved alternate execution environment was verified.** The administrator/project owner can explicitly designate an existing development environment, or review this host's trust/signing rejection. Do not disable Smart App Control, edit policies/rules, add broad executable exceptions, self-sign merely to evade policy, relocate binaries solely to escape enforcement, or drop `-race`.

## Administrator review request (not sent)

Please review the correlated CodeIntegrity records and authorize a supported development/test execution path for locally generated Go race binaries. Confirm whether `Studio-Acceptance` or another existing environment is approved for this project, including permission to access its source, run compilers and use isolated PostgreSQL. Alternatively, investigate the host's signing/trust rejection using the exact policy/hash/path evidence above. No particular policy modification is requested or presumed safe.

Please return:
1. Named approved environment, responsible owner, authorized execution/source-access scope, and any isolation/network restrictions.
2. Supported Go/CGO/compiler configuration and permission to execute generated test binaries under the unchanged required security controls.
3. Dedicated test database endpoints/roles and approval for test-owned fixtures only; never production credentials.
4. Any supported signing/trust workflow requirements. Do not infer that an exception or unsigned-code allowance is supported by Smart App Control.
5. Approval for remote source transfer, if necessary; existing instructions prohibit pushes/deployment and no such approval has been granted.

## Configuration and commands after approval only

These are requirements for evaluating a designated environment, **not evidence it is ready**. This task did not execute them.

- Current verified Windows toolchain: Go 1.27.2 windows/amd64; module minimum `go 1.24.0`. Preserve that checkpoint version when reproducing it. A Linux environment needs its own compatible linux/amd64 Go and native C compiler; the Windows GCC executable is not a Linux compiler. Do not install tools without approval.
- Windows compiler: existing `.local/tools/winlibs-gcc-14.3.0/mingw64/bin/gcc.exe`, GCC 14.3.0 / MinGW-w64 12 x64. Archive checksum remains documented in `local.md`; no reinstall.
- Windows process-only settings: `CC=<absolute existing gcc.exe>`, `CGO_ENABLED=1`, compiler-bin prefix on child `PATH`, `GOCACHE=<project>/.local/go-build`, `GOTMPDIR=<project>/.local/tmp`. The temp location is the existing configuration, not a proposed policy workaround. Use platform-native settings on an approved Linux host.
- `STOCKSENSE_TEST_DATABASE_URL` must point to an isolated PostgreSQL 16 test database with fixture permissions, migrated through **14**, `dirty=false`. Existing Windows fixtures are `stocksense_recovery_20261020` and `stocksense_recovery_browser_20261020` at `127.0.0.1:55432`; they are stopped, preserved, and must not be recreated/downgraded. In another network namespace, loopback addresses do not automatically reference the Windows server; an administrator must designate the endpoint. Do not expose PostgreSQL globally.
- Separate live-worker integration requires `STOCKSENSE_TEST_WORKER_URL` and a process-local `AI_WORKER_TOKEN`; browser fixtures require their existing opt-in configuration. Never log tokens or substitute live Cognito credentials with a production bypass.
- Prerequisite read-only checks, each bounded at 15s by the existing runner: `go version`, `go env GOOS GOARCH CGO_ENABLED CC`, compiler `--version`. Build/run compatibility is not proved by those metadata checks; the race tests must actually execute.
- Focused regression, 120s outer bound: `go -C services/api test -race ./internal/application -run TestSalesImport -count=1 -timeout=90s -v`. The proposed CSV Go tests currently reside under ignored pending evidence; restore through the normal test-first workflow only after approval, not by deleting prior tests.
- Full regression, 600s outer bound: `go -C services/api test -race ./... -count=1 -timeout=240s -v` with the explicit isolated database URL. All PostgreSQL-required cases must actually run; opt-in skips do not satisfy the gate.
- Browser/live-worker: process-local `GOFLAGS=-race`; existing `scripts/verify_local.py browser --timeout 150 --build-timeout 180 --harness-timeout 5m --playwright-global-timeout-ms 120000`, 540s outer supervisor. Load private `STOCKSENSE_TEST_DATABASE_URL` (owner) and separate `STOCKSENSE_E2E_RUNTIME_DATABASE_URL` (restricted) for the same approved isolated database first; see `local.md`. No owner fallback is allowed. Use the platform-appropriate existing Python interpreter. Browser fixtures are long-lived and separate from ordinary tests.
- Run affected frontend unit/lint/typecheck/build, Go vet/build, contracts/sqlc checks and final preservation/cleanup checks with existing explicit bounds. Do not label the pending import work complete until fresh required results pass.

## Preservation and checkpoint

Raw project-specific event XML/data, AppLocker query summary, policy file hash, access limits and draft hashes are retained at `.local/verify/20261020-security-review/diagnosis.json`. Earlier diagnosis and failed attempts remain unchanged. The separate denied collector invocation is retained, not hidden. No logs were cleared.

Latest verified checkpoint remains product detail maintenance/search: 106 top-level Go/PostgreSQL race passes with two opt-in skips (`20261020T193521-af8e9721`), eight real browser specs and separate live worker (`20261020T193413-31eb0207`), 93 frontend tests, contracts/static checks. These are historical evidence for that checkpoint, **not current passes for pending CSV functionality**. Phases 3/5 remain IN_PROGRESS; phase 10 remains COMPLETED_LOCAL.

Both pending CSV drafts remain in `.local/verify/20261020T194440-2ab4b2f7/pending/`, outside active test discovery. Source modifications, migrations through 14, PostgreSQL development data, TODO, verification records and absent root `readme.md` are preserved. This diagnostic work did not start PostgreSQL, run migrations, install tools, modify system/global environment, launch alternate execution environments, deploy or push.
