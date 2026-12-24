(function (WF) {
  'use strict';

  /**
   * Determine patient lifecycle stage strictly from system date (YYYY-MM-DD comparison).
   * - archived: explicitly archived by user after post-discharge tasks completed
   * - post_discharge: dischargeDate is set and dischargeDate < today
   * - pre_admission: admissionDate is set and admissionDate > today
   * - admitted: admissionDate <= today (and not past dischargeDate)
   */
  function getStage(patient, todayStr) {
    if (patient.archived) return 'archived';
    if (patient.dischargeDate && patient.dischargeDate < todayStr) {
      return 'post_discharge';
    }
    if (patient.admissionDate && patient.admissionDate > todayStr) {
      return 'pre_admission';
    }
    return 'admitted';
  }

  /**
   * Get today's routine check object (auto-reset whenever date rolls over).
   */
  function getRoutineForDate(patient, dateStr) {
    const raw = (patient.routines && patient.routines[dateStr]) || {};
    return {
      rounds: Boolean(raw.rounds),
      chart: Boolean(raw.chart),
      injectionRx: Boolean(raw.injectionRx),
      oralRx: Boolean(raw.oralRx)
    };
  }

  /**
   * Check whether injection / oral prescription days apply on the given date.
   */
  function getRxDayFlags(dateStr, settings) {
    const dow = WF.dateUtils.getWeekdayIndex(dateStr);
    const inj = Array.isArray(settings.injectionDays) ? settings.injectionDays : [];
    const oral = Array.isArray(settings.oralDays) ? settings.oralDays : [];
    return {
      isInjectionDay: inj.indexOf(dow) !== -1,
      isOralDay: oral.indexOf(dow) !== -1
    };
  }

  /**
   * Compute derived counts & slices for a patient on `todayStr`.
   */
  function analyzePatient(patient, todayStr, settings) {
    const exams = Array.isArray(patient.exams) ? patient.exams : [];
    const events = Array.isArray(patient.events) ? patient.events : [];
    const preTasks = Array.isArray(patient.preAdmissionTasks) ? patient.preAdmissionTasks : [];
    const disTasks = Array.isArray(patient.dischargeTasks) ? patient.dischargeTasks : [];
    const otherTasks = Array.isArray(patient.otherTasks) ? patient.otherTasks : [];

    const stage = getStage(patient, todayStr);
    const routine = getRoutineForDate(patient, todayStr);
    const rxFlags = getRxDayFlags(todayStr, settings);

    // Same-day exams scheduled for TODAY only (displayed on list card)
    const todaySameDayExams = exams.filter(function (ex) {
      return ex.type === 'same_day' && ex.date === todayStr;
    });
    const todaySameDayPendingCount = todaySameDayExams.filter(function (ex) {
      return !ex.completed;
    }).length;

    // Pending-result exams (kept until completed)
    const pendingExams = exams.filter(function (ex) {
      return ex.type === 'pending' && !ex.completed;
    }).sort(function (a, b) {
      return (a.date || '').localeCompare(b.date || '');
    });

    // Upcoming or today's events
    const upcomingEvents = events.filter(function (ev) {
      return !ev.date || ev.date >= todayStr;
    }).sort(function (a, b) {
      const da = (a.date || '') + ' ' + (a.time || '99:99');
      const db = (b.date || '') + ' ' + (b.time || '99:99');
      return da.localeCompare(db);
    });

    // Task counts
    const preTotal = preTasks.length;
    const preDone = preTasks.filter(function (t) { return t.done; }).length;
    const preIncomplete = preTotal - preDone;

    const disTotal = disTasks.length;
    const disDone = disTasks.filter(function (t) { return t.done; }).length;
    const disIncomplete = disTotal - disDone;

    const otherIncomplete = otherTasks.filter(function (t) { return !t.done; }).length;

    // Is prescription unchecked on an active Rx day?
    const rxUnchecked =
      (rxFlags.isInjectionDay && !routine.injectionRx) ||
      (rxFlags.isOralDay && !routine.oralRx);

    const isAdjusting =
      patient.adjustStatus === 'discharge' ||
      patient.adjustStatus === 'transfer' ||
      Boolean(patient.dischargeDecided);

    const canArchive = stage === 'post_discharge' && disIncomplete === 0;

    // First non-empty line of memo
    const memoFirstLine = (patient.memo || '')
      .split(/\r?\n/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean)[0] || '';

    return {
      stage: stage,
      routine: routine,
      rxFlags: rxFlags,
      todaySameDayExams: todaySameDayExams,
      todaySameDayPendingCount: todaySameDayPendingCount,
      pendingExams: pendingExams,
      pendingExamCount: pendingExams.length,
      upcomingEvents: upcomingEvents,
      upcomingEventCount: upcomingEvents.length,
      preTotal: preTotal,
      preDone: preDone,
      preIncomplete: preIncomplete,
      disTotal: disTotal,
      disDone: disDone,
      disIncomplete: disIncomplete,
      otherIncomplete: otherIncomplete,
      rxUnchecked: rxUnchecked,
      isAdjusting: isAdjusting,
      canArchive: canArchive,
      memoFirstLine: memoFirstLine
    };
  }

  /**
   * Match an admitted patient against the active filter chip.
   */
  function matchesAdmittedFilter(analysis, filterId) {
    switch (filterId) {
      case 'today_exam':
        return analysis.todaySameDayExams.length > 0;
      case 'pending_exam':
        return analysis.pendingExamCount > 0;
      case 'has_event':
        return analysis.upcomingEventCount > 0;
      case 'adjusting':
        return analysis.isAdjusting;
      case 'rx_unchecked':
        return analysis.rxUnchecked;
      case 'all':
      default:
        return true;
    }
  }

  function sortByPatientId(a, b) {
    return String(a.patientId || '').localeCompare(String(b.patientId || ''), 'ja', { numeric: true });
  }

  WF.lifecycle = {
    getStage: getStage,
    getRoutineForDate: getRoutineForDate,
    getRxDayFlags: getRxDayFlags,
    analyzePatient: analyzePatient,
    matchesAdmittedFilter: matchesAdmittedFilter,
    sortByPatientId: sortByPatientId
  };
})((window.WardFlow = window.WardFlow || {}));
