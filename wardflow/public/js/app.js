(function (WF) {
  'use strict';

  const D = WF.dateUtils;
  const L = WF.lifecycle;

  // ==================== UI State ====================
  const ui = {
    todayStr: D.getTodayStr(),
    activeTab: 'admitted', // 'admitted' | 'pre_admission' | 'post_discharge'
    admittedFilter: 'all',
    showArchived: false,

    // Overlay state
    overlay: null, // null | { type: 'detail'|'edit'|'create'|'settings'|'confirm', ... }
    // Quick-exam form persistent values inside detail drawer
    quickExamDate: D.getTodayStr(),
    quickExamType: 'same_day',
    quickExamName: '',
    // Toggle showing other-date same-day exams inside detail drawer
    showOtherSameDayExams: false,
    // Draft object for edit/create modal
    editDraft: null,
    // Draft object for settings modal
    settingsDraft: null
  };

  let storeState = {
    mode: 'local',
    error: '',
    workspaceKey: '',
    firebaseConfig: null,
    hasGlobalConfig: false,
    patients: [],
    settings: WF.DEFAULT_SETTINGS
  };

  // ==================== Utilities ====================
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, variant) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast' + (variant ? ' toast-' + variant : '');
    el.textContent = message;
    root.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(function () { el.remove(); }, 220);
    }, 2200);
  }

  function getPatientById(id) {
    return storeState.patients.find(function (p) { return p.id === id; }) || null;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function openConfirm(title, message, confirmLabel, onConfirm, danger) {
    const prev = ui.overlay;
    ui.overlay = {
      type: 'confirm',
      title: title,
      message: message,
      confirmLabel: confirmLabel || '実行',
      onConfirm: onConfirm,
      danger: Boolean(danger),
      prevOverlay: prev
    };
    renderOverlay();
  }

  // ==================== Rendering: Header & Counts ====================
  function renderHeader() {
    const dateEl = document.getElementById('header-date');
    if (dateEl) {
      dateEl.textContent = D.formatFullHeaderDate(ui.todayStr);
    }

    const syncEl = document.getElementById('sync-indicator');
    if (syncEl) {
      if (storeState.mode === 'firebase') {
        syncEl.className = 'sync-pill sync-firebase';
        syncEl.textContent = '同期中';
        syncEl.title = 'Firebase Firestoreにリアルタイム同期中';
      } else if (storeState.mode === 'connecting') {
        syncEl.className = 'sync-pill sync-connecting';
        syncEl.textContent = '接続中';
        syncEl.title = 'Firebaseに接続しています';
      } else if (storeState.mode === 'error') {
        syncEl.className = 'sync-pill sync-error';
        syncEl.textContent = '同期エラー';
        syncEl.title = storeState.error || '接続エラー';
      } else {
        syncEl.className = 'sync-pill sync-local';
        syncEl.textContent = 'ローカル';
        syncEl.title = 'この端末に保存中（設定からFirebase連携可能）';
      }
    }

    // Tab active state & counts
    const counts = { admitted: 0, pre_admission: 0, post_discharge: 0 };
    storeState.patients.forEach(function (p) {
      const st = L.getStage(p, ui.todayStr);
      if (st === 'admitted') counts.admitted++;
      else if (st === 'pre_admission') counts.pre_admission++;
      else if (st === 'post_discharge') counts.post_discharge++;
    });

    const map = [
      ['dtab-count-admitted', counts.admitted],
      ['dtab-count-pre', counts.pre_admission],
      ['dtab-count-post', counts.post_discharge],
      ['mtab-count-admitted', counts.admitted],
      ['mtab-count-pre', counts.pre_admission],
      ['mtab-count-post', counts.post_discharge]
    ];
    map.forEach(function (pair) {
      const el = document.getElementById(pair[0]);
      if (el) el.textContent = String(pair[1]);
    });

    document.querySelectorAll('[data-action="switch-tab"]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === ui.activeTab);
    });
  }

  // ==================== Rendering: Sub Toolbar ====================
  function renderSubToolbar(analyzedAdmitted, archivedCount) {
    const bar = document.getElementById('sub-toolbar');
    if (!bar) return;

    if (ui.activeTab === 'admitted') {
      const rxFlags = L.getRxDayFlags(ui.todayStr, storeState.settings);
      const rxLabels = [];
      if (rxFlags.isInjectionDay) rxLabels.push('注射処方');
      if (rxFlags.isOralDay) rxLabels.push('内服処方');

      const chipsHtml = WF.ADMITTED_FILTERS.map(function (f) {
        const count = analyzedAdmitted.filter(function (item) {
          return L.matchesAdmittedFilter(item.a, f.id);
        }).length;
        const active = ui.admittedFilter === f.id ? ' active' : '';
        return (
          '<button type="button" class="filter-chip' + active + '" data-action="set-filter" data-filter="' + f.id + '">' +
            esc(f.label) +
            '<span class="filter-count">' + count + '</span>' +
          '</button>'
        );
      }).join('');

      const rxPill = rxLabels.length > 0
        ? '<span class="rx-day-pill">💊 本日: ' + esc(rxLabels.join('・')) + 'デー</span>'
        : '<span class="rx-day-pill rx-day-off">処方デーなし</span>';

      bar.innerHTML =
        '<div class="sub-toolbar-inner">' +
          '<div class="filter-scroll">' + chipsHtml + '</div>' +
          '<div class="toolbar-meta">' + rxPill + '</div>' +
        '</div>';
      return;
    }

    if (ui.activeTab === 'pre_admission') {
      bar.innerHTML =
        '<div class="sub-toolbar-inner">' +
          '<span class="toolbar-meta">入院予定日になると自動で「入院中」タブへ移動します（未完了タスクは引き継ぎ表示）</span>' +
        '</div>';
      return;
    }

    // post_discharge
    bar.innerHTML =
      '<div class="sub-toolbar-inner">' +
        '<span class="toolbar-meta">退院予定日の翌日になると自動で移動します。全タスク完了後にアーカイブ可能です</span>' +
        '<button type="button" class="archive-toggle-btn' + (ui.showArchived ? ' active' : '') + '" data-action="toggle-archived">' +
          (ui.showArchived ? '📦 アーカイブ済みを隠す' : '📦 アーカイブ済みを表示') +
          ' <span class="tabular">(' + archivedCount + ')</span>' +
        '</button>' +
      '</div>';
  }

  // ==================== Rendering: Cards ====================
  function renderAdmittedCard(patient, a) {
    const statusClass =
      patient.adjustStatus === 'discharge' ? ' status-discharge'
        : patient.adjustStatus === 'transfer' ? ' status-transfer'
        : '';

    const tags = [];
    if (patient.adjustStatus === 'discharge') {
      tags.push('<span class="pc-status-tag tag-discharge">退院調整中</span>');
    } else if (patient.adjustStatus === 'transfer') {
      tags.push('<span class="pc-status-tag tag-transfer">転科・転院調整</span>');
    }
    if (patient.dischargeDecided) {
      const dd = patient.dischargeDate ? ' ' + D.formatShortDate(patient.dischargeDate) : '';
      tags.push('<span class="pc-status-tag tag-decided">退院決定' + esc(dd) + '</span>');
    }

    // Routine check buttons (weekday-driven)
    const routineBtns = [];
    routineBtns.push(renderRoutineBtn(patient.id, 'rounds', '回診', a.routine.rounds, false));
    routineBtns.push(renderRoutineBtn(patient.id, 'chart', 'カルテ', a.routine.chart, false));
    if (a.rxFlags.isInjectionDay) {
      routineBtns.push(renderRoutineBtn(patient.id, 'injectionRx', '注射処方', a.routine.injectionRx, true));
    }
    if (a.rxFlags.isOralDay) {
      routineBtns.push(renderRoutineBtn(patient.id, 'oralRx', '内服処方', a.routine.oralRx, true));
    }

    // Today's same-day exams ONLY
    const examBtns = a.todaySameDayExams.map(function (ex) {
      return (
        '<button type="button" class="exam-pill-btn' + (ex.completed ? ' done' : '') + '" ' +
          'data-action="toggle-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" ' +
          'title="タップで結果確認済みを切替">' +
          '<span class="exam-icon">' + (ex.completed ? '✓' : '🧪') + '</span>' +
          '<span>' + esc(ex.name) + '</span>' +
        '</button>'
      );
    }).join('');

    const divider = examBtns ? '<span class="ctrl-divider" aria-hidden="true"></span>' : '';

    // Count badges ONLY (no details in list!)
    const badges = [];
    if (a.pendingExamCount > 0) {
      badges.push('<span class="count-badge badge-pending">⏳ 結果待ち ' + a.pendingExamCount + '件</span>');
    }
    if (a.preIncomplete > 0) {
      badges.push('<span class="count-badge badge-pre-alert">⚠ 入院前未完 ' + a.preIncomplete + '件</span>');
    }
    if (patient.dischargeDecided && a.disTotal > 0) {
      const doneCls = a.disIncomplete === 0 ? ' complete' : '';
      badges.push('<span class="count-badge badge-discharge' + doneCls + '">退院準備 ' + a.disDone + '/' + a.disTotal + '件</span>');
    }
    if (a.upcomingEventCount > 0) {
      badges.push('<span class="count-badge badge-event">📅 イベント ' + a.upcomingEventCount + '件</span>');
    }

    return (
      '<article class="p-card' + statusClass + '" data-pid="' + esc(patient.id) + '">' +
        '<div class="pc-head">' +
          '<div class="pc-identity">' +
            '<span class="pc-id">' + esc(patient.patientId || 'ID未設定') + '</span>' +
            '<span class="pc-name">' + esc(patient.name || '名称未設定') + '</span>' +
            tags.join('') +
          '</div>' +
          '<div class="pc-actions-top">' +
            '<button type="button" class="btn-open" data-action="open-detail" data-pid="' + esc(patient.id) + '">開く</button>' +
          '</div>' +
        '</div>' +
        (a.memoFirstLine ? '<div class="pc-memo">' + esc(a.memoFirstLine) + '</div>' : '') +
        '<div class="pc-controls">' + routineBtns.join('') + divider + examBtns + '</div>' +
        (badges.length > 0 ? '<div class="pc-badges">' + badges.join('') + '</div>' : '') +
      '</article>'
    );
  }

  function renderRoutineBtn(pid, key, label, done, isRx) {
    return (
      '<button type="button" class="routine-btn' + (isRx ? ' rx-btn' : '') + (done ? ' done' : '') + '" ' +
        'data-action="toggle-routine" data-pid="' + esc(pid) + '" data-rkey="' + key + '">' +
        '<span class="check-dot">✓</span>' +
        '<span>' + esc(label) + '</span>' +
      '</button>'
    );
  }

  function renderPreAdmissionCard(patient, a) {
    const rel = D.formatRelativeDay(patient.admissionDate, ui.todayStr);
    const pct = a.preTotal > 0 ? Math.round((a.preDone / a.preTotal) * 100) : 100;
    const taskChips = (patient.preAdmissionTasks || []).map(function (t) {
      return (
        '<button type="button" class="task-chip' + (t.done ? ' done' : '') + '" ' +
          'data-action="toggle-task" data-pid="' + esc(patient.id) + '" data-kind="pre" data-tid="' + esc(t.id) + '">' +
          '<span>' + (t.done ? '✓' : '○') + '</span>' +
          '<span>' + esc(t.label) + '</span>' +
        '</button>'
      );
    }).join('');

    return (
      '<article class="p-card card-pre">' +
        '<div class="pc-head">' +
          '<div class="pc-identity">' +
            '<span class="pc-id">' + esc(patient.patientId || 'ID未設定') + '</span>' +
            '<span class="pc-name">' + esc(patient.name || '名称未設定') + '</span>' +
            '<span class="pc-status-tag tag-date">入院 ' + esc(D.formatDateWithWeekday(patient.admissionDate)) + ' (' + esc(rel) + ')</span>' +
          '</div>' +
          '<div class="pc-actions-top">' +
            '<button type="button" class="btn-open" data-action="open-detail" data-pid="' + esc(patient.id) + '">開く</button>' +
          '</div>' +
        '</div>' +
        (a.memoFirstLine ? '<div class="pc-memo">' + esc(a.memoFirstLine) + '</div>' : '') +
        '<div class="mini-progress-wrap">' +
          '<div class="mini-progress-bar"><div class="mini-progress-fill' + (a.preIncomplete === 0 ? ' done' : '') + '" style="width:' + pct + '%"></div></div>' +
          '<span class="mini-progress-text">入院前 ' + a.preDone + '/' + a.preTotal + '件</span>' +
        '</div>' +
        (taskChips ? '<div class="inline-task-chips">' + taskChips + '</div>' : '') +
      '</article>'
    );
  }

  function renderPostDischargeCard(patient, a) {
    const isArchived = a.stage === 'archived';
    const pct = a.disTotal > 0 ? Math.round((a.disDone / a.disTotal) * 100) : 100;
    const statusTag = patient.adjustStatus === 'transfer'
      ? '<span class="pc-status-tag tag-transfer">転科・転院</span>'
      : '<span class="pc-status-tag tag-discharge">退院</span>';

    const taskChips = (patient.dischargeTasks || []).map(function (t) {
      return (
        '<button type="button" class="task-chip' + (t.done ? ' done' : '') + '" ' +
          'data-action="toggle-task" data-pid="' + esc(patient.id) + '" data-kind="dis" data-tid="' + esc(t.id) + '">' +
          '<span>' + (t.done ? '✓' : '○') + '</span>' +
          '<span>' + esc(t.label) + '</span>' +
        '</button>'
      );
    }).join('');

    const rightAction = isArchived
      ? '<button type="button" class="btn btn-sm" data-action="unarchive-patient" data-pid="' + esc(patient.id) + '">戻す</button>'
      : '<button type="button" class="btn-archive-card" data-action="archive-patient" data-pid="' + esc(patient.id) + '" ' +
          (a.canArchive ? '' : 'disabled title="すべての退院後タスクを完了するとアーカイブできます"') + '>アーカイブ</button>';

    return (
      '<article class="p-card card-post' + (a.canArchive ? ' can-archive' : '') + (isArchived ? ' card-archived' : '') + '">' +
        '<div class="pc-head">' +
          '<div class="pc-identity">' +
            '<span class="pc-id">' + esc(patient.patientId || 'ID未設定') + '</span>' +
            '<span class="pc-name">' + esc(patient.name || '名称未設定') + '</span>' +
            statusTag +
            (isArchived ? '<span class="pc-status-tag tag-archived">アーカイブ済</span>' : '') +
            '<span class="pc-status-tag tag-date">退院 ' + esc(D.formatDateWithWeekday(patient.dischargeDate)) + '</span>' +
          '</div>' +
          '<div class="pc-actions-top">' +
            rightAction +
            '<button type="button" class="btn-open" data-action="open-detail" data-pid="' + esc(patient.id) + '">開く</button>' +
          '</div>' +
        '</div>' +
        (a.memoFirstLine ? '<div class="pc-memo">' + esc(a.memoFirstLine) + '</div>' : '') +
        '<div class="mini-progress-wrap">' +
          '<div class="mini-progress-bar"><div class="mini-progress-fill' + (a.disIncomplete === 0 ? ' done' : '') + '" style="width:' + pct + '%"></div></div>' +
          '<span class="mini-progress-text">退院後 ' + a.disDone + '/' + a.disTotal + '件</span>' +
        '</div>' +
        (taskChips && !isArchived ? '<div class="inline-task-chips">' + taskChips + '</div>' : '') +
      '</article>'
    );
  }

  // ==================== Rendering: Main Area ====================
  function renderMain() {
    const analyzed = storeState.patients.map(function (p) {
      return { p: p, a: L.analyzePatient(p, ui.todayStr, storeState.settings) };
    });

    const admittedAll = analyzed.filter(function (x) { return x.a.stage === 'admitted'; })
      .sort(function (x, y) { return L.sortByPatientId(x.p, y.p); });

    const preAll = analyzed.filter(function (x) { return x.a.stage === 'pre_admission'; })
      .sort(function (x, y) {
        return (x.p.admissionDate || '').localeCompare(y.p.admissionDate || '') || L.sortByPatientId(x.p, y.p);
      });

    const postAll = analyzed.filter(function (x) { return x.a.stage === 'post_discharge'; })
      .sort(function (x, y) {
        return (y.p.dischargeDate || '').localeCompare(x.p.dischargeDate || '') || L.sortByPatientId(x.p, y.p);
      });

    const archivedAll = analyzed.filter(function (x) { return x.a.stage === 'archived'; })
      .sort(function (x, y) { return (y.p.dischargeDate || '').localeCompare(x.p.dischargeDate || ''); });

    renderSubToolbar(admittedAll, archivedAll.length);

    const main = document.getElementById('main-content');
    if (!main) return;

    if (ui.activeTab === 'admitted') {
      const visible = admittedAll.filter(function (x) {
        return L.matchesAdmittedFilter(x.a, ui.admittedFilter);
      });
      if (visible.length === 0) {
        main.innerHTML =
          '<div class="empty-state">' +
            '<div class="empty-icon">🏥</div>' +
            '<p class="empty-title">該当する入院中患者はいません</p>' +
            '<p class="empty-sub">' + (ui.admittedFilter === 'all' ? '右上の「患者登録」から患者を追加してください' : '別のフィルターを選択してください') + '</p>' +
          '</div>';
        return;
      }
      main.innerHTML = '<div class="patient-grid">' +
        visible.map(function (x) { return renderAdmittedCard(x.p, x.a); }).join('') +
        '</div>';
      return;
    }

    if (ui.activeTab === 'pre_admission') {
      if (preAll.length === 0) {
        main.innerHTML =
          '<div class="empty-state">' +
            '<div class="empty-icon">📥</div>' +
            '<p class="empty-title">入院予定の患者はいません</p>' +
            '<p class="empty-sub">入院日を明日以降に設定して登録すると、ここに表示されます</p>' +
          '</div>';
        return;
      }
      main.innerHTML = '<div class="patient-grid">' +
        preAll.map(function (x) { return renderPreAdmissionCard(x.p, x.a); }).join('') +
        '</div>';
      return;
    }

    // post_discharge
    const list = ui.showArchived ? postAll.concat(archivedAll) : postAll;
    if (list.length === 0) {
      main.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-icon">📤</div>' +
          '<p class="empty-title">退院・転科後の患者はいません</p>' +
          '<p class="empty-sub">退院予定日の翌日になると自動でこのタブへ移動します</p>' +
        '</div>';
      return;
    }
    main.innerHTML = '<div class="patient-grid">' +
      list.map(function (x) { return renderPostDischargeCard(x.p, x.a); }).join('') +
      '</div>';
  }

  // ==================== Rendering: Detail Drawer ====================
  function renderDetailDrawer(pid) {
    const patient = getPatientById(pid);
    if (!patient) {
      ui.overlay = null;
      return '';
    }
    const a = L.analyzePatient(patient, ui.todayStr, storeState.settings);
    const stageLabel =
      a.stage === 'pre_admission' ? '入院予定'
        : a.stage === 'admitted' ? '入院中'
        : a.stage === 'post_discharge' ? '退院・転科後'
        : 'アーカイブ済';

    const statusBadges = [];
    if (patient.adjustStatus === 'discharge') statusBadges.push('<span class="pc-status-tag tag-discharge">退院調整中</span>');
    if (patient.adjustStatus === 'transfer') statusBadges.push('<span class="pc-status-tag tag-transfer">転科・転院調整</span>');
    if (patient.dischargeDecided) statusBadges.push('<span class="pc-status-tag tag-decided">退院決定</span>');

    // Quick exam preset chips
    const presetHtml = WF.EXAM_PRESETS.map(function (pr) {
      const cls = pr.type === 'pending' ? 'preset-btn pending-preset' : 'preset-btn';
      return (
        '<button type="button" class="' + cls + '" data-action="quick-add-preset" ' +
          'data-pid="' + esc(patient.id) + '" data-ename="' + esc(pr.name) + '" data-etype="' + pr.type + '">' +
          '+ ' + esc(pr.name) +
        '</button>'
      );
    }).join('');

    // Same-day exams (today)
    const allSameDay = (patient.exams || []).filter(function (ex) { return ex.type === 'same_day'; })
      .sort(function (x, y) { return (y.date || '').localeCompare(x.date || ''); });
    const otherSameDay = allSameDay.filter(function (ex) { return ex.date !== ui.todayStr; });
    const shownSameDay = ui.showOtherSameDayExams ? allSameDay : a.todaySameDayExams;

    const sameDayHtml = shownSameDay.length > 0
      ? '<div class="detail-list">' + shownSameDay.map(function (ex) {
          return (
            '<div class="detail-item' + (ex.completed ? ' done' : '') + '">' +
              '<label class="detail-check-label">' +
                '<input type="checkbox" ' + (ex.completed ? 'checked' : '') + ' data-action="toggle-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" />' +
                '<span class="detail-item-text">' + esc(ex.name) + '</span>' +
              '</label>' +
              '<span class="detail-meta meta-indigo">' + esc(D.formatShortDate(ex.date)) + '</span>' +
              '<button type="button" class="btn-del-tiny" data-action="delete-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" title="削除">×</button>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-hint">本日の即日結果検査はありません</p>';

    // Pending exams
    const allPendingCompleted = (patient.exams || []).filter(function (ex) { return ex.type === 'pending' && ex.completed; });
    const pendingHtml = a.pendingExams.length > 0
      ? '<div class="detail-list">' + a.pendingExams.map(function (ex) {
          return (
            '<div class="detail-item">' +
              '<label class="detail-check-label">' +
                '<input type="checkbox" data-action="toggle-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" />' +
                '<span class="detail-item-text">' + esc(ex.name) + '</span>' +
              '</label>' +
              '<span class="detail-meta meta-amber">' + esc(D.formatShortDate(ex.date)) + ' 提出 (' + esc(D.formatElapsedDays(ex.date, ui.todayStr)) + ')</span>' +
              '<button type="button" class="btn-del-tiny" data-action="delete-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" title="削除">×</button>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-hint">結果待ち検査はありません</p>';

    const completedPendingHtml = allPendingCompleted.length > 0
      ? '<details style="margin-top:4px;"><summary class="muted-hint" style="cursor:pointer;">確認済みの結果待ち検査 (' + allPendingCompleted.length + '件)</summary>' +
          '<div class="detail-list" style="margin-top:6px;">' + allPendingCompleted.map(function (ex) {
            return (
              '<div class="detail-item done">' +
                '<label class="detail-check-label">' +
                  '<input type="checkbox" checked data-action="toggle-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" />' +
                  '<span class="detail-item-text">' + esc(ex.name) + '</span>' +
                '</label>' +
                '<span class="detail-meta meta-slate">' + esc(D.formatShortDate(ex.date)) + '</span>' +
                '<button type="button" class="btn-del-tiny" data-action="delete-exam" data-pid="' + esc(patient.id) + '" data-eid="' + esc(ex.id) + '" title="削除">×</button>' +
              '</div>'
            );
          }).join('') + '</div></details>'
      : '';

    // Events
    const sortedEvents = (patient.events || []).slice().sort(function (x, y) {
      return ((x.date || '') + ' ' + (x.time || '99:99')).localeCompare((y.date || '') + ' ' + (y.time || '99:99'));
    });
    const eventsHtml = sortedEvents.length > 0
      ? '<div class="detail-list">' + sortedEvents.map(function (ev) {
          const dtLabel = D.formatDateWithWeekday(ev.date) + (ev.time ? ' ' + ev.time : '');
          return (
            '<div class="event-row">' +
              '<span class="event-dt">' + esc(dtLabel) + '</span>' +
              '<span class="event-title">' + esc(ev.title) + '</span>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-hint">登録されているイベント予定はありません</p>';

    // Other tasks
    const otherTasks = patient.otherTasks || [];
    const otherHtml = otherTasks.length > 0
      ? '<div class="detail-list">' + otherTasks.map(function (t) {
          return (
            '<div class="detail-item' + (t.done ? ' done' : '') + '">' +
              '<label class="detail-check-label">' +
                '<input type="checkbox" ' + (t.done ? 'checked' : '') + ' data-action="toggle-other-task" data-pid="' + esc(patient.id) + '" data-tid="' + esc(t.id) + '" />' +
                '<span class="detail-item-text">' + esc(t.text) + '</span>' +
              '</label>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-hint">その他タスクはありません</p>';

    // Pre-admission tasks checklist
    const preTasks = patient.preAdmissionTasks || [];
    const preAlertCls = (a.stage === 'admitted' && a.preIncomplete > 0) ? ' alert-rose' : '';
    const preHtml = preTasks.length > 0
      ? '<div class="detail-list">' + preTasks.map(function (t) {
          return (
            '<div class="detail-item' + (t.done ? ' done' : '') + '">' +
              '<label class="detail-check-label">' +
                '<input type="checkbox" ' + (t.done ? 'checked' : '') + ' data-action="toggle-task" data-pid="' + esc(patient.id) + '" data-kind="pre" data-tid="' + esc(t.id) + '" />' +
                '<span class="detail-item-text">' + esc(t.label) + '</span>' +
              '</label>' +
            '</div>'
          );
        }).join('') + '</div>'
      : '<p class="muted-hint">入院前タスク項目がありません</p>';

    // Discharge tasks checklist (shown when dischargeDecided, post_discharge, or archived)
    const showDisSection = Boolean(patient.dischargeDecided) || a.stage === 'post_discharge' || a.stage === 'archived';
    const disTasks = patient.dischargeTasks || [];
    const disSectionHtml = showDisSection
      ? '<section class="section-card' + (a.disIncomplete === 0 ? ' accent-emerald' : '') + '">' +
          '<div class="section-head">' +
            '<h3 class="section-title">📤 退院・転科タスク (' + a.disDone + '/' + a.disTotal + ')</h3>' +
            (a.stage === 'post_discharge'
              ? '<button type="button" class="btn-archive-card" data-action="archive-patient" data-pid="' + esc(patient.id) + '" ' + (a.canArchive ? '' : 'disabled') + '>アーカイブ</button>'
              : '') +
          '</div>' +
          (disTasks.length > 0
            ? '<div class="detail-list">' + disTasks.map(function (t) {
                return (
                  '<div class="detail-item' + (t.done ? ' done' : '') + '">' +
                    '<label class="detail-check-label">' +
                      '<input type="checkbox" ' + (t.done ? 'checked' : '') + ' data-action="toggle-task" data-pid="' + esc(patient.id) + '" data-kind="dis" data-tid="' + esc(t.id) + '" />' +
                      '<span class="detail-item-text">' + esc(t.label) + '</span>' +
                    '</label>' +
                  '</div>'
                );
              }).join('') + '</div>'
            : '<p class="muted-hint">退院タスク項目がありません</p>') +
        '</section>'
      : '';

    return (
      '<div class="backdrop" data-action="backdrop-close">' +
        '<aside class="drawer" role="dialog" aria-modal="true" aria-label="患者詳細">' +
          '<div class="panel-header">' +
            '<div class="panel-title-wrap">' +
              '<h2 class="panel-title">' +
                '<span class="pc-id">' + esc(patient.patientId || 'ID未設定') + '</span>' +
                '<span>' + esc(patient.name || '名称未設定') + '</span>' +
                statusBadges.join('') +
              '</h2>' +
              '<div class="panel-sub">' +
                '<span>' + esc(stageLabel) + '</span>' +
                (patient.admissionDate ? '<span>・入院 ' + esc(D.formatDateWithWeekday(patient.admissionDate)) + '</span>' : '') +
                (patient.dischargeDate ? '<span>・退院予定 ' + esc(D.formatDateWithWeekday(patient.dischargeDate)) + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="panel-header-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="open-edit" data-pid="' + esc(patient.id) + '">編集</button>' +
              '<button type="button" class="btn-ghost-close" data-action="close-overlay" aria-label="閉じる">×</button>' +
            '</div>' +
          '</div>' +

          '<div class="panel-body">' +
            // Memo
            '<section class="section-card">' +
              '<div class="section-head"><h3 class="section-title">📝 重要情報・申し送りメモ</h3></div>' +
              (patient.memo ? '<p class="memo-full">' + esc(patient.memo) + '</p>' : '<p class="muted-hint">メモはまだ登録されていません</p>') +
            '</section>' +

            // Quick Exam Add (per spec: placed inside detail view!)
            '<section class="section-card accent-teal">' +
              '<div class="section-head">' +
                '<h3 class="section-title">⚡ 簡単検査追加</h3>' +
                '<span class="muted-hint">青:即日 / 黄:結果待ち</span>' +
              '</div>' +
              '<div class="preset-grid">' + presetHtml + '</div>' +
              '<div class="quick-exam-row2">' +
                '<input type="date" id="qe-date" class="input input-sm" style="width:142px;" value="' + esc(ui.quickExamDate) + '" />' +
                '<div class="segmented" role="group" aria-label="結果タイプ">' +
                  '<button type="button" class="seg-btn' + (ui.quickExamType === 'same_day' ? ' active' : '') + '" data-action="set-qe-type" data-etype="same_day">即日結果</button>' +
                  '<button type="button" class="seg-btn' + (ui.quickExamType === 'pending' ? ' active' : '') + '" data-action="set-qe-type" data-etype="pending">結果待ち</button>' +
                '</div>' +
              '</div>' +
              '<form class="quick-exam-form" data-action="submit-quick-exam" data-pid="' + esc(patient.id) + '">' +
                '<input type="text" id="qe-name" class="input input-sm" placeholder="自由入力（例：胸腹部CT、便培養）" value="' + esc(ui.quickExamName) + '" />' +
                '<button type="submit" class="btn btn-primary btn-sm">追加</button>' +
              '</form>' +
            '</section>' +

            // Pending-result exams
            '<section class="section-card">' +
              '<div class="section-head"><h3 class="section-title">⏳ 結果待ち検査（培養・特殊など） ' + a.pendingExamCount + '件</h3></div>' +
              pendingHtml +
              completedPendingHtml +
            '</section>' +

            // Same-day exams
            '<section class="section-card">' +
              '<div class="section-head">' +
                '<h3 class="section-title">🧪 即日結果検査（' + (ui.showOtherSameDayExams ? '全日程' : '本日') + '）</h3>' +
                (otherSameDay.length > 0
                  ? '<button type="button" class="btn btn-sm" data-action="toggle-other-sameday">' +
                      (ui.showOtherSameDayExams ? '本日のみ表示' : '他日を表示 (' + otherSameDay.length + ')') +
                    '</button>'
                  : '') +
              '</div>' +
              sameDayHtml +
            '</section>' +

            // Events
            '<section class="section-card">' +
              '<div class="section-head"><h3 class="section-title">📅 イベント予定</h3></div>' +
              eventsHtml +
            '</section>' +

            // Other Tasks
            '<section class="section-card">' +
              '<div class="section-head"><h3 class="section-title">☑ その他タスク</h3></div>' +
              otherHtml +
            '</section>' +

            // Pre-admission tasks
            '<section class="section-card' + preAlertCls + '">' +
              '<div class="section-head">' +
                '<h3 class="section-title">' +
                  (a.stage === 'admitted' && a.preIncomplete > 0 ? '⚠ 入院前未完タスク（引き継ぎ）' : '📥 入院前タスク') +
                  ' (' + a.preDone + '/' + a.preTotal + ')' +
                '</h3>' +
              '</div>' +
              preHtml +
            '</section>' +

            // Discharge tasks
            disSectionHtml +
          '</div>' +
        '</aside>' +
      '</div>'
    );
  }

  // ==================== Rendering: Edit / Create Modal ====================
  function renderEditModal() {
    const isCreate = ui.overlay.type === 'create';
    const d = ui.editDraft;
    if (!d) return '';

    const eventsListHtml = (d.events || []).map(function (ev, idx) {
      return (
        '<div class="event-row">' +
          '<span class="event-dt">' + esc(D.formatDateWithWeekday(ev.date) + (ev.time ? ' ' + ev.time : '')) + '</span>' +
          '<span class="event-title">' + esc(ev.title) + '</span>' +
          '<button type="button" class="btn-del-tiny" data-action="draft-del-event" data-idx="' + idx + '" title="削除">×</button>' +
        '</div>'
      );
    }).join('');

    const otherListHtml = (d.otherTasks || []).map(function (t, idx) {
      return (
        '<div class="detail-item' + (t.done ? ' done' : '') + '">' +
          '<span class="detail-item-text">' + (t.done ? '✓ ' : '・') + esc(t.text) + '</span>' +
          '<button type="button" class="btn-del-tiny" data-action="draft-del-other" data-idx="' + idx + '" title="削除">×</button>' +
        '</div>'
      );
    }).join('');

    const dangerHtml = isCreate
      ? ''
      : '<section class="section-card danger-zone">' +
          '<div class="section-head">' +
            '<h3 class="section-title" style="color:var(--rose-text);">患者データの削除</h3>' +
            '<button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-patient" data-pid="' + esc(d.id) + '">削除する</button>' +
          '</div>' +
          '<p class="muted-hint">この操作は取り消せません。タスクや検査履歴もすべて削除されます。</p>' +
        '</section>';

    return (
      '<div class="backdrop center" data-action="backdrop-close">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-label="' + (isCreate ? '新規患者登録' : '患者編集') + '">' +
          '<div class="panel-header">' +
            '<div class="panel-title-wrap">' +
              '<h2 class="panel-title">' + (isCreate ? '➕ 新規患者登録' : '✏️ 患者情報の編集') + '</h2>' +
              '<div class="panel-sub">病室移動によるID変更や入退院予定日・調整ステータスを設定</div>' +
            '</div>' +
            '<button type="button" class="btn-ghost-close" data-action="close-overlay" aria-label="閉じる">×</button>' +
          '</div>' +

          '<div class="panel-body">' +
            // Basic Info
            '<section class="section-card">' +
              '<h3 class="section-title">基本情報</h3>' +
              '<div class="form-grid-2">' +
                '<div class="field">' +
                  '<label class="field-label" for="ed-pid">患者ID / 病室</label>' +
                  '<input id="ed-pid" type="text" class="input" data-draft-field="patientId" value="' + esc(d.patientId) + '" placeholder="例：502A / 123456" />' +
                '</div>' +
                '<div class="field">' +
                  '<label class="field-label" for="ed-name">氏名</label>' +
                  '<input id="ed-name" type="text" class="input" data-draft-field="name" value="' + esc(d.name) + '" placeholder="例：山田 太郎" />' +
                '</div>' +
                '<div class="field">' +
                  '<label class="field-label" for="ed-adm">入院日（予定日）</label>' +
                  '<input id="ed-adm" type="date" class="input" data-draft-field="admissionDate" value="' + esc(d.admissionDate) + '" />' +
                '</div>' +
                '<div class="field">' +
                  '<label class="field-label" for="ed-dis">退院予定日（任意）</label>' +
                  '<div style="display:flex;gap:4px;">' +
                    '<input id="ed-dis" type="date" class="input" data-draft-field="dischargeDate" value="' + esc(d.dischargeDate) + '" />' +
                    (d.dischargeDate ? '<button type="button" class="btn btn-sm" data-action="draft-clear-discharge" title="クリア">×</button>' : '') +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</section>' +

            // Adjustment Status & Discharge Decided Flag
            '<section class="section-card">' +
              '<h3 class="section-title">調整ステータス・退院決定</h3>' +
              '<div class="status-selector">' +
                '<label class="status-opt"><input type="radio" name="ed-adjust" value="none" ' + (d.adjustStatus === 'none' ? 'checked' : '') + ' data-draft-field="adjustStatus" /><span class="opt-none">なし</span></label>' +
                '<label class="status-opt"><input type="radio" name="ed-adjust" value="discharge" ' + (d.adjustStatus === 'discharge' ? 'checked' : '') + ' data-draft-field="adjustStatus" /><span class="opt-discharge">退院調整中</span></label>' +
                '<label class="status-opt"><input type="radio" name="ed-adjust" value="transfer" ' + (d.adjustStatus === 'transfer' ? 'checked' : '') + ' data-draft-field="adjustStatus" /><span class="opt-transfer">転科・転院調整</span></label>' +
              '</div>' +
              '<div class="switch-row">' +
                '<div>' +
                  '<div class="switch-label">退院決定フラグ</div>' +
                  '<div class="muted-hint">ONにすると入院中から退院準備タスクを先回り表示</div>' +
                '</div>' +
                '<label class="switch">' +
                  '<input type="checkbox" ' + (d.dischargeDecided ? 'checked' : '') + ' data-draft-field="dischargeDecided" />' +
                  '<span class="switch-slider"></span>' +
                '</label>' +
              '</div>' +
            '</section>' +

            // Memo
            '<section class="section-card">' +
              '<label class="section-title" for="ed-memo">重要情報・申し送りメモ</label>' +
              '<textarea id="ed-memo" class="textarea" data-draft-field="memo" placeholder="1行目が一覧カードに表示されます（診断・治療経過・アレルギー等）">' + esc(d.memo) + '</textarea>' +
            '</section>' +

            // Events CRUD
            '<section class="section-card">' +
              '<h3 class="section-title">📅 イベント予定（オペ・手技・ICなど）</h3>' +
              (eventsListHtml ? '<div class="detail-list">' + eventsListHtml + '</div>' : '<p class="muted-hint">登録なし</p>') +
              '<div class="inline-event-add">' +
                '<input type="date" id="draft-ev-date" class="input input-sm" value="' + esc(ui.todayStr) + '" />' +
                '<input type="time" id="draft-ev-time" class="input input-sm" />' +
                '<input type="text" id="draft-ev-title" class="input input-sm ev-title-input" placeholder="内容（例：家族IC）" />' +
                '<button type="button" class="btn btn-primary btn-sm ev-add-btn" data-action="draft-add-event">追加</button>' +
              '</div>' +
            '</section>' +

            // Other Tasks CRUD
            '<section class="section-card">' +
              '<h3 class="section-title">☑ その他タスク</h3>' +
              (otherListHtml ? '<div class="detail-list">' + otherListHtml + '</div>' : '<p class="muted-hint">登録なし</p>') +
              '<div class="inline-add-row">' +
                '<input type="text" id="draft-other-text" class="input input-sm" placeholder="タスク内容を入力" />' +
                '<button type="button" class="btn btn-primary btn-sm" data-action="draft-add-other">追加</button>' +
              '</div>' +
            '</section>' +

            dangerHtml +
          '</div>' +

          '<div class="panel-footer">' +
            '<button type="button" class="btn" data-action="close-edit-cancel">キャンセル</button>' +
            '<button type="button" class="btn btn-primary" data-action="save-patient">' + (isCreate ? '登録する' : '保存する') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // ==================== Rendering: Settings Modal ====================
  function renderSettingsModal() {
    const s = ui.settingsDraft;
    if (!s) return '';

    const injButtons = WF.WEEKDAYS.map(function (wd) {
      const active = (s.injectionDays || []).indexOf(wd.index) !== -1;
      return '<button type="button" class="wd-btn' + (active ? ' active' : '') + '" data-action="toggle-rx-day" data-kind="injectionDays" data-dow="' + wd.index + '">' + wd.short + '</button>';
    }).join('');

    const oralButtons = WF.WEEKDAYS.map(function (wd) {
      const active = (s.oralDays || []).indexOf(wd.index) !== -1;
      return '<button type="button" class="wd-btn' + (active ? ' active' : '') + '" data-action="toggle-rx-day" data-kind="oralDays" data-dow="' + wd.index + '">' + wd.short + '</button>';
    }).join('');

    const preChips = (s.preAdmissionTemplates || []).map(function (label, idx) {
      return '<span class="tpl-chip">' + esc(label) + '<button type="button" data-action="tpl-del" data-kind="preAdmissionTemplates" data-idx="' + idx + '" title="削除">×</button></span>';
    }).join('');

    const disChips = (s.dischargeTemplates || []).map(function (label, idx) {
      return '<span class="tpl-chip">' + esc(label) + '<button type="button" data-action="tpl-del" data-kind="dischargeTemplates" data-idx="' + idx + '" title="削除">×</button></span>';
    }).join('');

    // Firebase status box
    let fbStatusHtml = '';
    if (storeState.mode === 'firebase') {
      fbStatusHtml = '<div class="status-box ok">✓ Firebase Firestoreに接続済みです（複数端末リアルタイム同期中）</div>';
    } else if (storeState.mode === 'connecting') {
      fbStatusHtml = '<div class="status-box warn">接続中です...</div>';
    } else if (storeState.mode === 'error') {
      fbStatusHtml = '<div class="status-box err">同期エラー: ' + esc(storeState.error) + '</div>';
    } else {
      fbStatusHtml = '<div class="status-box">現在はローカル保存モードです（この端末内のみ）。PC・スマホで同期するにはFirebase設定を入力してください。</div>';
    }

    const fbCfgJson = storeState.firebaseConfig ? JSON.stringify(storeState.firebaseConfig, null, 2) : '';
    const shareUrl = storeState.workspaceKey ? WF.store.getPrivateShareUrl() : '';

    return (
      '<div class="backdrop center" data-action="backdrop-close">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-label="設定">' +
          '<div class="panel-header">' +
            '<div class="panel-title-wrap">' +
              '<h2 class="panel-title">⚙️ 設定</h2>' +
              '<div class="panel-sub">定期処方デー・テンプレートタスク・Firebaseクラウド同期</div>' +
            '</div>' +
            '<button type="button" class="btn-ghost-close" data-action="close-overlay" aria-label="閉じる">×</button>' +
          '</div>' +

          '<div class="panel-body">' +
            // Prescription days
            '<section class="section-card">' +
              '<h3 class="section-title">💊 定期処方デーの曜日設定</h3>' +
              '<div class="field">' +
                '<span class="field-label">注射処方デー</span>' +
                '<div class="weekday-row">' + injButtons + '</div>' +
              '</div>' +
              '<div class="field" style="margin-top:4px;">' +
                '<span class="field-label">内服処方デー</span>' +
                '<div class="weekday-row">' + oralButtons + '</div>' +
              '</div>' +
              '<p class="muted-hint">選択した曜日に該当する日だけ、一覧カードに処方チェックボタンが表示されます。</p>' +
            '</section>' +

            // Pre-admission templates
            '<section class="section-card">' +
              '<div class="section-head">' +
                '<h3 class="section-title">📥 入院前タスク テンプレート</h3>' +
                '<button type="button" class="btn btn-sm" data-action="tpl-reset" data-kind="preAdmissionTemplates">既定に戻す</button>' +
              '</div>' +
              '<div class="tpl-list">' + preChips + '</div>' +
              '<div class="inline-add-row">' +
                '<input type="text" id="tpl-add-pre" class="input input-sm" placeholder="新しい入院前タスクを追加" />' +
                '<button type="button" class="btn btn-primary btn-sm" data-action="tpl-add" data-kind="preAdmissionTemplates">追加</button>' +
              '</div>' +
            '</section>' +

            // Discharge templates
            '<section class="section-card">' +
              '<div class="section-head">' +
                '<h3 class="section-title">📤 退院・転科後タスク テンプレート</h3>' +
                '<button type="button" class="btn btn-sm" data-action="tpl-reset" data-kind="dischargeTemplates">既定に戻す</button>' +
              '</div>' +
              '<div class="tpl-list">' + disChips + '</div>' +
              '<div class="inline-add-row">' +
                '<input type="text" id="tpl-add-dis" class="input input-sm" placeholder="新しい退院後タスクを追加" />' +
                '<button type="button" class="btn btn-primary btn-sm" data-action="tpl-add" data-kind="dischargeTemplates">追加</button>' +
              '</div>' +
              '<p class="muted-hint">※ テンプレート変更は新規登録患者に自動適用されます。</p>' +
            '</section>' +

            // Firebase Sync Config
            '<section class="section-card">' +
              '<h3 class="section-title">☁ Firebase 同期設定（PC・スマホ共有）</h3>' +
              fbStatusHtml +
              '<div class="field">' +
                '<label class="field-label" for="fb-ws-key">専用ワークスペースキー（非公開URL用・16文字以上推奨）</label>' +
                '<div class="inline-add-row">' +
                  '<input id="fb-ws-key" type="text" class="input input-sm" value="' + esc(storeState.workspaceKey) + '" />' +
                  '<button type="button" class="btn btn-sm" data-action="fb-copy-url">共有URLをコピー</button>' +
                '</div>' +
                (shareUrl ? '<div class="muted-hint" style="word-break:break-all;">共有URL: ' + esc(shareUrl) + '</div>' : '') +
              '</div>' +
              (storeState.hasGlobalConfig
                ? '<p class="muted-hint">firebase-config.js から接続設定を読み込んでいます（project: ' + esc(storeState.firebaseConfig && storeState.firebaseConfig.projectId || '') + '）。</p>' +
                  (storeState.mode === 'firebase'
                    ? '<div class="btn-group-wrap"><button type="button" class="btn btn-sm" data-action="fb-upload-local">ローカルデータをアップロード</button></div>'
                    : '')
                : '<div class="field">' +
                    '<label class="field-label" for="fb-config-json">Firebase config (JSON)</label>' +
                    '<textarea id="fb-config-json" class="textarea textarea-code" placeholder=\'{"apiKey":"...","authDomain":"...","projectId":"...","appId":"..."}\'>' + esc(fbCfgJson) + '</textarea>' +
                  '</div>' +
                  '<div class="btn-group-wrap">' +
                    '<button type="button" class="btn btn-primary btn-sm" data-action="fb-connect">接続して保存</button>' +
                    (storeState.mode === 'firebase' ? '<button type="button" class="btn btn-sm" data-action="fb-upload-local">ローカルデータをアップロード</button>' : '') +
                    (storeState.firebaseConfig ? '<button type="button" class="btn btn-danger-outline btn-sm" data-action="fb-disconnect">接続解除</button>' : '') +
                  '</div>') +
            '</section>' +

            // Data Management
            '<section class="section-card">' +
              '<h3 class="section-title">💾 データ管理・バックアップ</h3>' +
              '<div class="btn-group-wrap">' +
                '<button type="button" class="btn btn-sm" data-action="export-json">JSONエクスポート</button>' +
                '<label class="btn btn-sm" style="cursor:pointer;">JSONインポート<input type="file" accept="application/json" style="display:none;" data-action="import-json" /></label>' +
                '<button type="button" class="btn btn-sm" data-action="load-samples">サンプル読込</button>' +
                '<button type="button" class="btn btn-danger-outline btn-sm" data-action="clear-all">全データ消去</button>' +
              '</div>' +
            '</section>' +
          '</div>' +

          '<div class="panel-footer">' +
            '<button type="button" class="btn" data-action="close-overlay">キャンセル</button>' +
            '<button type="button" class="btn btn-primary" data-action="save-settings">設定を保存</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // ==================== Rendering: Confirm Modal ====================
  function renderConfirmModal() {
    const o = ui.overlay;
    return (
      '<div class="backdrop center" data-action="confirm-cancel">' +
        '<div class="modal confirm-modal" role="alertdialog" aria-modal="true">' +
          '<div class="panel-header">' +
            '<h2 class="panel-title">' + esc(o.title) + '</h2>' +
          '</div>' +
          '<div class="panel-body">' +
            '<p class="memo-full">' + esc(o.message) + '</p>' +
          '</div>' +
          '<div class="panel-footer">' +
            '<button type="button" class="btn" data-action="confirm-cancel">キャンセル</button>' +
            '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + '" data-action="confirm-ok">' + esc(o.confirmLabel) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderOverlay() {
    const root = document.getElementById('overlay-root');
    if (!root) return;

    if (!ui.overlay) {
      root.innerHTML = '';
      document.body.style.overflow = '';
      return;
    }

    document.body.style.overflow = 'hidden';
    if (ui.overlay.type === 'detail') {
      root.innerHTML = renderDetailDrawer(ui.overlay.pid);
    } else if (ui.overlay.type === 'edit' || ui.overlay.type === 'create') {
      root.innerHTML = renderEditModal();
    } else if (ui.overlay.type === 'settings') {
      root.innerHTML = renderSettingsModal();
    } else if (ui.overlay.type === 'confirm') {
      root.innerHTML = renderConfirmModal();
    }
  }

  function renderAll() {
    renderHeader();
    renderMain();
    renderOverlay();
  }

  // ==================== Mutations ====================
  function syncDraftInputsBeforeRender() {
    // Keep any live typed values in draft intact when toggling checkboxes/radios
    if (!ui.editDraft) return;
    const pidEl = document.getElementById('ed-pid');
    const nameEl = document.getElementById('ed-name');
    const admEl = document.getElementById('ed-adm');
    const disEl = document.getElementById('ed-dis');
    const memoEl = document.getElementById('ed-memo');
    if (pidEl) ui.editDraft.patientId = pidEl.value;
    if (nameEl) ui.editDraft.name = nameEl.value;
    if (admEl) ui.editDraft.admissionDate = admEl.value;
    if (disEl) ui.editDraft.dischargeDate = disEl.value;
    if (memoEl) ui.editDraft.memo = memoEl.value;
  }

  async function toggleRoutine(pid, rkey) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    next.routines = next.routines || {};
    const cur = next.routines[ui.todayStr] || { rounds: false, chart: false, injectionRx: false, oralRx: false };
    cur[rkey] = !cur[rkey];
    next.routines[ui.todayStr] = cur;
    await WF.store.upsertPatient(next);
  }

  async function toggleExam(pid, eid) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    const ex = (next.exams || []).find(function (x) { return x.id === eid; });
    if (!ex) return;
    ex.completed = !ex.completed;
    await WF.store.upsertPatient(next);
  }

  async function deleteExam(pid, eid) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    next.exams = (next.exams || []).filter(function (x) { return x.id !== eid; });
    await WF.store.upsertPatient(next);
    showToast('検査を削除しました');
  }

  async function addExam(pid, name, date, type) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      showToast('検査名を入力してください', 'error');
      return;
    }
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    next.exams = next.exams || [];
    next.exams.push({
      id: WF.uid('e'),
      name: cleanName,
      date: date || ui.todayStr,
      type: type === 'pending' ? 'pending' : 'same_day',
      completed: false
    });
    await WF.store.upsertPatient(next);
    const typeLabel = type === 'pending' ? '結果待ち' : '即日';
    showToast(cleanName + '（' + D.formatShortDate(date || ui.todayStr) + '・' + typeLabel + '）を追加', 'success');
  }

  async function toggleTask(pid, kind, tid) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    const list = kind === 'pre' ? next.preAdmissionTasks : next.dischargeTasks;
    const item = (list || []).find(function (t) { return t.id === tid; });
    if (!item) return;
    item.done = !item.done;
    await WF.store.upsertPatient(next);
  }

  async function toggleOtherTask(pid, tid) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    const item = (next.otherTasks || []).find(function (t) { return t.id === tid; });
    if (!item) return;
    item.done = !item.done;
    await WF.store.upsertPatient(next);
  }

  async function setArchived(pid, flag) {
    const patient = getPatientById(pid);
    if (!patient) return;
    const next = deepClone(patient);
    next.archived = flag;
    await WF.store.upsertPatient(next);
    if (flag && ui.overlay && ui.overlay.type === 'detail' && ui.overlay.pid === pid) {
      ui.overlay = null;
    }
    showToast(flag ? 'アーカイブしました' : '退院・転科後タブに戻しました', 'success');
  }

  function openCreateModal() {
    const defaultAdm = ui.activeTab === 'pre_admission' ? D.addDays(ui.todayStr, 1) : ui.todayStr;
    ui.editDraft = {
      id: WF.uid('p'),
      patientId: '',
      name: '',
      admissionDate: defaultAdm,
      dischargeDate: '',
      adjustStatus: 'none',
      dischargeDecided: false,
      memo: '',
      exams: [],
      events: [],
      otherTasks: [],
      preAdmissionTasks: WF.buildTasksFromTemplates(storeState.settings.preAdmissionTemplates, []),
      dischargeTasks: WF.buildTasksFromTemplates(storeState.settings.dischargeTemplates, []),
      routines: {},
      archived: false
    };
    ui.overlay = { type: 'create' };
    renderOverlay();
  }

  function openEditModal(pid) {
    const patient = getPatientById(pid);
    if (!patient) return;
    ui.editDraft = deepClone(patient);
    ui.overlay = { type: 'edit', pid: pid };
    renderOverlay();
  }

  async function saveEditDraft() {
    syncDraftInputsBeforeRender();
    const d = ui.editDraft;
    if (!d) return;
    if (!String(d.name || '').trim()) {
      showToast('氏名を入力してください', 'error');
      return;
    }
    if (!d.admissionDate) {
      d.admissionDate = ui.todayStr;
    }
    const isCreate = ui.overlay && ui.overlay.type === 'create';
    await WF.store.upsertPatient(d);

    const newStage = L.getStage(d, ui.todayStr);
    if (isCreate && newStage !== 'archived') {
      ui.activeTab = newStage;
      ui.overlay = null;
      showToast('患者を登録しました', 'success');
    } else {
      ui.overlay = { type: 'detail', pid: d.id };
      showToast('患者情報を更新しました', 'success');
    }
    ui.editDraft = null;
    renderAll();
  }

  // ==================== Event Delegation ====================
  document.addEventListener('click', function (e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.getAttribute('data-action');
    if (action === 'backdrop-close') {
      if (e.target === target) {
        ui.overlay = null;
        ui.editDraft = null;
        ui.settingsDraft = null;
        renderOverlay();
      }
      return;
    }

    switch (action) {
      case 'switch-tab':
        ui.activeTab = target.getAttribute('data-tab');
        renderAll();
        break;

      case 'set-filter':
        ui.admittedFilter = target.getAttribute('data-filter');
        renderMain();
        break;

      case 'toggle-archived':
        ui.showArchived = !ui.showArchived;
        renderMain();
        break;

      case 'toggle-routine':
        toggleRoutine(target.getAttribute('data-pid'), target.getAttribute('data-rkey'));
        break;

      case 'toggle-exam':
        // Checkboxes handled in 'change' event to prevent double-toggle
        if (target.tagName !== 'INPUT') {
          toggleExam(target.getAttribute('data-pid'), target.getAttribute('data-eid'));
        }
        break;

      case 'delete-exam':
        deleteExam(target.getAttribute('data-pid'), target.getAttribute('data-eid'));
        break;

      case 'toggle-task':
        if (target.tagName !== 'INPUT') {
          toggleTask(target.getAttribute('data-pid'), target.getAttribute('data-kind'), target.getAttribute('data-tid'));
        }
        break;

      case 'archive-patient':
        setArchived(target.getAttribute('data-pid'), true);
        break;

      case 'unarchive-patient':
        setArchived(target.getAttribute('data-pid'), false);
        break;

      case 'open-detail':
        ui.quickExamDate = ui.todayStr;
        ui.quickExamName = '';
        ui.showOtherSameDayExams = false;
        ui.overlay = { type: 'detail', pid: target.getAttribute('data-pid') };
        renderOverlay();
        break;

      case 'open-create':
        openCreateModal();
        break;

      case 'open-edit':
        openEditModal(target.getAttribute('data-pid'));
        break;

      case 'close-edit-cancel':
        if (ui.overlay && ui.overlay.type === 'edit' && ui.overlay.pid) {
          ui.overlay = { type: 'detail', pid: ui.overlay.pid };
        } else {
          ui.overlay = null;
        }
        ui.editDraft = null;
        renderOverlay();
        break;

      case 'close-overlay':
        ui.overlay = null;
        ui.editDraft = null;
        ui.settingsDraft = null;
        renderOverlay();
        break;

      case 'set-qe-type':
        ui.quickExamType = target.getAttribute('data-etype');
        document.querySelectorAll('[data-action="set-qe-type"]').forEach(function (b) {
          b.classList.toggle('active', b === target);
        });
        break;

      case 'quick-add-preset': {
        const dtEl = document.getElementById('qe-date');
        const dateVal = dtEl ? dtEl.value : ui.todayStr;
        ui.quickExamDate = dateVal;
        addExam(target.getAttribute('data-pid'), target.getAttribute('data-ename'), dateVal, target.getAttribute('data-etype'));
        break;
      }

      case 'toggle-other-sameday':
        ui.showOtherSameDayExams = !ui.showOtherSameDayExams;
        renderOverlay();
        break;

      case 'draft-clear-discharge':
        syncDraftInputsBeforeRender();
        ui.editDraft.dischargeDate = '';
        renderOverlay();
        break;

      case 'draft-add-event': {
        syncDraftInputsBeforeRender();
        const dt = (document.getElementById('draft-ev-date') || {}).value || ui.todayStr;
        const tm = (document.getElementById('draft-ev-time') || {}).value || '';
        const title = ((document.getElementById('draft-ev-title') || {}).value || '').trim();
        if (!title) {
          showToast('イベント内容を入力してください', 'error');
          return;
        }
        ui.editDraft.events = ui.editDraft.events || [];
        ui.editDraft.events.push({ id: WF.uid('v'), date: dt, time: tm, title: title });
        renderOverlay();
        break;
      }

      case 'draft-del-event':
        syncDraftInputsBeforeRender();
        ui.editDraft.events.splice(Number(target.getAttribute('data-idx')), 1);
        renderOverlay();
        break;

      case 'draft-add-other': {
        syncDraftInputsBeforeRender();
        const txt = ((document.getElementById('draft-other-text') || {}).value || '').trim();
        if (!txt) {
          showToast('タスク内容を入力してください', 'error');
          return;
        }
        ui.editDraft.otherTasks = ui.editDraft.otherTasks || [];
        ui.editDraft.otherTasks.push({ id: WF.uid('o'), text: txt, done: false });
        renderOverlay();
        break;
      }

      case 'draft-del-other':
        syncDraftInputsBeforeRender();
        ui.editDraft.otherTasks.splice(Number(target.getAttribute('data-idx')), 1);
        renderOverlay();
        break;

      case 'save-patient':
        saveEditDraft();
        break;

      case 'delete-patient': {
        const pid = target.getAttribute('data-pid');
        const p = getPatientById(pid);
        openConfirm(
          '患者データの削除',
          '「' + (p ? p.name : 'この患者') + '」のデータを完全に削除します。よろしいですか？',
          '削除する',
          async function () {
            await WF.store.deletePatient(pid);
            ui.overlay = null;
            ui.editDraft = null;
            renderAll();
            showToast('患者データを削除しました');
          },
          true
        );
        break;
      }

      case 'open-settings':
        ui.settingsDraft = deepClone(storeState.settings);
        ui.overlay = { type: 'settings' };
        renderOverlay();
        break;

      case 'toggle-rx-day': {
        const kind = target.getAttribute('data-kind');
        const dow = Number(target.getAttribute('data-dow'));
        const arr = ui.settingsDraft[kind] || [];
        const idx = arr.indexOf(dow);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(dow);
        ui.settingsDraft[kind] = arr;
        renderOverlay();
        break;
      }

      case 'tpl-del': {
        const kind = target.getAttribute('data-kind');
        ui.settingsDraft[kind].splice(Number(target.getAttribute('data-idx')), 1);
        renderOverlay();
        break;
      }

      case 'tpl-add': {
        const kind = target.getAttribute('data-kind');
        const inputId = kind === 'preAdmissionTemplates' ? 'tpl-add-pre' : 'tpl-add-dis';
        const val = ((document.getElementById(inputId) || {}).value || '').trim();
        if (!val) {
          showToast('タスク名を入力してください', 'error');
          return;
        }
        ui.settingsDraft[kind].push(val);
        renderOverlay();
        break;
      }

      case 'tpl-reset': {
        const kind = target.getAttribute('data-kind');
        ui.settingsDraft[kind] = kind === 'preAdmissionTemplates'
          ? WF.DEFAULT_PRE_ADMISSION_TEMPLATES.slice()
          : WF.DEFAULT_DISCHARGE_TEMPLATES.slice();
        renderOverlay();
        break;
      }

      case 'save-settings':
        WF.store.saveSettings(ui.settingsDraft).then(function () {
          ui.overlay = null;
          ui.settingsDraft = null;
          renderAll();
          showToast('設定を保存しました', 'success');
        });
        break;

      case 'fb-copy-url': {
        const wsEl = document.getElementById('fb-ws-key');
        const wsVal = wsEl ? wsEl.value.trim() : storeState.workspaceKey;
        if (wsVal) WF.store.setWorkspaceKey(wsVal);
        const url = WF.store.getPrivateShareUrl();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            showToast('共有URLをコピーしました', 'success');
          }).catch(function () {
            showToast('コピーに失敗しました。URL欄から手動コピーしてください', 'error');
          });
        } else {
          showToast('共有URL欄から手動コピーしてください');
        }
        break;
      }

      case 'fb-connect': {
        const jsonEl = document.getElementById('fb-config-json');
        const wsEl = document.getElementById('fb-ws-key');
        const raw = jsonEl ? jsonEl.value.trim() : '';
        const wsVal = wsEl ? wsEl.value.trim() : '';
        if (!raw) {
          showToast('Firebase config JSONを入力してください', 'error');
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (_) {
          showToast('JSONの形式が正しくありません', 'error');
          return;
        }
        if (!parsed.projectId || !parsed.apiKey) {
          showToast('apiKey と projectId が必要です', 'error');
          return;
        }
        WF.store.connectFirebase(parsed, wsVal).then(function (ok) {
          if (ok) showToast('Firebaseに接続しました', 'success');
          else showToast('Firebase接続に失敗しました', 'error');
        });
        break;
      }

      case 'fb-upload-local':
        WF.store.uploadLocalToFirebase().then(function () {
          showToast('ローカルデータをFirebaseへアップロードしました', 'success');
        }).catch(function () {
          showToast('アップロードに失敗しました', 'error');
        });
        break;

      case 'fb-disconnect':
        WF.store.disconnectFirebase();
        showToast('ローカルモードに切り替えました');
        break;

      case 'export-json': {
        const payload = {
          app: 'WardFlow',
          version: 1,
          exportedAt: new Date().toISOString(),
          settings: storeState.settings,
          patients: storeState.patients
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'wardflow-backup-' + ui.todayStr + '.json';
        a.click();
        URL.revokeObjectURL(a.href);
        showToast('JSONをエクスポートしました', 'success');
        break;
      }

      case 'load-samples':
        openConfirm(
          'サンプルデータの読み込み',
          '現在のデータをサンプル患者データに置き換えますか？',
          '読み込む',
          async function () {
            const samples = WF.createSamplePatients(ui.todayStr, storeState.settings);
            await WF.store.replaceAll(samples, storeState.settings);
            ui.overlay = null;
            renderAll();
            showToast('サンプルデータを読み込みました', 'success');
          },
          false
        );
        break;

      case 'clear-all':
        openConfirm(
          '全データ消去',
          'すべての患者データを削除します。バックアップが必要な場合は先にJSONエクスポートを行ってください。',
          '全消去する',
          async function () {
            await WF.store.replaceAll([], storeState.settings);
            ui.overlay = null;
            renderAll();
            showToast('全データを消去しました');
          },
          true
        );
        break;

      case 'confirm-cancel':
        if (ui.overlay && ui.overlay.type === 'confirm') {
          ui.overlay = ui.overlay.prevOverlay || null;
          renderOverlay();
        }
        break;

      case 'confirm-ok':
        if (ui.overlay && ui.overlay.type === 'confirm' && typeof ui.overlay.onConfirm === 'function') {
          const fn = ui.overlay.onConfirm;
          fn();
        }
        break;
    }
  });

  document.addEventListener('change', function (e) {
    const t = e.target;
    const action = t.getAttribute('data-action');

    if (action === 'toggle-exam') {
      toggleExam(t.getAttribute('data-pid'), t.getAttribute('data-eid'));
      return;
    }
    if (action === 'toggle-task') {
      toggleTask(t.getAttribute('data-pid'), t.getAttribute('data-kind'), t.getAttribute('data-tid'));
      return;
    }
    if (action === 'toggle-other-task') {
      toggleOtherTask(t.getAttribute('data-pid'), t.getAttribute('data-tid'));
      return;
    }
    if (action === 'import-json' && t.files && t.files[0]) {
      const reader = new FileReader();
      reader.onload = async function () {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!Array.isArray(parsed.patients)) throw new Error('invalid');
          await WF.store.replaceAll(parsed.patients, parsed.settings || storeState.settings);
          ui.overlay = null;
          renderAll();
          showToast('バックアップを読み込みました', 'success');
        } catch (_) {
          showToast('JSONファイルの形式が正しくありません', 'error');
        }
      };
      reader.readAsText(t.files[0]);
      t.value = '';
      return;
    }

    // Track draft fields live
    const df = t.getAttribute('data-draft-field');
    if (df && ui.editDraft) {
      if (t.type === 'checkbox') ui.editDraft[df] = t.checked;
      else ui.editDraft[df] = t.value;
    }

    if (t.id === 'qe-date') {
      ui.quickExamDate = t.value || ui.todayStr;
    }
  });

  document.addEventListener('submit', function (e) {
    const form = e.target;
    if (form.getAttribute('data-action') === 'submit-quick-exam') {
      e.preventDefault();
      const pid = form.getAttribute('data-pid');
      const nameEl = document.getElementById('qe-name');
      const dateEl = document.getElementById('qe-date');
      const nameVal = nameEl ? nameEl.value : '';
      const dateVal = dateEl ? dateEl.value : ui.todayStr;
      ui.quickExamName = '';
      ui.quickExamDate = dateVal;
      addExam(pid, nameVal, dateVal, ui.quickExamType);
    }
  });

  document.addEventListener('input', function (e) {
    const t = e.target;
    if (t.id === 'qe-name') ui.quickExamName = t.value;
    const df = t.getAttribute('data-draft-field');
    if (df && ui.editDraft && t.type !== 'checkbox' && t.type !== 'radio') {
      ui.editDraft[df] = t.value;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && ui.overlay) {
      if (ui.overlay.type === 'confirm') {
        ui.overlay = ui.overlay.prevOverlay || null;
      } else if (ui.overlay.type === 'edit' && ui.overlay.pid) {
        ui.overlay = { type: 'detail', pid: ui.overlay.pid };
        ui.editDraft = null;
      } else {
        ui.overlay = null;
        ui.editDraft = null;
        ui.settingsDraft = null;
      }
      renderOverlay();
    }
  });

  // ==================== Midnight Rollover Watcher ====================
  function checkDateRollover() {
    const nowStr = D.getTodayStr();
    if (nowStr !== ui.todayStr) {
      ui.todayStr = nowStr;
      ui.quickExamDate = nowStr;
      renderAll();
      showToast('日付が切り替わりました（ルーチンをリセット）');
    }
  }
  setInterval(checkDateRollover, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) checkDateRollover();
  });
  window.addEventListener('focus', checkDateRollover);

  // ==================== Service Worker Registration (PWA) ====================
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }

  // ==================== Boot ====================
  WF.store.init(function (nextState) {
    const modeChanged = storeState.mode !== nextState.mode || storeState.error !== nextState.error;
    storeState = nextState;
    renderHeader();
    renderMain();
    // Re-render detail drawer live; refresh settings only when connection status changes
    // so text inputs aren't clobbered while typing.
    if (ui.overlay && (ui.overlay.type === 'detail' || (ui.overlay.type === 'settings' && modeChanged))) {
      renderOverlay();
    }
  });
})((window.WardFlow = window.WardFlow || {}));
