"""Rebuild the UI font from an upstream Bootstrap Icons 1.13.1 WOFF2 file.

Usage: python scripts/subset-icons.py /path/to/bootstrap-icons.woff2
Requires fonttools[woff]. This is a maintainer tool, never a build/runtime step.
"""

import hashlib
import json
import sys
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parents[1]


def main():
    source = Path(sys.argv[1])
    glyphs = json.loads((ROOT / "components/ui/icon-glyphs.json").read_text())
    options = subset.Options()
    options.flavor = "woff2"
    options.recalc_timestamp = False
    font = subset.load_font(str(source), options)
    unicodes = [int(code, 16) for code in glyphs.values()]
    missing = set(unicodes) - set(font.getBestCmap())
    if missing:
        raise ValueError(f"Source font is missing codepoints: {missing}")
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    target = ROOT / "app/fonts/bootstrap-ui.woff2"
    subset.save_font(font, str(target), options)
    print(f"{target.name}: {target.stat().st_size:,} bytes, {len(glyphs)} icons")
    print(f"Source SHA-256: {hashlib.sha256(source.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
