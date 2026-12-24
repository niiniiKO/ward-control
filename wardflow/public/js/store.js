(function (WF) {
  'use strict';

  const LS_PATIENTS_KEY = 'wardflow_patients_v1';
  const LS_SETTINGS_KEY = 'wardflow_settings_v1';
  const LS_FB_CONFIG_KEY = 'wardflow_firebase_config_v1';
  const LS_WORKSPACE_KEY = 'wardflow_workspace_key_v1';
  const LS_SEEDED_KEY = 'wardflow_seeded_v1';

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

  function generateWorkspaceKey() {
    const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
    let out = '';
    const arr = new Uint8Array(20);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
      for (let i = 0; i < arr.length; i++) {
        out += chars[arr[i] % chars.length];
      }
    } else {
      for (let i = 0; i < 20; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
      }
    }
    return out;
  }

  function resolveWorkspaceKeyFromUrlOrStorage() {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = (params.get('key') || '').trim();
      if (fromUrl.length >= 8) {
        localStorage.setItem(LS_WORKSPACE_KEY, fromUrl);
        return fromUrl;
      }
    } catch (_) {}

    let saved = '';
    try {
      saved = (localStorage.getItem(LS_WORKSPACE_KEY) || '').trim();
    } catch (_) {}
    if (!saved) {
      saved = generateWorkspaceKey();
      try {
        localStorage.setItem(LS_WORKSPACE_KEY, saved);
      } catch (_) {}
    }
    return saved;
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

  let fbConfig = null;
  let workspaceKey = resolveWorkspaceKeyFromUrlOrStorage();
  let fb = null; // { db, fsMod, unsubPatients, unsubSettings }
  let pendingLocalPatientsBackup = null;
  let pendingLocalSettingsBackup = null;

  function emit() {
    if (typeof onChangeCb === 'function') {
      onChangeCb({
        mode: mode,
        error: lastError,
        workspaceKey: workspaceKey,
        firebaseConfig: fbConfig || getConfiguredFirebase(),
        hasGlobalConfig: Boolean(window.WARDFLOW_FIREBASE_CONFIG && window.WARDFLOW_FIREBASE_CONFIG.projectId),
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
    // Priority: URL/global firebase-config.js > localStorage config
    if (window.WARDFLOW_FIREBASE_CONFIG && window.WARDFLOW_FIREBASE_CONFIG.projectId) {
      return window.WARDFLOW_FIREBASE_CONFIG;
    }
    const stored = safeReadJSON(LS_FB_CONFIG_KEY, null);
    if (stored && stored.projectId && stored.apiKey) {
      return stored;
    }
    return null;
  }

  async function initFirebaseConnection(config, wsKey) {
    cleanupFirebaseListeners();
    fbConfig = config;
    workspaceKey = (wsKey || workspaceKey || generateWorkspaceKey()).trim();
    try {
      localStorage.setItem(LS_WORKSPACE_KEY, workspaceKey);
    } catch (_) {}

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
      const fsMod = await import(FIREBASE_SDK_BASE + 'firebase-firestore.js');

      const appName = 'wardflow-' + config.projectId;
      const existing = appMod.getApps().find(function (a) { return a.name === appName; });
      const app = existing || appMod.initializeApp(config, appName);

      let db;
      try {
        db = fsMod.initializeFirestore(app, {
          localCache: fsMod.persistentLocalCache({
            tabManager: fsMod.persistentMultipleTabManager()
          })
        });
      } catch (_) {
        // Already initialized in this session
        db = fsMod.getFirestore(app);
      }

      const patientsCol = fsMod.collection(db, 'wardflows', workspaceKey, 'patients');
      const settingsDoc = fsMod.doc(db, 'wardflows', workspaceKey, 'meta', 'settings');

      const unsubPatients = fsMod.onSnapshot(
        patientsCol,
        function (snap) {
          const next = [];
          snap.forEach(function (d) {
            const data = d.data();
            if (data) next.push(Object.assign({}, data, { id: d.id }));
          });
          // Preserve pre-connection local data if the brand-new Firestore workspace is empty
          if (next.length === 0 && pendingLocalPatientsBackup && pendingLocalPatientsBackup.length > 0) {
            patients = [];
          } else {
            pendingLocalPatientsBackup = null;
            patients = next;
            saveLocalPatients();
          }
          if (mode !== 'firebase') {
            mode = 'firebase';
            lastError = '';
          }
          emit();
        },
        function (err) {
          mode = 'error';
          lastError = err && err.message ? err.message : 'Firestore同期エラー';
          emit();
        }
      );

      const unsubSettings = fsMod.onSnapshot(
        settingsDoc,
        function (snap) {
          if (snap.exists()) {
            settings = normalizeSettings(snap.data());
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
        fsMod: fsMod,
        patientsCol: patientsCol,
        settingsDoc: settingsDoc,
        unsubPatients: unsubPatients,
        unsubSettings: unsubSettings
      };

      // Keep mode as 'connecting' until onSnapshot actually responds (success or error)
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
      loadLocalData(true);
      emit();

      const cfg = getConfiguredFirebase();
      if (cfg) {
        pendingLocalPatientsBackup = JSON.parse(JSON.stringify(patients || []));
        pendingLocalSettingsBackup = JSON.parse(JSON.stringify(settings || WF.DEFAULT_SETTINGS));
        await initFirebaseConnection(cfg, workspaceKey);
      }
    },

    getState() {
      return {
        mode: mode,
        error: lastError,
        workspaceKey: workspaceKey,
        firebaseConfig: fbConfig || getConfiguredFirebase(),
        hasGlobalConfig: Boolean(window.WARDFLOW_FIREBASE_CONFIG && window.WARDFLOW_FIREBASE_CONFIG.projectId),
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
        const ref = fb.fsMod.doc(fb.patientsCol, clean.id);
        await fb.fsMod.setDoc(ref, clean);
      }
    },

    async deletePatient(id) {
      patients = patients.filter(function (p) { return p.id !== id; });
      saveLocalPatients();
      emit();

      if (mode === 'firebase' && fb) {
        const ref = fb.fsMod.doc(fb.patientsCol, id);
        await fb.fsMod.deleteDoc(ref);
      }
    },

    async saveSettings(nextSettings) {
      settings = normalizeSettings(nextSettings);
      saveLocalSettings();
      emit();

      if (mode === 'firebase' && fb) {
        await fb.fsMod.setDoc(fb.settingsDoc, stripUndefined(settings));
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
        const batch = fb.fsMod.writeBatch(fb.db);
        const nextIdSet = new Set(patients.map(function (p) { return p.id; }));
        prevIds.forEach(function (pid) {
          if (!nextIdSet.has(pid)) {
            batch.delete(fb.fsMod.doc(fb.patientsCol, pid));
          }
        });
        patients.forEach(function (p) {
          batch.set(fb.fsMod.doc(fb.patientsCol, p.id), p);
        });
        if (nextSettings) {
          batch.set(fb.settingsDoc, stripUndefined(settings));
        }
        await batch.commit();
      }
    },

    async uploadLocalToFirebase() {
      if (mode !== 'firebase' || !fb) return false;
      const localPatients = (pendingLocalPatientsBackup && pendingLocalPatientsBackup.length > 0)
        ? pendingLocalPatientsBackup
        : safeReadJSON(LS_PATIENTS_KEY, []);
      const localSettings = pendingLocalSettingsBackup || normalizeSettings(safeReadJSON(LS_SETTINGS_KEY, settings));
      const batch = fb.fsMod.writeBatch(fb.db);
      (localPatients || []).forEach(function (p) {
        if (p && p.id) {
          batch.set(fb.fsMod.doc(fb.patientsCol, p.id), stripUndefined(p));
        }
      });
      batch.set(fb.settingsDoc, stripUndefined(localSettings));
      await batch.commit();
      pendingLocalPatientsBackup = null;
      pendingLocalSettingsBackup = null;
      return true;
    },

    async connectFirebase(config, wsKey) {
      pendingLocalPatientsBackup = JSON.parse(JSON.stringify(patients || []));
      pendingLocalSettingsBackup = JSON.parse(JSON.stringify(settings || WF.DEFAULT_SETTINGS));
      safeWriteJSON(LS_FB_CONFIG_KEY, config);
      return initFirebaseConnection(config, wsKey);
    },

    disconnectFirebase() {
      cleanupFirebaseListeners();
      try { localStorage.removeItem(LS_FB_CONFIG_KEY); } catch (_) {}
      fbConfig = null;
      mode = 'local';
      lastError = '';
      emit();
    },

    setWorkspaceKey(wsKey) {
      const clean = (wsKey || '').trim() || generateWorkspaceKey();
      workspaceKey = clean;
      try { localStorage.setItem(LS_WORKSPACE_KEY, clean); } catch (_) {}
      if (getConfiguredFirebase()) {
        initFirebaseConnection(getConfiguredFirebase(), clean);
      } else {
        emit();
      }
    },

    getPrivateShareUrl() {
      const url = new URL(window.location.href);
      url.searchParams.set('key', workspaceKey);
      return url.toString();
    },

    generateWorkspaceKey: generateWorkspaceKey
  };
})((window.WardFlow = window.WardFlow || {}));
