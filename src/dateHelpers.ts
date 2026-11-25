import { DateTime, DateObjectUnits } from 'luxon';
import type { FormatNames, ReportFormats } from './types.js';
// Apps import these types from 'dist/dateHelpers', where they lived before types.ts.
export type { FormatNames, ReportFormats } from './types.js';

const NEWSHAM_DAY_ZERO = '1985-06-05';
const THOUSAND_DAY_ZERO = '1971-09-27';

// reference: https://bitbucket.org/pigknowsdev/documentation/src/master/product%20specs/DATE_FORMATS.md

/* CONTENT:
  - padNum (helper function to add leading zeros to numbers)
  - dateFormatsMap (object mapper that takes format type and returns either luxon format string or conversion function)
  - convertDateToRegularString
  - converDateToFormatType
  - convertShortcutDate
*/

function padNum(input: number | string, places = 2) {
  let temp = input.toString();
  while (temp.length < places) {
    temp = `0${temp}`;
  }
  return temp;
}

const INVALID_DATE = 'INVALID DATE';

// Luxon formats an impossible day (2026-02-31) as the text 'Invalid DateTime'.
function toRegularString(luxonDate: DateTime): string {
  return luxonDate.isValid ? luxonDate.toFormat('yyyy-MM-dd') : INVALID_DATE;
}

// Digits of a shortcut. Separators may surround them ("1-2", "12/31"), but a letter or any other
// character means the input is not a date: stripping it and padding what is left (possibly
// nothing) would turn a placeholder such as "n/a" into a real day.
function isShortcutText(text: string): boolean {
  return /^[0-9\p{P}\p{S}\s]*$/u.test(text) && /[0-9]/.test(text);
}

function shortcutDigits(date: string, formatType: string): string {
  const text = date.toString();
  if (!isShortcutText(text)) {
    throw new Error(`${text} does not match '${formatType.toUpperCase()}' format or any of its shortcuts.`);
  }
  return text.replace(/\D/g, '');
}

// Cycle codes count calendar days. Both midnights are taken in UTC so the count does not depend
// on the host zone: local midnights on either side of an offset change are not a whole number
// of 24-hour days apart, and rounding that down would store the previous day.
function utcMidnight(year: number, month: number, day: number) {
  return DateTime.fromObject({ day, month, year }, { zone: 'utc' });
}

// luxonDate must be valid (callers check isValid); only its calendar day is used.
function toCycleCode(luxonDate: DateTime, dayZeroIso: string): string {
  const date = utcMidnight(luxonDate.year, luxonDate.month, luxonDate.day);
  const dayZero = dayZeroIso.replace(/\D/g, '');
  const zeroDate = utcMidnight(
    parseInt(dayZero.slice(0, 4)),
    parseInt(dayZero.slice(4, 6)),
    parseInt(dayZero.slice(6, 8)),
  );

  const diffInDays = Math.abs(Math.round(zeroDate.diff(date, 'days').as('days')));
  const thousands = Math.floor(diffInDays / 1000);
  const dayInYear = diffInDays - (thousands * 1000);

  return `${padNum(thousands)}${padNum(dayInYear, 3)}`;
}

function fromCycleDays(dayZeroIso: string, days: number): DateTime {
  return DateTime.fromISO(dayZeroIso, { zone: 'utc' }).plus({ days });
}

// dateFormatsMap requires a valid luxon date
// convert to regular first using helper function below
const dateFormatsMap = {
  AMERICAN: 'MM-dd-yyyy',
  EUROPEAN: 'dd-MM-yyyy',
  ISO: 'yyyy-MM-dd',
  JULIAN: 'yy-ooo',
  NEWSHAM: (luxonDate: DateTime): string => toCycleCode(luxonDate, NEWSHAM_DAY_ZERO),
  REGULAR: 'yyyy-MM-dd',
  THOUSAND: (luxonDate: DateTime): string => toCycleCode(luxonDate, THOUSAND_DAY_ZERO),
};

