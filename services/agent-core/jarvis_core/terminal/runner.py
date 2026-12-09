"""Supervised, hash-locked subprocess runners for JARVIS Phase 7 Terminal Control."""

from __future__ import annotations

import os
import shlex
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Any

from ..security import compute_command_hash, redact_secrets

MAX_OUTPUT_CHARS = 65536

RUNNER_CANDIDATES: dict[str, list[str]] = {
    "powershell": ["powershell.exe", "pwsh"],
    "cmd": ["cmd.exe"],
    "python": [sys.executable, "python3", "python"],
    "node": ["node"],
    "git": ["git"],
    "docker": ["docker"],
    "ssh": ["ssh"],
    "bash": ["bash"],
}

_DESTRUCTIVE_RE_TOKENS = (
    "rm -rf",
    "del /f",
    "rmdir /s",
    "format ",
    "mkfs",
    "dd if=",
    "shutdown",
    "restart-computer",
    "reset --hard",
    "push --force",
    "system prune",
    "drop table",
)

_NETWORK_TOKENS = (
    "curl",
    "wget",
    "invoke-webrequest",
    "iwr",
    "ssh",
    "scp",
    "git clone",
    "git fetch",
    "git pull",
    "git push",
    "npm install",
    "pip install",
    "docker pull",
    "docker push",
)

_FS_WRITE_TOKENS = (
    "rm ",
    "del ",
    "mv ",
    "cp ",
    "mkdir",
    "touch",
    "write",
    "install",
    "commit",
    "checkout",
    "clean",
    "prune",
    ">",
)


def resolve_confined_cwd(working_dir: str | None, workspace_root: str) -> str:
    base = os.path.realpath(workspace_root)
    if not working_dir or not working_dir.strip():
        return base
    raw = working_dir.strip()
    candidate = raw if os.path.isabs(raw) else os.path.join(base, raw)
    resolved = os.path.realpath(candidate)
    if resolved != base and not resolved.startswith(base + os.sep):
        raise ValueError(f"ERR_PERMISSION_DENIED: Working directory '{working_dir}' escapes workspace confinement.")
    if not os.path.isdir(resolved):
        raise ValueError(f"ERR_VALIDATION_FAILED: Working directory '{working_dir}' does not exist.")
    return resolved


def find_runner_executable(shell: str) -> str | None:
    candidates = RUNNER_CANDIDATES.get(shell, [])
    for cand in candidates:
        if os.path.isabs(cand) and os.path.exists(cand):
            return cand
        resolved = shutil.which(cand)
        if resolved:
            return resolved
    return None


def build_argv(shell: str, executable: str, command: str) -> list[str]:
    if shell == "powershell":
        return [executable, "-NoProfile", "-Command", command]
    if shell == "cmd":
        return [executable, "/C", command]
    if shell == "bash":
        return [executable, "-c", command]

    tokens = shlex.split(command)
    if not tokens:
        raise ValueError("ERR_VALIDATION_FAILED: Command produced an empty argument vector.")

    # Allow both "status" and "git status" inside the git runner (same for python/node/docker/ssh)
    first = os.path.basename(tokens[0]).lower()
    runner_aliases = {
        "python": {"python", "python3", "python.exe"},
        "node": {"node", "node.exe"},
        "git": {"git", "git.exe"},
        "docker": {"docker", "docker.exe"},
        "ssh": {"ssh", "ssh.exe"},
    }.get(shell, set())

    if first in runner_aliases:
        tokens = tokens[1:]
        if not tokens and shell not in ("python", "node"):
            raise ValueError(f"ERR_VALIDATION_FAILED: Runner '{shell}' requires arguments after '{first}'.")
    return [executable, *tokens]


