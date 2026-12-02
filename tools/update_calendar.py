#!/usr/bin/env python3
"""Скачивает производственный календарь с xmlcalendar.ru в data/calendar/.

Сайт на GitHub Pages не может запрашивать API напрямую из браузера
(сервер не отдаёт CORS-заголовки), поэтому JSON-файлы лежат рядом с сайтом.

Примеры:
    python3 tools/update_calendar.py            # текущий и следующий год
    python3 tools/update_calendar.py 2028 2029  # конкретные годы
    python3 tools/update_calendar.py --all      # обновить все годы из index.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

BASE_URL = "https://xmlcalendar.ru/data/ru/{year}/calendar.json"
DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "calendar"
INDEX_FILE = DATA_DIR / "index.json"


def fetch_calendar(year: int) -> dict:
    url = BASE_URL.format(year=year)
    with urlopen(url, timeout=20) as response:
        payload = response.read().decode("utf-8")

    data = json.loads(payload)
    if data.get("year") != year:
        raise ValueError(f"в ответе другой год: {data.get('year')!r}")
    if not isinstance(data.get("months"), list):
        raise ValueError("в ответе нет списка months")
    return data


def save_calendar(year: int, data: dict) -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = DATA_DIR / f"{year}.json"
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return path


def write_index() -> list[int]:
    years = sorted(
        int(path.stem)
        for path in DATA_DIR.glob("*.json")
        if path.stem.isdigit()
    )
    index = {
        "years": years,
        "source": "https://xmlcalendar.ru",
        "updated": date.today().isoformat(),
    }
    INDEX_FILE.write_text(
        json.dumps(index, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return years


def existing_years() -> list[int]:
    if not INDEX_FILE.exists():
        return []
    try:
        data = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    return [int(year) for year in data.get("years", [])]


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Обновление данных производственного календаря")
    parser.add_argument("years", nargs="*", type=int, help="годы для загрузки")
    parser.add_argument("--all", action="store_true", help="перекачать все годы из index.json")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    today = date.today()

    if args.years:
        years = args.years
    elif args.all:
        years = existing_years()
        if not years:
            print("В index.json нет годов — укажите годы явно.", file=sys.stderr)
            return 1
    else:
        years = [today.year, today.year + 1]

    failed = 0
    for year in sorted(set(years)):
        try:
            data = fetch_calendar(year)
        except HTTPError as error:
            failed += 1
            print(f"{year}: нет данных на сервере (HTTP {error.code}) — пропущено", file=sys.stderr)
            continue
        except (URLError, ValueError, json.JSONDecodeError) as error:
            failed += 1
            print(f"{year}: ошибка загрузки — {error}", file=sys.stderr)
            continue

        path = save_calendar(year, data)
        months = len(data.get("months", []))
        print(f"{year}: сохранено {path.relative_to(DATA_DIR.parent.parent)} ({months} мес.)")

    years_in_index = write_index()
    print(f"index.json: годы {', '.join(map(str, years_in_index)) or '—'}")

    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
