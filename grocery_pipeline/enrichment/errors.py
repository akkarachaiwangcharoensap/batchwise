"""Stable, non-sensitive failure codes for the local analysis UI."""

import errno
import json
from pathlib import Path

CAPTURE_MESSAGES = json.loads(
    (Path(__file__).resolve().parents[2] / "data/curated/capture-failures.json").read_text()
)


def capture_message(code):
    return CAPTURE_MESSAGES.get(
        code, "The original offer could not be captured. OCR and AI extraction did not run."
    )


CRITICAL_MESSAGES = {
    "analysis_memory_unavailable": "Model memory cannot be measured safely. Install requirements-enrichment.txt and check process permissions, then Resume analysis.",
    "analysis_memory_limit": "The local model reached its memory budget and was stopped. Saved work is retained; use smol500m and Resume analysis.",
    "runtime_start_failed": "The CPU model could not start safely. Saved work is retained; check the runtime setup and worker log, then Resume analysis.",
    "capture_runtime_failed": "The flyer capture worker could not continue. Saved work is retained; check Chromium and the worker log, then Resume analysis.",
    "analysis_storage_failed": "Analysis cannot save its evidence or progress. Free disk space or repair storage, then Resume analysis.",
    "analysis_resources_exhausted": "Analysis ran out of memory or process resources. Free resources, then Resume analysis; saved work is retained.",
    "analysis_access_denied": "Analysis cannot access required files or processes. Check permissions, then Resume analysis; saved work is retained.",
    "tesseract_missing": "Tesseract is unavailable. Install it or configure ENRICHMENT_TESSERACT, then Resume analysis.",
}


def stop_message(code):
    return CRITICAL_MESSAGES.get(
        code,
        "Analysis stopped because of a critical worker error. Saved proposals are retained; check the worker log, then Resume analysis.",
    )


class SetupError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


class FatalAnalysisError(SetupError):
    """An identified worker-level failure, never inferred from an offer count."""

    def __init__(self, code):
        super().__init__(code, stop_message(code))


def critical_error(error):
    if isinstance(error, SetupError):
        return error
    if isinstance(error, MemoryError):
        return FatalAnalysisError("analysis_resources_exhausted")
    if isinstance(error, PermissionError):
        return FatalAnalysisError("analysis_access_denied")
    if isinstance(error, OSError):
        if error.errno in {errno.ENOSPC, getattr(errno, "EDQUOT", errno.ENOSPC), errno.EIO, errno.EROFS}:
            return FatalAnalysisError("analysis_storage_failed")
        if error.errno in {errno.ENOMEM, errno.EMFILE, errno.ENFILE}:
            return FatalAnalysisError("analysis_resources_exhausted")
    return None
