(function (WF) {
  'use strict';

  // Weekday order: JS Date.getDay() -> 0:Sun, 1:Mon, ..., 6:Sat
  WF.WEEKDAYS = [
    { index: 1, short: '月' },
    { index: 2, short: '火' },
    { index: 3, short: '水' },
    { index: 4, short: '木' },
    { index: 5, short: '金' },
    { index: 6, short: '土' },
    { index: 0, short: '日' }
  ];

  WF.WEEKDAY_SHORT_BY_INDEX = ['日', '月', '火', '水', '木', '金', '土'];

  WF.DEFAULT_PRE_ADMISSION_TEMPLATES = [
    '入院時サマリ',
    '病名登録',
    'CP作成',
    '対症指示',
    '入院時検査',
    '入診計画書'
  ];

  WF.DEFAULT_DISCHARGE_TEMPLATES = [
    '退院時サマリ',
    '紹介状',
    '次回外来予約',
    '処方調整'
  ];

  WF.DEFAULT_SETTINGS = {
    injectionDays: [2, 4], // 火・木
    oralDays: [4],         // 木
    preAdmissionTemplates: WF.DEFAULT_PRE_ADMISSION_TEMPLATES.slice(),
    dischargeTemplates: WF.DEFAULT_DISCHARGE_TEMPLATES.slice()
  };

  // Quick-add exam presets (name + default resultType)
  WF.EXAM_PRESETS = [
    { name: '採血', type: 'same_day' },
    { name: 'Xp', type: 'same_day' },
    { name: 'CT', type: 'same_day' },
    { name: 'MRI', type: 'same_day' },
    { name: '心エコー', type: 'same_day' },
    { name: '心電図', type: 'same_day' },
    { name: '尿定性', type: 'same_day' },
    { name: '血培', type: 'pending' },
    { name: '尿培養', type: 'pending' },
    { name: '喀痰培養', type: 'pending' },
    { name: '病理', type: 'pending' }
  ];

  WF.ADJUST_STATUS_META = {
    none: { label: 'なし', shortLabel: '', colorClass: '' },
    discharge: { label: '退院調整中', shortLabel: '退院調整', colorClass: 'status-discharge' },
    transfer: { label: '転科・転院調整中', shortLabel: '転科・転院調整', colorClass: 'status-transfer' }
  };

  WF.ADMITTED_FILTERS = [
    { id: 'all', label: '全員' },
    { id: 'today_exam', label: '今日の検査' },
    { id: 'pending_exam', label: '結果待ち' },
    { id: 'has_event', label: 'イベントあり' },
    { id: 'adjusting', label: '退院・転科調整' },
    { id: 'rx_unchecked', label: '処方未確認' }
  ];

  WF.uid = function (prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return (prefix ? prefix + '_' : '') + Date.now().toString(36) + '_' + rand;
  };

  WF.buildTasksFromTemplates = function (templates, doneFlags) {
    return (templates || []).map(function (label, idx) {
      return {
        id: WF.uid('t') + idx,
        label: label,
        done: Boolean(doneFlags && doneFlags[idx])
      };
    });
  };

  // Sample dataset anchored dynamically to today's system date
  WF.createSamplePatients = function (todayStr, settings) {
    const D = WF.dateUtils;
    const preTpl = (settings && settings.preAdmissionTemplates) || WF.DEFAULT_PRE_ADMISSION_TEMPLATES;
    const disTpl = (settings && settings.dischargeTemplates) || WF.DEFAULT_DISCHARGE_TEMPLATES;

    return [
      {
        id: WF.uid('p'),
        patientId: '502A',
        name: '佐藤 健一',
        admissionDate: D.addDays(todayStr, -5),
        dischargeDate: '',
        adjustStatus: 'none',
        dischargeDecided: false,
        memo: '肺炎加療中（SBT/ABPC 5日目）。解熱傾向、炎症反応フォロー。\n酸素はRAでSpO2 97%安定。食事全量摂取。',
        exams: [
          { id: WF.uid('e'), name: '採血', date: todayStr, type: 'same_day', completed: false },
          { id: WF.uid('e'), name: 'Xp', date: todayStr, type: 'same_day', completed: true },
          { id: WF.uid('e'), name: '血培', date: D.addDays(todayStr, -4), type: 'pending', completed: false },
          { id: WF.uid('e'), name: '喀痰培養', date: D.addDays(todayStr, -5), type: 'pending', completed: false }
        ],
        events: [
          { id: WF.uid('v'), date: todayStr, time: '15:00', title: '家族IC（治療経過説明）' }
        ],
        otherTasks: [
          { id: WF.uid('o'), text: '抗菌薬De-escalation検討', done: false },
          { id: WF.uid('o'), text: 'リハビリ処方確認', done: true }
        ],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, [true, true, true, true, true, false]),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, []),
        routines: {},
        archived: false,
        updatedAt: Date.now()
      },
      {
        id: WF.uid('p'),
        patientId: '504B',
        name: '高橋 恵子',
        admissionDate: D.addDays(todayStr, -9),
        dischargeDate: D.addDays(todayStr, 2),
        adjustStatus: 'discharge',
        dischargeDecided: true,
        memo: '心不全増悪後・利尿薬調整完了。自宅退院方向でMSW介入済み。\n体重52.3kg（目標52kg台）。塩分制限6g指導済み。',
        exams: [
          { id: WF.uid('e'), name: '採血', date: todayStr, type: 'same_day', completed: false },
          { id: WF.uid('e'), name: '心エコー', date: D.addDays(todayStr, -2), type: 'same_day', completed: true }
        ],
        events: [
          { id: WF.uid('v'), date: D.addDays(todayStr, 1), time: '10:30', title: '退院前カンファレンス' }
        ],
        otherTasks: [
          { id: WF.uid('o'), text: '介護保険意見書の下書き', done: false }
        ],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, preTpl.map(function () { return true; })),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, [true, false, true, false]),
        routines: {
          [todayStr]: { rounds: true, chart: false, injectionRx: false, oralRx: false }
        },
        archived: false,
        updatedAt: Date.now() - 1000
      },
      {
        id: WF.uid('p'),
        patientId: '508A',
        name: '田中 誠',
        admissionDate: D.addDays(todayStr, -14),
        dischargeDate: D.addDays(todayStr, 5),
        adjustStatus: 'transfer',
        dischargeDecided: false,
        memo: '脳梗塞急性期後・回復期リハ病院へ転院調整中。\n右片麻痺軽度残存、嚥下は常食・とろみ不要。',
        exams: [
          { id: WF.uid('e'), name: 'MRI', date: D.addDays(todayStr, -1), type: 'same_day', completed: true },
          { id: WF.uid('e'), name: 'ホルター心電図解析', date: D.addDays(todayStr, -3), type: 'pending', completed: false }
        ],
        events: [],
        otherTasks: [
          { id: WF.uid('o'), text: '診療情報提供書用MRI画像CD手配', done: false }
        ],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, preTpl.map(function () { return true; })),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, []),
        routines: {},
        archived: false,
        updatedAt: Date.now() - 2000
      },
      {
        id: WF.uid('p'),
        patientId: '511C',
        name: '渡辺 美咲',
        admissionDate: D.addDays(todayStr, -2),
        dischargeDate: '',
        adjustStatus: 'none',
        dischargeDecided: false,
        memo: '急性腎盂腎炎。CTRX投与中、尿培養フォロー。\nアレルギー：ペニシリン系で皮疹既往あり。',
        exams: [
          { id: WF.uid('e'), name: '尿培養', date: D.addDays(todayStr, -2), type: 'pending', completed: false },
          { id: WF.uid('e'), name: '血培', date: D.addDays(todayStr, -2), type: 'pending', completed: false },
          { id: WF.uid('e'), name: '採血', date: todayStr, type: 'same_day', completed: false }
        ],
        events: [
          { id: WF.uid('v'), date: D.addDays(todayStr, 2), time: '14:00', title: '腎エコー再検予定' }
        ],
        otherTasks: [],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, [true, true, true, true, true, true]),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, []),
        routines: {},
        archived: false,
        updatedAt: Date.now() - 3000
      },
      {
        id: WF.uid('p'),
        patientId: '予定-01',
        name: '伊藤 浩二',
        admissionDate: D.addDays(todayStr, 2),
        dischargeDate: '',
        adjustStatus: 'none',
        dischargeDecided: false,
        memo: '予定入院：大腸ESD目的。抗血小板薬（バイアスピリン）継続方針。\n前日下剤処方済み。',
        exams: [],
        events: [
          { id: WF.uid('v'), date: D.addDays(todayStr, 3), time: '09:30', title: '大腸ESD施行' }
        ],
        otherTasks: [],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, [true, true, false, false, true, false]),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, []),
        routines: {},
        archived: false,
        updatedAt: Date.now() - 4000
      },
      {
        id: WF.uid('p'),
        patientId: '退-503A',
        name: '山本 和子',
        admissionDate: D.addDays(todayStr, -12),
        dischargeDate: D.addDays(todayStr, -1),
        adjustStatus: 'discharge',
        dischargeDecided: true,
        memo: '大腿骨転子部骨折術後・自宅退院済み。退院時サマリと紹介状の最終提出残り。',
        exams: [],
        events: [],
        otherTasks: [],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, preTpl.map(function () { return true; })),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, [false, false, true, true]),
        routines: {},
        archived: false,
        updatedAt: Date.now() - 5000
      },
      {
        id: WF.uid('p'),
        patientId: '退-506B',
        name: '中村 隆',
        admissionDate: D.addDays(todayStr, -10),
        dischargeDate: D.addDays(todayStr, -3),
        adjustStatus: 'transfer',
        dischargeDecided: true,
        memo: '全書類作成完了。アーカイブ可能。',
        exams: [],
        events: [],
        otherTasks: [],
        preAdmissionTasks: WF.buildTasksFromTemplates(preTpl, preTpl.map(function () { return true; })),
        dischargeTasks: WF.buildTasksFromTemplates(disTpl, disTpl.map(function () { return true; })),
        routines: {},
        archived: false,
        updatedAt: Date.now() - 6000
      }
    ];
  };
})((window.WardFlow = window.WardFlow || {}));
