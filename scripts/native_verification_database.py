"""Owned disposable PostgreSQL for SQL verification; never accepts a connection URL."""
from __future__ import annotations

import csv
import io
import os
from pathlib import Path
import re
import socket
import subprocess
import time
import uuid

if __package__:
    from .verify_local import ManagedProcess, VerificationError, redact_text, require_ports_available, verification_environment
else:
    from verify_local import ManagedProcess, VerificationError, redact_text, require_ports_available, verification_environment


class NativeVerificationDatabase:
    def __init__(self, root: Path, binary_dir: Path, owner_password: str, runtime_password: str):
        self.root = root.resolve()
        self.binary_dir = binary_dir.resolve()
        self.run_dir = self.root / ".local/verify" / ("native-sql-" + uuid.uuid4().hex)
        self.private_dir = self.run_dir / "private"
        self.data_dir = self.private_dir / "data"
        self.owner_password = owner_password
        self.runtime_password = runtime_password
        self.env = verification_environment(os.environ)
        self.process: ManagedProcess | None = None
        self.port: int | None = None
        self.evidence: dict[str, object] = {"scope": "sql_only_owned_native_database", "ready": False}

    def binary(self, name: str) -> Path:
        return self.binary_dir / (name + (".exe" if os.name == "nt" else ""))

    def redact(self, value: str) -> str:
        return redact_text(value, (self.owner_password, self.runtime_password))

    def command(self, name: str, arguments: list[object], *, env=None, stdin=None, timeout=30):
        try:
            result = subprocess.run([str(value) for value in arguments], input=stdin, env=env or self.env,
                                    cwd=self.run_dir, capture_output=True, text=True, encoding="utf-8",
                                    timeout=timeout, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        except (OSError, subprocess.TimeoutExpired) as error:
            # Exceptions may contain child argv/output; credentials never belong in evidence.
            raise VerificationError(self.redact(f"Native {name} failed: {error}")) from None
        result.stdout, result.stderr = self.redact(result.stdout), self.redact(result.stderr)
        (self.run_dir / (name + ".log")).write_text(result.stdout + result.stderr, encoding="utf-8")
        return result

    def require_success(self, name: str, arguments: list[object], **options):
        result = self.command(name, arguments, **options)
        if result.returncode:
            raise VerificationError(f"Native {name} exited {result.returncode}; see redacted log")
        return result

    def secure_private_directory(self):
        self.private_dir.mkdir(mode=0o700)
        if os.name == "nt":
            result = self.require_success("identity", ["whoami", "/user", "/fo", "csv", "/nh"])
            try:
                sid = next(csv.reader(io.StringIO(result.stdout)))[1]
            except (StopIteration, IndexError):
                raise VerificationError("Cannot determine process SID for private database ACL") from None
            if not re.fullmatch(r"S-1-\d+(?:-\d+)+", sid):
                raise VerificationError("Invalid process SID for private database ACL")
            self.require_success("private-acl", ["icacls", self.private_dir, "/inheritance:r", "/grant:r", f"*{sid}:(OI)(CI)F"])

    def start(self):
        for name in ("initdb", "postgres", "pg_ctl", "pg_isready", "psql"):
            if not self.binary(name).is_file():
                raise VerificationError("Required native PostgreSQL binary is unavailable: " + name)
        if not self.run_dir.resolve().is_relative_to(self.root):
            raise VerificationError("Native database evidence directory escapes the repository")
        self.run_dir.mkdir(parents=True, exist_ok=False)
        self.evidence["run_dir"] = str(self.run_dir.relative_to(self.root))
        self.secure_private_directory()
        password_file = self.private_dir / "initdb-password"
        try:
            with password_file.open("x", encoding="utf-8") as stream:
                stream.write(self.owner_password + "\n")
            self.require_success("initdb", [self.binary("initdb"), "-D", self.data_dir, "-U", "session_b_owner",
                                           "--auth-host=scram-sha-256", "--auth-local=scram-sha-256",
                                           "--encoding=UTF8", "--no-locale", f"--pwfile={password_file}"])
        finally:
            password_file.unlink(missing_ok=True)
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = probe.getsockname()[1]
        require_ports_available([self.port])
        command = [str(self.binary("postgres")), "-D", str(self.data_dir), "-h", "127.0.0.1", "-p", str(self.port)]
        if os.name != "nt":
            command += ["-k", str(self.private_dir)]
        self.process = ManagedProcess("postgres", command, self.run_dir, env=self.env, cwd=self.run_dir,
                                      secrets_to_redact=(self.owner_password, self.runtime_password))
        self.process.start()
        self.evidence.update(pid=self.process.process.pid, port=self.port)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise VerificationError("Owned PostgreSQL exited before readiness; see redacted logs")
            ready = self.command("readiness", [self.binary("pg_isready"), "-h", "127.0.0.1", "-p", self.port,
                                               "-U", "session_b_owner", "-d", "postgres"], timeout=3)
            if ready.returncode == 0:
                break
            time.sleep(0.1)
        else:
            raise VerificationError("Owned PostgreSQL did not become ready within 15 seconds")
        # Verify the actual server's data directory before creating any fixtures.
        identity = self.sql("SHOW data_directory", database="postgres")
        if identity.returncode or Path(identity.stdout.strip()).resolve() != self.data_dir.resolve():
            raise VerificationError("Native PostgreSQL ownership verification failed")
        self.require_success("create-database", [self.binary("psql"), "-X", "--no-password", "-v", "ON_ERROR_STOP=1",
                                                "-c", "CREATE DATABASE session_b_security"],
                             env=self.connection_environment(False, "postgres"))
        self.evidence["ready"] = True

    def connection_environment(self, runtime: bool, database: str):
        return dict(self.env, PGHOST="127.0.0.1", PGPORT=str(self.port), PGDATABASE=database,
                    PGUSER="stocksense_runtime" if runtime else "session_b_owner",
                    PGPASSWORD=self.runtime_password if runtime else self.owner_password,
                    POSTGRES_RUNTIME_PASSWORD=self.runtime_password, PGCONNECT_TIMEOUT="3")

    def sql(self, statement: str, runtime=False, database="session_b_security"):
        if self.process is None or self.process.poll() is not None:
            raise VerificationError("Owned PostgreSQL process is not running")
        return self.command("last-sql", [self.binary("psql"), "-X", "-q", "-At", "--no-password",
                                         "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
                            env=self.connection_environment(runtime, database), stdin=statement)

    def close(self):
        if self.process is None:
            return
        stop_error = None
        try:
            if self.process.process is not None and self.process.poll() is None:
                # Stop only the cluster initialized here, after checking its PID.
                try:
                    pid = int((self.data_dir / "postmaster.pid").read_text(encoding="utf-8").splitlines()[0])
                    if pid != self.process.process.pid:
                        raise VerificationError("Owned PostgreSQL PID does not match its data directory")
                    result = self.command("stop", [self.binary("pg_ctl"), "-D", self.data_dir, "-m", "fast", "-w", "-t", "10", "stop"], timeout=15)
                    self.evidence["graceful_stop"] = result.returncode == 0
                    if result.returncode:
                        stop_error = "Owned PostgreSQL graceful stop failed"
                except (OSError, ValueError, IndexError, VerificationError) as error:
                    stop_error = self.redact(str(error))
        finally:
            # Even a failed graceful stop must close the owned process tree.
            self.process.close()
            self.evidence["owned_process_closed"] = True
        if stop_error:
            raise VerificationError(stop_error)