export function detectFormatType(date: string, preferStandard = true, ignoreFormats: string[] = []) {
  if (!date) {
    // console.error('Input date required.');
    return '';
  }

  const standardFormatMap = {
    'AMERICAN': /^\d{2}-\d{2}-\d{4}$/,
    'REGULAR': /^\d{4}-\d{2}-\d{2}$/,
    'EUROPEAN': /^\d{2}-\d{2}-\d{4}$/,
    'THOUSAND': /^\d{5}$/,
    'JULIAN': /^\d{2}-\d{3}$/,
    'NEWSHAM': /^\d{5}$/,
  };
  const extraFormatMap = {
    '%b%d': /^([a-zA-Z]){3}\d{2}$/,
    '%b%d%y': /^([a-zA-Z]){3}\d{2}\d{2}$/,
    '%b%d%Y': /^([a-zA-Z]){3}\d{2}\d{4}$/,
    '%d%b': /^\d{2}([a-zA-Z]){3}$/,
    '%d%b%y': /^\d{2}([a-zA-Z]){3}\d{2}$/,
    '%d%b%Y': /^\d{2}([a-zA-Z]){3}\d{4}$/,
    '%d-%m-%y': /^\d{2}-\d{2}-\d{2}$/,
    '%d-%m-%Y': /^\d{2}-\d{2}-\d{4}$/,
    '%m-%d': /^\d{2}-\d{2}$/,
    '%m-%d-%y': /^\d{2}-\d{2}-\d{2}$/,
    '%m-%d-%Y': /^\d{2}-\d{2}-\d{4}$/,
    '%j': /^\d{3}$/,
    '%J': /^\d{2}-\d{3}$/,
    '%N': /^\d{5}$/,
    '%n': /^\d{3}$/,
    '%t': /^\d{3}$/,
    '%T': /^\d{5}$/,
    '%y-%m-%d': /^\d{2}-\d{2}-\d{2}$/,
    '%Y-%m-%d': /^\d{4}-\d{2}-\d{2}$/,
  };

  const fullFormatMap = preferStandard ? standardFormatMap : extraFormatMap;

  const formatMap: Partial<typeof standardFormatMap & typeof extraFormatMap> = {};

  Object.keys(fullFormatMap).forEach(format => {
    // remove unneeded formats and set preference for conflicting formats
    if (!ignoreFormats.includes(format)) formatMap[format] = fullFormatMap[format];
  });


  const standardizedDate = date.toString().replace(/\//g, '-').split('-').map(x => x.replace(/[^a-zA-z0-9]/g, '')).join('-');
  if (standardizedDate.replace(/\D/g, '').length === 6) { // 2 digits for month, day, year
    if (formatMap.AMERICAN && !formatMap.EUROPEAN && !formatMap.REGULAR) {
      return 'AMERICAN';
    } else if (!formatMap.AMERICAN && formatMap.EUROPEAN && !formatMap.REGULAR) {
      return 'EUROPEAN';
    } else if (!formatMap.AMERICAN && !formatMap.EUROPEAN && formatMap.REGULAR) {
      return 'REGULAR';
    } else if (preferStandard) { // 6 digits with Julian, Thousand, or Newsham
      throw 'INVALID DATE';
    }
  }
  for (const formatName in formatMap) {
    if (formatMap[formatName].test(standardizedDate)) {
      return formatName;
    }
  }

  if (preferStandard && isShortcutText(date.toString())) { // still no match? check other supported shortcuts
    // order preference: THOUSAND, JULIAN, NEWSHAM
    if (standardizedDate.length <= 3) {
      if (!ignoreFormats.includes('THOUSAND')) {
        return 'THOUSAND';
      } else if (!ignoreFormats.includes('JULIAN')) {
        return 'JULIAN';
      } else if (!ignoreFormats.includes('NEWSHAM')) {
        return 'NEWSHAM';
      }
    } else if (standardizedDate.replace(/\D/g, '').length === 5) {
      if (!ignoreFormats.includes('THOUSAND')) {
        return 'THOUSAND';
      } else if (!ignoreFormats.includes('JULIAN')) {
        return 'JULIAN';
      } else if (!ignoreFormats.includes('NEWSHAM')) {
        return 'NEWSHAM';
      }
    }
  }

  // console.error(`Unknown format type for date: ${date.toString()}`);
  return '';
}

export function getConflictingFormatsForType(formatType: FormatNames | ReportFormats) {
  if (!formatType || typeof formatType !== 'string') {
    // console.error('Please use an existing format type supported by PigKnows.');
    return [];
  }

  const conflictsMap = {
    'AMERICAN': ['EUROPEAN', 'REGULAR'],
    'EUROPEAN': ['AMERICAN', 'REGULAR'],
    'JULIAN': ['THOUSAND', 'NEWSHAM'],
    'NEWSHAM': ['THOUSAND', 'JULIAN'],
    'REGULAR': ['AMERICAN', 'EUROPEAN'],
    'THOUSAND': ['NEWSHAM', 'JULIAN'],
    '%b%d': [],
    '%b%d%y': [],
    '%b%d%Y': [],
    '%d%b': [],
    '%d%b%y': [],
    '%d%b%Y': [],
    '%d-%m-%y': ['%m-%d-%y', '%y-%m-%d'],
    '%d-%m-%Y': ['%m-%d-%Y'],
    '%m-%d': [],
    '%m-%d-%y': ['%d-%m-%y', '%y-%m-%d'],
    '%m-%d-%Y': ['%d-%m-%Y'],
    '%j': ['%n', '%t'],
    '%J': [],
    '%N': ['%T'],
    '%n': ['%j', '%t'],
    '%t': ['%j', '%n'],
    '%T': ['%N'],
    '%y-%m-%d': ['%d-%m-%y', '%m-%d-%y'],
    '%Y-%m-%d': [],
  };

  if (conflictsMap[formatType]) {
    return conflictsMap[formatType];
  }

  // console.error(`Unknown format type: ${formatType}`);
  return [];
}

export function convertDateToRegularString(
  inputFormat: FormatNames | ReportFormats,
  date: string,
  daysAheadAllowed?: number,
): string {
  // if (typeof date !== 'string') {
  //   console.error('Date must be a string.');
  // }

  if (!date) {
    return '';
  }
  let dateStr = date.toString().replace(/[\p{P}\p{S}\s]/gu, '');
  const dateConfigObj: DateObjectUnits = {};
  switch (inputFormat) {
    case 'AMERICAN':
    case 'American':
    case 'american':
      if (!/^\d{8}$/.test(dateStr)) {
        dateStr = convertShortcutDate('AMERICAN', dateStr, daysAheadAllowed).replace(/\D/g, '');
      } else if (date.length === 10 && (date[4] === '-')) {
        // regular format was entered. convert.
        dateConfigObj.month = parseInt(date.slice(5, 7));
        dateConfigObj.day = parseInt(date.slice(8, 10));
        dateConfigObj.year = parseInt(date.slice(0, 4));
        break;
      }
      dateConfigObj.month = parseInt(dateStr.slice(0, 2));
      dateConfigObj.day = parseInt(dateStr.slice(2, 4));
      dateConfigObj.year = parseInt(dateStr.slice(4, 8));
      break;
    case 'EUROPEAN':
    case 'European':
    case 'european':
      if (!/^\d{8}$/.test(dateStr)) {
        dateStr = convertShortcutDate('European', dateStr, daysAheadAllowed).replace(/\D/g, '');
      } else if (date.length === 10 && (date[4] === '-')) {
        // regular format was entered. convert.
        dateConfigObj.month = parseInt(date.slice(5, 7));
        dateConfigObj.day = parseInt(date.slice(8, 10));
        dateConfigObj.year = parseInt(date.slice(0, 4));
        break;
      }
      dateConfigObj.month = parseInt(dateStr.slice(2, 4));
      dateConfigObj.day = parseInt(dateStr.slice(0, 2));
      dateConfigObj.year = parseInt(dateStr.slice(4, 8));
      break;
    case 'ISO':
    case 'iso':
    case 'Iso':
    case 'REGULAR':
    case 'Regular':
    case 'regular':
      if (!/^\d{8}$/.test(dateStr)) {
        dateStr = convertShortcutDate('REGULAR', dateStr, daysAheadAllowed).replace(/\D/g, '');
      }
      dateConfigObj.year = parseInt(dateStr.slice(0, 4));
      dateConfigObj.month = parseInt(dateStr.slice(4, 6));
      dateConfigObj.day = parseInt(dateStr.slice(6, 8));
      break;
    case '%J':
    case 'JULIAN':
    case 'Julian':
    case 'julian':
      if (!/^\d{5}$/.test(dateStr)) {
        dateStr = convertShortcutDate('JULIAN', dateStr, daysAheadAllowed).replace(/\D/g, '');
      }
      dateConfigObj.year = parseInt(`20${dateStr.slice(0, 2)}`);
      dateConfigObj.ordinal = parseInt(dateStr.slice(2, 6));
      break;
    case 'NEWSHAM':
    case 'Newsham':
    case 'newsham':
    case 'THOUSAND':
    case 'Thousand':
    case 'thousand':
      if (!/^\d{5}$/.test(dateStr)) {
        dateStr = convertShortcutDate(inputFormat, dateStr, daysAheadAllowed).replace(/\D/g, '');
      }
      const cycles = parseInt(dateStr.slice(0, 2));
      const leftover = parseInt(dateStr.slice(2));
      const dayZero = inputFormat.toUpperCase() === 'NEWSHAM'
        ? NEWSHAM_DAY_ZERO
        : THOUSAND_DAY_ZERO;
      return toRegularString(fromCycleDays(dayZero, (cycles * 1000) + leftover));
    case '%b%d':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMMdd'));
    case '%b%d%y':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMMddyy'));
    case '%b%d%Y':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMMddyyyy'));
    case '%d%b':
      return toRegularString(DateTime.fromFormat(dateStr, 'ddMMM'));
    case '%d%b%y':
      return toRegularString(DateTime.fromFormat(dateStr, 'ddMMMyy'));
    case '%d%b%Y':
      return toRegularString(DateTime.fromFormat(dateStr, 'ddMMMyyyy'));
    case '%d-%m-%y':
    case '%d/%m/%y':
      return toRegularString(DateTime.fromFormat(dateStr, 'ddMMyy'));
    case '%d-%m-%Y':
    case '%d/%m/%Y':
      return toRegularString(DateTime.fromFormat(dateStr, 'ddMMyyyy'));
    case '%m-%d':
    case '%m/%d':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMdd'));
    case '%m-%d-%y':
    case '%m/%d/%y':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMddyy'));
    case '%m-%d-%Y':
    case '%m/%d/%Y':
      return toRegularString(DateTime.fromFormat(dateStr, 'MMddyyyy'));
    case '%j':
      return convertDateToRegularString(
        'JULIAN',
        convertShortcutDate('JULIAN', dateStr, daysAheadAllowed),
        daysAheadAllowed,
      );
    case '%N':
      return convertDateToRegularString('NEWSHAM', dateStr, daysAheadAllowed);
    case '%n':
      return convertDateToRegularString(
        'NEWSHAM',
        convertShortcutDate('NEWSHAM', dateStr, daysAheadAllowed),
        daysAheadAllowed,
      );
    case '%t':
      const shortcutToFull = convertShortcutDate('THOUSAND', dateStr, daysAheadAllowed);
      return convertDateToRegularString('THOUSAND', shortcutToFull, daysAheadAllowed);
    case '%T':
      return convertDateToRegularString('THOUSAND', dateStr, daysAheadAllowed);
    case '%y-%m-%d':
    case '%y/%m/%d':
      return toRegularString(DateTime.fromFormat(dateStr, 'yyMMdd'));
    case '%Y-%m-%d':
    case '%Y/%m/%d':
      return toRegularString(DateTime.fromFormat(dateStr, 'yyyyMMdd'));
    default:
      return dateStr;
  }

  return toRegularString(DateTime.fromObject(dateConfigObj).toLocal());
}

export function convertDateToFormatType(
  inputFormatType: FormatNames | ReportFormats,
  destinationFormatType: FormatNames,
  date: string,
  daysAheadAllowed?: number,
): string {

  if (!date || !inputFormatType || !destinationFormatType) {
    // console.error('Trying to convert with missing fields.');
    return '';
  }

  if (typeof date !== 'string') {
    throw new Error('Date must be a string.');
  }

  const isInRegular = /^\d{4}-\d{2}-\d{2}$/.test(date.toString());
  let dateConvertedToRegular = isInRegular
    ? date.toString()
    : convertDateToRegularString(inputFormatType, date, daysAheadAllowed);

  if (!dateConvertedToRegular) {
    return '';
  }

  if (dateConvertedToRegular.replace(/\D/g, '').length !== 8 ||
    !(/^\d{8}$/).test(dateConvertedToRegular.replace(/\D/g, ''))) {
    // console.warn(`input '${date}' does not match inputFormat '${inputFormatType}' or any of its shortcuts.`);
    return INVALID_DATE;
  }

  const formatter = dateFormatsMap[destinationFormatType.toUpperCase()];
  if (!formatter) {
    // console.warn(`${destinationFormatType} is not a valid date format.`);
    return INVALID_DATE;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateConvertedToRegular)) {
    return INVALID_DATE;
  }

  const luxonDate = DateTime.fromISO(dateConvertedToRegular);
  if (!luxonDate.isValid) {
    return INVALID_DATE;
  }

  return typeof formatter === 'string'
    ? luxonDate.toFormat(formatter)
    : formatter(luxonDate);
};

