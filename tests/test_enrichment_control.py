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
