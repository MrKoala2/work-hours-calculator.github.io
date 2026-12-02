#!/usr/bin/env python3
"""Генерирует эталонные значения из work_hours_counter.py для tools/verify.mjs.

Запуск:
    .venv/bin/python tools/make_expected.py
    bun tools/verify.mjs

Нужен только для проверки, что JS-версия считает так же, как Python-скрипт.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from work_hours_counter import WorkHoursCounter  # noqa: E402

OUTPUT = ROOT / "tools" / "expected.json"
YEARS = (2026, 2027)

VACATIONS = (
    ("2026-01-01", "2026-01-10"),
    ("2026-04-27", "2026-05-15"),
    ("2026-12-31", "2026-12-31"),
    ("2027-02-10", "2027-02-16"),
    ("2027-04-30", "2027-05-12"),
    ("2027-06-01", "2027-06-30"),
    ("2027-11-15", "2027-12-10"),
)


def work_hours(year: int, month: int, vacation: tuple[str, ...] = ()) -> int:
    # shortened_days — атрибут класса, поэтому сбрасываем его перед каждым расчётом.
    WorkHoursCounter.shortened_days = set()
    return WorkHoursCounter(year=year, month=month, vacation=vacation).get_work_hours()


def to_ru(iso_date: str) -> str:
    return f"{iso_date[8:10]}.{iso_date[5:7]}.{iso_date[0:4]}"


def build_cases() -> list[dict]:
    cases: list[dict] = []

    for year in YEARS:
        for month in range(1, 13):
            cases.append({
                "year": year,
                "month": month,
                "vacation": None,
                "hours": work_hours(year, month),
            })

    for start, end in VACATIONS:
        vacation = (to_ru(start), to_ru(end))
        months = sorted({(int(start[:4]), int(start[5:7])), (int(end[:4]), int(end[5:7]))})
        for year, month in months:
            cases.append({
                "year": year,
                "month": month,
                "vacation": {"start": start, "end": end},
                "hours": work_hours(year, month, vacation),
            })

    return cases


def main() -> None:
    cases = build_cases()
    OUTPUT.write_text(
        json.dumps(cases, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"{OUTPUT.relative_to(ROOT)}: {len(cases)} кейсов")


if __name__ == "__main__":
    main()
