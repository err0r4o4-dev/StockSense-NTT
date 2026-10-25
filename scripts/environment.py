"""Local environment preparation and offline checks, without running services.

Runtime loading stays with Compose, Vite and uv --env-file. This utility never
evaluates shell commands, connects to a database/AWS or prints configuration values.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import secrets
from urllib.parse import quote, urlsplit, parse_qs

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    "compose": (".env.example", ".env"),
    "api": ("services/api/.env.example", "services/api/.env.local"),
    "worker": ("services/ai-worker/.env.example", "services/ai-worker/.env.local"),
    "web": ("apps/web/.env.example", "apps/web/.env.development.local"),
    "test": (".env.test.example", ".env.test"),
}
MISSING = "PREPARED — NEEDS VALUES"
LOOPBACK = {"localhost", "127.0.0.1", "::1"}
WORKER_SHARED_KEYS = (
    "AI_EXPLANATION_PROVIDER", "BEDROCK_LIVE_INFERENCE_ENABLED", "AWS_REGION",
    "BEDROCK_MODEL_ID", "BEDROCK_INPUT_USD_PER_MILLION_TOKENS",
    "BEDROCK_OUTPUT_USD_PER_MILLION_TOKENS",
)


def read_env(path: Path) -> dict[str, str]:
    """Read the templates' literal KEY=value subset; fail safely on ambiguous input."""
    values = {}
    for number, source in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        line = source.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not separator or not re.fullmatch(r"[A-Z][A-Z0-9_]*", key) or key in values:
            raise ValueError(f"invalid or duplicate assignment at line {number}")
        if value.startswith(("'", '"')):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError(f"invalid quoting at line {number}")
            value = value[1:-1]
        if any(character in value for character in ("$", "`", "\\", "\x00")):
            raise ValueError(f"use literal values without expansion/escapes at line {number}")
        values[key] = value
    return values


def missing(value: str) -> bool:
    return not value or value.lower().startswith(("replace-", "change-me", "<", "your-"))


def database_url(values: dict[str, str], host: str = "127.0.0.1", port: str | None = None) -> str:
    password = values.get("POSTGRES_PASSWORD", "")
    if missing(password):
        return ""
    user = quote(values.get("POSTGRES_USER", "stocksense"), safe="")
    database = quote(values.get("POSTGRES_DB", "stocksense"), safe="")
    port = port or values.get("POSTGRES_PORT", "5432")
    return f"postgres://{user}:{quote(password, safe='')}@{host}:{port}/{database}?sslmode=disable&connect_timeout=5"


def runtime_database_url(values: dict[str, str], host: str = "127.0.0.1", port: str | None = None) -> str:
    return database_url(dict(values, POSTGRES_USER="stocksense_runtime",
                             POSTGRES_PASSWORD=values.get("POSTGRES_RUNTIME_PASSWORD", "")), host, port)