export function detectIfFutureDate(regularDate) {
  const currentDateTime = DateTime.local().plus({ days: 1 });
  const comparedDateTime = DateTime.fromObject({
    day: parseInt(regularDate.slice(8, 10)),
    month: parseInt(regularDate.slice(5, 7)),
    year: parseInt(regularDate.slice(0, 4)),
  });
  return currentDateTime < comparedDateTime;
}

export function detectIfValidPKDate(regularDate) {
  const month = regularDate.slice(5, 7);

  // The year is not limited, as in 1.0.5. Reports format historic and future dates through
  // convertPercentDateFormat, which throws when this returns false, and batch uploads call this
  // directly. Whether an event date may be in the future is for the caller to decide.

  // check valid month
  if (parseInt(month) < 1 || (parseInt(month) > 12)) {
    return false;
  }

  return DateTime.fromISO(regularDate).isValid;
}

/**
 * Which occurrence a shortcut with no year (or no cycle) means, given its date in the current
 * year or cycle (yyyy-MM-dd): 0 is that date, -1 the occurrence before it, 1 the one after it.
 * No daysAheadAllowed → that date, or the one before it when it is more than a day ahead.
 * With N → dates up to N days ahead stay; later ones fall back; a date already past moves
 * forward when its next occurrence is inside the window (New Year, or the start of a cycle) (F198).
 */
