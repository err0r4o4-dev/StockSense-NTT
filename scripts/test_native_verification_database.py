"""Regression coverage of native verifier subprocess and ownership boundaries."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock

from scripts import native_verification_database as native


class NativeDatabaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.db = native.NativeVerificationDatabase(self.root, self.root / "bin", "owner-secret", "runtime-secret")

    def prepare_start(self):
        self.db.binary_dir.mkdir()
        for name in ("initdb", "postgres", "pg_ctl", "pg_isready", "psql"):
            self.db.binary(name).touch()
        process = mock.Mock()
        process.process.pid = 123456
        process.poll.return_value = None
        self.enterContext(mock.patch.object(native, "ManagedProcess", return_value=process))
        self.enterContext(mock.patch.object(self.db, "secure_private_directory",
                                            side_effect=lambda: self.db.private_dir.mkdir()))
        self.enterContext(mock.patch.object(native, "require_ports_available"))
        return process

    def test_sql_strips_shared_connection_overrides_and_never_places_credentials_in_argv_or_logs(self):
        with mock.patch.dict(os.environ, {"PGHOST": "shared", "PGSERVICE": "shared-service",
                                         "PGPASSFILE": "shared-passfile", "DATABASE_URL": "shared-secret",
                                         "STOCKSENSE_TEST_DATABASE_URL": "other-shared-secret"}):
            db = native.NativeVerificationDatabase(self.root, self.root / "bin", "owner-secret", "runtime-secret")
        db.run_dir.mkdir(parents=True)
        db.port = 12345
        db.process = mock.Mock()
        db.process.poll.return_value = None
        completed = subprocess.CompletedProcess([], 0, "runtime-secret", "owner-secret")
        with mock.patch.object(native.subprocess, "run", return_value=completed) as run:
            result = db.sql("SELECT current_user", runtime=True)
        args, options = run.call_args
        self.assertEqual(options["env"]["PGHOST"], "127.0.0.1")
        self.assertEqual(options["env"]["PGPORT"], "12345")
        self.assertEqual(options["env"]["PGUSER"], "stocksense_runtime")
        self.assertEqual(options["env"]["PGPASSWORD"], "runtime-secret")
        for key in ("PGSERVICE", "PGPASSFILE", "DATABASE_URL", "STOCKSENSE_TEST_DATABASE_URL"):
            self.assertNotIn(key, options["env"])
        self.assertEqual(options["input"], "SELECT current_user")
        evidence = str(args) + result.stdout + result.stderr + (db.run_dir / "last-sql.log").read_text()
        for secret in ("owner-secret", "runtime-secret", "shared-secret"):
            self.assertNotIn(secret, evidence)

    def test_failed_initdb_removes_password_file_and_never_starts_postgres(self):
        process = self.prepare_start()

        def failed_init(name, arguments, **options):
            self.assertEqual(name, "initdb")
            self.assertEqual((self.db.private_dir / "initdb-password").read_text(), "owner-secret\n")
            raise native.VerificationError("initdb failed")

        with mock.patch.object(self.db, "require_success", side_effect=failed_init):
            with self.assertRaisesRegex(native.VerificationError, "initdb failed"):
                self.db.start()
        self.assertFalse((self.db.private_dir / "initdb-password").exists())
        process.start.assert_not_called()

    def test_ready_foreign_data_directory_is_rejected_before_database_creation(self):
        process = self.prepare_start()
        with mock.patch.object(self.db, "require_success") as required, \
             mock.patch.object(self.db, "command", return_value=subprocess.CompletedProcess([], 0, "", "")), \
             mock.patch.object(self.db, "sql", return_value=subprocess.CompletedProcess([], 0, str(self.root / "foreign"), "")):
            with self.assertRaisesRegex(native.VerificationError, "ownership verification failed"):
                self.db.start()
        process.start.assert_called_once()
        self.assertEqual([call.args[0] for call in required.call_args_list], ["initdb"])
        self.assertFalse(self.db.evidence["ready"])

    def test_pid_mismatch_never_runs_pg_ctl_but_still_closes_owned_process(self):
        self.db.data_dir.mkdir(parents=True)
        (self.db.data_dir / "postmaster.pid").write_text("654321\n")
        self.db.process = mock.Mock()
        self.db.process.process.pid = 123456
        self.db.process.poll.return_value = None
        with mock.patch.object(self.db, "command") as command:
            with self.assertRaisesRegex(native.VerificationError, "PID does not match"):
                self.db.close()
        command.assert_not_called()
        self.db.process.close.assert_called_once()

    def test_failed_graceful_stop_still_closes_owned_process_and_reports_failure(self):
        self.db.data_dir.mkdir(parents=True)
        (self.db.data_dir / "postmaster.pid").write_text("123456\n")
        self.db.process = mock.Mock()
        self.db.process.process.pid = 123456
        self.db.process.poll.return_value = None
        with mock.patch.object(self.db, "command", return_value=subprocess.CompletedProcess([], 1, "", "")):
            with self.assertRaisesRegex(native.VerificationError, "graceful stop failed"):
                self.db.close()
        self.assertFalse(self.db.evidence["graceful_stop"])
        self.db.process.close.assert_called_once()

    def test_failed_process_creation_closes_management_without_attempting_pg_ctl(self):
        self.db.process = mock.Mock()
        self.db.process.process = None
        self.db.process.poll.return_value = None
        with mock.patch.object(self.db, "command") as command:
            self.db.close()
        command.assert_not_called()
        self.db.process.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
