"""Cooperative cancellation that terminates only subprocesses owned by this run."""

from contextvars import ContextVar
import os
import subprocess
import threading
import time


class Cancelled(KeyboardInterrupt):
    pass


_current = ContextVar("enrichment_control", default=None)


def terminate_owned(child, force=False):
    """Windows TerminateProcess does not propagate to the owned Chromium tree."""
    if os.name == "nt":
        try:
            result = subprocess.run(
                ["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, timeout=5
            )
            if result.returncode and child.poll() is None:
                child.kill()
        except (OSError, subprocess.TimeoutExpired):
            child.kill()
    elif force:
        child.kill()
    else:
        child.terminate()


class Cancellation:
    def __init__(self, requested=lambda: False):
        self.requested = requested
        self.stopped = threading.Event()
        self.children = set()
        self.mutex = threading.Lock()

    def check(self):
        if self.requested():
            raise Cancelled

    def __enter__(self):
        self.token = _current.set(self)

        def monitor():
            signalled = {}
            while not self.stopped.wait(0.1):
                if self.requested():
                    with self.mutex:
                        for child in self.children:
                            if child.poll() is None:
                                try:
                                    if child not in signalled:
                                        terminate_owned(child)
                                        signalled[child] = time.monotonic()
                                    elif time.monotonic() - signalled[child] >= 1:
                                        terminate_owned(child, force=True)
                                except ProcessLookupError:
                                    pass

        self.thread = threading.Thread(target=monitor, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *args):
        self.stopped.set()
        self.thread.join(timeout=2)
        _current.reset(self.token)


def check_cancelled():
    control = _current.get()
    if control:
        control.check()


def track(child):
    control = _current.get()
    if control:
        with control.mutex:
            control.children.add(child)
    return child


def untrack(child):
    control = _current.get()
    if control:
        with control.mutex:
            control.children.discard(child)


def run_owned(args, **kwargs):
    """Preserve the pilot's subprocess.run interface outside a cancellable job."""
    if _current.get() is None:
        return subprocess.run(args, **kwargs)
    check_cancelled()
    timeout = kwargs.pop("timeout", None)
    kwargs.pop("capture_output", None)
    child = track(subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kwargs))
    try:
        stdout, stderr = child.communicate(timeout=timeout)
        check_cancelled()
        return subprocess.CompletedProcess(args, child.returncode, stdout, stderr)
    finally:
        if child.poll() is None:
            terminate_owned(child)
            try:
                child.wait(timeout=2)
            except subprocess.TimeoutExpired:
                terminate_owned(child, force=True)
                child.wait()
        untrack(child)