function resolveShortcutOffset(
  thisYmd: string,
  daysAheadAllowed: number | undefined,
  toNextOccurrence: (date: DateTime) => DateTime,
): -1 | 0 | 1 {
  if (daysAheadAllowed === undefined || daysAheadAllowed === null) {
    return detectIfFutureDate(thisYmd) ? -1 : 0;
  }

  const candidateThis = DateTime.fromISO(thisYmd).startOf('day');
  if (!candidateThis.isValid) {
    return 0;
  }

  const now = DateTime.local().startOf('day');
  const n = Number(daysAheadAllowed);
  const maxAllowed = now.plus({ days: Number.isFinite(n) ? Math.max(0, n) : 1 });

  if (candidateThis > maxAllowed) {
    return -1;
  }

  if (candidateThis < now && toNextOccurrence(candidateThis) <= maxAllowed) {
    return 1;
  }

  return 0;
}

// Year for a year-less shortcut assumed as thisYearYmd (yyyy-MM-dd): this, last or next year.
function resolveYearForYearLess(thisYearYmd: string, daysAheadAllowed?: number): number {
  const year = parseInt(thisYearYmd.slice(0, 4), 10);
  return year + resolveShortcutOffset(thisYearYmd, daysAheadAllowed, (date) => date.plus({ years: 1 }));
}

