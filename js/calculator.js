/**
 * Логика подсчёта рабочих часов.
 *
 * Порт work_hours_counter.py на JavaScript.
 * Данные производственного календаря берутся из JSON-файлов xmlcalendar.ru:
 *   - поле "months" -> "days": перечисление нерабочих дней месяца,
 *     суффикс "*" — сокращённый рабочий день, суффикс "+" — перенесённый выходной;
 *   - поле "transitions" -> переносы выходных ("from" -> "to").
 */
(function (global) {
    'use strict';

    var WORK_HOURS_PER_DAY = 8;

    function pad2(value) {
        return value < 10 ? '0' + value : String(value);
    }

    function toIso(year, month, day) {
        return year + '-' + pad2(month) + '-' + pad2(day);
    }

    function daysInMonth(year, month) {
        return new Date(Date.UTC(year, month, 0)).getUTCDate();
    }

    /** 0 — воскресенье, 6 — суббота (как Date#getUTCDay). */
    function weekdayIndex(year, month, day) {
        return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    }

    function isWeekend(year, month, day) {
        var weekday = weekdayIndex(year, month, day);
        return weekday === 0 || weekday === 6;
    }

    /**
     * Разбирает запись месяца из JSON календаря.
     * @returns {{nonWorking: Set<number>, shortened: Set<number>}}
     */
    function parseMonth(calendar, month) {
        var nonWorking = new Set();
        var shortened = new Set();
        var months = (calendar && calendar.months) || [];

        for (var i = 0; i < months.length; i++) {
            if (Number(months[i].month) !== Number(month)) {
                continue;
            }
            var tokens = String(months[i].days || '').split(',');
            for (var j = 0; j < tokens.length; j++) {
                var token = tokens[j].trim();
                if (!token) {
                    continue;
                }
                var digits = token.replace(/[^\d]/g, '');
                if (!digits) {
                    continue;
                }
                var day = parseInt(digits, 10);
                if (token.indexOf('*') !== -1) {
                    shortened.add(day);
                } else {
                    nonWorking.add(day);
                }
            }
            break;
        }

        return { nonWorking: nonWorking, shortened: shortened };
    }

    /** Переносы выходных в виде {month, day} для даты-источника ("from"). */
    function parseTransitions(calendar) {
        var result = [];
        var transitions = (calendar && calendar.transitions) || [];

        for (var i = 0; i < transitions.length; i++) {
            var match = /^(\d{1,2})\.(\d{1,2})$/.exec(String(transitions[i].from || ''));
            if (!match) {
                continue;
            }
            result.push({ month: parseInt(match[1], 10), day: parseInt(match[2], 10) });
        }

        return result;
    }

    /** Приводит отпуск к виду {start, end} с корректным порядком дат. */
    function normalizeVacation(vacation) {
        if (!vacation || !vacation.start || !vacation.end) {
            return null;
        }
        return vacation.start <= vacation.end
            ? { start: vacation.start, end: vacation.end }
            : { start: vacation.end, end: vacation.start };
    }

    /** Принимает массив отпусков (или один отпуск) и отбрасывает некорректные. */
    function normalizeVacations(vacations) {
        var list = Array.isArray(vacations) ? vacations : (vacations ? [vacations] : []);
        var result = [];
        for (var i = 0; i < list.length; i++) {
            var range = normalizeVacation(list[i]);
            if (range) {
                result.push(range);
            }
        }
        return result;
    }

    function computeMonth(year, month, calendar, ranges) {
        var totalDays = daysInMonth(year, month);
        var parsed = parseMonth(calendar, month);

        // Нерабочие дни месяца вместе с днями отпуска (как weekends в Python-версии).
        var blocked = new Set(parsed.nonWorking);
        var vacationDays = new Set();

        if (ranges.length) {
            for (var day = 1; day <= totalDays; day++) {
                var dayIso = toIso(year, month, day);
                for (var r = 0; r < ranges.length; r++) {
                    if (dayIso >= ranges[r].start && dayIso <= ranges[r].end) {
                        vacationDays.add(day);
                        blocked.add(day);
                        break;
                    }
                }
            }
        }

        var workDays = 0;
        for (var current = 1; current <= totalDays; current++) {
            if (blocked.has(current)) {
                continue;
            }
            if (!isWeekend(year, month, current)) {
                workDays++;
            }
        }

        // Рабочие дни, перенесённые на выходные (в актуальных данных не встречаются,
        // но поведение повторяет Python-версию).
        var workingWeekends = [];
        var transitions = parseTransitions(calendar);
        for (var t = 0; t < transitions.length; t++) {
            var transition = transitions[t];
            if (transition.month !== Number(month)) {
                continue;
            }
            if (blocked.has(transition.day)) {
                continue;
            }
            workDays++;
            workingWeekends.push(transition.day);
        }

        var shortenedDays = [];
        parsed.shortened.forEach(function (shortenedDay) {
            if (!blocked.has(shortenedDay)) {
                shortenedDays.push(shortenedDay);
            }
        });
        shortenedDays.sort(function (a, b) { return a - b; });

        // Каждый сокращённый день уменьшает норму на один час.
        var hours = workDays * WORK_HOURS_PER_DAY - shortenedDays.length;

        return {
            year: year,
            month: month,
            totalDays: totalDays,
            workDays: workDays,
            hours: hours,
            shortenedDays: shortenedDays,
            shortenedHours: shortenedDays.length,
            workingWeekends: workingWeekends,
            vacationDays: vacationDays.size
        };
    }

    /**
     * Считает норму рабочего времени за месяц.
     *
     * @param {Object} options
     * @param {number} options.year
     * @param {number} options.month 1–12
     * @param {Object} options.calendar данные из data/calendar/<год>.json
     * @param {Array<{start: string, end: string}>} [options.vacations] даты в формате YYYY-MM-DD
     * @param {{start: string, end: string}} [options.vacation] один отпуск (устаревший вариант)
     * @returns {Object} статистика месяца
     */
    function getMonthStats(options) {
        var year = Number(options.year);
        var month = Number(options.month);
        var calendar = options.calendar;
        var vacations = normalizeVacations(options.vacations || options.vacation);

        var stats = computeMonth(year, month, calendar, vacations);
        var withoutVacation = vacations.length ? computeMonth(year, month, calendar, []) : stats;

        stats.restDays = stats.totalDays - stats.workDays;
        stats.hasVacation = vacations.length > 0;
        stats.hoursWithoutVacation = withoutVacation.hours;
        stats.vacationHours = withoutVacation.hours - stats.hours;
        stats.vacationWorkDays = withoutVacation.workDays - stats.workDays;

        return stats;
    }

    global.WorkHours = {
        WORK_HOURS_PER_DAY: WORK_HOURS_PER_DAY,
        daysInMonth: daysInMonth,
        weekdayIndex: weekdayIndex,
        isWeekend: isWeekend,
        parseMonth: parseMonth,
        parseTransitions: parseTransitions,
        normalizeVacation: normalizeVacation,
        normalizeVacations: normalizeVacations,
        getMonthStats: getMonthStats
    };
})(window);
