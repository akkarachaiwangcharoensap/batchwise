"""Canada Post FSA mapping; city observations are never territorial averages."""

from __future__ import annotations

PROVINCES = {
    "Newfoundland and Labrador": "NL",
    "Prince Edward Island": "PE",
    "Nova Scotia": "NS",
    "New Brunswick": "NB",
    "Quebec": "QC",
    "Ontario": "ON",
    "Manitoba": "MB",
    "Saskatchewan": "SK",
    "Alberta": "AB",
    "British Columbia": "BC",
    "Yukon": "YT",
    "Northwest Territories": "NT",
    "Nunavut": "NU",
}
FIRST = dict(
    zip(
        "ABCEGHJKLMNPRSTVY",
        [
            "NL",
            "NS",
            "PE",
            "NB",
            "QC",
            "QC",
            "QC",
            "ON",
            "ON",
            "ON",
            "ON",
            "ON",
            "MB",
            "SK",
            "AB",
            "BC",
            "YT",
        ],
    )
)


def province(postal: str) -> str:
    postal = postal.replace(" ", "").upper()
    if postal.startswith("X"):
        return {"X0A": "NU", "X0B": "NU", "X0C": "NU", "X0E": "NT", "X0G": "NT", "X1A": "NT"}.get(
            postal[:3], "CA"
        )
    return FIRST.get(postal[:1], "CA")


def geography(label: str) -> tuple[str, str]:
    if label == "Canada":
        return "country", "CA"
    if label in PROVINCES:
        return "province", PROVINCES[label]
    parts = label.rsplit(",", 1)
    if len(parts) == 2 and parts[1].strip() in PROVINCES:
        return "city", PROVINCES[parts[1].strip()]
    raise ValueError(f"Unknown geography: {label}")
