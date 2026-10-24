"""Security and configuration regressions; never connect to a database or AWS."""
import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("environment.py")


class EnvironmentTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(SCRIPT.exists(), "environment preparation/validation utility is missing")
        spec = importlib.util.spec_from_file_location("environment_setup", SCRIPT)
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def test_prepare_preserves_existing_file_and_does_not_print_secrets(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.joinpath(".env.example").write_text("POSTGRES_PASSWORD=\nAI_WORKER_TOKEN=\nSESSION_SECRET=\n")
            root.joinpath(".env").write_text("SESSION_SECRET=existing-user-value\n")
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.module.prepare(root)
            self.assertEqual(root.joinpath(".env").read_text(), "SESSION_SECRET=existing-user-value\n")
            self.assertNotIn("existing-user-value", output.getvalue())

    def test_prepare_generates_distinct_private_secrets_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.joinpath(".env.example").write_text("POSTGRES_PASSWORD=\nAI_WORKER_TOKEN=\nSESSION_SECRET=\n")
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.module.prepare(root)
                before = root.joinpath(".env").read_bytes()
                self.module.prepare(root)
            values = self.module.read_env(root / ".env")
            self.assertEqual(len(set(values.values())), 3)
            for value in values.values():
                self.assertGreaterEqual(len(value), 64)
                self.assertNotIn(value, output.getvalue())
            self.assertEqual(before, root.joinpath(".env").read_bytes())

    def test_parser_never_echoes_invalid_or_duplicate_secret_lines(self):
        for source in ("SESSION_SECRET=private\nSESSION_SECRET=private2\n", "private-not-an-assignment"):
            with self.subTest(source_index=len(source)), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / ".env"
                path.write_text(source)
                with self.assertRaises(ValueError) as error:
                    self.module.read_env(path)
                self.assertNotIn("private", str(error.exception))

    def test_test_configuration_rejects_external_or_development_database(self):
        for url in ("postgres://user:secret@production.example/stocksense_test", "postgres://user:secret@127.0.0.1:5432/stocksense", "postgres://user:secret@127.0.0.1:55433/stocksense_test?host=production.example"):
            with self.subTest(case=len(url)):
                issues = self.module.validate("test", {"STOCKSENSE_TEST_DATABASE_URL": url, "DATABASE_URL": url})
                self.assertTrue(any(status == "INVALID" for status, _ in issues))
                self.assertNotIn("secret", repr(issues))

    def test_test_configuration_accepts_only_explicit_isolated_pair(self):
        url = "postgres://user:private@127.0.0.1:55433/stocksense_env_test?sslmode=disable&connect_timeout=5"
        issues = self.module.validate("test", {"STOCKSENSE_TEST_DATABASE_URL": url, "DATABASE_URL": url})
        self.assertFalse(issues, issues)
        issues = self.module.validate("test", {"STOCKSENSE_TEST_DATABASE_URL": url, "DATABASE_URL": url.replace("55433", "5432")})
        self.assertTrue(any(status == "INVALID" for status, _ in issues))

    def test_worker_requires_token_and_loopback_binding_for_native_development(self):
        issues = self.module.validate("worker", {"HOST": "0.0.0.0", "PORT": "not-a-port", "AI_WORKER_TOKEN": ""})
        self.assertTrue(any(status == "PREPARED — NEEDS VALUES" for status, _ in issues))
        self.assertTrue(any(status == "INVALID" for status, _ in issues))
        self.assertFalse(self.module.validate("worker", {"HOST": "127.0.0.1", "PORT": "8090", "AI_WORKER_TOKEN": "a" * 64}))

    def test_web_rejects_all_unimplemented_client_variables(self):
        issues = self.module.validate("web", {"API_PROXY_TARGET": "http://localhost:8080", "VITE_SESSION_SECRET": "private"})
        self.assertTrue(any(status == "INVALID" for status, _ in issues))
        self.assertNotIn("private", repr(issues))

    def test_missing_cognito_remains_incomplete_without_authentication_bypass(self):
        values = {"PORT": "8080", "APP_ENV": "development", "APP_ORIGIN": "http://localhost:5173", "DATABASE_URL": "postgres://user:private@localhost:5432/stocksense?sslmode=disable", "AI_WORKER_URL": "http://127.0.0.1:8090", "AI_WORKER_TOKEN": "a" * 64, "SESSION_SECRET": "b" * 64}
        issues = self.module.validate("api", values)
        self.assertEqual({message.split()[0] for status, message in issues if status == "PREPARED — NEEDS VALUES"}, {"COGNITO_ISSUER", "COGNITO_CLIENT_ID", "COGNITO_DOMAIN"})

    def test_preparation_keeps_worker_token_shared_and_test_password_separate(self):
        repository = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for template_name, _ in self.module.FILES.values():
                template = root / template_name
                template.parent.mkdir(parents=True, exist_ok=True)
                template.write_bytes((repository / template_name).read_bytes())
            with contextlib.redirect_stdout(io.StringIO()):
                self.module.prepare(root)
            values = {target: self.module.read_env(root / local) for target, (_, local) in self.module.FILES.items()}
            self.assertEqual(values["compose"]["AI_WORKER_TOKEN"], values["api"]["AI_WORKER_TOKEN"])
            self.assertEqual(values["api"]["AI_WORKER_TOKEN"], values["worker"]["AI_WORKER_TOKEN"])
            self.assertEqual(values["compose"]["AI_EXPLANATION_PROVIDER"], values["worker"]["AI_EXPLANATION_PROVIDER"])
            self.assertEqual(values["compose"]["BEDROCK_LIVE_INFERENCE_ENABLED"], values["worker"]["BEDROCK_LIVE_INFERENCE_ENABLED"])
            self.assertEqual(values["compose"]["BEDROCK_MODEL_ID"], values["worker"]["BEDROCK_MODEL_ID"])
            self.assertNotEqual(values["compose"]["POSTGRES_PASSWORD"], values["test"]["POSTGRES_PASSWORD"])
            self.assertNotEqual(values["compose"]["POSTGRES_PASSWORD"], values["compose"]["POSTGRES_RUNTIME_PASSWORD"])
            self.assertIn("postgres://stocksense_runtime:", values["api"]["DATABASE_URL"])
            self.assertIn("@db:5432/", values["compose"]["DATABASE_URL"])
            self.assertNotEqual(values["compose"]["DATABASE_URL"], values["compose"]["MIGRATION_DATABASE_URL"])
            self.assertIn("127.0.0.1:5432/stocksense?", values["api"]["DATABASE_URL"])
            for target in ("test", "worker", "web"):
                self.assertFalse(self.module.validate(target, values[target]))

    def test_old_preserved_owner_config_is_never_copied_into_new_native_api(self):
        repository = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.joinpath(".env").write_text("POSTGRES_PASSWORD=old-owner-secret\n")
            for template_name, _ in self.module.FILES.values():
                template = root / template_name
                template.parent.mkdir(parents=True, exist_ok=True)
                template.write_bytes((repository / template_name).read_bytes())
            with contextlib.redirect_stdout(io.StringIO()):
                self.module.prepare(root)
            self.assertEqual(self.module.read_env(root / "services/api/.env.local")["DATABASE_URL"], "")
            self.assertEqual(root.joinpath(".env").read_text(), "POSTGRES_PASSWORD=old-owner-secret\n")

    def test_native_database_preflight_rejects_query_host_override(self):
        values = {"DATABASE_URL": "postgres://user:private@localhost:5432/stocksense?host=production.example"}
        issues = self.module.validate("api", values)
        self.assertTrue(any(status == "INVALID" and message.startswith("DATABASE_URL") for status, message in issues))

    def test_compose_requires_explicit_separate_runtime_and_migration_urls(self):
        for values in ({}, {"DATABASE_URL": "postgres://owner:private@db/stocksense", "MIGRATION_DATABASE_URL": "postgres://owner:other@db/stocksense"}):
            issues = self.module.validate("compose", values)
            self.assertTrue(any(message.startswith("DATABASE_URL") for _, message in issues))
            self.assertNotIn("private", repr(issues))

    def test_native_runtime_rejects_known_bootstrap_username(self):
        values = {"DATABASE_URL": "postgres://postgres:private@localhost/stocksense"}
        issues = self.module.validate("api", values)
        self.assertTrue(any(status == "INVALID" and message.startswith("DATABASE_URL") for status, message in issues))


if __name__ == "__main__":
    unittest.main()
