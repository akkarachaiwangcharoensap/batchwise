"""Conservative, deterministic product identity normalization."""

from __future__ import annotations

import re
import unicodedata

STOP = set(
    "per kilogram gram grams kilograms litre litres millilitres unit dozen bags bag cuts cut fresh dry or and of the selected varieties assorted pack pkg size family value lb lbs kg g ml l".split()
)
BRANDS = re.compile(
    r"\b(?:no name|president'?s choice|compliments|great value|selection|kirkland signature|farm boy|pc|lactantia|natrel|neilson)\b",
    re.I,
)
SPECIAL = {
    "breasts": "breast",
    "thighs": "thigh",
    "drumsticks": "drumstick",
    "stewing": "stew",
    "potatoes": "potato",
    "tomatoes": "tomato",
    "berries": "berry",
}


def tokens(text: str, aliases: dict | None = None, brand: str = "") -> set[str]:
    text = unicodedata.normalize("NFKD", text.lower())
    if brand:
        text = text.replace(brand.lower(), " ")
    text = BRANDS.sub(" ", text)
    text = re.sub(
        r"\d+(?:\.\d+)?\s*%",
        lambda m: (
            " fat"
            + "".join(
                {
                    "0": "zero",
                    "1": "one",
                    "2": "two",
                    "3": "three",
                    "4": "four",
                    "5": "five",
                    "6": "six",
                    "7": "seven",
                    "8": "eight",
                    "9": "nine",
                    ".": "point",
                }.get(c, "")
                for c in m[0]
            )
            + " "
        ),
        text,
    )
    text = re.sub(r"\d+(?:\.\d+)?", " ", text)
    result = set()
    for word in re.findall("[a-z]+", text):
        word = (aliases or {}).get(word, SPECIAL.get(word, word))
        if word not in STOP and len(word) > 1:
            if word.endswith("s") and len(word) > 3 and not word.endswith(("ss", "us")):
                word = word[:-1]
            result.add(word)
    return result