// Thousand and Newsham count days in 1000-day cycles, so a 3-digit shortcut picks a cycle, not a
// year. A cycle runs across calendar years, so the year of the date says nothing about the cycle.
function resolveCycleForDayOnly(
  formatType: 'NEWSHAM' | 'THOUSAND',
  currentCycle: string,
  day: string,
  daysAheadAllowed?: number,
): string {
  const thisCycle = `${currentCycle}${day}`;
  const offset = resolveShortcutOffset(
    convertDateToFormatType(formatType, 'REGULAR', thisCycle),
    daysAheadAllowed,
    (date) => date.plus({ days: 1000 }),
  );
  return offset === 0 ? thisCycle : `${parseInt(currentCycle) + offset}${day}`;
}

// shortcut used must belong to the destination formatType.
// example: 4 digit American format means something different than 4 digit European
export function convertShortcutDate(
  formatType: FormatNames,
  date: string,
  daysAheadAllowed?: number,
) {
  const inputDate = shortcutDigits(date, formatType);
  const currentYear = (new Date()).getFullYear();
  const currentYearEnd = currentYear.toString().slice(2);

  // all formats are allowed to convert from regular to their desired format
  if (/^\d{4}-\d{2}-\d{2}$/.test(date.toString())) {
    return convertDateToFormatType('REGULAR', formatType, inputDate);
  }

  /* all year-less shortcuts should be converted to previous year if future date */
  switch (formatType.toUpperCase()) {
    case 'AMERICAN':
    case 'EUROPEAN':
      // allowed shortcuts: MMdd and MMddyy (American)
      // allowed shortcuts: ddMM and ddMMyy (European)
      if (inputDate.length === 4) {
        const month = formatType.toUpperCase() === 'EUROPEAN'
          ? inputDate.slice(2, 4)
          : inputDate.slice(0, 2);
        const day = formatType.toUpperCase() === 'EUROPEAN'
          ? inputDate.slice(0, 2)
          : inputDate.slice(2, 4);
        const year = resolveYearForYearLess(
          `${currentYear}-${month}-${day}`,
          daysAheadAllowed,
        );
        return `${inputDate.slice(0, 2)}-${inputDate.slice(2, 4)}-${year}`;
      } else if (inputDate.length === 6) {
        return `${inputDate.slice(0, 2)}-${inputDate.slice(2, 4)}-20${inputDate.slice(4)}`;
      } else if (inputDate.length !== 8) {
        throw new Error(`${inputDate} does not match '${formatType.toUpperCase()}' format or any of its shortcuts.`);
      } else {
        return inputDate;
      }
    case 'JULIAN':
      if (inputDate.length < 4) {
        const paddedDate = `${currentYearEnd}-${padNum(inputDate, 3)}`;
        const regularizedDate = convertDateToFormatType('JULIAN', 'Regular', paddedDate);
        if (detectIfValidPKDate(regularizedDate)) {
          const year = resolveYearForYearLess(regularizedDate, daysAheadAllowed);
          return `${year.toString().slice(2)}-${padNum(inputDate, 3)}`;
        }
        throw new Error(`${inputDate} does not match 'JULIAN' format or any of its shortcuts.`);
      } else if (inputDate.length === 4) {
        const luxonDate = DateTime.fromObject({
          year: currentYear,
          month: parseInt(inputDate.slice(0, 2)),
          day: parseInt(inputDate.slice(2)),
        });
        if (luxonDate.isValid) {
          const year = resolveYearForYearLess(
            luxonDate.toFormat('yyyy-MM-dd'),
            daysAheadAllowed,
          );
          const ordinalDate = DateTime.fromObject({
            year,
            month: parseInt(inputDate.slice(0, 2)),
            day: parseInt(inputDate.slice(2)),
          });
          if (ordinalDate.isValid) {
            return `${year.toString().slice(2)}-${ordinalDate.toFormat('ooo')}`;
          }
        }
        throw new Error(`${inputDate} does not match 'JULIAN' format or any of its shortcuts.`);
      } else if (inputDate.length === 5) {
        return `${inputDate.slice(0, 2)}-${inputDate.slice(2)}`;
      } else if (inputDate.length === 6) {
        const luxonDate = DateTime.fromObject({
          year: parseInt(inputDate.slice(0, 2)),
          month: parseInt(inputDate.slice(2, 4)),
          day: parseInt(inputDate.slice(4)),
        });
        if (luxonDate.isValid) {
          return `${luxonDate.toFormat('yy')}-${luxonDate.toFormat('ooo')}`;
        }
        throw new Error(`${inputDate} does not match 'JULIAN' format or any of its shortcuts.`);
      } else if (inputDate.length === 8) {
        return convertDateToFormatType('REGULAR', 'JULIAN', inputDate);
      } else if (inputDate.length !== 5) {
        throw new Error(`${inputDate} does not match 'JULIAN' format or any of its shortcuts.`);
      } else {
        return inputDate;
      }
    case 'ISO':
    case 'REGULAR':
      // allowed shortcuts: MMdd and yyMMdd
      if (inputDate.length === 4) {
        const date = `${currentYear}-${inputDate.slice(0, 2)}-${inputDate.slice(2)}`;
        const year = resolveYearForYearLess(date, daysAheadAllowed);
        return `${year}-${inputDate.slice(0, 2)}-${inputDate.slice(2)}`;
      } else if (inputDate.length === 6) {
        return `20${inputDate.slice(0, 2)}-${inputDate.slice(2, 4)}-${inputDate.slice(4)}`;
      } else if (inputDate.length !== 8) {
        throw new Error(`${inputDate} does not match 'REGULAR' format or any of its shortcuts.`);
      } else {
        return inputDate;
      }
    case 'NEWSHAM':
      const todayNewsham = convertDateToFormatType('REGULAR', 'NEWSHAM', DateTime.local().toFormat('yyyy-MM-dd'));
      const currentNewshamCycle = todayNewsham.slice(0, 2);
      if (inputDate.length < 4) {
        return resolveCycleForDayOnly('NEWSHAM', currentNewshamCycle, padNum(inputDate, 3), daysAheadAllowed);
      } else if (inputDate.length === 4) {
        return `1${inputDate}`;
      } else if (inputDate.length === 6) {
        const regularDate = `20${inputDate.slice(0, 2)}-${inputDate.slice(2, 4)}-${inputDate.slice(4)}`;
        if (detectIfValidPKDate(regularDate)) {
          return convertDateToFormatType('REGULAR', 'NEWSHAM', regularDate);
        }
        throw new Error(`${inputDate} does not match 'NEWSHAM' format or any of its shortcuts.`);
      } else if (inputDate.length !== 5) {
        throw new Error(`${inputDate} does not match 'NEWSHAM' format or any of its shortcuts.`);
      } else {
        return inputDate;
      }
    case 'THOUSAND':
      const todayThousand = convertDateToFormatType('REGULAR', 'THOUSAND', DateTime.local().toFormat('yyyy-MM-dd'));
      const currentCycle = todayThousand.slice(0, 2);
      if (inputDate.length < 4) {
        return resolveCycleForDayOnly('THOUSAND', currentCycle, padNum(inputDate, 3), daysAheadAllowed);
      } else if (inputDate.length === 4) {
        const regularDate = `${currentYear}-${inputDate.slice(0, 2)}-${inputDate.slice(2)}`;
        if (detectIfValidPKDate(regularDate)) {
          const year = resolveYearForYearLess(regularDate, daysAheadAllowed);
          const thousandDate = convertDateToFormatType(
            'REGULAR',
            'THOUSAND',
            regularDate.replace(currentYear.toString(), year.toString()),
          );
          if (thousandDate !== INVALID_DATE) {
            return thousandDate;
          }
        }
        throw new Error(`${inputDate} does not match 'THOUSAND' format or any of its shortcuts.`);
      } else if (inputDate.length === 6) {
        const regularDate = `20${inputDate.slice(0, 2)}-${inputDate.slice(2, 4)}-${inputDate.slice(4)}`;
        if (detectIfValidPKDate(regularDate)) {
          return convertDateToFormatType('REGULAR', 'THOUSAND', regularDate);
        }
        throw new Error(`${inputDate} does not match 'THOUSAND' format or any of its shortcuts.`);
      } else if (inputDate.length !== 5) {
        throw new Error(`${inputDate} does not match 'THOUSAND' format or any of its shortcuts.`);
      } else {
        return inputDate;
      }
    default:
      return inputDate;
  }
}

