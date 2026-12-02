(function () {
    'use strict';

    var WorkHours = window.WorkHours;
    if (!WorkHours) {
        return;
    }

    var MONTHS = [
        'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
        'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
    ];
    var WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    var DAY_FORMS = ['день', 'дня', 'дней'];

    var state = {
        year: 0,
        month: 0,
        vacations: [],
        pendingStart: null,
        pendingEnd: null,
        editingIndex: null,
        calViewYear: 0,
        calViewMonth: 0,
        availableYears: [],
        cache: new Map(),
        renderToken: 0
    };

    var els = {};

    function $(id) {
        return document.getElementById(id);
    }

    function pad2(value) {
        return value < 10 ? '0' + value : String(value);
    }

    function toIso(year, month, day) {
        return year + '-' + pad2(month) + '-' + pad2(day);
    }

    function parseIso(value) {
        var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
        if (!match) {
            return null;
        }
        return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }

    function formatIso(value) {
        var parsed = parseIso(value);
        if (!parsed) {
            return '';
        }
        return pad2(parsed.day) + '.' + pad2(parsed.month) + '.' + parsed.year;
    }

    function formatShort(day, month) {
        return pad2(day) + '.' + pad2(month);
    }

    function plural(count, forms) {
        var abs = Math.abs(count) % 100;
        var last = abs % 10;
        if (abs > 10 && abs < 20) {
            return forms[2];
        }
        if (last > 1 && last < 5) {
            return forms[1];
        }
        if (last === 1) {
            return forms[0];
        }
        return forms[2];
    }

    function daysInclusive(startIso, endIso) {
        var start = parseIso(startIso);
        var end = parseIso(endIso);
        if (!start || !end) {
            return 0;
        }
        var diff = Date.UTC(end.year, end.month - 1, end.day) - Date.UTC(start.year, start.month - 1, start.day);
        return Math.round(diff / 86400000) + 1;
    }

    function todayIso() {
        var now = new Date();
        return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
    }

    function mondayFirstWeekday(year, month, day) {
        return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
    }

    function cacheElements() {
        els.monthSelect = $('monthSelect');
        els.prevMonth = $('prevMonth');
        els.nextMonth = $('nextMonth');
        els.rangeControl = $('rangeControl');
        els.rangeButton = $('rangeButton');
        els.rangeText = $('rangeText');
        els.rangeMeta = $('rangeMeta');
        els.vacationList = $('vacationList');
        els.popover = $('calendarPopover');
        els.calTitle = $('calTitle');
        els.calPrev = $('calPrev');
        els.calNext = $('calNext');
        els.calWeekdays = $('calWeekdays');
        els.calGrid = $('calGrid');
        els.calReset = $('calReset');
        els.calApply = $('calApply');
        els.calHint = $('calHint');
        els.result = $('result');
        els.resultPeriod = $('resultPeriod');
        els.resultHours = $('resultHours');
        els.statWorkDays = $('statWorkDays');
        els.statRestDays = $('statRestDays');
        els.statShortened = $('statShortened');
        els.statVacation = $('statVacation');
        els.vacationRow = $('vacationRow');
        els.vacationBase = $('vacationBase');
        els.status = $('status');
        els.yearsInfo = $('yearsInfo');
    }

    function bindEvents() {
        els.monthSelect.addEventListener('change', function () {
            var parsed = /^(\d{4})-(\d{2})$/.exec(els.monthSelect.value);
            if (!parsed) {
                return;
            }
            state.year = Number(parsed[1]);
            state.month = Number(parsed[2]);
            onMonthChanged();
        });

        els.prevMonth.addEventListener('click', function () { shiftMonth(-1); });
        els.nextMonth.addEventListener('click', function () { shiftMonth(1); });

        els.rangeButton.addEventListener('click', function () {
            if (els.popover.hidden) {
                openPicker(null, null);
            } else {
                closePicker();
            }
        });

        els.calPrev.addEventListener('click', function () { shiftPickerMonth(-1); });
        els.calNext.addEventListener('click', function () { shiftPickerMonth(1); });
        els.calReset.addEventListener('click', clearVacations);
        els.calApply.addEventListener('click', closePicker);

        // Клики внутри календаря не должны доходить до document: перерисовка сетки
        // отсоединяет нажатую кнопку, и проверка contains() на document уже не сработает.
        els.popover.addEventListener('click', function (event) {
            event.stopPropagation();
        });

        document.addEventListener('click', onDocumentClick);
        document.addEventListener('keydown', onKeyDown);
    }

    function onMonthChanged() {
        if (!els.popover.hidden) {
            state.calViewYear = state.year;
            state.calViewMonth = state.month;
            renderPicker();
        }
        render();
    }

    function onDocumentClick(event) {
        if (els.popover.hidden) {
            return;
        }

        var target = event.target;
        if (!target || !document.documentElement.contains(target)) {
            // Элемент уже перерисован — считаем клик «внутренним».
            return;
        }
        if (els.rangeControl.contains(target)) {
            return;
        }
        closePicker();
    }

    function onKeyDown(event) {
        if (event.key === 'Escape' && !els.popover.hidden) {
            closePicker();
            els.rangeButton.focus();
        }
    }

    function loadIndex() {
        return fetch('data/calendar/index.json', { cache: 'no-store' })
            .then(function (response) {
                if (!response.ok) {
                    throw new Error('index');
                }
                return response.json();
            })
            .then(function (data) {
                var years = Array.isArray(data.years) ? data.years.map(Number) : [];
                years = years.filter(function (year) { return Number.isFinite(year); });
                years.sort(function (a, b) { return a - b; });
                return years;
            })
            .catch(function () {
                return [];
            });
    }

    function loadCalendar(year) {
        if (state.cache.has(year)) {
            return state.cache.get(year);
        }

        var request = fetch('data/calendar/' + year + '.json', { cache: 'no-store' })
            .then(function (response) {
                if (!response.ok) {
                    throw new Error('Нет данных календаря за ' + year + ' год.');
                }
                return response.json();
            })
            .catch(function (error) {
                state.cache.delete(year);
                if (window.location.protocol === 'file:') {
                    throw new Error('Браузер не даёт прочитать JSON с диска. Откройте сайт через локальный сервер, например: python3 -m http.server');
                }
                throw error;
            });

        state.cache.set(year, request);
        return request;
    }

    function renderMonthSelect() {
        var years = state.availableYears.length ? state.availableYears : [state.year];
        els.monthSelect.innerHTML = '';

        years.forEach(function (year) {
            var group = document.createElement('optgroup');
            group.label = String(year);

            for (var month = 1; month <= 12; month++) {
                var option = document.createElement('option');
                option.value = year + '-' + pad2(month);
                option.textContent = MONTHS[month - 1];
                group.appendChild(option);
            }

            els.monthSelect.appendChild(group);
        });

        syncMonthControls();
    }

    function syncMonthControls() {
        els.monthSelect.value = state.year + '-' + pad2(state.month);

        var years = state.availableYears;
        if (years.length) {
            var minMonth = years[0] * 12;
            var maxMonth = years[years.length - 1] * 12 + 11;
            var currentMonth = state.year * 12 + (state.month - 1);
            els.prevMonth.disabled = currentMonth <= minMonth;
            els.nextMonth.disabled = currentMonth >= maxMonth;
        } else {
            els.prevMonth.disabled = false;
            els.nextMonth.disabled = false;
        }
    }

    function shiftMonth(delta) {
        var years = state.availableYears;
        var target = state.year * 12 + (state.month - 1) + delta;

        if (years.length) {
            var minMonth = years[0] * 12;
            var maxMonth = years[years.length - 1] * 12 + 11;
            target = Math.min(Math.max(target, minMonth), maxMonth);
        }

        state.year = Math.floor(target / 12);
        state.month = (target % 12) + 1;

        if (!els.popover.hidden) {
            state.calViewYear = state.year;
            state.calViewMonth = state.month;
            renderPicker();
        }

        render();
    }

    function shiftPickerMonth(delta) {
        var target = state.calViewYear * 12 + (state.calViewMonth - 1) + delta;
        state.calViewYear = Math.floor(target / 12);
        state.calViewMonth = (target % 12) + 1;
        renderPicker();
    }

    function openPicker(range, index) {
        els.popover.hidden = false;
        els.rangeButton.setAttribute('aria-expanded', 'true');

        if (range) {
            state.pendingStart = range.start;
            state.pendingEnd = range.end;
            state.editingIndex = typeof index === 'number' ? index : null;
        } else {
            state.pendingStart = null;
            state.pendingEnd = null;
            state.editingIndex = null;
        }

        var anchor = range ? parseIso(range.start) : { year: state.year, month: state.month };
        state.calViewYear = anchor.year;
        state.calViewMonth = anchor.month;

        updateRangeControl();
        renderPicker();
    }

    function closePicker() {
        els.popover.hidden = true;
        els.rangeButton.setAttribute('aria-expanded', 'false');

        // Незавершённый выбор (только дата начала) отбрасываем.
        state.pendingStart = null;
        state.pendingEnd = null;
        state.editingIndex = null;
        updateRangeControl();
        renderPicker();
    }

    function rangesEqual(a, b) {
        return a.start === b.start && a.end === b.end;
    }

    /**
     * Фиксирует выбранный период.
     * Если такие даты уже есть в списке, новый период не добавляется — обновляется старый.
     * @returns {number} индекс периода в списке (для подсветки) или -1
     */
    function commitPending() {
        if (!state.pendingStart || !state.pendingEnd) {
            return -1;
        }

        var range = { start: state.pendingStart, end: state.pendingEnd };
        var target = state.editingIndex;

        if (target === null) {
            for (var i = 0; i < state.vacations.length; i++) {
                if (rangesEqual(state.vacations[i], range)) {
                    target = i;
                    break;
                }
            }
        }

        if (target !== null && target < state.vacations.length) {
            state.vacations[target] = range;
        } else {
            state.vacations.push(range);
        }

        // Убираем возможные дубликаты, оставляя по одному периоду каждого вида.
        var unique = [];
        for (var j = 0; j < state.vacations.length; j++) {
            var duplicate = false;
            for (var k = 0; k < unique.length; k++) {
                if (rangesEqual(unique[k], state.vacations[j])) {
                    duplicate = true;
                    break;
                }
            }
            if (!duplicate) {
                unique.push(state.vacations[j]);
            }
        }
        state.vacations = unique;

        state.vacations.sort(function (a, b) {
            return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0);
        });

        var resultIndex = -1;
        for (var n = 0; n < state.vacations.length; n++) {
            if (rangesEqual(state.vacations[n], range)) {
                resultIndex = n;
                break;
            }
        }

        state.editingIndex = null;
        state.pendingStart = null;
        state.pendingEnd = null;

        return resultIndex;
    }

    function flashChip(index) {
        var nodes = els.vacationList.querySelectorAll('.vacation-chip');
        for (var i = 0; i < nodes.length; i++) {
            nodes[i].classList.remove('vacation-chip--flash');
        }

        var node = nodes[index];
        if (!node) {
            return;
        }

        node.classList.add('vacation-chip--flash');
        window.clearTimeout(flashChip.timer);
        flashChip.timer = window.setTimeout(function () {
            node.classList.remove('vacation-chip--flash');
        }, 900);
    }

    function clearVacations() {
        state.vacations = [];
        state.pendingStart = null;
        state.pendingEnd = null;
        state.editingIndex = null;
        updateRangeControl();
        renderVacationList();
        if (!els.popover.hidden) {
            renderPicker();
        }
        render();
    }

    function removeVacation(index) {
        state.vacations.splice(index, 1);

        if (state.editingIndex === index) {
            state.editingIndex = null;
            state.pendingStart = null;
            state.pendingEnd = null;
        } else if (state.editingIndex !== null && index < state.editingIndex) {
            state.editingIndex--;
        }

        updateRangeControl();
        renderVacationList();
        if (!els.popover.hidden) {
            renderPicker();
        }
        render();
    }

    function selectDate(clickedIso) {
        var committedIndex = -1;

        if (state.pendingStart && !state.pendingEnd) {
            if (clickedIso < state.pendingStart) {
                state.pendingStart = clickedIso;
            } else {
                state.pendingEnd = clickedIso;
                committedIndex = commitPending();
            }
        } else {
            state.pendingStart = clickedIso;
            state.pendingEnd = null;
        }

        renderVacationList();
        render();

        if (committedIndex !== -1) {
            // Чаще всего отпуск один — после выбора периода закрываем календарь.
            // Ещё один период добавляется повторным нажатием на поле отпуска.
            flashChip(committedIndex);
            closePicker();
        } else {
            updateRangeControl();
            renderPicker();
        }
    }

    function highlightRanges() {
        var ranges = state.vacations.slice();

        if (state.pendingStart) {
            ranges.push({
                start: state.pendingStart,
                end: state.pendingEnd || state.pendingStart
            });
        }

        return ranges;
    }

    function updateRangeControl() {
        var text;
        var meta = '';
        var placeholder = false;

        if (state.pendingStart && !state.pendingEnd) {
            text = 'Начало: ' + formatIso(state.pendingStart) + ' — выберите дату окончания';
            meta = 'Нажмите на дату окончания отпуска';
        } else if (state.pendingStart && state.pendingEnd) {
            var days = daysInclusive(state.pendingStart, state.pendingEnd);
            text = formatIso(state.pendingStart) + ' — ' + formatIso(state.pendingEnd);
            meta = days + ' ' + plural(days, DAY_FORMS);
        } else if (state.editingIndex !== null) {
            text = 'Измените даты отпуска';
            meta = 'Выберите начало и окончание заново';
        } else {
            text = 'Добавить даты отпуска';
            placeholder = true;
            if (state.vacations.length) {
                meta = 'Можно добавить ещё один период';
            }
        }

        els.rangeText.textContent = text;
        els.rangeText.classList.toggle('is-placeholder', placeholder);
        els.rangeMeta.textContent = meta;
        els.rangeButton.classList.toggle('has-value', Boolean(state.pendingStart) || state.editingIndex !== null);
    }

    function renderVacationList() {
        var list = els.vacationList;
        list.innerHTML = '';

        if (!state.vacations.length) {
            list.hidden = true;
            return;
        }

        list.hidden = false;

        state.vacations.forEach(function (range, index) {
            var days = daysInclusive(range.start, range.end);
            var item = document.createElement('li');
            item.className = 'vacation-chip';

            var label = document.createElement('button');
            label.type = 'button';
            label.className = 'vacation-chip__label';
            label.setAttribute('aria-label', 'Изменить отпуск ' + formatIso(range.start) + ' — ' + formatIso(range.end));
            label.addEventListener('click', function () {
                openPicker(range, index);
            });

            var dates = document.createElement('span');
            dates.className = 'vacation-chip__dates';
            dates.textContent = formatIso(range.start) + ' — ' + formatIso(range.end);

            var meta = document.createElement('span');
            meta.className = 'vacation-chip__days';
            meta.textContent = days + ' ' + plural(days, DAY_FORMS);

            label.appendChild(dates);
            label.appendChild(meta);

            var remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'vacation-chip__remove';
            remove.setAttribute('aria-label', 'Удалить отпуск ' + formatIso(range.start) + ' — ' + formatIso(range.end));
            remove.textContent = '×';
            remove.addEventListener('click', function () {
                removeVacation(index);
            });

            item.appendChild(label);
            item.appendChild(remove);
            list.appendChild(item);
        });
    }

    function renderWeekdays() {
        if (els.calWeekdays.childElementCount) {
            return;
        }
        WEEKDAYS.forEach(function (name) {
            var cell = document.createElement('span');
            cell.className = 'calendar__weekday';
            cell.textContent = name;
            els.calWeekdays.appendChild(cell);
        });
    }

    function renderPicker() {
        if (els.popover.hidden) {
            return;
        }

        var year = state.calViewYear;
        var month = state.calViewMonth;
        els.calTitle.textContent = MONTHS[month - 1] + ' ' + year;
        renderWeekdays();

        loadCalendar(year)
            .catch(function () { return null; })
            .then(function (calendar) {
                if (els.popover.hidden || state.calViewYear !== year || state.calViewMonth !== month) {
                    return;
                }

                var info = calendar
                    ? WorkHours.parseMonth(calendar, month)
                    : { nonWorking: new Set(), shortened: new Set() };

                if (calendar) {
                    els.calHint.hidden = true;
                    els.calHint.textContent = '';
                } else {
                    els.calHint.hidden = false;
                    els.calHint.textContent = 'Нет данных календаря за ' + year + ' год — праздники не отмечены.';
                }

                paintGrid(info);
            });
    }

    function paintGrid(info) {
        var year = state.calViewYear;
        var month = state.calViewMonth;
        var firstWeekday = mondayFirstWeekday(year, month, 1);
        var totalDays = WorkHours.daysInMonth(year, month);

        var prevYear = month === 1 ? year - 1 : year;
        var prevMonth = month === 1 ? 12 : month - 1;
        var prevTotal = WorkHours.daysInMonth(prevYear, prevMonth);

        var nextYear = month === 12 ? year + 1 : year;
        var nextMonth = month === 12 ? 1 : month + 1;

        var cells = [];
        var index;

        for (index = firstWeekday - 1; index >= 0; index--) {
            cells.push({ year: prevYear, month: prevMonth, day: prevTotal - index, other: true });
        }
        for (var day = 1; day <= totalDays; day++) {
            cells.push({ year: year, month: month, day: day, other: false });
        }
        var nextDay = 1;
        while (cells.length % 7 !== 0) {
            cells.push({ year: nextYear, month: nextMonth, day: nextDay, other: true });
            nextDay++;
        }

        var ranges = highlightRanges();
        var today = todayIso();
        var fragment = document.createDocumentFragment();

        cells.forEach(function (cell) {
            var cellIso = toIso(cell.year, cell.month, cell.day);
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'calendar__day';
            button.textContent = String(cell.day);
            button.setAttribute('data-iso', cellIso);
            button.setAttribute('aria-label', formatIso(cellIso));

            if (cell.other) {
                button.classList.add('is-other-month');
            } else {
                if (WorkHours.isWeekend(cell.year, cell.month, cell.day)) {
                    button.classList.add('is-weekend');
                }
                if (info.nonWorking.has(cell.day)) {
                    button.classList.add('is-holiday');
                    button.title = 'Нерабочий день';
                }
                if (info.shortened.has(cell.day)) {
                    button.classList.add('is-shortened');
                    button.title = 'Сокращённый рабочий день';
                }
            }

            var isStart = false;
            var isEnd = false;
            var inRange = false;

            for (var r = 0; r < ranges.length; r++) {
                if (cellIso === ranges[r].start) {
                    isStart = true;
                }
                if (cellIso === ranges[r].end) {
                    isEnd = true;
                }
                if (cellIso > ranges[r].start && cellIso < ranges[r].end) {
                    inRange = true;
                }
            }

            if (cellIso === today) {
                button.classList.add('is-today');
            }
            if (isStart) {
                button.classList.add('is-range-start');
            }
            if (isEnd) {
                button.classList.add('is-range-end');
            }
            if (inRange) {
                button.classList.add('is-in-range');
            }
            if (isStart || isEnd || inRange) {
                button.setAttribute('aria-pressed', 'true');
            }

            button.addEventListener('click', function () {
                if (cell.other) {
                    state.calViewYear = cell.year;
                    state.calViewMonth = cell.month;
                }
                selectDate(cellIso);
            });

            fragment.appendChild(button);
        });

        els.calGrid.innerHTML = '';
        els.calGrid.appendChild(fragment);
    }

    function renderResult(stats) {
        var lastDay = WorkHours.daysInMonth(state.year, state.month);

        els.result.hidden = false;
        els.resultPeriod.textContent = formatIso(toIso(state.year, state.month, 1)) + ' — ' + formatIso(toIso(state.year, state.month, lastDay));
        els.resultHours.textContent = String(stats.hours);
        els.statWorkDays.textContent = String(stats.workDays);
        els.statRestDays.textContent = String(stats.restDays);

        if (stats.shortenedDays.length) {
            els.statShortened.textContent = stats.shortenedDays.map(function (day) {
                return formatShort(day, state.month);
            }).join(', ');
        } else {
            els.statShortened.textContent = '—';
        }

        if (state.vacations.length) {
            els.vacationRow.hidden = false;
            els.statVacation.textContent = String(stats.vacationWorkDays);

            els.vacationBase.hidden = false;
            els.vacationBase.textContent = stats.vacationHours > 0
                ? 'Без отпуска: ' + stats.hoursWithoutVacation + ' ч · отпуск отнимает ' + stats.vacationHours + ' ч'
                : 'Без отпуска: ' + stats.hoursWithoutVacation + ' ч · в этом месяце отпуск часы не уменьшает';
        } else {
            els.vacationRow.hidden = true;
            els.statVacation.textContent = '—';
            els.vacationBase.hidden = true;
            els.vacationBase.textContent = '';
        }
    }

    function showStatus(message, isError) {
        els.status.textContent = message;
        els.status.hidden = false;
        els.status.classList.toggle('status--error', Boolean(isError));
    }

    function hideStatus() {
        els.status.hidden = true;
        els.status.textContent = '';
        els.status.classList.remove('status--error');
    }

    function render() {
        var token = ++state.renderToken;
        var year = state.year;
        var month = state.month;

        if (state.cache.has(year)) {
            hideStatus();
        } else {
            showStatus('Загружаем календарь…', false);
        }

        loadCalendar(year)
            .then(function (calendar) {
                if (token !== state.renderToken) {
                    return;
                }
                var stats = WorkHours.getMonthStats({
                    year: year,
                    month: month,
                    calendar: calendar,
                    vacations: state.vacations
                });
                hideStatus();
                renderResult(stats);
                syncMonthControls();
            })
            .catch(function (error) {
                if (token !== state.renderToken) {
                    return;
                }
                els.result.hidden = true;
                showStatus(error && error.message ? error.message : 'Не удалось загрузить данные календаря.', true);
                syncMonthControls();
            });
    }

    function renderYearsInfo() {
        if (!state.availableYears.length) {
            els.yearsInfo.textContent = 'нет данных';
            return;
        }
        els.yearsInfo.textContent = state.availableYears.join(', ');
    }

    function init() {
        cacheElements();
        bindEvents();
        updateRangeControl();
        renderVacationList();

        var now = new Date();
        var currentYear = now.getFullYear();
        var currentMonth = now.getMonth() + 1;

        loadIndex().then(function (years) {
            state.availableYears = years.length ? years : [currentYear];

            if (state.availableYears.indexOf(currentYear) === -1) {
                state.year = state.availableYears[0];
                state.month = 1;
            } else {
                state.year = currentYear;
                state.month = currentMonth;
            }

            state.calViewYear = state.year;
            state.calViewMonth = state.month;

            renderMonthSelect();
            renderYearsInfo();
            render();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
