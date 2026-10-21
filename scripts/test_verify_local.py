"""Behavior tests for the bounded local verification lifecycle runner."""

from __future__ import annotations

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from argparse import Namespace
from unittest import mock

from scripts import verify_local


PYTHON = sys.executable


class VerifyLocalTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def run_command(self, script: str, *args: str) -> subprocess.CompletedProcess[str]:
        program = self.root / "program.py"
        program.write_text(script, encoding="utf-8")
        return verify_local.run_command(
            name="fake",
            command=[PYTHON, str(program), *args],
            run_dir=self.root / "run",
            timeout_seconds=2,
        )

    def test_success_captures_output_and_json_evidence(self) -> None:
        result = self.run_command("print('ready output')")

        self.assertEqual(result.returncode, 0)
        evidence = json.loads((self.root / "run" / "evidence.json").read_text(encoding="utf-8"))
        self.assertEqual(evidence["status"], "passed")
        self.assertIsInstance(evidence["pid"], int)
        self.assertIn("ready output", (self.root / "run" / "fake.stdout.log").read_text(encoding="utf-8"))

    def test_named_evidence_does_not_overwrite_previous_command_evidence(self) -> None:
        self.run_command("print('first')")
        program = self.root / "second.py"
        program.write_text("print('second')", encoding="utf-8")
        verify_local.run_command(
            name="second",
            command=[PYTHON, str(program)],
            run_dir=self.root / "run",
            timeout_seconds=2,
            evidence_filename="second.evidence.json",
        )

        self.assertTrue((self.root / "run" / "evidence.json").exists())
        self.assertEqual(json.loads((self.root / "run" / "second.evidence.json").read_text(encoding="utf-8"))["name"], "second")

    def test_early_failure_has_finite_failure_result(self) -> None:
        result = self.run_command("import sys; print('broken'); sys.exit(7)")

        self.assertEqual(result.returncode, 7)
        evidence = json.loads((self.root / "run" / "evidence.json").read_text(encoding="utf-8"))
        self.assertEqual(evidence["status"], "failed")
        self.assertEqual(evidence["exit_code"], 7)

    def test_timeout_terminates_owned_descendants(self) -> None:
        child_pid = self.root / "child.pid"
        script = """
import pathlib, subprocess, sys, time
child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(30)'])
pathlib.Path(sys.argv[1]).write_text(str(child.pid), encoding='utf-8')
time.sleep(30)
"""
        result = self.run_command(script, str(child_pid))

        self.assertEqual(result.returncode, verify_local.EXIT_TIMEOUT)
        pid = int(child_pid.read_text(encoding="utf-8"))
        time.sleep(0.2)
        with self.assertRaises(OSError):
            os.kill(pid, 0)

    def test_readiness_waits_for_http_endpoint(self) -> None:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        script = """
from http.server import BaseHTTPRequestHandler, HTTPServer
import sys
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(204); self.end_headers()
    def log_message(self, *args): pass
HTTPServer(('127.0.0.1', int(sys.argv[1])), Handler).serve_forever()
"""
        program = self.root / "server.py"
        program.write_text(script, encoding="utf-8")
        result = verify_local.run_command(
            name="server",
            command=[PYTHON, str(program), str(port)],
            run_dir=self.root / "run",
            timeout_seconds=2,
            ready_url=f"http://127.0.0.1:{port}/health",
            ready_timeout_seconds=2,
        )

        self.assertEqual(result.returncode, 0)

    def test_occupied_port_is_refused_before_services_start(self) -> None:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
            with self.assertRaisesRegex(verify_local.VerificationError, "already occupied"):
                verify_local.require_ports_available([port])

    def test_local_database_url_requires_a_loopback_fixture_database(self) -> None:
        accepted = "postgres://stocksense@127.0.0.1:55432/stocksense_recovery_browser_20261020?sslmode=disable"

        self.assertEqual(verify_local.local_database_url(accepted), accepted)
        for rejected in (
            "postgres://localhost@db.example.test/stocksense_e2e_fixture",
            "postgres://stocksense@127.0.0.1:55432/stocksense",
            "postgres://stocksense@localhost:55432/stocksense_production_fixture",
            "https://127.0.0.1/stocksense_e2e_fixture",
            "postgres://stocksense@127.0.0.1/stocksense_test_fixture?host=remote.example.test",
            "postgres://stocksense@127.0.0.1/stocksense_test_fixture?service=production",
            "postgres://stocksense@127.0.0.1/stocksense_test_fixture?dbname=production",
            "postgres://stocksense@127.0.0.1/stocksense_test%2Fproduction",
            "postgres://stocksense@127.0.0.1:bad/stocksense_test_fixture",
        ):
            with self.subTest(rejected=rejected):
                with self.assertRaises(verify_local.VerificationError):
                    verify_local.local_database_url(rejected)

    def test_live_worker_check_command_is_bounded_and_specific(self) -> None:
        command = verify_local.live_worker_check_command()

        self.assertEqual(command[0:3], ["go", "test", "./internal/application"])
        self.assertIn("-run=^TestLiveWorkerForecastRiskAndSimulation$", command)
        self.assertIn("-timeout=90s", command)

    def test_playwright_command_uses_the_unique_run_output_directory(self) -> None:
        run_dir = self.root / "run"
        command = verify_local.playwright_command(run_dir, 840000)

        self.assertIn("--output", command)
        self.assertEqual(command[command.index("--output") + 1], str(run_dir / "playwright-results"))

    def test_vite_command_and_playwright_environment_disable_nested_web_server(self) -> None:
        repo_root = Path(__file__).resolve().parent.parent
        command = verify_local.vite_command(repo_root, 4175)
        environment = verify_local.playwright_environment({"EXISTING": "value"})

        self.assertEqual(command, ["node", str(repo_root / "node_modules" / "vite" / "bin" / "vite.js"), "--host", "127.0.0.1", "--port", "4175", "--strictPort"])
        self.assertEqual(environment["PLAYWRIGHT_SKIP_WEBSERVER"], "1")
        self.assertEqual(environment["PLAYWRIGHT_BASE_URL"], "http://127.0.0.1:4175")
        self.assertEqual(environment["EXISTING"], "value")

    def test_generic_command_mode_uses_repository_root_as_its_working_directory(self) -> None:
        self.assertEqual(verify_local.generic_command_cwd(), Path(__file__).resolve().parent.parent)

    def test_web_ui_verification_cannot_inherit_real_e2e_or_start_nested_server(self) -> None:
        environment = verify_local.web_ui_environment({"REAL_E2E": "1", "STOCKSENSE_E2E": "1", "EXISTING": "value", "AI_WORKER_TOKEN": "test-only", "DATABASE_URL": "test-only", "STOCKSENSE_TEST_DATABASE_URL": "test-only", "API_PROXY_TARGET": "https://backend.invalid"})
        self.assertEqual(environment["REAL_E2E"], "0")
        self.assertEqual(environment["PLAYWRIGHT_SKIP_WEBSERVER"], "1")
        self.assertEqual(environment["EXISTING"], "value")
        self.assertEqual(environment["API_PROXY_TARGET"], "http://127.0.0.1:0")
        for name in ("AI_WORKER_TOKEN", "DATABASE_URL", "STOCKSENSE_TEST_DATABASE_URL", "STOCKSENSE_E2E"):
            self.assertNotIn(name, environment)

    def test_web_ui_supervises_only_vite_and_always_cleans_up(self) -> None:
        args = Namespace(spec=["sales-import.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5)
        run_dir = self.root / "web-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available") as ports, mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(args)
        self.assertEqual(result, 0)
        ports.assert_called_once_with([4175])
        self.assertEqual(managed.call_count, 1)
        self.assertEqual(managed.call_args.args[0], "vite")
        managed.return_value.close.assert_called_once()
        commands = [call.kwargs["command"] for call in run.call_args_list]
        self.assertEqual(len(commands), 2)
        self.assertEqual(commands[1][0], "node")
        self.assertIn("sales-import.spec.ts", commands[1])
        self.assertNotIn("go", [word for command in commands for word in command])
        evidence = json.loads((run_dir / "evidence.json").read_text(encoding="utf-8"))
        self.assertEqual(evidence["scope"], "presentation_only_no_backend_acceptance")
        self.assertEqual(evidence["status"], "passed")

    def test_web_ui_cleanup_failure_cannot_be_reported_as_passing(self) -> None:
        args = Namespace(spec=["sales-import.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5)
        run_dir = self.root / "web-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            managed.return_value.close.side_effect = verify_local.VerificationError("Vite cleanup failed")
            result = verify_local.web_ui(args)
        self.assertEqual(result, verify_local.EXIT_FAILED)
        self.assertEqual(json.loads((run_dir / "evidence.json").read_text(encoding="utf-8"))["status"], "failed")

    def test_web_ui_rejects_unknown_specs_before_starting_processes(self) -> None:
        for spec in ("../sales-import.spec.ts", "missing.spec.ts", "--help", "real-operational-workflow.spec.ts"):
            run_dir = self.root / spec.replace("/", "_")
            run_dir.mkdir()
            with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "ManagedProcess") as managed:
                result = verify_local.web_ui(Namespace(spec=[spec], timeout=20, build_timeout=15, ready_timeout=5))
            self.assertEqual(result, verify_local.EXIT_CONFIGURATION)
            managed.assert_not_called()

    def test_web_ui_requires_finite_positive_timeouts_before_process_start(self) -> None:
        for index, timeout in enumerate((0, -1, float("nan"), float("inf"))):
            run_dir = self.root / f"invalid-timeout-{index}"
            run_dir.mkdir()
            with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed:
                result = verify_local.web_ui(Namespace(spec=["sales-import.spec.ts"], timeout=timeout, build_timeout=15, ready_timeout=5))
            self.assertEqual(result, verify_local.EXIT_CONFIGURATION)
            managed.assert_not_called()

    def test_web_ui_allows_reviewed_dashboard_presentation_spec(self) -> None:
        run_dir = self.root / "dashboard-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(Namespace(spec=["dashboard-bundle.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5))
        self.assertEqual(result, 0)

    def test_web_ui_allows_reviewed_account_settings_presentation_spec(self) -> None:
        run_dir = self.root / "settings-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(Namespace(spec=["account-settings.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5))
        self.assertEqual(result, 0)
        self.assertIn("account-settings.spec.ts", run.call_args.kwargs["command"])
        managed.return_value.close.assert_called_once()

    def test_web_ui_allows_reviewed_audit_presentation_spec(self) -> None:
        run_dir = self.root / "audit-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(Namespace(spec=["audit-trail.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5))
        self.assertEqual(result, 0)
        self.assertIn("audit-trail.spec.ts", run.call_args.kwargs["command"])
        managed.return_value.close.assert_called_once()

    def test_web_ui_allows_reviewed_inventory_ledger_presentation_spec(self) -> None:
        run_dir = self.root / "ledger-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(Namespace(spec=["inventory-ledger.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5))
        self.assertEqual(result, 0)
        self.assertIn("inventory-ledger.spec.ts", run.call_args.kwargs["command"])
        managed.return_value.close.assert_called_once()

    def test_web_ui_allows_reviewed_workflow_quantity_presentation_spec(self) -> None:
        run_dir = self.root / "workflow-quantity-ui"
        run_dir.mkdir()
        with mock.patch.object(verify_local, "make_run_dir", return_value=run_dir), mock.patch.object(verify_local, "require_ports_available"), mock.patch.object(verify_local, "ManagedProcess") as managed, mock.patch.object(verify_local, "run_command") as run:
            run.return_value = subprocess.CompletedProcess([], 0)
            managed.return_value.process.pid = 123
            result = verify_local.web_ui(Namespace(spec=["workflow-quantities.spec.ts"], timeout=20, build_timeout=15, ready_timeout=5))
        self.assertEqual(result, 0)
        self.assertIn("workflow-quantities.spec.ts", run.call_args.kwargs["command"])
        managed.return_value.close.assert_called_once()

    def test_generic_command_cli_accepts_the_double_dash_delimiter(self) -> None:
        runner = Path(__file__).with_name("verify_local.py")
        result = subprocess.run(
            [PYTHON, str(runner), "command", "--name", "cli-smoke", "--timeout", "5", "--", PYTHON, "-c", "print('cli smoke')"],
            cwd=Path(__file__).resolve().parent.parent,
            text=True,
            capture_output=True,
            timeout=10,
        )

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_browser_error_detail_is_redacted(self) -> None:
        self.assertEqual(verify_local.redact_text("token=secret database=url", ("secret", "url")), "token=[REDACTED] database=[REDACTED]")

    def test_cleanup_failure_overrides_success_and_attempts_every_process(self) -> None:
        vite = mock.Mock(name="vite")
        harness = mock.Mock(name="harness")
        worker = mock.Mock(name="worker")
        vite.close.side_effect = verify_local.VerificationError("vite did not exit")
        worker.close.side_effect = verify_local.VerificationError("worker job close failed")

        errors = verify_local.close_processes((vite, harness, worker))

        self.assertEqual(verify_local.result_after_cleanup(verify_local.EXIT_OK, errors), verify_local.EXIT_FAILED)
        self.assertEqual(errors, ["vite did not exit", "worker job close failed"])
        vite.close.assert_called_once()
        harness.close.assert_called_once()
        worker.close.assert_called_once()

    def test_process_wait_timeout_is_a_cleanup_failure(self) -> None:
        managed = verify_local.ManagedProcess("stuck", [PYTHON, "-c", "pass"], self.root / "run")
        managed.job = mock.Mock()
        managed.process = mock.Mock()
        managed.process.wait.side_effect = subprocess.TimeoutExpired("stuck", 2)

        with self.assertRaisesRegex(verify_local.VerificationError, "stuck did not exit"):
            managed.close()

    def test_managed_vite_cleanup_releases_its_port(self) -> None:
        repo_root = Path(__file__).resolve().parent.parent
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        managed = verify_local.ManagedProcess("vite", verify_local.vite_command(repo_root, port), self.root / "run", cwd=repo_root / "apps" / "web")
        try:
            managed.start()
            managed.wait_ready(f"http://127.0.0.1:{port}", 15)
        finally:
            managed.close()
        verify_local.require_ports_available([port])

    @unittest.skipUnless(os.name == "nt", "Windows Job Objects are Windows-only")
    def test_failed_job_assignment_kills_the_suspended_process(self) -> None:
        run_dir = self.root / "run"
        managed = verify_local.ManagedProcess("unassigned", [PYTHON, "-c", "import time; time.sleep(30)"], run_dir)
        job = mock.Mock()
        job.assign.return_value = False

        with mock.patch.object(verify_local, "WindowsJob", return_value=job):
            with self.assertRaises(verify_local.VerificationError):
                managed.start()

        job.close.assert_called_once()
        self.assertIsNotNone(managed.process)
        self.assertIsNotNone(managed.process.poll())


if __name__ == "__main__":
    unittest.main()
