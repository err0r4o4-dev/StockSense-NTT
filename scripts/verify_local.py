"""Run bounded local verification commands without leaving service processes behind.

The runner is intentionally dependency-free so it can supervise the Go fixture,
Python worker, and Playwright from a clean Windows checkout.
"""

from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import math
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
from typing import Iterable, Mapping
from urllib.error import URLError
from urllib.parse import parse_qsl, unquote, urlsplit
from urllib.request import urlopen
import uuid


EXIT_OK = 0
EXIT_FAILED = 1
EXIT_TIMEOUT = 124
EXIT_READINESS = 125
EXIT_CONFIGURATION = 2
CREATE_SUSPENDED = 0x00000004
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
JOBOBJECT_EXTENDED_LIMIT_INFORMATION = 9


class VerificationError(RuntimeError):
    """A safe precondition for local verification was not met."""


def utc_now() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def write_evidence(run_dir: Path, **values: object) -> None:
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "evidence.json").write_text(json.dumps(values, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def redact_file(path: Path, secrets_to_redact: Iterable[str]) -> None:
    if not path.exists():
        return
    path.write_text(redact_text(path.read_text(encoding="utf-8", errors="replace"), secrets_to_redact), encoding="utf-8")


def redact_text(text: str, secrets_to_redact: Iterable[str]) -> str:
    for value in secrets_to_redact:
        if value:
            text = text.replace(value, "[REDACTED]")
    return text


def require_ports_available(ports: Iterable[int]) -> None:
    for port in ports:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            if os.name == "nt":
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError as error:
                raise VerificationError(f"required local port {port} is already occupied") from error


class WindowsJob:
    """Own a Windows process tree; closing the job terminates all its members."""

    def __init__(self) -> None:
        self.handle: int | None = None
        if os.name != "nt":
            return
        kernel32 = ctypes.windll.kernel32
        kernel32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
        kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, wintypes.INT, wintypes.LPVOID, wintypes.DWORD]
        kernel32.SetInformationJobObject.restype = wintypes.BOOL
        kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        handle = kernel32.CreateJobObjectW(None, None)
        if not handle:
            raise ctypes.WinError()
        class BasicLimit(ctypes.Structure):
            _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", ctypes.c_uint32), ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", ctypes.c_uint32), ("Affinity", ctypes.c_size_t), ("PriorityClass", ctypes.c_uint32), ("SchedulingClass", ctypes.c_uint32)]

        class IoCounters(ctypes.Structure):
            _fields_ = [("ReadOperationCount", ctypes.c_uint64), ("WriteOperationCount", ctypes.c_uint64), ("OtherOperationCount", ctypes.c_uint64), ("ReadTransferCount", ctypes.c_uint64), ("WriteTransferCount", ctypes.c_uint64), ("OtherTransferCount", ctypes.c_uint64)]

        class Limits(ctypes.Structure):
            _fields_ = [("BasicLimitInformation", BasicLimit), ("IoInfo", IoCounters), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

        limits = Limits()
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not kernel32.SetInformationJobObject(handle, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, ctypes.byref(limits), ctypes.sizeof(limits)):
            kernel32.CloseHandle(handle)
            raise ctypes.WinError()
        self.handle = handle

    def assign(self, process_handle: int) -> bool:
        if self.handle is None:
            return False
        assigned = ctypes.windll.kernel32.AssignProcessToJobObject(self.handle, process_handle)
        return bool(assigned)

    def close(self) -> None:
        if self.handle is not None:
            if not ctypes.windll.kernel32.CloseHandle(self.handle):
                raise ctypes.WinError()
            self.handle = None


def resume_windows_process(process: subprocess.Popen[object]) -> None:
    if os.name != "nt":
        return
    ntdll = ctypes.windll.ntdll
    ntdll.NtResumeProcess.argtypes = [wintypes.HANDLE]
    ntdll.NtResumeProcess.restype = ctypes.c_long
    status = ntdll.NtResumeProcess(process._handle)  # type: ignore[attr-defined]
    if status != 0:
        raise OSError(f"NtResumeProcess failed with status {status}")


@dataclass
class ManagedProcess:
    name: str
    command: list[str]
    run_dir: Path
    env: Mapping[str, str] | None = None
    cwd: Path | None = None
    secrets_to_redact: tuple[str, ...] = ()
    process: subprocess.Popen[object] | None = None
    job: WindowsJob | None = None
    stdout_path: Path | None = None
    stderr_path: Path | None = None
    started_at: str | None = None

    def start(self) -> None:
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.stdout_path = self.run_dir / f"{self.name}.stdout.log"
        self.stderr_path = self.run_dir / f"{self.name}.stderr.log"
        stdout = self.stdout_path.open("w", encoding="utf-8")
        stderr = self.stderr_path.open("w", encoding="utf-8")
        flags = 0
        options: dict[str, object] = {"cwd": str(self.cwd or self.run_dir), "env": self.env, "stdout": stdout, "stderr": stderr, "text": True, "close_fds": True}
        if os.name == "nt":
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | CREATE_SUSPENDED
            options["creationflags"] = flags
        else:
            options["start_new_session"] = True
        try:
            self.process = subprocess.Popen(self.command, **options)  # type: ignore[arg-type]
            self.started_at = utc_now()
            if os.name == "nt":
                self.job = WindowsJob()
                if not self.job.assign(self.process._handle):  # type: ignore[attr-defined]
                    raise VerificationError(f"could not assign {self.name} to its Windows job")
                resume_windows_process(self.process)
        except BaseException:
            if self.job is not None:
                self.job.close()
                self.job = None
            if self.process is not None and self.process.poll() is None:
                self.process.kill()
                self.process.wait(timeout=2)
            raise
        finally:
            stdout.close()
            stderr.close()

    def poll(self) -> int | None:
        return None if self.process is None else self.process.poll()

    def wait_ready(self, url: str, timeout_seconds: float) -> None:
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            code = self.poll()
            if code is not None:
                raise VerificationError(f"{self.name} exited before readiness with code {code}")
            try:
                with urlopen(url, timeout=min(1, max(0.1, deadline - time.monotonic()))) as response:
                    if 200 <= response.status < 400:
                        return
            except (OSError, URLError):
                time.sleep(0.05)
        raise VerificationError(f"{self.name} did not become ready within {timeout_seconds:g} seconds")

    def close(self) -> None:
        errors: list[str] = []
        if self.job is not None:
            try:
                self.job.close()
                self.job = None
            except OSError as error:
                errors.append(f"{self.name} Job Object close failed: {error}")
        elif self.process is not None and self.process.poll() is None:
            if os.name == "nt":
                killed = subprocess.run(["taskkill", "/PID", str(self.process.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
                if killed.returncode:
                    errors.append(f"{self.name} fallback process-tree termination failed")
            else:
                os.killpg(os.getpgid(self.process.pid), 9)
        if self.process is not None:
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                errors.append(f"{self.name} did not exit within 2 seconds")
        for path in (self.stdout_path, self.stderr_path):
            if path is not None:
                redact_file(path, self.secrets_to_redact)
        if errors:
            raise VerificationError("; ".join(errors))


def close_processes(processes: Iterable[ManagedProcess]) -> list[str]:
    errors: list[str] = []
    for process in processes:
        try:
            process.close()
        except VerificationError as error:
            errors.append(str(error))
    return errors


def result_after_cleanup(result_code: int, cleanup_errors: list[str]) -> int:
    return EXIT_FAILED if cleanup_errors else result_code


def run_command(*, name: str, command: list[str], run_dir: Path, timeout_seconds: float, ready_url: str | None = None, ready_timeout_seconds: float | None = None, env: Mapping[str, str] | None = None, cwd: Path | None = None, secrets_to_redact: tuple[str, ...] = (), evidence_filename: str = "evidence.json") -> subprocess.CompletedProcess[str]:
    started = time.monotonic()
    managed = ManagedProcess(name, command, run_dir, env, cwd, secrets_to_redact)
    status = "failed"
    exit_code = EXIT_FAILED
    try:
        managed.start()
        if ready_url:
            managed.wait_ready(ready_url, ready_timeout_seconds or timeout_seconds)
            status, exit_code = "passed", EXIT_OK
        else:
            assert managed.process is not None
            try:
                exit_code = managed.process.wait(timeout=timeout_seconds)
                status = "passed" if exit_code == 0 else "failed"
            except subprocess.TimeoutExpired:
                status, exit_code = "timed_out", EXIT_TIMEOUT
    except (OSError, VerificationError) as error:
        status = "readiness_failed" if ready_url else "failed"
        exit_code = EXIT_READINESS if ready_url else EXIT_FAILED
        with (run_dir / f"{name}.stderr.log").open("a", encoding="utf-8") as stderr:
            stderr.write(f"runner: {error}\n")
    finally:
        cleanup_error: str | None = None
        try:
            managed.close()
        except VerificationError as error:
            cleanup_error = redact_text(str(error), secrets_to_redact)
            status, exit_code = "cleanup_failed", EXIT_FAILED
        values = {"name": name, "pid": managed.process.pid if managed.process else None, "status": status, "exit_code": exit_code, "started_at": managed.started_at, "finished_at": utc_now(), "duration_seconds": round(time.monotonic() - started, 3), "ready_url": ready_url}
        if cleanup_error:
            values["error"] = cleanup_error
        (run_dir / evidence_filename).write_text(json.dumps(values, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return subprocess.CompletedProcess(command, exit_code, "", "")


def local_database_url(value: str) -> str:
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as error:
        raise VerificationError("--database-url must use a valid PostgreSQL port") from error
    if parsed.scheme not in {"postgres", "postgresql"} or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise VerificationError("--database-url must use a loopback PostgreSQL host")
    if port is not None and not 1 <= port <= 65_535:
        raise VerificationError("--database-url must use a valid PostgreSQL port")
    if parsed.fragment:
        raise VerificationError("--database-url must not include a fragment")
    database_name = unquote(parsed.path.lstrip("/"))
    if not database_name or "/" in database_name or "\\" in database_name:
        raise VerificationError("--database-url must contain one database name")
    allowed_query = {"sslmode", "connect_timeout", "application_name"}
    for key, query_value in parse_qsl(parsed.query, keep_blank_values=True):
        if key not in allowed_query:
            raise VerificationError("--database-url contains an unsupported connection override")
        if key == "sslmode" and query_value not in {"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}:
            raise VerificationError("--database-url has an invalid sslmode")
        if key == "connect_timeout" and (not query_value.isdecimal() or int(query_value) < 1):
            raise VerificationError("--database-url has an invalid connect_timeout")
    allowed_prefixes = ("stocksense_e2e_", "stocksense_recovery_", "stocksense_test_", "stocksense_fixture_")
    if database_name not in allowed_prefixes and not database_name.startswith(allowed_prefixes):
        raise VerificationError("--database-url must name a dedicated stocksense E2E, recovery, test, or fixture database")
    if any(word in database_name.lower() for word in ("prod", "production", "primary", "live")):
        raise VerificationError("--database-url must not target a production-like database")
    return value


def runtime_database_url(value: str, owner_url: str) -> str:
    if not value:
        raise VerificationError("STOCKSENSE_E2E_RUNTIME_DATABASE_URL is required; owner fallback is forbidden")
    try:
        runtime = urlsplit(local_database_url(value))
        owner = urlsplit(local_database_url(owner_url))
        if (runtime.hostname, runtime.port or 5432, unquote(runtime.path)) != (owner.hostname, owner.port or 5432, unquote(owner.path)):
            raise VerificationError("runtime and owner URLs must target the same isolated host, port and database")
        if not all((runtime.username, runtime.password, owner.username, owner.password)):
            raise VerificationError("runtime and owner URLs require explicit usernames and passwords")
        if unquote(runtime.username) == unquote(owner.username) or unquote(runtime.password) == unquote(owner.password):
            raise VerificationError("runtime and owner must use different login roles and passwords")
    except ValueError as error:
        raise VerificationError("invalid isolated database connection URL") from error
    return value


def database_secrets(*urls: str) -> tuple[str, ...]:
    values = list(urls)
    for url in urls:
        password = urlsplit(url).password
        if password:
            values.extend((password, unquote(password)))
    return tuple(values)


def verification_environment(base_env: Mapping[str, str]) -> dict[str, str]:
    # Never inherit an unrelated/shared database, libpq override or fixture secret.
    return {name: value for name, value in base_env.items()
            if not name.upper().startswith("PG") and not name.upper().endswith("DATABASE_URL")
            and name.upper() not in {"STOCKSENSE_E2E", "STOCKSENSE_TEST_WORKER_URL", "AI_WORKER_TOKEN", "REAL_E2E"}}


def live_worker_check_command() -> list[str]:
    return ["go", "test", "./internal/application", "-run=^TestLiveWorkerForecastRiskAndRecommendations$", "-count=1", "-timeout=90s"]


def playwright_command(run_dir: Path, global_timeout_ms: int) -> list[str]:
    return ["npm.cmd", "run", "test:e2e", "--workspace", "@stocksense/web", "--", "--workers=1", f"--global-timeout={global_timeout_ms}", "--output", str(run_dir / "playwright-results")]


def vite_command(repo_root: Path, port: int) -> list[str]:
    return ["node", str(repo_root / "node_modules" / "vite" / "bin" / "vite.js"), "--host", "127.0.0.1", "--port", str(port), "--strictPort"]


def playwright_environment(base_env: Mapping[str, str]) -> dict[str, str]:
    return dict(base_env) | {"REAL_E2E": "1", "PLAYWRIGHT_BASE_URL": "http://127.0.0.1:4175", "PLAYWRIGHT_SKIP_WEBSERVER": "1"}


def generic_command_cwd() -> Path:
    return Path(__file__).resolve().parent.parent


def make_run_dir(repo_root: Path) -> Path:
    path = repo_root / ".local" / "verify" / f"{datetime.now().strftime('%Y%m%dT%H%M%S')}-{uuid.uuid4().hex[:8]}"
    path.mkdir(parents=True)
    return path


def web_ui_environment(base_env: Mapping[str, str], port: int = 4175) -> dict[str, str]:
    return playwright_environment(verification_environment(base_env)) | {"REAL_E2E": "0", "API_PROXY_TARGET": "http://127.0.0.1:0", "PLAYWRIGHT_BASE_URL": f"http://127.0.0.1:{port}"}

def web_ui(args: argparse.Namespace) -> int:
    repo_root = generic_command_cwd()
    run_dir = make_run_dir(repo_root)
    port = getattr(args, "port", 4175)
    try:
        if type(port) is not int or not 1 <= port <= 65535:
            raise VerificationError("Web UI port must be an integer between 1 and 65535")
        if any(not math.isfinite(timeout) or timeout <= 0 or timeout > 3600 for timeout in (args.timeout, args.build_timeout, args.ready_timeout)):
            raise VerificationError("Web UI timeouts must be finite values greater than zero and at most 3600 seconds")
        for spec in args.spec:
            if spec not in {"login.spec.ts", "sales-import.spec.ts", "dashboard-bundle.spec.ts", "account-settings.spec.ts", "audit-trail.spec.ts", "inventory-ledger.spec.ts", "workflow-quantities.spec.ts", "catalog-create.spec.ts", "catalog-edit.spec.ts", "catalog-directory.spec.ts", "stock-alerts.spec.ts"} or not (repo_root / "apps" / "web" / "e2e" / spec).is_file():
                raise VerificationError("--spec must name a reviewed presentation spec: login.spec.ts, sales-import.spec.ts, dashboard-bundle.spec.ts, account-settings.spec.ts, audit-trail.spec.ts, inventory-ledger.spec.ts, workflow-quantities.spec.ts, catalog-create.spec.ts, catalog-edit.spec.ts, catalog-directory.spec.ts or stock-alerts.spec.ts")
        require_ports_available([port])
    except VerificationError as error:
        write_evidence(run_dir, mode="web-ui", scope="presentation_only_no_backend_acceptance", status="configuration_failed", exit_code=EXIT_CONFIGURATION, error=str(error), finished_at=utc_now())
        print(f"verification evidence: {run_dir}")
        return EXIT_CONFIGURATION
    environment = web_ui_environment(os.environ, port)
    vite = ManagedProcess("vite", vite_command(repo_root, port), run_dir, environment, repo_root / "apps" / "web")
    result_code = EXIT_FAILED
    failure_detail: str | None = None
    try:
        build = run_command(name="build-web", command=["npm.cmd", "run", "build", "--workspace", "@stocksense/web"], run_dir=run_dir, timeout_seconds=args.build_timeout, env=environment, cwd=repo_root, evidence_filename="build-web.evidence.json")
        result_code = build.returncode
        if result_code == EXIT_OK:
            result_code = EXIT_FAILED
            vite.start()
            vite.wait_ready(f"http://127.0.0.1:{port}", args.ready_timeout)
            command = ["node", str(repo_root / "node_modules" / "@playwright" / "test" / "cli.js"), "test", "--config", str(repo_root / "apps" / "web" / "playwright.config.ts"), *args.spec, "--workers=1", f"--global-timeout={int(args.timeout * 1000)}", "--output", str(run_dir / "playwright-results")]
            result = run_command(name="playwright", command=command, run_dir=run_dir, timeout_seconds=args.timeout, env=environment, cwd=repo_root, evidence_filename="playwright.evidence.json")
            result_code = result.returncode
    except (OSError, VerificationError) as error:
        result_code = EXIT_READINESS
        failure_detail = str(error)
    finally:
        cleanup_errors = close_processes((vite,))
        result_code = result_after_cleanup(result_code, cleanup_errors)
        details = "; ".join(part for part in (failure_detail, *cleanup_errors) if part)
        write_evidence(run_dir, mode="web-ui", scope="presentation_only_no_backend_acceptance", specs=args.spec, port=port, status="passed" if result_code == EXIT_OK else "failed", exit_code=result_code, error=details or None, vite_pid=vite.process.pid if vite.process else None, finished_at=utc_now())
        print(f"verification evidence: {run_dir}")
    return result_code

def browser(args: argparse.Namespace) -> int:
    repo_root = Path(__file__).resolve().parent.parent
    run_dir = make_run_dir(repo_root)
    try:
        database_url = local_database_url(args.database_url or "")
        runtime_url = runtime_database_url(os.environ.get("STOCKSENSE_E2E_RUNTIME_DATABASE_URL", ""), database_url)
        require_ports_available([8092, 8080, 9091, 4175])
    except VerificationError as error:
        write_evidence(run_dir, mode="browser", status="configuration_failed", exit_code=EXIT_CONFIGURATION, error=str(error), finished_at=utc_now())
        print(f"verification evidence: {run_dir}")
        return EXIT_CONFIGURATION
    token = secrets.token_urlsafe(32)
    redactions = (token, *database_secrets(database_url, runtime_url))
    base_env = verification_environment(os.environ) | {"GOCACHE": str(repo_root / ".local" / "go-build"), "API_PROXY_TARGET": "http://127.0.0.1:8080"}
    worker_access = {"STOCKSENSE_TEST_WORKER_URL": "http://127.0.0.1:8092", "AI_WORKER_TOKEN": token}
    owner_env = base_env | worker_access | {"STOCKSENSE_TEST_DATABASE_URL": database_url}
    harness_env = base_env | worker_access | {"STOCKSENSE_E2E": "1", "STOCKSENSE_E2E_RUNTIME_DATABASE_URL": runtime_url}
    worker_env = base_env | {"AI_WORKER_TOKEN": token, "HOST": "127.0.0.1", "PORT": "8092", "PYTHONPATH": str(repo_root / "services" / "ai-worker" / "src")}
    worker = ManagedProcess("worker", [str(repo_root / "services" / "ai-worker" / ".venv" / "Scripts" / "python.exe"), "-m", "ai_worker.server"], run_dir, worker_env, None, redactions)
    harness = ManagedProcess("harness", [str(run_dir / "harness.exe"), "-test.run=^TestBrowserFixture$", f"-test.timeout={args.harness_timeout}"], run_dir, harness_env, None, redactions)
    vite = ManagedProcess("vite", vite_command(repo_root, 4175), run_dir, base_env, repo_root / "apps" / "web", redactions)
    result_code = EXIT_FAILED
    failure_detail: str | None = None
    try:
        compile_result = run_command(name="build-harness", command=["go", "test", "-c", "./tests/e2e", "-o", str(run_dir / "harness.exe")], run_dir=run_dir, timeout_seconds=args.build_timeout, env=base_env, cwd=repo_root / "services" / "api", secrets_to_redact=redactions, evidence_filename="build-harness.evidence.json")
        if compile_result.returncode:
            result_code = compile_result.returncode
        else:
            worker.start()
            worker.wait_ready("http://127.0.0.1:8092/healthz", args.ready_timeout)
            worker_check = run_command(name="live-worker", command=live_worker_check_command(), run_dir=run_dir, timeout_seconds=95, env=owner_env, cwd=repo_root / "services" / "api", secrets_to_redact=redactions, evidence_filename="live-worker.evidence.json")
            if worker_check.returncode:
                result_code = worker_check.returncode
            else:
                harness.start()
                harness.wait_ready("http://127.0.0.1:8080/healthz", args.ready_timeout)
                build_result = run_command(name="build-web", command=["npm.cmd", "run", "build", "--workspace", "@stocksense/web"], run_dir=run_dir, timeout_seconds=args.build_timeout, env=base_env, cwd=repo_root, secrets_to_redact=redactions, evidence_filename="build-web.evidence.json")
                if build_result.returncode:
                    result_code = build_result.returncode
                else:
                    vite.start()
                    vite.wait_ready("http://127.0.0.1:4175", args.ready_timeout)
                    play_env = playwright_environment(base_env)
                    result = run_command(name="playwright", command=playwright_command(run_dir, args.playwright_global_timeout_ms), run_dir=run_dir, timeout_seconds=args.timeout, env=play_env, cwd=repo_root, secrets_to_redact=redactions, evidence_filename="playwright.evidence.json")
                    result_code = result.returncode
    except VerificationError as error:
        result_code = EXIT_READINESS
        failure_detail = redact_text(str(error), redactions)
    except Exception as error:
        result_code = EXIT_FAILED
        failure_detail = redact_text(str(error), redactions)
    finally:
        cleanup_errors = close_processes((vite, harness, worker))
        result_code = result_after_cleanup(result_code, cleanup_errors)
        if cleanup_errors:
            cleanup_detail = redact_text("; ".join(cleanup_errors), redactions)
            failure_detail = "; ".join(part for part in (failure_detail, cleanup_detail) if part)
        evidence_values: dict[str, object] = {
            "mode": "browser",
            "status": "passed" if result_code == EXIT_OK else "failed",
            "exit_code": result_code,
            "finished_at": utc_now(),
            "processes": {
                "worker": {"pid": worker.process.pid if worker.process else None, "stdout": "worker.stdout.log", "stderr": "worker.stderr.log"},
                "harness": {"pid": harness.process.pid if harness.process else None, "stdout": "harness.stdout.log", "stderr": "harness.stderr.log"},
                "vite": {"pid": vite.process.pid if vite.process else None, "stdout": "vite.stdout.log", "stderr": "vite.stderr.log"},
                "playwright": {"stdout": "playwright.stdout.log", "stderr": "playwright.stderr.log"},
            },
        }
        if failure_detail:
            evidence_values["error"] = failure_detail
        write_evidence(run_dir, **evidence_values)
        print(f"verification evidence: {run_dir}")
    return result_code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="mode", required=True)
    command = subparsers.add_parser("command", help="run any finite command with captured evidence")
    command.add_argument("--name", default="command")
    command.add_argument("--timeout", type=float, required=True)
    command.add_argument("--ready-url")
    command.add_argument("--ready-timeout", type=float)
    command.add_argument("command", nargs=argparse.REMAINDER)
    web_parser = subparsers.add_parser("web-ui", help="verify named presentation-only browser specs without starting Go, worker or database fixtures")
    web_parser.add_argument("--spec", action="append", required=True)
    web_parser.add_argument("--port", type=int, default=4175, help="loopback Vite port owned by this run (default: 4175)")
    web_parser.add_argument("--timeout", type=float, default=90)
    web_parser.add_argument("--build-timeout", type=float, default=120)
    web_parser.add_argument("--ready-timeout", type=float, default=30)
    browser_parser = subparsers.add_parser("browser", help="run the local worker, Go fixture, and Playwright")
    browser_parser.add_argument("--database-url", default=os.environ.get("STOCKSENSE_TEST_DATABASE_URL"), help="isolated owner URL; prefer private STOCKSENSE_TEST_DATABASE_URL environment input")
    browser_parser.add_argument("--timeout", type=float, default=900)
    browser_parser.add_argument("--ready-timeout", type=float, default=30)
    browser_parser.add_argument("--build-timeout", type=float, default=120)
    browser_parser.add_argument("--harness-timeout", default="20m")
    browser_parser.add_argument("--playwright-global-timeout-ms", type=int, default=840000)
    args = parser.parse_args(argv)
    if args.mode == "web-ui":
        return web_ui(args)
    if args.mode == "command":
        if args.command[:1] == ["--"]:
            args.command = args.command[1:]
        if not args.command:
            parser.error("command mode requires a command after --")
        run_dir = make_run_dir(Path(__file__).resolve().parent.parent)
        return run_command(name=args.name, command=args.command, run_dir=run_dir, timeout_seconds=args.timeout, ready_url=args.ready_url, ready_timeout_seconds=args.ready_timeout, cwd=generic_command_cwd()).returncode
    return browser(args)


if __name__ == "__main__":
    raise SystemExit(main())
