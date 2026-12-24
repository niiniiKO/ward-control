(function (WF) {
  'use strict';

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function toDateStr(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function parseDateStr(str) {
    if (!str || typeof str !== 'string') return null;
    const parts = str.split('-');
    if (parts.length !== 3) return null;
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function getTodayStr() {
    return toDateStr(new Date());
  }

  function getWeekdayIndex(dateStr) {
    const dt = dateStr ? parseDateStr(dateStr) : new Date();
    return dt ? dt.getDay() : new Date().getDay();
  }

  function getWeekdayShort(dateStr) {
    return WF.WEEKDAY_SHORT_BY_INDEX[getWeekdayIndex(dateStr)];
  }

  function addDays(dateStr, delta) {
    const dt = parseDateStr(dateStr) || new Date();
    dt.setDate(dt.getDate() + delta);
    return toDateStr(dt);
  }

  function diffDays(fromStr, toStr) {
    const a = parseDateStr(fromStr);
    const b = parseDateStr(toStr);
    if (!a || !b) return 0;
    const msPerDay = 24 * 60 * 60 * 1000;
    return Math.round((b.getTime() - a.getTime()) / msPerDay);
  }

  function formatShortDate(dateStr) {
    const dt = parseDateStr(dateStr);
    if (!dt) return '';
    return (dt.getMonth() + 1) + '/' + dt.getDate();
  }

  function formatDateWithWeekday(dateStr) {
    const dt = parseDateStr(dateStr);
    if (!dt) return '';
    return (dt.getMonth() + 1) + '/' + dt.getDate() + '(' + WF.WEEKDAY_SHORT_BY_INDEX[dt.getDay()] + ')';
  }

  function formatFullHeaderDate(dateStr) {
    const dt = parseDateStr(dateStr) || new Date();
    return dt.getFullYear() + '年' + (dt.getMonth() + 1) + '月' + dt.getDate() + '日(' + WF.WEEKDAY_SHORT_BY_INDEX[dt.getDay()] + ')';
  }

  function formatRelativeDay(dateStr, todayStr) {
    if (!dateStr) return '';
    const diff = diffDays(todayStr, dateStr);
    if (diff === 0) return '今日';
    if (diff === 1) return '明日';
    if (diff === -1) return '昨日';
    if (diff > 1) return 'あと' + diff + '日';
    return Math.abs(diff) + '日前';
  }

  function formatElapsedDays(submitDateStr, todayStr) {
    const diff = diffDays(submitDateStr, todayStr);
    if (diff <= 0) return '本日提出';
    return diff + '日目';
  }

  WF.dateUtils = {
    toDateStr: toDateStr,
    parseDateStr: parseDateStr,
    getTodayStr: getTodayStr,
    getWeekdayIndex: getWeekdayIndex,
    getWeekdayShort: getWeekdayShort,
    addDays: addDays,
    diffDays: diffDays,
    formatShortDate: formatShortDate,
    formatDateWithWeekday: formatDateWithWeekday,
    formatFullHeaderDate: formatFullHeaderDate,
    formatRelativeDay: formatRelativeDay,
    formatElapsedDays: formatElapsedDays
  };
})((window.WardFlow = window.WardFlow || {}));