def analyze_command(
    shell: str,
    command: str,
    workspace_root: str,
    working_dir: str | None = None,
    purpose: str | None = None,
    request_elevation: bool = False,
) -> dict[str, Any]:
    if shell not in RUNNER_CANDIDATES:
        raise ValueError(f"ERR_VALIDATION_FAILED: Unsupported shell/runner '{shell}'.")

    clean_cmd = command.strip()
    if not clean_cmd:
        raise ValueError("ERR_VALIDATION_FAILED: Command string cannot be empty.")

    secret_scan = redact_secrets(clean_cmd)
    if secret_scan.redacted_count > 0:
        raise PermissionError(
            f"ERR_SECRET_DETECTED: Terminal command contains secret material ({', '.join(secret_scan.matched_types)})."
        )

    cwd = resolve_confined_cwd(working_dir, workspace_root)
    exe_path = find_runner_executable(shell)
    display_exe = exe_path or RUNNER_CANDIDATES[shell][0]
    argv = build_argv(shell, display_exe, clean_cmd)

    cmd_lower = clean_cmd.lower()
    destructive_hits = [tok for tok in _DESTRUCTIVE_RE_TOKENS if tok in cmd_lower]
    net_hits = [tok for tok in _NETWORK_TOKENS if tok in cmd_lower]
    fs_hits = [tok for tok in _FS_WRITE_TOKENS if tok in cmd_lower]

    requires_elevation = bool(request_elevation or "runas" in cmd_lower or "sudo " in cmd_lower)

    filesystem_note = (
        f"May modify files inside '{cwd}' ({', '.join(fs_hits)})."
        if fs_hits or destructive_hits
        else f"Read/inspect access scoped to working directory '{cwd}'."
    )
    network_note = (
        f"May initiate outbound network activity ({', '.join(net_hits)})."
        if net_hits or shell == "ssh"
        else "No explicit outbound network tool detected in command."
    )
    privilege_note = (
        "Requests Just-In-Time OS Elevation (UAC runas prompt required on Windows; no permanent admin token)."
        if requires_elevation
        else "Standard user privilege (least-privilege subprocess, shell=False)."
    )
    destructive_warning = (
        f"Destructive or state-mutating pattern detected ({', '.join(destructive_hits)}). Verify targets carefully before approving."
        if destructive_hits
        else None
    )

    resolved_purpose = (purpose or "").strip()
    if not resolved_purpose:
        resolved_purpose = f"Execute '{clean_cmd[:96]}' via {shell} inside {os.path.basename(cwd) or cwd}."

    cmd_hash = compute_command_hash(shell, cwd, clean_cmd)
    return {
        "shell": shell,
        "resolvedExecutable": display_exe,
        "runnerAvailable": bool(exe_path),
        "workingDir": cwd,
        "command": clean_cmd,
        "argv": argv,
        "purpose": resolved_purpose,
        "implications": {
            "filesystem": filesystem_note,
            "network": network_note,
            "privilege": privilege_note,
            "destructiveWarning": destructive_warning,
            "requiresElevation": requires_elevation,
        },
        "commandHash": cmd_hash,
    }


@dataclass
class _ActiveJob:
    job_id: str
    proc: subprocess.Popen[str]
    status: str = "RUNNING"
    exit_code: int | None = None
    stdout_chunks: list[str] = field(default_factory=list)
    stderr_chunks: list[str] = field(default_factory=list)
    stdout_len: int = 0
    stderr_len: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)
    timed_out: bool = False
    cancelled: bool = False


