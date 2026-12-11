"""Real owned-process termination without network, models or production data."""

import subprocess
import sys
import threading
import time
import pytest

from grocery_pipeline.enrichment.control import Cancellation, Cancelled, run_owned


@pytest.mark.parametrize("ignore_term", [False, True])
def test_cancel_interrupts_owned_process_but_not_unrelated_process(ignore_term):
    cancelled = threading.Event()
    unrelated = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    timer = threading.Timer(0.3, cancelled.set)
    timer.start()
    start = time.monotonic()
    try:
        with Cancellation(cancelled.is_set):
            with pytest.raises(Cancelled):
                run_owned(
                    [
                        sys.executable,
                        "-c",
                        "import signal,time; "
                        + ("signal.signal(signal.SIGTERM,signal.SIG_IGN); " if ignore_term else "")
                        + "time.sleep(30)",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
        assert time.monotonic() - start < 3
        assert unrelated.poll() is None
    finally:
        timer.cancel()
        unrelated.terminate()
        unrelated.wait(timeout=2)


def test_cancel_reaps_detached_grandchild_holding_capture_pipe(tmp_path):
    """The parent exits on TERM, but a Chromium-like child owns the stdout pipe."""
    import json
    import psutil

    ready = tmp_path / "helper.pid"
    cancelled = threading.Event()
    helper = (
        "import os,signal,time; from pathlib import Path; "
        "signal.signal(signal.SIGTERM,signal.SIG_IGN); "
        f"Path({str(ready)!r}).write_text(str(os.getpid())); time.sleep(30)"
    )
    parent = (
        "import subprocess,sys,time; "
        f"subprocess.Popen([sys.executable,'-c',{json.dumps(helper)}],start_new_session=True); "
        "time.sleep(30)"
    )

    def request():
        deadline = time.monotonic() + 5
        while not ready.exists() and time.monotonic() < deadline:
            time.sleep(0.02)
        time.sleep(0.3)  # Let the owner discover the new descendant.
        cancelled.set()

    thread = threading.Thread(target=request)
    thread.start()
    started = time.monotonic()
    try:
        with Cancellation(cancelled.is_set):
            with pytest.raises(Cancelled):
                run_owned([sys.executable, "-c", parent], capture_output=True, timeout=10)
        assert time.monotonic() - started < 6
        pid = int(ready.read_text())
        assert not psutil.pid_exists(pid) or psutil.Process(pid).status() == psutil.STATUS_ZOMBIE
    finally:
        thread.join(timeout=6)
        if ready.exists():
            try:
                psutil.Process(int(ready.read_text())).kill()
            except psutil.NoSuchProcess:
                pass


@pytest.mark.parametrize("failure", [False, True])
def test_scope_exit_closes_registered_processes_on_success_and_error(failure):
    from grocery_pipeline.enrichment.control import popen_owned

    child = None
    try:
        with Cancellation():
            child = popen_owned([sys.executable, "-c", "import time; time.sleep(30)"])
            if failure:
                raise ValueError("operation failed")
    except ValueError:
        assert failure
    assert child.poll() is not None
