"""Disposable PostgreSQL SQL regressions. Never connects to an existing database.

Docker uses an installed image, no pull/host ports/volumes/network. Opt-in native
execution starts a new owned loopback cluster; it never accepts an existing URL.
This tests SQL/grants, NOT Go orchestration, branch RBAC or Cognito authentication.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import time
import uuid

DOCKER_DEFAULT = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs/DockerDesktop/resources/bin/docker.exe"


def verify_product_category(root, expect, scoped, organization, foreign_organization, report):
    source = root / "services/api/internal/application/product_directory.go"
    if source.exists():
        match = re.search(r"const productDirectoryQuery = `([^`]+)`", source.read_text(encoding="utf-8"))
        if not match:
            raise AssertionError("Product query must be a single static SQL literal")
        query = match[1]
    else:
        source = root / "services/api/internal/application/catalog.go"
        match = re.search(r'session\.list\(("SELECT \* FROM products[^\"]+")', source.read_text(encoding="utf-8"))
        if not match:
            raise AssertionError("Product baseline query unavailable")
        query = json.loads(match[1])
    report["product_query_source"] = {"file": str(source.relative_to(root)), "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "sql_sha256": hashlib.sha256(query.encode()).hexdigest()}
    c1, c2, empty, foreign = [f"91000000-0000-4000-8000-{index:012d}" for index in range(1, 5)]
    ids = [f"92000000-0000-4000-8000-{index:012d}" for index in range(1, 7)]
    expect("product category fixtures", f"""
      INSERT INTO product_categories(id,organization_id,name) VALUES
        ('{c1}','{organization}','Category one'),('{c2}','{organization}','Category two'),
        ('{empty}','{organization}','Empty category'),('{foreign}','{foreign_organization}','Category one');
      INSERT INTO products(id,organization_id,sku,name,category_id) VALUES
        ('{ids[0]}','{organization}','ZCAT-01','First','{c1}'),
        ('{ids[1]}','{organization}','ZCAT-02','Second','{c2}'),
        ('{ids[2]}','{organization}','ZCAT-03','Third','{c1}'),
        ('{ids[3]}','{organization}','ZCAT-04','Fourth',NULL),
        ('{ids[4]}','{organization}','ZCAT-05','Fifth',NULL),
        ('{ids[5]}','{foreign_organization}','ZCAT-01','First','{foreign}');
    """)

    def search(label, expected, category=None, uncategorized=False, term="ZCAT-", limit=21, offset=0, context=organization, target=organization):
        quote = lambda value: "'" + value.replace("'", "''") + "'"
        if "$7" in query:
            types = "uuid,text,uuid,boolean,text,int,int"
            category_sql = quote(category) if category else "NULL"
            arguments = f"'{target}',{quote(term)},{category_sql},{str(uncategorized).lower()},'active',{limit},{offset}"
        elif "$6" in query:
            types = "uuid,text,uuid,boolean,int,int"
            category_sql = quote(category) if category else "NULL"
            arguments = f"'{target}',{quote(term)},{category_sql},{str(uncategorized).lower()},{limit},{offset}"
        else:
            types, arguments = "uuid,text,int,int", f"'{target}',{quote(term)},{limit},{offset}"
        statement = f"PREPARE product_category_check({types}) AS SELECT coalesce(string_agg(id::text,',' ORDER BY sku,id),'EMPTY') FROM ({query}) AS product_rows; EXECUTE product_category_check({arguments}); DEALLOCATE product_category_check"
        expect(label, scoped(statement, context), ",".join(expected) or "EMPTY", runtime=True)

    search("product omitted category preserves all", ids[:5])
    search("product category filters before paging", [ids[0], ids[2]], category=c1)
    search("product category first page", [ids[0]], category=c1, limit=1)
    search("product category second page", [ids[2]], category=c1, limit=1, offset=1)
    search("product category exhausted page", [], category=c1, limit=1, offset=2)
    search("product category combined with SKU search", [ids[2]], category=c1, term="03")
    search("product category combined with name search", [ids[2]], category=c1, term="tHiRd")
    search("product search preserves existing wildcard semantics", [ids[0], ids[2]], category=c1, term="ZCAT-0_")
    search("product uncategorized", ids[3:5], uncategorized=True)
    search("product uncategorized second page", [ids[4]], uncategorized=True, limit=1, offset=1)
    search("product empty category", [], category=empty)
    search("product unknown category", [], category="91000000-0000-4000-8000-999999999999")
    search("product foreign category reveals no records", [], category=foreign)
    search("product missing tenant context", [], category=c1, context=None)
    search("product foreign target denied by RLS", [], category=foreign, target=foreign_organization)
    search("product foreign context sees only own category", [ids[5]], category=foreign, context=foreign_organization, target=foreign_organization)
    expect("product filtering does not mutate operational records", "SELECT (SELECT count(*) FROM inventory_balances)+(SELECT count(*) FROM inventory_movements)+(SELECT count(*) FROM audit_events)+(SELECT count(*) FROM outbox_events)", "0")


def verify_supplier_search(root, expect, scoped, organization, foreign_organization, report):
    source = root / "services/api/internal/application/supplier_directory.go"
    if source.exists():
        match = re.search(r"const supplierDirectoryQuery = `([^`]+)`", source.read_text(encoding="utf-8"))
        if not match:
            raise AssertionError("Supplier query must be a single static SQL literal for this SQL-only verifier")
        query = match[1]
    else:
        # Preserve a reproducible pre-feature baseline: the old query ignores search.
        source = root / "services/api/internal/application/catalog.go"
        match = re.search(r'session\.list\(("SELECT \* FROM suppliers[^\"]+")', source.read_text(encoding="utf-8"))
        if not match:
            raise AssertionError("Supplier baseline query unavailable")
        query = json.loads(match[1])
    report["supplier_query_source"] = {"file": str(source.relative_to(root)), "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "sql_sha256": hashlib.sha256(query.encode()).hexdigest()}
    ids = [f"90000000-0000-4000-8000-{index:012d}" for index in range(1, 7)]
    names = ["Alpha Supplier", "Beta Supplier", "Beta Supplier", "Literal \\%_ Vendor", "Thai ไทย Supply", "Beta Supplier"]
    quote = lambda value: "'" + value.replace("'", "''") + "'"
    values = ",".join(f"('{identity}','{organization if index < 5 else foreign_organization}',{quote(name)},0)" for index, (identity, name) in enumerate(zip(ids, names)))
    expect("supplier search fixtures", "INSERT INTO suppliers(id,organization_id,name,lead_time_days) VALUES " + values)

    def search(label, term, expected, limit=21, offset=0, context=organization, target=organization):
        # Exercise the extracted production SQL, not an equivalent reimplementation.
        # Baseline's three-argument query genuinely does not receive a search term.
        if "$5" in query:
            types, arguments = "uuid,text,text,int,int", f"'{target}',{quote(term)},'active',{limit},{offset}"
        elif "$4" in query:
            types, arguments = "uuid,text,int,int", f"'{target}',{quote(term)},{limit},{offset}"
        else:
            types, arguments = "uuid,int,int", f"'{target}',{limit},{offset}"
        statement = f"PREPARE supplier_search_check({types}) AS SELECT coalesce(string_agg(id::text,',' ORDER BY name,id),'EMPTY') FROM ({query}) AS supplier_rows; EXECUTE supplier_search_check({arguments}); DEALLOCATE supplier_search_check"
        expect(label, scoped(statement, context), ",".join(expected) or "EMPTY", runtime=True)

    search("supplier stable initial page", "", ids[:2], limit=2)
    search("supplier case insensitive name search", "bEtA", ids[1:3])
    search("supplier duplicate name first UUID", "Beta", [ids[1]], limit=1)
    search("supplier duplicate name second UUID", "Beta", [ids[2]], limit=1, offset=1)
    search("supplier search exhausted page", "Beta", [], limit=1, offset=2)
    search("supplier literal percent", "%", [ids[3]])
    search("supplier literal underscore", "_", [ids[3]])
    search("supplier literal backslash", "\\", [ids[3]])
    search("supplier Unicode substring", "ไทย", [ids[4]])
    search("supplier query remains a SQL parameter", "' OR true --", [])
    search("supplier missing term", "not-present", [])
    search("supplier requires tenant context", "Beta", [], context=None)
    search("supplier foreign target denied by RLS", "Beta", [], target=foreign_organization)
    search("supplier foreign tenant reads only own", "Beta", [ids[5]], context=foreign_organization, target=foreign_organization)
    expect("supplier search does not mutate operational records", "SELECT (SELECT count(*) FROM inventory_balances)+(SELECT count(*) FROM inventory_movements)+(SELECT count(*) FROM audit_events)+(SELECT count(*) FROM outbox_events)", "0")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--backend", choices=("docker", "native"), default="docker")
    parser.add_argument("--native-bin", type=Path, help="Installed native PostgreSQL bin directory; no downloads")
    parser.add_argument("--docker", default=shutil.which("docker") or str(DOCKER_DEFAULT))
    parser.add_argument("--image", default="postgres:16-alpine")
    parser.add_argument("--scenario", choices=("fresh", "upgrade"), default="fresh")
    parser.add_argument("--check", choices=("all", "read", "insert", "control", "behavior", "security", "adjacent", "catalog-search", "catalog-category"), default="all")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    root = args.repo.resolve()
    name = "stocksense-session-b-security-" + uuid.uuid4().hex
    password, runtime_password = secrets.token_hex(32), secrets.token_hex(32)
    checks, migrations = [], []
    started = False
    native = None
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

    def command(argv, *, stdin=None, env=None):
        return subprocess.run([args.docker, *argv], input=stdin, env=env, capture_output=True,
                              text=True, encoding="utf-8", timeout=40, creationflags=flags)

    def sql(statement, runtime=False):
        if native is not None:
            return native.sql(statement, runtime)
        # Credentials stay in ephemeral process environment/stdin, never argv or output.
        env = dict(os.environ, PGPASSWORD=runtime_password if runtime else password,
                   POSTGRES_RUNTIME_PASSWORD=runtime_password)
        return command(["exec", "-i", "--env", "PGPASSWORD", "--env", "POSTGRES_RUNTIME_PASSWORD", name, "psql", "-X", "-q", "-At",
                        "--no-password", "-h", "127.0.0.1", "-U",
                        "stocksense_runtime" if runtime else "session_b_owner", "-d", "session_b_security",
                        "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], stdin=statement, env=env)

    def expect(label, statement, expected=None, error=None, runtime=False):
        result = sql(statement, runtime)
        passed = (result.returncode != 0 and error in result.stderr) if error else (
            result.returncode == 0 and (expected is None or result.stdout.strip() == expected))
        # Only static SQL/fixture errors are retained, with both generated passwords redacted.
        detail = result.stderr.replace(password, "[REDACTED]").replace(runtime_password, "[REDACTED]")
        checks.append({"name": label, "passed": passed, "exit_code": result.returncode,
                       "stdout": result.stdout.strip(), "stderr": detail.strip()})
        if not passed:
            raise AssertionError(label + ": " + detail.strip())

    def scoped(statement, org=None):
        return "BEGIN;" + (f"SET LOCAL app.organization_id='{org}';" if org else "") + statement + ";ROLLBACK;"

    report = {"backend": args.backend, "scenario": args.scenario, "check": args.check, "checks": checks, "migrations": migrations,
              "limitations": ["SQL only; Go runtime/startup/branch RBAC/idempotency/concurrency and Cognito are not exercised."]}
    try:
        if args.backend == "native":
            if __package__:
                from .native_verification_database import NativeVerificationDatabase
            else:
                from native_verification_database import NativeVerificationDatabase
            native = NativeVerificationDatabase(root, args.native_bin or root / ".local/tools/postgresql/pgsql/bin", password, runtime_password)
            report["native"] = native.evidence
            native.start()
        else:
            image = command(["image", "inspect", args.image, "--format", "{{.Id}}"])
            if image.returncode:
                raise RuntimeError("Existing PostgreSQL image unavailable; no pull attempted")
            report["image_id"] = image.stdout.strip()
            env = dict(os.environ, POSTGRES_PASSWORD=password, POSTGRES_USER="session_b_owner", POSTGRES_DB="session_b_security")
            result = command(["run", "--detach", "--rm", "--pull=never", "--network", "none", "--name", name,
                              "--label", "stocksense.verification.owner=session-b-security", "--tmpfs", "/var/lib/postgresql/data",
                              "--env", "POSTGRES_PASSWORD", "--env", "POSTGRES_USER", "--env", "POSTGRES_DB",
                              report["image_id"]], env=env)
            if result.returncode:
                raise RuntimeError("Cannot start owned isolated PostgreSQL container")
            started = True
            for _ in range(80):
                if sql("SELECT 1;").returncode == 0:
                    break
                time.sleep(0.25)
            else:
                raise RuntimeError("Isolated PostgreSQL not ready")

        def apply(source):
            migrations.append({"file": source.name, "sha256": hashlib.sha256(source.read_bytes()).hexdigest()})
            expect("migration " + source.name, "BEGIN;\n" + source.read_text(encoding="utf-8") + "\nCOMMIT;")

        sources = sorted((root / "services/api/migrations").glob("*.up.sql"))
        for source in sources:
            if args.scenario == "fresh" or int(source.name[:6]) <= 14:
                apply(source)
        a, b, pa, pb, receipt, foreign_receipt, loc, branch = [str(uuid.uuid4()) for _ in range(8)]
        expect("synthetic fixtures", f"""
          INSERT INTO organizations(id,name) VALUES('{a}','Security A'),('{b}','Security B');
          INSERT INTO users(subject) VALUES('session-b-security');
          INSERT INTO products(id,organization_id,name,sku) VALUES('{pa}','{a}','A','A'),('{pb}','{b}','B','B');
          INSERT INTO branches(id,organization_id,name,code) VALUES('{branch}','{a}','A','A');
          INSERT INTO locations(id,organization_id,branch_id,name,kind) VALUES('{loc}','{a}','{branch}','A','shelf');
          INSERT INTO goods_receipts(id,organization_id,document_id,document_type,items,actor)
            VALUES('{receipt}','{a}','{receipt}','purchase','[]','session-b-security'),
                  ('{foreign_receipt}','{b}','{foreign_receipt}','transfer','[]','session-b-security');
          INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli)
            VALUES('{a}','{receipt}','{pa}',1000),('{b}','{foreign_receipt}','{pb}',1000);
        """)
        script = (root / "infra/local/runtime-role.sql").read_text(encoding="utf-8")
        role_sql = f"\\set runtime_password '{runtime_password}'\n\\set migration_role session_b_owner\n" + script
        if args.scenario == "upgrade":
            # Model an already provisioned migration-14 installation with the exact missing grants.
            expect("legacy runtime provisioning", role_sql)
            expect("legacy receipt permissions", "REVOKE ALL ON goods_receipt_items FROM stocksense_runtime;")
            for source in sources:
                if int(source.name[:6]) > 14:
                    apply(source)
        else:
            expect("runtime provisioning after migrations", role_sql)
            expect("runtime provisioning is idempotent", role_sql)
        if args.check == "all" and "\\getenv" in script:
            expect("environment password and connected-owner provisioning", script)

        if args.check == "catalog-search":
            verify_supplier_search(root, expect, scoped, a, b, report)
        if args.check == "catalog-category":
            verify_product_category(root, expect, scoped, a, b, report)

        if args.check in ("read", "all"):
            result = sql(scoped("SELECT count(*) FROM goods_receipt_items", a), True)
            print("PPV_REACHED", flush=True)
            assert result.returncode == 0 and result.stdout.strip() == "1", "restricted receipt history denied"
            checks.append({"name": "restricted receipt history", "passed": True})
        if args.check in ("insert", "all"):
            result = sql(scoped(f"INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli,rejected_milli,rejection_reason) VALUES('{a}','{receipt}','{pa}',500,100,'damaged') RETURNING accepted_milli", a), True)
            print("PPV_REACHED", flush=True)
            assert result.returncode == 0 and result.stdout.strip() == "500", "restricted receiving insert denied"
            checks.append({"name": "restricted receiving insert", "passed": True})
        if args.check in ("control", "behavior", "all"):
            expect("actual restricted login", "SELECT current_user", "stocksense_runtime", runtime=True)
            expect("no tenant sees no products", "SELECT count(*) FROM products", "0", runtime=True)
            expect("own tenant only", scoped("SELECT count(*) FROM products", a), "1", runtime=True)
        if args.check in ("security", "adjacent", "all"):
            guard = root / "services/api/internal/platform/server/runtime_role.sql"
            if guard.exists():
                query = guard.read_text(encoding="utf-8")
                expect("startup guard accepts restricted login", query, "f", runtime=True)
                expect("startup guard rejects migration owner", query, "t")
                expect("startup guard rejects owner concealed by SET ROLE", "SET ROLE stocksense_runtime;" + query, "t")
                for flag in ("BYPASSRLS", "CREATEROLE", "CREATEDB", "SUPERUSER"):
                    expect("grant temporary guard fixture " + flag, "ALTER ROLE stocksense_runtime " + flag)
                    expect("startup guard rejects " + flag, query, "t", runtime=True)
                    expect("remove temporary guard fixture " + flag, "ALTER ROLE stocksense_runtime NO" + flag)
                expect("privileged NOINHERIT membership fixture", "GRANT session_b_owner TO stocksense_runtime")
                expect("startup guard rejects privileged membership", query, "t", runtime=True)
                expect("remove privileged membership fixture", "REVOKE session_b_owner FROM stocksense_runtime")
                expect("schema CREATE fixture", "GRANT CREATE ON SCHEMA public TO stocksense_runtime")
                expect("startup guard rejects schema CREATE", query, "t", runtime=True)
                expect("remove schema CREATE fixture", "REVOKE CREATE ON SCHEMA public FROM stocksense_runtime")
                expect("table ownership fixture", "CREATE TABLE runtime_guard_owner_fixture(id int); ALTER TABLE runtime_guard_owner_fixture OWNER TO stocksense_runtime")
                expect("startup guard rejects ownership", query, "t", runtime=True)
                expect("remove ownership fixture", "DROP TABLE runtime_guard_owner_fixture")
            expect("restricted role flags", "SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname=current_user", "f", runtime=True)
            expect("forced receipt RLS", "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='goods_receipt_items'::regclass", "t")
            if args.check != "adjacent":
                expect("no tenant sees no receipt lines", "SELECT count(*) FROM goods_receipt_items", "0", runtime=True)
                expect("foreign receipt hidden", scoped(f"SELECT count(*) FROM goods_receipt_items WHERE goods_receipt_id='{foreign_receipt}'", a), "0", runtime=True)
            for operation in ("UPDATE", "DELETE", "TRUNCATE"):
                expect("receipt denies " + operation, "SELECT has_table_privilege('stocksense_runtime','goods_receipt_items','" + operation + "')", "f")
            expect("cross tenant product denied", scoped(f"INSERT INTO products(organization_id,name,sku) VALUES('{b}','deny','deny')", a), error="42501", runtime=True)
            if args.check != "adjacent":
                expect("cross tenant receipt denied", scoped(f"INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli) VALUES('{b}','{foreign_receipt}','{pb}',1)", a), error="42501", runtime=True)
                expect("cross tenant receipt FK denied", scoped(f"INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli) VALUES('{a}','{foreign_receipt}','{pa}',1)", a), error="23503", runtime=True)
                expect("cross tenant product FK denied", scoped(f"INSERT INTO goods_receipt_items(organization_id,goods_receipt_id,product_id,accepted_milli) VALUES('{a}','{receipt}','{pb}',1)", a), error="23503", runtime=True)
            for table in ("inventory_movements", "audit_events", "outbox_events", "approval_decisions"):
                for op in ("UPDATE", "DELETE"):
                    statement = f"DELETE FROM {table} WHERE false" if op == "DELETE" else f"UPDATE {table} SET organization_id=organization_id WHERE false"
                    expect(f"{table} denies {op}", scoped(statement, a), error="42501", runtime=True)
            expect("forced transaction failure", f"""BEGIN; SET LOCAL app.organization_id='{a}';
              INSERT INTO inventory_balances(organization_id,location_id,product_id,on_hand_milli) VALUES('{a}','{loc}','{pa}',500);
              INSERT INTO inventory_movements(organization_id,location_id,product_id,quantity_milli,reason,actor) VALUES('{a}','{loc}','{pa}',500,'rollback','session-b-security');
              INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES('{a}','session-b-security','rollback','fixture');
              INSERT INTO outbox_events(organization_id,event_type,payload) VALUES('{a}','rollback','{{}}');
              SELECT 1/0; COMMIT;""", error="22012", runtime=True)
            expect("no partial balance ledger audit outbox", "SELECT (SELECT count(*) FROM inventory_balances)+(SELECT count(*) FROM inventory_movements)+(SELECT count(*) FROM audit_events)+(SELECT count(*) FROM outbox_events)", "0")
            expect("committed SQL balance ledger audit outbox", f"""BEGIN; SET LOCAL app.organization_id='{a}';
              INSERT INTO inventory_balances(organization_id,location_id,product_id,on_hand_milli) VALUES('{a}','{loc}','{pa}',500);
              INSERT INTO inventory_movements(organization_id,location_id,product_id,quantity_milli,reason,actor) VALUES('{a}','{loc}','{pa}',500,'SQL fixture','session-b-security');
              INSERT INTO audit_events(organization_id,actor,action,resource_id) VALUES('{a}','session-b-security','SQL fixture','fixture');
              INSERT INTO outbox_events(organization_id,event_type,payload) VALUES('{a}','SQL fixture','{{}}'); COMMIT;""", runtime=True)
            expect("ledger matches committed balance", "SELECT count(*) FROM inventory_balances b WHERE on_hand_milli<>(SELECT coalesce(sum(quantity_milli),0) FROM inventory_movements m WHERE m.organization_id=b.organization_id AND m.location_id=b.location_id AND m.product_id=b.product_id)", "0")
            down = root / "services/api/migrations/000015_runtime_receipt_privileges.down.sql"
            if down.exists():
                expect("security repair downgrade refuses", "BEGIN;" + down.read_text(encoding="utf-8") + "COMMIT;", error="55000")
        print("SQL security checks passed", flush=True)
    except Exception as error:
        report["error"] = str(error).replace(password, "[REDACTED]").replace(runtime_password, "[REDACTED]")
        print(type(error).__name__ + ": " + report["error"], flush=True)
    finally:
        if native is not None:
            try:
                native.close()
            except Exception as error:
                report["error"] = native.redact("Owned native database cleanup failed: " + str(error))
        if started:
            inspected = command(["inspect", "--format", '{{.Name}}|{{index .Config.Labels "stocksense.verification.owner"}}', name])
            if inspected.returncode == 0 and inspected.stdout.strip() == f"/{name}|session-b-security":
                stopped = command(["stop", "--time", "5", name])
                report["owned_container_stopped"] = stopped.returncode == 0
            else:
                report["owned_container_stopped"] = False
            if not report["owned_container_stopped"]:
                report["error"] = "Owned container cleanup not verified: " + name
        output = args.output or (native.run_dir / "report.json" if native is not None and native.run_dir.exists() else None)
        if output:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 1 if "error" in report else 0


if __name__ == "__main__":
    raise SystemExit(main())
