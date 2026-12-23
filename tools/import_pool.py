"""Import the NCVEC 2026–2030 Technician pool, corrected February 19, 2026.

Install pypdf (tested with 6.21.4), then run
python tools/import_pool.py PATH_TO_OFFICIAL_PDF [--check]
Use --check to compare the deployed data against all pages without writing.
"""

import argparse
import json
import re
from pathlib import Path

from pypdf import PdfReader


OUTPUT = Path(__file__).resolve().parents[1] / "public/data/questions.json"
BLOCK = re.compile(r"^(T\d[A-Z]\d\d) \(([A-D])\)[^\n]*\n(.*?)~~", re.M | re.S)
CHOICE = re.compile(r"^([ABCD])\.[ \t]+", re.M)


def clean(text):
    # The line break in T9A04 falls inside the compound "quarter-wave".
    return " ".join(re.sub(r"(?<=-)\s*\n\s*", "", text).split())


def read_pool(pdf_path):
    text = "\n".join(page.extract_text() for page in PdfReader(pdf_path).pages)
    corrections = dict(re.findall(r"^(T\d[A-Z]\d\d) – change the question to read: *\n([^\n]+)", text, re.M))
    if set(corrections) != {"T1C01", "T5A05", "T7A09", "T0A10"}:
        raise ValueError("Expected the February 19, 2026 errata page")
    pool = []
    for code, key, body in BLOCK.findall(text):
        parts = CHOICE.split(body)
        if parts[1::2] != list("ABCD"):
            raise ValueError(f"{code}: missing or out-of-order choice labels")
        question, *choices = map(clean, parts[::2])
        if not question or not all(choices):
            raise ValueError(f"{code}: empty question or choice")
        if code in corrections and clean(corrections[code]) != question:
            raise ValueError(f"{code}: question differs from published errata")
        row = dict(id=code, question=question, choices=choices, answer="ABCD".index(key))
        figure = re.search(r"\bfigure (T-\d+)\b", question)
        if figure:
            row["figure"] = figure[1]
        pool.append(row)
    ids = {row["id"] for row in pool}
    if len(pool) != 409 or len(ids) != 409 or len({code[:3] for code in ids}) != 35:
        raise ValueError("Expected 409 unique questions in 35 topic groups")
    return pool


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    pool = read_pool(args.pdf)
    if args.check:
        if pool != json.loads(OUTPUT.read_text(encoding="utf-8")):
            raise SystemExit("Pool does not match PDF")
    else:
        rows = ",\n".join(json.dumps(q, ensure_ascii=False, separators=(",", ":")) for q in pool)
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text("[\n" + rows + "\n]\n", encoding="utf-8")
    print("Verified 409 questions, 35 groups, 4 errata")


if __name__ == "__main__":
    main()
