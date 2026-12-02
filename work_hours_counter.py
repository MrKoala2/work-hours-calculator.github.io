from calendar import monthrange
from datetime import date, timedelta
from functools import cached_property

import requests
from numpy import busday_count


class WorkHoursCounter:
    WORK_HOURS_PER_DAY = 8

    shortened_days = set()

    def __init__(self, year: int = date.today().year, month: int = date.today().month, vacation: tuple = ()):
        self.year = year
        self.month = month
        self.vacation = vacation

        self._first_day_of_month = date(year, month, 1)
        self._first_day_of_second_month = date(year, month, 1) + timedelta(days=monthrange(year, month)[1])

    def __str__(self):
        msg = f"В период с {self._first_day_of_month.strftime('%d.%m.%Y')} по {(self._first_day_of_second_month - timedelta(days=1)).strftime('%d.%m.%Y')} рабочих часов: {self.get_work_hours()}"
        if self.vacation:
            msg += f"\n(с учётом отпуска с {self.vacation[0]} по {self.vacation[1]})"
        if self.shortened_days:
            msg += f"\nСокращённые дни: {', '.join([day.strftime('%d.%m.%Y') for day in self.shortened_days])}"
        return msg

    @cached_property
    def xml_calendar_data(self) -> dict:
        try:
            response = requests.get(f"https://xmlcalendar.ru/data/ru/{self.year}/calendar.json", timeout=10)
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as e:
            raise ConnectionError(f"Не удалось скачать данные о календаре: {e}")

    def parse_vacation(self) -> set[date]:
        if len(self.vacation) != 2:
            raise ValueError("Введите даты начала и окончания отпуска")

        start_vacation, end_vacation = [date.strptime(day, "%d.%m.%Y") for day in self.vacation]
        if start_vacation > end_vacation:
            raise ValueError("Дата окончания отпуска не может быть раньше даты начала")

        vacation_days = set()
        current_day = start_vacation
        while current_day <= end_vacation:
            vacation_days.add(current_day)
            current_day += timedelta(days=1)
        return vacation_days

    def get_weekends(self) -> set[date]:
        weekends = set()
        for month in self.xml_calendar_data.get("months", []):
            if month["month"] == self.month:
                for day in month["days"].replace("+", "").split(","):
                    if "*" in day:
                        self.shortened_days.add(date(self.year, self.month, int(day.replace("*", ""))))
                        continue
                    weekends.add(date(self.year, self.month, int(day)))
        if self.vacation:
            weekends.update(self.parse_vacation())
        return weekends

    def get_work_days_count(self, weekends: list[date]) -> int:
        work_days = busday_count(self._first_day_of_month, self._first_day_of_second_month, holidays=weekends)
        for day in self.xml_calendar_data.get("transitions", []):
            transit_date = date.strptime(f"{self.year}.{day['from']}", "%Y.%m.%d")  # day['from'] - m.d
            if transit_date.month == self.month and transit_date not in weekends:
                work_days += 1
        return int(work_days)

    def get_work_hours(self) -> int:
        weekends = sorted(self.get_weekends())
        shortened_days_count = len([day for day in self.shortened_days if day not in weekends])
        return self.get_work_days_count(weekends) * self.WORK_HOURS_PER_DAY - shortened_days_count


# test = WorkHoursCounter(vacation=("01.01.2026", "10.01.2026"))
test = WorkHoursCounter()
print(test)
