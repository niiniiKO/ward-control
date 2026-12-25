(function (WF) {
  'use strict';

  const LS_PATIENTS_KEY = 'wardflow_patients_v1';
  const LS_SETTINGS_KEY = 'wardflow_settings_v1';
  const LS_SEEDED_KEY = 'wardflow_seeded_v1';

  // Fixed single shared path in Firebase Realtime Database (no ?key= query needed).
  const PATIENTS_PATH = 'wardflow/patients';
  const SETTINGS_PATH = 'wardflow/settings';

  const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.0.2/';

  function safeReadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeWriteJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function normalizeSettings(raw) {
    const def = WF.DEFAULT_SETTINGS;
    if (!raw || typeof raw !== 'object') {
      return {
        injectionDays: def.injectionDays.slice(),
        oralDays: def.oralDays.slice(),
        preAdmissionTemplates: def.preAdmissionTemplates.slice(),
        dischargeTemplates: def.dischargeTemplates.slice()
      };
    }
    return {
      injectionDays: Array.isArray(raw.injectionDays) ? raw.injectionDays.slice() : def.injectionDays.slice(),
      oralDays: Array.isArray(raw.oralDays) ? raw.oralDays.slice() : def.oralDays.slice(),
      preAdmissionTemplates: Array.isArray(raw.preAdmissionTemplates)
        ? raw.preAdmissionTemplates.slice()
        : def.preAdmissionTemplates.slice(),
      dischargeTemplates: Array.isArray(raw.dischargeTemplates)
        ? raw.dischargeTemplates.slice()
        : def.dischargeTemplates.slice()
    };
  }

  function stripUndefined(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  // Runtime state
  let mode = 'local'; // 'local' | 'connecting' | 'firebase' | 'error'
  let lastError = '';
  let patients = [];
  let settings = normalizeSettings(null);
  let onChangeCb = null;

  let fb = null; // { db, dbMod, patientsRef, settingsRef, unsubPatients, unsubSettings }

  function emit() {
    if (typeof onChangeCb === 'function') {
      onChangeCb({
        mode: mode,
        error: lastError,
        patients: patients,
        settings: settings
      });
    }
  }

  function loadLocalData(seedIfFirstTime) {
    settings = normalizeSettings(safeReadJSON(LS_SETTINGS_KEY, null));
    const storedPatients = safeReadJSON(LS_PATIENTS_KEY, null);
    if (Array.isArray(storedPatients)) {
      patients = storedPatients;
    } else if (seedIfFirstTime && !localStorage.getItem(LS_SEEDED_KEY)) {
      patients = WF.createSamplePatients(WF.dateUtils.getTodayStr(), settings);
      saveLocalPatients();
      saveLocalSettings();
      try {
        localStorage.setItem(LS_SEEDED_KEY, '1');
      } catch (_) {}
    } else {
      patients = [];
    }
  }

  function saveLocalPatients() {
    safeWriteJSON(LS_PATIENTS_KEY, patients);
  }

  function saveLocalSettings() {
    safeWriteJSON(LS_SETTINGS_KEY, settings);
  }

  function cleanupFirebaseListeners() {
    if (fb) {
      if (fb.unsubPatients) {
        try { fb.unsubPatients(); } catch (_) {}
      }
      if (fb.unsubSettings) {
        try { fb.unsubSettings(); } catch (_) {}
      }
      fb = null;
    }
  }

  function getConfiguredFirebase() {
    if (window.WARDFLOW_FIREBASE_CONFIG && window.WARDFLOW_FIREBASE_CONFIG.projectId) {
      return window.WARDFLOW_FIREBASE_CONFIG;
    }
    return null;
  }

  async function initFirebaseConnection(config) {
    cleanupFirebaseListeners();

    if (window.location.protocol === 'file:') {
      mode = 'error';
      lastError = 'ローカルファイル(file://)ではFirebase同期を利用できません。HTTPS(Firebase Hosting)またはlocalhostで開いてください。';
      emit();
      return false;
    }

    mode = 'connecting';
    lastError = '';
    emit();

    try {
      const appMod = await import(FIREBASE_SDK_BASE + 'firebase-app.js');
      const dbMod = await import(FIREBASE_SDK_BASE + 'firebase-database.js');

      const appName = 'wardflow-' + config.projectId;
      const existing = appMod.getApps().find(function (a) { return a.name === appName; });
      const app = existing || appMod.initializeApp(config, appName);

      const db = config.databaseURL
        ? dbMod.getDatabase(app, config.databaseURL)
        : dbMod.getDatabase(app);

      const patientsRef = dbMod.ref(db, PATIENTS_PATH);
      const settingsRef = dbMod.ref(db, SETTINGS_PATH);

      const unsubPatients = dbMod.onValue(
        patientsRef,
        function (snap) {
          const val = snap.val();
          const next = [];
          if (val && typeof val === 'object') {
            Object.keys(val).forEach(function (id) {
              const data = val[id];
              if (data && typeof data === 'object') {
                next.push(Object.assign({}, data, { id: id }));
              }
            });
          }
          patients = next;
          saveLocalPatients();
          if (mode !== 'firebase') {
            mode = 'firebase';
            lastError = '';
          }
          emit();
        },
        function (err) {
          mode = 'error';
          lastError = err && err.message ? err.message : 'Realtime Database同期エラー';
          emit();
        }
      );

      const unsubSettings = dbMod.onValue(
        settingsRef,
        function (snap) {
          if (snap.exists()) {
            settings = normalizeSettings(snap.val());
            saveLocalSettings();
            emit();
          }
        },
        function () {
          // Non-fatal; patients listener already surfaces errors
        }
      );

      fb = {
        db: db,
        dbMod: dbMod,
        patientsRef: patientsRef,
        settingsRef: settingsRef,
        unsubPatients: unsubPatients,
        unsubSettings: unsubSettings
      };

      // Keep mode as 'connecting' until onValue actually responds (success or error)
      emit();
      return true;
    } catch (err) {
      mode = 'error';
      lastError = err && err.message ? err.message : 'Firebase SDKの読み込みに失敗しました';
      emit();
      return false;
    }
  }

  WF.store = {
    async init(onChange) {
      onChangeCb = onChange;
      const cfg = getConfiguredFirebase();
      // Only seed sample data when running purely offline without Firebase config
      loadLocalData(!cfg);
      emit();

      if (cfg) {
        await initFirebaseConnection(cfg);
      }
    },

    getState() {
      return {
        mode: mode,
        error: lastError,
        patients: patients,
        settings: settings
      };
    },

    async upsertPatient(patient) {
      const clean = stripUndefined(Object.assign({}, patient, { updatedAt: Date.now() }));
      const idx = patients.findIndex(function (p) { return p.id === clean.id; });
      if (idx >= 0) {
        patients[idx] = clean;
      } else {
        patients.push(clean);
      }
      saveLocalPatients();
      emit();

      if (mode === 'firebase' && fb) {
        await fb.dbMod.set(fb.dbMod.ref(fb.db, PATIENTS_PATH + '/' + clean.id), clean);
      }
    },

    async deletePatient(id) {
      patients = patients.filter(function (p) { return p.id !== id; });
      saveLocalPatients();
      emit();

      if (mode === 'firebase' && fb) {
        await fb.dbMod.remove(fb.dbMod.ref(fb.db, PATIENTS_PATH + '/' + id));
      }
    },

    async saveSettings(nextSettings) {
      settings = normalizeSettings(nextSettings);
      saveLocalSettings();
      emit();

      if (mode === 'firebase' && fb) {
        await fb.dbMod.set(fb.settingsRef, stripUndefined(settings));
      }
    },

    async replaceAll(nextPatients, nextSettings) {
      const prevIds = patients.map(function (p) { return p.id; });
      patients = (nextPatients || []).map(function (p) {
        return stripUndefined(Object.assign({}, p, { updatedAt: p.updatedAt || Date.now() }));
      });
      if (nextSettings) {
        settings = normalizeSettings(nextSettings);
        saveLocalSettings();
      }
      saveLocalPatients();
      emit();

      if (mode === 'firebase' && fb) {
        const updates = {};
        const nextIdSet = new Set(patients.map(function (p) { return p.id; }));
        prevIds.forEach(function (pid) {
          if (!nextIdSet.has(pid)) {
            updates[PATIENTS_PATH + '/' + pid] = null;
          }
        });
        patients.forEach(function (p) {
          updates[PATIENTS_PATH + '/' + p.id] = p;
        });
        if (nextSettings) {
          updates[SETTINGS_PATH] = stripUndefined(settings);
        }
        if (Object.keys(updates).length > 0) {
          await fb.dbMod.update(fb.dbMod.ref(fb.db), updates);
        }
      }
    }
  };
})((window.WardFlow = window.WardFlow || {}));
