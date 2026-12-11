"""Cooperative cancellation that terminates only subprocesses owned by this run."""

from contextvars import ContextVar
import os
import subprocess

try:
    import psutil
except ImportError:
    psutil = None
import threading
import time


class Cancelled(KeyboardInterrupt):
    pass


_current = ContextVar("enrichment_control", default=None)


def remember_descendants(child):
    """Retain process identities before parents exit or Chromium reparents helpers."""
    if psutil is None or not hasattr(child, "pid"):
        return
    if not hasattr(child, "_owned_process"):
        try:
            child._owned_process = psutil.Process(child.pid)
        except (psutil.Error, OSError):
            return
        child._owned_descendants = {}
    try:
        for descendant in child._owned_process.children(recursive=True):
            child._owned_descendants[descendant.pid] = descendant
    except (psutil.Error, OSError):
        pass


def terminate_owned(child, force=False):
    """Signal only this run's processes, including helpers whose parent has exited."""
    remember_descendants(child)
    if os.name == "nt" and child.poll() is None:
        try:
            result = subprocess.run(
                ["taskkill", "/PID", str(child.pid), "/T", "/F"], capture_output=True, timeout=5
            )
            if result.returncode and child.poll() is None:
                child.kill()
        except (OSError, subprocess.TimeoutExpired):
            child.kill()
    elif os.name != "nt" and child.poll() is None:
        child.kill() if force else child.terminate()
    # Give the browser owner a chance to close its contexts first. On escalation
    # psutil checks creation times, so retained PIDs cannot target reused processes.
    if force:
        for process in list(getattr(child, "_owned_descendants", {}).values()):
            try:
                process.kill()
            except psutil.NoSuchProcess:
                pass


def close_owned(child, timeout=2):
    remember_descendants(child)
    if child.poll() is None:
        terminate_owned(child)
        try:
            child.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            pass
    terminate_owned(child, force=True)
    child.wait(timeout=5)
    if psutil is not None:
        psutil.wait_procs(list(getattr(child, "_owned_descendants", {}).values()), timeout=2)


def popen_owned(args, **kwargs):
    if psutil is None:
        from grocery_pipeline.enrichment.errors import SetupError

        raise SetupError("runtime_missing", "Install requirements-enrichment.txt (psutil) before analysis.")
    # Separate sessions also keep terminal signals from interrupting cleanup twice.
    if os.name != "nt":
        kwargs.setdefault("start_new_session", True)
    child = subprocess.Popen(args, **kwargs)
    try:
        return track(child)
    except BaseException:
        child.kill()
        child.wait(timeout=5)
        raise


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
                with self.mutex:
                    children = list(self.children)
                for child in children:
                    remember_descendants(child)
                    if self.requested():
                        try:
                            if child not in signalled:
                                terminate_owned(child)
                                signalled[child] = time.monotonic()
                            elif time.monotonic() - signalled[child] >= 1:
                                # Descendants may still hold stdout open after the
                                # direct child exits. Never gate escalation on poll().
                                terminate_owned(child, force=True)
                        except ProcessLookupError:
                            pass

        self.thread = threading.Thread(target=monitor, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *args):
        self.stopped.set()
        self.thread.join(timeout=2)
        try:
            for child in list(self.children):
                close_owned(child)
        finally:
            _current.reset(self.token)


def check_cancelled():
    control = _current.get()
    if control:
        control.check()


def track(child):
    remember_descendants(child)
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
    child = popen_owned(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kwargs)
    try:
        stdout, stderr = child.communicate(timeout=timeout)
        check_cancelled()
        return subprocess.CompletedProcess(args, child.returncode, stdout, stderr)
    finally:
        close_owned(child)
        untrack(child)