def prepare(root: Path = ROOT) -> None:
    shared = {}
    for target, (template_name, local_name) in FILES.items():
        template, local = root / template_name, root / local_name
        if not template.exists():
            continue
        if local.exists():
            print(f"PRESERVED {local_name}")
            if target == "compose":
                shared = read_env(local)
            continue
        values = read_env(template)
        if target == "compose":
            for key in ("POSTGRES_PASSWORD", "AI_WORKER_TOKEN", "SESSION_SECRET"):
                values[key] = secrets.token_hex(32)
            if "POSTGRES_RUNTIME_PASSWORD" in values:
                values["POSTGRES_RUNTIME_PASSWORD"] = secrets.token_hex(32)
                values["DATABASE_URL"] = runtime_database_url(values, "db", "5432")
                values["MIGRATION_DATABASE_URL"] = database_url(values, "db", "5432")
            shared = values.copy()
        elif target == "api":
            for key in ("APP_ORIGIN", "SESSION_SECRET", "AI_WORKER_TOKEN", "COGNITO_ISSUER", "COGNITO_CLIENT_ID", "COGNITO_DOMAIN", "COGNITO_REQUIRED_SCOPES"):
                values[key] = shared.get(key, values.get(key, ""))
            # Never propagate the bootstrap/superuser credential into API runtime.
            values["DATABASE_URL"] = runtime_database_url(shared)
        elif target == "worker":
            values["AI_WORKER_TOKEN"] = shared.get("AI_WORKER_TOKEN", "")
            for key in WORKER_SHARED_KEYS:
                values[key] = shared.get(key, values.get(key, ""))
        elif target == "test":
            values["POSTGRES_PASSWORD"] = secrets.token_hex(32)
            values["DATABASE_URL"] = values["STOCKSENSE_TEST_DATABASE_URL"] = database_url(values)
            values["AI_WORKER_TOKEN"] = shared.get("AI_WORKER_TOKEN", "")
        lines = ["# Private local configuration; never commit. See docs/deployment/environment.md.\n"]
        for key, value in values.items():
            # Quotes protect spaces/# in inherited values without shell interpolation.
            delimiter = "'" if "'" not in value else '"'
            if delimiter in value:
                raise ValueError("unsupported quoting in inherited configuration")
            lines.append(f"{key}={delimiter}{value}{delimiter}\n")
        # Exclusive creation preserves existing files even if another process creates one.
        try:
            descriptor = os.open(local, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            print(f"PRESERVED {local_name}")
            if target == "compose":
                shared = read_env(local)
            continue
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
            output.writelines(lines)
        print(f"CREATED {local_name}")


def validate(target: str, values: dict[str, str]) -> list[tuple[str, str]]:
    issues = []

    def invalid(key: str, detail: str) -> None:
        issues.append(("INVALID", f"{key} {detail}"))

    def required(key: str) -> bool:
        if missing(values.get(key, "")):
            issues.append((MISSING, f"{key} is required"))
            return False
        return True

    def port(key: str, default: str) -> None:
        value = values.get(key, default)
        if not value.isascii() or not value.isdigit() or not 1 <= int(value) <= 65535:
            invalid(key, "must be an integer between 1 and 65535")

    def url(key: str, schemes: set[str], local: bool = False, origin: bool = False):
        if not required(key):
            return None
        try:
            parsed = urlsplit(values[key])
            if parsed.scheme not in schemes or not parsed.hostname or parsed.port == 0 or parsed.fragment:
                raise ValueError()
            if local and parsed.hostname not in LOOPBACK:
                raise ValueError()
            if origin and (parsed.username or parsed.password or parsed.path or parsed.query):
                raise ValueError()
            if parsed.scheme in {"postgres", "postgresql"} and set(parse_qs(parsed.query)) - {"sslmode", "connect_timeout", "application_name"}:
                raise ValueError()
            return parsed
        except ValueError:
            invalid(key, "has an invalid URL for this local configuration")
            return None

    for key in values:
        if key.startswith("VITE_"):
            invalid(key, "is not consumed by current frontend source; remove client-exposed values")
    if target == "web":
        url("API_PROXY_TARGET", {"http", "https"}, local=True, origin=True)
        return issues
    if target == "worker":
        required("AI_WORKER_TOKEN")
        port("PORT", "8090")
        if values.get("HOST") not in LOOPBACK:
            invalid("HOST", "must bind to loopback for native development")
        return issues
    if target == "test":
        parsed = url("STOCKSENSE_TEST_DATABASE_URL", {"postgres", "postgresql"}, local=True)
        if parsed:
            query = parse_qs(parsed.query)
            if parsed.path != "/stocksense_env_test" or parsed.port != 55433 or set(query) - {"sslmode", "connect_timeout"}:
                invalid("STOCKSENSE_TEST_DATABASE_URL", "must use dedicated loopback port 55433/database stocksense_env_test without connection overrides")
        if values.get("DATABASE_URL") != values.get("STOCKSENSE_TEST_DATABASE_URL"):
            invalid("DATABASE_URL", "must equal the isolated STOCKSENSE_TEST_DATABASE_URL")
        worker = values.get("STOCKSENSE_TEST_WORKER_URL", "")
        if worker:
            url("STOCKSENSE_TEST_WORKER_URL", {"http"}, local=True, origin=True)
            required("AI_WORKER_TOKEN")
        return issues

    if values.get("APP_ENV") != "development":
        invalid("APP_ENV", "must be development in these local-only files")
    url("APP_ORIGIN", {"http", "https"}, local=True, origin=True)
    for key in ("SESSION_SECRET", "AI_WORKER_TOKEN"):
        if required(key) and len(values[key]) < 32:
            invalid(key, "must contain at least 32 characters in local configuration")
    issuer = url("COGNITO_ISSUER", {"https"})
    if issuer and not re.fullmatch(r"cognito-idp\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?", issuer.hostname or ""):
        invalid("COGNITO_ISSUER", "must be a real Cognito user-pool issuer")
    if issuer and (not re.fullmatch(r"/[a-z0-9-]+_[A-Za-z0-9]+", issuer.path) or issuer.query or issuer.username or issuer.password):
        invalid("COGNITO_ISSUER", "must include the actual user pool ID and no URL overrides")
    required("COGNITO_CLIENT_ID")
    url("COGNITO_DOMAIN", {"https"}, origin=True)
    if target == "api":
        port("PORT", "8080")
        runtime = url("DATABASE_URL", {"postgres", "postgresql"}, local=True)
        if runtime and runtime.username in {"postgres", "stocksense", "stocksense-dev"}:
            invalid("DATABASE_URL", "must use a provisioned restricted runtime role; startup verifies effective privileges")
        url("AI_WORKER_URL", {"http"}, local=True, origin=True)
    else:
        required("POSTGRES_PASSWORD")
        for key, default in (("POSTGRES_PORT", "5432"), ("WEB_PORT", "5173"), ("AI_WORKER_PORT", "8090")):
            port(key, default)
        connections = {}
        for key in ("DATABASE_URL", "MIGRATION_DATABASE_URL"):
            parsed = url(key, {"postgres", "postgresql"})
            if parsed:
                connections[key] = parsed
                if parsed.hostname not in LOOPBACK | {"db"}:
                    invalid(key, "must not target an external database from local Compose")
        runtime = connections.get("DATABASE_URL")
        migration = connections.get("MIGRATION_DATABASE_URL")
        if runtime and (not runtime.username or runtime.username in {"postgres", values.get("POSTGRES_USER", "stocksense")} or (migration and runtime.username == migration.username)):
            invalid("DATABASE_URL", "must use a different restricted role from migration/bootstrap credentials")
    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "check"))
    parser.add_argument("--target", choices=tuple(FILES))
    parser.add_argument("--process", action="store_true", help="check effective environment loaded by uv/Compose, not file contents")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare()
        return 0
    if args.process and not args.target:
        parser.error("--process requires --target")
    issues_found = []
    for target in ([args.target] if args.target else FILES):
        try:
            values = dict(os.environ) if args.process else read_env(ROOT / FILES[target][1])
            issues = validate(target, values)
        except FileNotFoundError:
            issues = [(MISSING, "local file is missing; run prepare")]
        except (ValueError, OSError):
            issues = [("INVALID", "cannot safely parse local configuration; values are suppressed")]
        print(f"{target}: {'CONFIGURED (offline checks only)' if not issues else 'configuration incomplete'}")
        for status, message in issues:
            print(f"  {status}: {message}")
        issues_found.extend(issues)
    return 1 if any(status == "INVALID" for status, _ in issues_found) else 2 if issues_found else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError):
        print("INVALID: operation stopped; existing files preserved and values suppressed")
        raise SystemExit(1)