class TerminalProcessManager:
    def __init__(self, workspace_root: str) -> None:
        self._workspace_root = os.path.realpath(workspace_root)
        self._jobs: dict[str, _ActiveJob] = {}
        self._lock = threading.Lock()

    def capabilities(self) -> list[dict[str, Any]]:
        is_windows = sys.platform == "win32"
        items: list[dict[str, Any]] = []
        for shell, candidates in RUNNER_CANDIDATES.items():
            resolved = find_runner_executable(shell)
            items.append(
                {
                    "shell": shell,
                    "executable": candidates[0],
                    "available": bool(resolved),
                    "resolvedPath": resolved,
                    "supportsElevation": is_windows,
                }
            )
        return items

    def analyze(
        self,
        shell: str,
        command: str,
        working_dir: str | None = None,
        purpose: str | None = None,
        request_elevation: bool = False,
    ) -> dict[str, Any]:
        return analyze_command(
            shell=shell,
            command=command,
            workspace_root=self._workspace_root,
            working_dir=working_dir,
            purpose=purpose,
            request_elevation=request_elevation,
        )

    def start_job(
        self,
        job_id: str,
        shell: str,
        working_dir: str,
        command: str,
        expected_hash: str,
        timeout_sec: int = 30,
        request_elevation: bool = False,
        emergency_stopped: bool = False,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Terminal execution blocked while Emergency Stop is active.")

        analysis = analyze_command(
            shell=shell,
            command=command,
            workspace_root=self._workspace_root,
            working_dir=working_dir,
            request_elevation=request_elevation,
        )
        if analysis["commandHash"] != expected_hash:
            raise PermissionError(
                "ERR_COMMAND_HASH_MISMATCH: Command, shell, or working directory does not match the approved SHA-256 hash lock."
            )

        if analysis["implications"]["requiresElevation"] and sys.platform != "win32":
            raise PermissionError(
                "ERR_PERMISSION_DENIED: Just-In-Time UAC elevation requires a native Windows desktop host; refusing unverified privilege escalation."
            )

        exe_path = find_runner_executable(shell)
        if not exe_path:
            raise FileNotFoundError(
                f"ERR_VALIDATION_FAILED: Runner '{shell}' executable is not installed on this host."
            )

        argv = build_argv(shell, exe_path, analysis["command"])
        proc = subprocess.Popen(
            argv,
            cwd=analysis["workingDir"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            shell=False,
            text=True,
            errors="replace",
            bufsize=1,
        )

        job = _ActiveJob(job_id=job_id, proc=proc)
        with self._lock:
            self._jobs[job_id] = job

        def _pump(stream: Any, target_chunks: list[str], is_stderr: bool) -> None:
            try:
                if stream is None:
                    return
                for line in iter(stream.readline, ""):
                    with job.lock:
                        cur_len = job.stderr_len if is_stderr else job.stdout_len
                        if cur_len < MAX_OUTPUT_CHARS:
                            remaining = MAX_OUTPUT_CHARS - cur_len
                            piece = line[:remaining]
                            target_chunks.append(piece)
                            if is_stderr:
                                job.stderr_len += len(piece)
                            else:
                                job.stdout_len += len(piece)
            finally:
                try:
                    if stream is not None:
                        stream.close()
                except Exception:
                    pass

        def _wait_and_timeout() -> None:
            deadline = time.monotonic() + max(1, min(120, int(timeout_sec)))
            while proc.poll() is None:
                if time.monotonic() > deadline:
                    with job.lock:
                        job.timed_out = True
                    try:
                        proc.terminate()
                        proc.wait(timeout=1.5)
                    except Exception:
                        try:
                            proc.kill()
                        except Exception:
                            pass
                    break
                time.sleep(0.05)

            code = proc.poll()
            with job.lock:
                job.exit_code = code
                if job.cancelled or job.timed_out:
                    job.status = "CANCELLED"
                elif code == 0:
                    job.status = "COMPLETED"
                else:
                    job.status = "FAILED"

        threading.Thread(target=_pump, args=(proc.stdout, job.stdout_chunks, False), daemon=True).start()
        threading.Thread(target=_pump, args=(proc.stderr, job.stderr_chunks, True), daemon=True).start()
        threading.Thread(target=_wait_and_timeout, daemon=True).start()

        return self.poll_job(job_id)

    def poll_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
        if not job:
            raise ValueError(f"ERR_VALIDATION_FAILED: Terminal job '{job_id}' not found on sidecar.")
        with job.lock:
            raw_out = "".join(job.stdout_chunks)
            raw_err = "".join(job.stderr_chunks)
            out_redacted = redact_secrets(raw_out)
            err_redacted = redact_secrets(raw_err)
            stderr_val = err_redacted.sanitized
            if job.timed_out and "[TIMEOUT]" not in stderr_val:
                stderr_val = (stderr_val + "\n[TIMEOUT] Process terminated after exceeding timeout budget.").strip()
            return {
                "jobId": job.job_id,
                "pid": job.proc.pid,
                "status": job.status,
                "exitCode": job.exit_code,
                "stdout": out_redacted.sanitized,
                "stderr": stderr_val,
                "dlpRedactedCount": out_redacted.redacted_count + err_redacted.redacted_count,
            }

    def cancel_job(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
        if not job:
            raise ValueError(f"ERR_VALIDATION_FAILED: Terminal job '{job_id}' not found on sidecar.")
        with job.lock:
            job.cancelled = True
            if job.proc.poll() is None:
                try:
                    job.proc.terminate()
                except Exception:
                    try:
                        job.proc.kill()
                    except Exception:
                        pass
                job.status = "CANCELLED"
        time.sleep(0.05)
        with job.lock:
            if job.proc.poll() is None:
                try:
                    job.proc.kill()
                except Exception:
                    pass
            job.exit_code = job.proc.poll()
            job.status = "CANCELLED"
        return self.poll_job(job_id)

    def cancel_all(self) -> int:
        with self._lock:
            ids = list(self._jobs.keys())
        stopped = 0
        for jid in ids:
            with self._lock:
                job = self._jobs.get(jid)
            if job and job.proc.poll() is None:
                self.cancel_job(jid)
                stopped += 1
        return stopped
