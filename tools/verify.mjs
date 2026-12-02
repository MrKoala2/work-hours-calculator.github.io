// Сверка js/calculator.js с эталонными значениями Python-версии.
//
// Эталон создаётся из work_hours_counter.py (см. README, раздел «Проверка расчётов»)
// и лежит в tools/expected.json.
//
// Запуск: bun tools/verify.mjs
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
eval(readFileSync(new URL('../js/calculator.js', import.meta.url), 'utf8'));

const WorkHours = globalThis.WorkHours;
const expected = JSON.parse(readFileSync(new URL('./expected.json', import.meta.url), 'utf8'));

const calendars = {};
for (const year of [2026, 2027]) {
    calendars[year] = JSON.parse(
        readFileSync(new URL(`../data/calendar/${year}.json`, import.meta.url), 'utf8')
    );
}

let failed = 0;

for (const item of expected) {
    const stats = WorkHours.getMonthStats({
        year: item.year,
        month: item.month,
        calendar: calendars[item.year],
        vacations: item.vacation ? [item.vacation] : []
    });

    const ok = stats.hours === item.hours;
    if (!ok) {
        failed++;
    }

    const label = item.year + '-' + String(item.month).padStart(2, '0') +
        (item.vacation ? ' отпуск ' + item.vacation.start + '..' + item.vacation.end : ' без отпуска');

    console.log((ok ? 'PASS' : 'FAIL') + '  ' + label + '  js=' + stats.hours + ' py=' + item.hours);
}

console.log(failed ? `\nРАСХОЖДЕНИЙ: ${failed} из ${expected.length}` : `\nВСЕ ${expected.length} КЕЙСОВ СОВПАЛИ`);
process.exit(failed ? 1 : 0);