export function convertPercentDateFormat(destinationFormat: ReportFormats | 'default', date: string) {
  // if (destinationFormat === 'default') {
  //   console.error('"default" format entered for percent date format. Please provide fallback.');
  // }

  // if (destinationFormat.indexOf('%') === -1) {
  //   console.error(`${destinationFormat} does not match percentage format type.`);
  // }

  let regularDate = date;
  if (regularDate.length !== 10) {
    // check for shortcut
    switch (regularDate.length) {
      case 1:
      case 2:
      case 3:
      case 5: {
        regularDate = convertDateToFormatType('THOUSAND', 'REGULAR', regularDate);
        break;
      }
      case 4:
      case 6:
      case 8: {
        regularDate = convertShortcutDate('REGULAR', regularDate);
        break;
      }
      default:
        break;
    }
  }
  if (regularDate.length === 8) {
    regularDate = `${regularDate.slice(0, 4)}-${regularDate.slice(4, 6)}-${regularDate.slice(6)}`;
  }

  // fromISO (and so detectIfValidPKDate) also accepts ordinal and week dates such as 4969104.
  const luxonDate = DateTime.fromFormat(regularDate, 'yyyy-MM-dd');
  if (!luxonDate.isValid) {
    throw new Error(`${date} does not match ${destinationFormat} format or any of its shortcuts.`);
  }
  regularDate = luxonDate.toFormat('yyyy-MM-dd');

  switch (destinationFormat.replace(/\s/g, '').replace(/\,/g, '')) {
    case '%b%d':
      return luxonDate.toFormat('MMMdd');
    case '%b%d%y':
      return luxonDate.toFormat('MMMdd,yy');
    case '%b%d%Y':
      return luxonDate.toFormat('MMMdd,yyyy');
    case '%d%b':
      return luxonDate.toFormat('ddMMM');
    case '%d%b%y':
      return luxonDate.toFormat('ddMMMyy');
    case '%d%b%Y':
      return luxonDate.toFormat('ddMMMyyyy');
    case '%d-%m-%y':
      return DateTime.fromFormat(regularDate, 'yyyy-MM-dd').toFormat('dd-MM-yy');
    case '%d/%m/%y':
      return DateTime.fromFormat(regularDate, 'yyyy-MM-dd').toFormat('dd/MM/yy');
    case '%d-%m-%Y':
      return convertDateToFormatType('REGULAR', 'EUROPEAN', regularDate);
    case '%d/%m/%Y':
      return convertDateToFormatType('REGULAR', 'EUROPEAN', regularDate).replace(/\-/g, '/');
    case '%m-%d':
      return convertDateToFormatType('REGULAR', 'AMERICAN', regularDate).slice(0, 5);
    case '%m/%d':
      return convertDateToFormatType('REGULAR', 'AMERICAN', regularDate).slice(0, 5).replace(/\-/g, '/');
    case '%m-%d-%y':
      return DateTime.fromFormat(regularDate, 'yyyy-MM-dd').toFormat('MM-dd-yy');
    case '%m/%d/%y':
      return DateTime.fromFormat(regularDate, 'yyyy-MM-dd').toFormat('MM/dd/yy');
    case '%m-%d-%Y':
      return convertDateToFormatType('REGULAR', 'AMERICAN', regularDate);
    case '%m/%d/%Y':
      return convertDateToFormatType('REGULAR', 'AMERICAN', regularDate).replace(/\-/g, '/');
    case '%j': // 3-digit julian
      return convertDateToFormatType('REGULAR', 'JULIAN', regularDate).slice(3);
    case '%J': // full julian
      return convertDateToFormatType('REGULAR', 'JULIAN', regularDate);
    case '%N': // full newsham
      return convertDateToFormatType('REGULAR', 'NEWSHAM', regularDate);
    case '%n':
    case '%t': // 3-digit thousand or 3-digit newsham (same because cycle is removed)
      return convertDateToFormatType('REGULAR', 'THOUSAND', regularDate).slice(2);
    case '%T': // full thousand
      return convertDateToFormatType('REGULAR', 'THOUSAND', regularDate);
    case '%y-%m-%d': // 2-digit year - month - day
      return regularDate.slice(2);
    case '%y/%m/%d': // 2-digit year / month / day
      return regularDate.slice(2).replace(/\-/g, '/');
    case '%Y-%m-%d':
      return regularDate;
    case '%Y/%m/%d':
      return regularDate.replace(/\-/g, '/');
    default:
      return regularDate;
  }
}
