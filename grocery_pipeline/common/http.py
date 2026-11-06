"""Bounded, retrying HTTP client."""

from __future__ import annotations

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


def session() -> requests.Session:
    client = requests.Session()
    client.headers["User-Agent"] = "flyer-benchmark/1.0 (Statistics Canada open data)"
    client.mount(
        "https://",
        HTTPAdapter(
            max_retries=Retry(
                total=3,
                backoff_factor=1,
                status_forcelist=[429, 500, 502, 503, 504],
                allowed_methods=["GET"],
                respect_retry_after_header=True,
            )
        ),
    )
    return client
