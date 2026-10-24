"""Offline checks of SQL verifier parameter wiring; these do not execute SQL."""
import unittest
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import contextlib
import io
from unittest import mock

from scripts import verify_database_security as verifier
from scripts import native_verification_database as native
from scripts.verify_database_security import verify_product_category, verify_supplier_search


class CatalogVerifierParameters(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parents[1]
        self.statements = {}

    def capture(self, label, statement, expected=None, **options):
        self.statements[label] = statement

    def test_product_category_paging_binds_active_status_before_limit_and_offset(self):
        verify_product_category(self.root, self.capture, lambda statement, context: statement,
                                "00000000-0000-4000-8000-000000000001",
                                "00000000-0000-4000-8000-000000000002", {})
        statement = self.statements["product category second page"]
        self.assertIn("PREPARE product_category_check(uuid,text,uuid,boolean,text,int,int)", statement)
        self.assertIn("EXECUTE product_category_check('00000000-0000-4000-8000-000000000001','ZCAT-','91000000-0000-4000-8000-000000000001',false,'active',1,1)", statement)

    def test_supplier_search_paging_binds_active_status_before_limit_and_offset(self):
        verify_supplier_search(self.root, self.capture, lambda statement, context: statement,
                               "00000000-0000-4000-8000-000000000001",
                               "00000000-0000-4000-8000-000000000002", {})
        statement = self.statements["supplier duplicate name second UUID"]
        self.assertIn("PREPARE supplier_search_check(uuid,text,text,int,int)", statement)
        self.assertIn("EXECUTE supplier_search_check('00000000-0000-4000-8000-000000000001','Beta','active',1,1)", statement)


class NativeVerifierCLI(unittest.TestCase):
    def test_readiness_failure_closes_owned_database_and_cleanup_failure_cannot_pass(self):
        for cleanup_error in (None, native.VerificationError("stop failed")):
            with self.subTest(cleanup_error=cleanup_error), tempfile.TemporaryDirectory() as temp:
                output = Path(temp) / "result.json"
                database = mock.Mock()
                database.evidence = {"ready": False}
                database.start.side_effect = native.VerificationError("readiness failed")
                database.close.side_effect = cleanup_error
                database.redact.side_effect = lambda text: text
                with mock.patch.object(sys, "argv", ["verify_database_security.py", "--backend", "native",
                                                     "--repo", temp, "--output", str(output)]), \
                     mock.patch.object(native, "NativeVerificationDatabase", return_value=database), \
                     mock.patch.object(verifier.subprocess, "run") as subprocess_run, \
                     contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(verifier.main(), 1)
                database.close.assert_called_once()
                subprocess_run.assert_not_called()
                report = json.loads(output.read_text(encoding="utf-8"))
                self.assertIn("stop failed" if cleanup_error else "readiness failed", report["error"])
                self.assertEqual(report["checks"], [])

    def test_missing_native_binary_produces_a_failed_report_without_using_inherited_database(self):
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "result.json"
            env = dict(os.environ, DATABASE_URL="postgres://shared:private@invalid/shared",
                       PGHOST="invalid", PGPASSWORD="inherited-private",
                       STOCKSENSE_TEST_DATABASE_URL="postgres://shared:private@invalid/shared")
            result = subprocess.run([sys.executable, str(root / "scripts/verify_database_security.py"),
                                     "--backend", "native", "--native-bin", str(Path(temp) / "missing"),
                                     "--repo", temp, "--output", str(output)],
                                    env=env, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            report = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(report["backend"], "native")
            self.assertIn("binary", report["error"].lower())
            self.assertEqual(report["checks"], [])
            for secret in ("inherited-private", "postgres://shared:private@invalid/shared"):
                self.assertNotIn(secret, result.stdout + result.stderr + output.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
