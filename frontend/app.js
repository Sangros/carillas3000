(() => {
  'use strict';

  // =========================================================================
  // Configuración
  // =========================================================================
  const API_URL =
    'https://script.google.com/macros/s/AKfycbx6q32lzRmQAGu-HI-FLHiGfMxt0vdtsO9OJTDXp4qJLPv2fMFks5oMdUn-yIDP4QvFYQ/exec';

  const STORAGE_KEYS = {
    CACHE: 'carillas3000_cache_v1',
    QUEUE: 'carillas3000_queue_v1',
    COURSE: 'carillas3000_course_v1',
    THEME: 'carillas3000_theme_v1',
  };

  const UNDO_DELAY_MS = 3500;
  const FETCH_TIMEOUT_MS = 15000;
  const ALL_COURSES = '__ALL__';
  const MAX_SUGGESTIONS = 30;

  // =========================================================================
  // Estado en memoria
  // =========================================================================
  const state = {
    alumnos: [],
    motivos: [],
    registros: [],
    hasServerRegistros: false,
    courses: [],
    selectedCourse: ALL_COURSES,
    lastSyncedAt: null,
    isSyncing: false,
    isFlushingQueue: false,
    queue: [],
    pendingUndos: new Map(),

    // Modal de entrada rápida (+ Positivo / − Castigo)
    entryMode: null, // 'positivo' | 'castigo' | null
    entryQuery: '',
    entryMatches: [],
    entryActiveIndex: 0,
    selectedStudent: null,

    // Modal de positivos y ranking
    positivosQuery: '',

    // Modal de castigos
    castigosTab: 'pendientes', // 'pendientes' | 'entregados'
    castigosQuery: '',
    activeNotasRegistroId: null,
  };

  // =========================================================================
  // Referencias al DOM
  // =========================================================================
  const els = {
    metaThemeColor: document.getElementById('meta-theme-color'),
    syncStatus: document.getElementById('sync-status'),
    syncBtn: document.getElementById('sync-btn'),
    themeBtn: document.getElementById('theme-btn'),
    queueBanner: document.getElementById('queue-banner'),
    queueBannerText: document.getElementById('queue-banner-text'),
    queueViewBtn: document.getElementById('queue-view-btn'),
    queueRetryBtn: document.getElementById('queue-retry-btn'),
    courseBar: document.getElementById('course-bar'),
    courseTabs: document.getElementById('course-tabs'),
    heroActions: document.getElementById('hero-actions'),
    btnPositivo: document.getElementById('btn-positivo'),
    btnCastigo: document.getElementById('btn-castigo'),
    btnViewPositivos: document.getElementById('btn-view-positivos'),
    btnViewCastigos: document.getElementById('btn-view-castigos'),
    positivosCountBadge: document.getElementById('positivos-count-badge'),
    castigosPendingBadge: document.getElementById('castigos-pending-badge'),
    heroFooterMeta: document.getElementById('hero-footer-meta'),
    statePanel: document.getElementById('state-panel'),

    // Modal de registro rápido
    entryModal: document.getElementById('entry-modal'),
    entryModalSheet: document.getElementById('entry-modal-sheet'),
    entryBadge: document.getElementById('entry-badge'),
    entryModalTitle: document.getElementById('entry-modal-title'),
    entryModalSubtitle: document.getElementById('entry-modal-subtitle'),
    entryModalClose: document.getElementById('entry-modal-close'),
    entryForm: document.getElementById('entry-form'),
    selectedStudentChip: document.getElementById('selected-student-chip'),
    selectedStudentAvatar: document.getElementById('selected-student-avatar'),
    selectedStudentName: document.getElementById('selected-student-name'),
    selectedStudentCourse: document.getElementById('selected-student-course'),
    changeStudentBtn: document.getElementById('change-student-btn'),
    autocompleteWrap: document.getElementById('autocomplete-wrap'),
    autocompleteInput: document.getElementById('student-autocomplete-input'),
    autocompleteClear: document.getElementById('autocomplete-clear'),
    autocompleteList: document.getElementById('autocomplete-list'),
    castigoFieldGroup: document.getElementById('castigo-field-group'),
    castigoInput: document.getElementById('castigo-input'),
    castigoError: document.getElementById('castigo-error'),
    castigoSubmitBtn: document.getElementById('castigo-submit-btn'),

    // Modal de positivos y ranking
    positivosModal: document.getElementById('positivos-modal'),
    positivosModalSubtitle: document.getElementById('positivos-modal-subtitle'),
    positivosModalClose: document.getElementById('positivos-modal-close'),
    positivosBackendNote: document.getElementById('positivos-backend-note'),
    positivosSearchInput: document.getElementById('positivos-search-input'),
    positivosSearchClear: document.getElementById('positivos-search-clear'),
    positivosRankingList: document.getElementById('positivos-ranking-list'),

    // Modal de castigos
    castigosModal: document.getElementById('castigos-modal'),
    castigosModalSubtitle: document.getElementById('castigos-modal-subtitle'),
    castigosModalClose: document.getElementById('castigos-modal-close'),
    castigosBackendNote: document.getElementById('castigos-backend-note'),
    tabCastigosPendientes: document.getElementById('tab-castigos-pendientes'),
    tabCastigosEntregados: document.getElementById('tab-castigos-entregados'),
    tabPendientesCount: document.getElementById('tab-pendientes-count'),
    tabEntregadosCount: document.getElementById('tab-entregados-count'),
    castigosSearchInput: document.getElementById('castigos-search-input'),
    castigosSearchClear: document.getElementById('castigos-search-clear'),
    castigosList: document.getElementById('castigos-list'),

    // Modal de notas de castigo
    notasModal: document.getElementById('notas-modal'),
    notasModalTitle: document.getElementById('notas-modal-title'),
    notasModalSubtitle: document.getElementById('notas-modal-subtitle'),
    notasModalClose: document.getElementById('notas-modal-close'),
    notasForm: document.getElementById('notas-form'),
    notasCastigoMotivo: document.getElementById('notas-castigo-motivo'),
    notasTextarea: document.getElementById('notas-textarea'),
    notasCancelBtn: document.getElementById('notas-cancel-btn'),
    notasSaveBtn: document.getElementById('notas-save-btn'),

    // Modal de cola offline
    queueModal: document.getElementById('queue-modal'),
    queueModalClose: document.getElementById('queue-modal-close'),
    queueList: document.getElementById('queue-list'),
    queueModalRetry: document.getElementById('queue-modal-retry'),

    toastContainer: document.getElementById('toast-container'),
  };

  // =========================================================================
  // Utilidades
  // =========================================================================
  function normalizeText(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  function getInitials(name) {
    const clean = String(name || '')
      .replace(/,/g, ' ')
      .trim();
    if (!clean) return '?';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function isPositiveType(tipo, puntos) {
    const norm = normalizeText(tipo);
    if (norm.startsWith('pos')) return true;
    if (norm.startsWith('cas') || norm.startsWith('neg')) return false;
    return Number(puntos) >= 0;
  }

  function resolveBackendTipo(targetMode) {
    const found = state.motivos.find((m) =>
      targetMode === 'positivo'
        ? isPositiveType(m.tipo, m.puntos)
        : !isPositiveType(m.tipo, m.puntos)
    );
    if (found && found.tipo) return found.tipo;
    return targetMode === 'positivo' ? 'positivo' : 'castigo';
  }

  function formatPoints(puntos, isPositive) {
    const n = Number(puntos);
    if (Number.isFinite(n)) {
      if (n > 0) return `+${n}`;
      if (n < 0) return `${n}`;
      return isPositive ? '+0' : '0';
    }
    return String(puntos ?? '');
  }

  function formatTime(isoOrMs) {
    if (!isoOrMs) return '';
    try {
      const date = new Date(isoOrMs);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function formatShortDateTime(isoOrMs) {
    if (!isoOrMs) return '';
    try {
      const date = new Date(isoOrMs);
      if (Number.isNaN(date.getTime())) return String(isoOrMs);
      const day = date.toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
      });
      const time = date.toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${day} · ${time}`;
    } catch {
      return '';
    }
  }

  function parseTimestamp(isoOrMs) {
    if (!isoOrMs) return 0;
    const ms = new Date(isoOrMs).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function vibrate(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {
      // Ignorar navegadores sin soporte
    }
  }

  function safeStorageGet(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Cuota llena o modo privado estricto
    }
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function makeStudentKey(alumnoId, alumnoNombre, curso) {
    const idPart =
      alumnoId !== undefined && alumnoId !== null && String(alumnoId).trim() !== ''
        ? `id:${String(alumnoId).trim()}`
        : `name:${normalizeText(alumnoNombre)}`;
    return `${idPart}||${normalizeText(curso)}`;
  }

  function normalizeRegistro(r) {
    const tipo = String(r?.tipo ?? '').trim();
    const puntos = r?.puntos;
    const isPos = isPositiveType(tipo, puntos);
    const rawEstado = normalizeText(r?.estado);
    return {
      id: String(r?.id || '').trim() || createId(),
      fecha: r?.fecha ? String(r.fecha) : '',
      curso: String(r?.curso ?? '').trim(),
      alumno_id: r?.alumno_id !== undefined ? r.alumno_id : '',
      alumno_nombre: String(r?.alumno_nombre ?? '').trim(),
      tipo,
      motivo: String(r?.motivo ?? '').trim(),
      puntos: puntos !== undefined && puntos !== '' ? puntos : (isPos ? 1 : -1),
      estado: isPos ? '' : (rawEstado === 'entregado' ? 'entregado' : 'pendiente'),
      fecha_entrega: r?.fecha_entrega ? String(r.fecha_entrega) : '',
      notas: r?.notas ? String(r.notas) : '',
    };
  }

  function matchesCourseFilter(curso) {
    if (state.selectedCourse === ALL_COURSES || !state.selectedCourse) return true;
    return String(curso || '').trim() === state.selectedCourse;
  }

  function getActiveCourseLabel() {
    if (state.selectedCourse === ALL_COURSES || !state.selectedCourse) {
      return state.courses.length === 1 ? state.courses[0] : 'Todos los cursos';
    }
    return state.selectedCourse;
  }

  function isAnyModalOpen() {
    return (
      !els.entryModal.hidden ||
      !els.positivosModal.hidden ||
      !els.castigosModal.hidden ||
      !els.notasModal.hidden ||
      !els.queueModal.hidden
    );
  }

  function syncBodyModalLock() {
    document.body.classList.toggle('modal-open', isAnyModalOpen());
  }

  // =========================================================================
  // Tema (Oscuro por defecto)
  // =========================================================================
  function initTheme() {
    const saved = safeStorageGet(STORAGE_KEYS.THEME);
    const theme = saved === 'light' ? 'light' : 'dark';
    applyTheme(theme, false);
  }

  function applyTheme(theme, persist = true) {
    document.documentElement.setAttribute('data-theme', theme);
    if (els.metaThemeColor) {
      els.metaThemeColor.setAttribute(
        'content',
        theme === 'light' ? '#f3f6fb' : '#0b0f17'
      );
    }
    if (persist) {
      safeStorageSet(STORAGE_KEYS.THEME, theme);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark', true);
  }

  // =========================================================================
  // Caché local, datos y superposición de operaciones locales pendientes
  // =========================================================================
  function applyPayloadToRegistrosList(list, payload) {
    const accion = normalizeText(payload?.accion || 'crear');

    if (accion === 'quitar_positivo') {
      const targetId = String(payload?.id || '').trim();
      let idx = -1;
      if (targetId) {
        for (let i = list.length - 1; i >= 0; i -= 1) {
          if (list[i].id === targetId) {
            idx = i;
            break;
          }
        }
      }
      if (idx === -1) {
        const key = makeStudentKey(
          payload?.alumno_id,
          payload?.alumno_nombre,
          payload?.curso
        );
        for (let i = list.length - 1; i >= 0; i -= 1) {
          const r = list[i];
          if (
            isPositiveType(r.tipo, r.puntos) &&
            makeStudentKey(r.alumno_id, r.alumno_nombre, r.curso) === key
          ) {
            idx = i;
            break;
          }
        }
      }
      if (idx !== -1) list.splice(idx, 1);
      return;
    }

    if (accion === 'quitar_castigo') {
      const targetId = String(payload?.id || '').trim();
      const idx = targetId ? list.findIndex((r) => r.id === targetId) : -1;
      if (idx !== -1) list.splice(idx, 1);
      return;
    }

    if (accion === 'actualizar_notas') {
      const targetId = String(payload?.id || '').trim();
      const target = targetId ? list.find((r) => r.id === targetId) : null;
      if (target) {
        target.notas = String(payload?.notas ?? '');
      }
      return;
    }

    if (accion === 'entregar_castigo' || accion === 'reabrir_castigo') {
      const targetId = String(payload?.id || '').trim();
      const target = list.find((r) => r.id === targetId);
      if (target) {
        if (accion === 'entregar_castigo') {
          target.estado = 'entregado';
          target.fecha_entrega = payload.fecha_entrega || new Date().toISOString();
        } else {
          target.estado = 'pendiente';
          target.fecha_entrega = '';
        }
      }
      return;
    }

    // crear
    const rec = normalizeRegistro(payload);
    if (!list.some((r) => r.id === rec.id)) {
      list.push(rec);
    }
  }

  function overlayPendingOps(baseRegistros) {
    const merged = baseRegistros.map((r) => ({ ...r }));
    for (const qItem of state.queue) {
      applyPayloadToRegistrosList(merged, qItem.payload);
    }
    for (const undoEntry of state.pendingUndos.values()) {
      applyPayloadToRegistrosList(merged, undoEntry.payload);
    }
    return merged;
  }

  function applyDataset(alumnos, motivos, registros, syncedAt, hasServerRegistros) {
    state.alumnos = alumnos.map((a) => {
      const nombre = String(a.nombre ?? '').trim();
      const curso = String(a.curso ?? '').trim();
      const normNombre = normalizeText(nombre);
      const words = normNombre
        .replace(/,/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

      return {
        id: a.id,
        curso,
        nombre,
        _normNombre: normNombre,
        _normCurso: normalizeText(curso),
        _words: words,
      };
    });

    state.motivos = Array.isArray(motivos)
      ? motivos.map((m) => ({
          tipo: m.tipo,
          texto: String(m.texto ?? '').trim(),
          puntos: m.puntos,
        }))
      : [];

    if (Array.isArray(registros)) {
      state.hasServerRegistros = Boolean(hasServerRegistros);
      const normalized = registros.map(normalizeRegistro);
      state.registros = overlayPendingOps(normalized);
    } else if (typeof hasServerRegistros === 'boolean') {
      state.hasServerRegistros = hasServerRegistros;
    }

    state.lastSyncedAt = syncedAt || null;

    // Cursos únicos ordenados naturalmente en español
    const courseSet = new Set();
    for (const a of state.alumnos) {
      if (a.curso) courseSet.add(a.curso);
    }
    state.courses = Array.from(courseSet).sort((a, b) =>
      a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })
    );

    const savedCourse = safeStorageGet(STORAGE_KEYS.COURSE);
    if (state.courses.length <= 1) {
      state.selectedCourse = state.courses[0] || ALL_COURSES;
    } else if (
      state.selectedCourse &&
      (state.selectedCourse === ALL_COURSES ||
        state.courses.includes(state.selectedCourse))
    ) {
      // Mantener curso actual
    } else if (
      savedCourse &&
      (savedCourse === ALL_COURSES || state.courses.includes(savedCourse))
    ) {
      state.selectedCourse = savedCourse;
    } else {
      state.selectedCourse = ALL_COURSES;
    }
  }

  function persistCurrentCache() {
    const cleanAlumnos = state.alumnos.map((a) => ({
      id: a.id,
      curso: a.curso,
      nombre: a.nombre,
    }));
    safeStorageSet(STORAGE_KEYS.CACHE, {
      alumnos: cleanAlumnos,
      motivos: state.motivos,
      registros: state.registros,
      hasServerRegistros: state.hasServerRegistros,
      syncedAt: state.lastSyncedAt,
    });
  }

  function loadCache() {
    const cached = safeStorageGet(STORAGE_KEYS.CACHE);
    if (cached && Array.isArray(cached.alumnos)) {
      applyDataset(
        cached.alumnos,
        cached.motivos || [],
        Array.isArray(cached.registros) ? cached.registros : [],
        cached.syncedAt,
        Boolean(cached.hasServerRegistros)
      );
      return true;
    }
    return false;
  }

  // =========================================================================
  // Cola offline persistente y envío POST
  // =========================================================================
  function loadQueue() {
    const saved = safeStorageGet(STORAGE_KEYS.QUEUE);
    state.queue = Array.isArray(saved) ? saved : [];
    renderQueueUI();
  }

  function saveQueue() {
    safeStorageSet(STORAGE_KEYS.QUEUE, state.queue);
    renderQueueUI();
  }

  function enqueueRecord(payload, { autoFlush = true, showOfflineToast = true } = {}) {
    const item = {
      queueId: createId(),
      createdAt: Date.now(),
      payload,
    };
    state.queue.push(item);
    saveQueue();

    if (autoFlush) {
      flushQueue({
        source: 'single',
        singleItemId: item.queueId,
        showOfflineToast,
      });
    }
  }

  function removeQueueItem(queueId) {
    state.queue = state.queue.filter((item) => item.queueId !== queueId);
    saveQueue();
  }

  function isCrossOriginAppsScript(url) {
    try {
      const parsed = new URL(url, window.location.href);
      return (
        parsed.origin !== window.location.origin &&
        (parsed.hostname === 'script.google.com' ||
          parsed.hostname.endsWith('.googleusercontent.com'))
      );
    } catch {
      return false;
    }
  }

  async function postRecord(payload) {
    const useNoCors = isCrossOriginAppsScript(API_URL);
    const requestOptions = {
      method: 'POST',
      mode: useNoCors ? 'no-cors' : 'cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      redirect: 'follow',
    };

    let res;
    try {
      res = await fetchWithTimeout(API_URL, requestOptions);
    } catch (err) {
      console.error('[Carillas 3000] Error de red/timeout al enviar POST:', {
        name: err?.name,
        message: err?.message,
        url: API_URL,
        mode: requestOptions.mode,
        online: navigator.onLine,
        payload,
      });
      throw err;
    }

    if (res.type === 'opaque') {
      return;
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const httpErr = new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim());
      console.error('[Carillas 3000] Error HTTP en respuesta POST:', {
        status: res.status,
        statusText: res.statusText,
        body: errBody.slice(0, 500),
        payload,
      });
      throw httpErr;
    }

    const rawText = await res.text();
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && parsed.ok === false) {
          const apiErr = new Error(parsed.error || 'El servidor rechazó el registro');
          console.error('[Carillas 3000] Error devuelto por el backend en POST:', parsed, {
            payload,
          });
          throw apiErr;
        }
      } catch (err) {
        if (err instanceof SyntaxError) {
          // Respuesta textual satisfactoria (HTTP 200)
        } else {
          throw err;
        }
      }
    }
  }

  function describeSentPayload(p) {
    const accion = normalizeText(p.accion || 'crear');
    if (accion === 'quitar_positivo') {
      return {
        tone: 'neutral',
        title: `✓ Positivo quitado: ${p.alumno_nombre}`,
        sub: 'Actualizado en Google Sheets (−1)',
      };
    }
    if (accion === 'quitar_castigo') {
      return {
        tone: 'neutral',
        title: `✓ Castigo quitado: ${p.alumno_nombre}`,
        sub: p.motivo || 'Eliminado de Google Sheets',
      };
    }
    if (accion === 'actualizar_notas') {
      return {
        tone: 'neutral',
        title: `✓ Notas guardadas: ${p.alumno_nombre}`,
        sub: p.notas ? 'Notas actualizadas en Google Sheets' : 'Notas borradas en Google Sheets',
      };
    }
    if (accion === 'entregar_castigo') {
      return {
        tone: 'pos',
        title: `✓ Castigo entregado: ${p.alumno_nombre}`,
        sub: p.motivo || 'Movido a entregados',
      };
    }
    if (accion === 'reabrir_castigo') {
      return {
        tone: 'neutral',
        title: `✓ Devuelto a pendientes: ${p.alumno_nombre}`,
        sub: p.motivo || '',
      };
    }
    const pos = isPositiveType(p.tipo, p.puntos);
    return {
      tone: pos ? 'pos' : 'neg',
      title: `✓ Guardado: ${p.alumno_nombre}`,
      sub: `${p.motivo} (${formatPoints(p.puntos, pos)})`,
    };
  }

  async function flushQueue({
    source = 'manual',
    singleItemId = null,
    showOfflineToast = true,
  } = {}) {
    if (state.isFlushingQueue || state.queue.length === 0) return;

    if (!navigator.onLine) {
      if (showOfflineToast) {
        showStatusToast({
          tone: 'amber',
          title: 'Sin conexión · Guardado en cola',
          sub: 'Se enviará automáticamente cuando vuelva la red.',
          duration: 3000,
        });
      }
      return;
    }

    state.isFlushingQueue = true;
    updateQueueButtons(true);

    let sentCount = 0;
    let lastSentItem = null;
    let failed = false;

    try {
      while (state.queue.length > 0) {
        const current = state.queue[0];
        try {
          await postRecord(current.payload);
          state.queue.shift();
          saveQueue();
          sentCount += 1;
          lastSentItem = current;
        } catch (err) {
          console.error('[Carillas 3000] Fallo al procesar la cola de envío:', err, {
            queueId: current.queueId,
            payload: current.payload,
          });
          failed = true;
          break;
        }
      }
    } finally {
      state.isFlushingQueue = false;
      updateQueueButtons(false);
    }

    if (sentCount > 0) {
      if (
        source === 'single' &&
        sentCount === 1 &&
        lastSentItem?.queueId === singleItemId
      ) {
        const info = describeSentPayload(lastSentItem.payload);
        showStatusToast({
          tone: info.tone,
          title: info.title,
          sub: info.sub,
          duration: 2100,
        });
      } else {
        showStatusToast({
          tone: 'pos',
          title:
            sentCount === 1
              ? '✓ 1 acción pendiente enviada'
              : `✓ ${sentCount} acciones pendientes enviadas`,
          sub: failed
            ? `Quedan ${state.queue.length} en cola por error de red.`
            : 'Todo sincronizado con Google Sheets.',
          duration: 2800,
        });
      }
    } else if (failed && showOfflineToast) {
      showStatusToast({
        tone: 'amber',
        title: 'Error de red · Guardado en cola',
        sub: `${state.queue.length} pendiente${state.queue.length === 1 ? '' : 's'} de reintento.`,
        duration: 3200,
      });
    }
  }

  // =========================================================================
  // Mutaciones optimistas con ventana de "Deshacer" (3,5 s)
  // =========================================================================
  function scheduleMutationWithUndo({
    payload,
    toastTone,
    toastTitle,
    toastSub,
    cancelTitle,
    applyLocal,
    revertLocal,
  }) {
    const undoId = createId();

    if (typeof applyLocal === 'function') {
      applyLocal();
      persistCurrentCache();
      refreshAllVisibleViews();
    }

    const toastEl = createUndoToastElement({
      tone: toastTone,
      title: toastTitle,
      sub: toastSub,
      durationMs: UNDO_DELAY_MS,
      onUndo: () => cancelPendingUndo(undoId),
    });

    const timerId = setTimeout(() => {
      commitPendingUndo(undoId, { autoFlush: true });
    }, UNDO_DELAY_MS);

    state.pendingUndos.set(undoId, {
      undoId,
      payload,
      timerId,
      toastEl,
      revertLocal,
      cancelTitle: cancelTitle || 'Acción cancelada',
    });
  }

  function cancelPendingUndo(undoId) {
    const entry = state.pendingUndos.get(undoId);
    if (!entry) return;

    clearTimeout(entry.timerId);
    state.pendingUndos.delete(undoId);
    dismissToastElement(entry.toastEl);
    vibrate(12);

    if (typeof entry.revertLocal === 'function') {
      entry.revertLocal();
      persistCurrentCache();
      refreshAllVisibleViews();
    }

    showStatusToast({
      tone: 'neutral',
      title: entry.cancelTitle,
      sub: entry.payload?.alumno_nombre
        ? `${entry.payload.alumno_nombre} sin cambios.`
        : 'No se envió ningún cambio.',
      duration: 1900,
    });
  }

  function commitPendingUndo(undoId, { autoFlush = true } = {}) {
    const entry = state.pendingUndos.get(undoId);
    if (!entry) return;

    clearTimeout(entry.timerId);
    state.pendingUndos.delete(undoId);
    dismissToastElement(entry.toastEl);

    enqueueRecord(entry.payload, {
      autoFlush,
      showOfflineToast: autoFlush,
    });
  }

  function commitAllPendingUndosToStorage() {
    if (state.pendingUndos.size === 0) return;
    for (const [undoId, entry] of state.pendingUndos.entries()) {
      clearTimeout(entry.timerId);
      state.queue.push({
        queueId: createId(),
        createdAt: Date.now(),
        payload: entry.payload,
      });
      state.pendingUndos.delete(undoId);
    }
    safeStorageSet(STORAGE_KEYS.QUEUE, state.queue);
  }

  function scheduleCreateRecord(alumno, mode, motivoText) {
    const isPos = mode === 'positivo';
    const puntos = isPos ? 1 : -1;
    const tipo = resolveBackendTipo(mode);
    const motivo = isPos ? 'Positivo' : motivoText.trim();
    const recordId = createId();
    const fecha = new Date().toISOString();
    const estado = isPos ? '' : 'pendiente';

    const payload = {
      accion: 'crear',
      id: recordId,
      fecha,
      curso: alumno.curso,
      alumno_id: alumno.id,
      alumno_nombre: alumno.nombre,
      tipo,
      motivo,
      puntos,
      estado,
    };

    const localRecord = normalizeRegistro(payload);
    const pts = formatPoints(puntos, isPos);

    scheduleMutationWithUndo({
      payload,
      toastTone: isPos ? 'pos' : 'neg',
      toastTitle: `${pts} · ${alumno.nombre}`,
      toastSub: `${motivo} · Enviando en breve…`,
      cancelTitle: 'Registro cancelado',
      applyLocal: () => {
        state.registros.push(localRecord);
      },
      revertLocal: () => {
        state.registros = state.registros.filter((r) => r.id !== recordId);
      },
    });
  }

  function scheduleRemovePositive(studentInfo) {
    const targetKey = makeStudentKey(
      studentInfo.alumno_id,
      studentInfo.nombre,
      studentInfo.curso
    );

    let removedIndex = -1;
    for (let i = state.registros.length - 1; i >= 0; i -= 1) {
      const r = state.registros[i];
      if (
        isPositiveType(r.tipo, r.puntos) &&
        makeStudentKey(r.alumno_id, r.alumno_nombre, r.curso) === targetKey
      ) {
        removedIndex = i;
        break;
      }
    }

    if (removedIndex === -1) return;

    const removedRecord = { ...state.registros[removedIndex] };
    const payload = {
      accion: 'quitar_positivo',
      id: removedRecord.id,
      alumno_id: removedRecord.alumno_id,
      alumno_nombre: removedRecord.alumno_nombre || studentInfo.nombre,
      curso: removedRecord.curso || studentInfo.curso,
    };

    vibrate(18);
    scheduleMutationWithUndo({
      payload,
      toastTone: 'neutral',
      toastTitle: `−1 positivo · ${payload.alumno_nombre}`,
      toastSub: 'Se quitará de Google Sheets en breve…',
      cancelTitle: 'Positivo restaurado',
      applyLocal: () => {
        const idx = state.registros.findIndex((r) => r.id === removedRecord.id);
        if (idx !== -1) state.registros.splice(idx, 1);
      },
      revertLocal: () => {
        if (!state.registros.some((r) => r.id === removedRecord.id)) {
          const insertAt = Math.min(removedIndex, state.registros.length);
          state.registros.splice(insertAt, 0, removedRecord);
        }
      },
    });
  }

  function scheduleRemoveCastigo(registro) {
    const removedIndex = state.registros.findIndex((r) => r.id === registro.id);
    if (removedIndex === -1) return;

    const removedRecord = { ...state.registros[removedIndex] };
    const payload = {
      accion: 'quitar_castigo',
      id: removedRecord.id,
      alumno_id: removedRecord.alumno_id,
      alumno_nombre: removedRecord.alumno_nombre,
      curso: removedRecord.curso,
      motivo: removedRecord.motivo,
    };

    vibrate(18);
    scheduleMutationWithUndo({
      payload,
      toastTone: 'neutral',
      toastTitle: `Castigo quitado · ${removedRecord.alumno_nombre}`,
      toastSub: `${removedRecord.motivo || 'Castigo'} · Se borrará en breve…`,
      cancelTitle: 'Castigo restaurado',
      applyLocal: () => {
        const idx = state.registros.findIndex((r) => r.id === removedRecord.id);
        if (idx !== -1) state.registros.splice(idx, 1);
      },
      revertLocal: () => {
        if (!state.registros.some((r) => r.id === removedRecord.id)) {
          const insertAt = Math.min(removedIndex, state.registros.length);
          state.registros.splice(insertAt, 0, removedRecord);
        }
      },
    });
  }

  function scheduleDeliverCastigo(registro) {
    const prevEstado = registro.estado;
    const prevFechaEntrega = registro.fecha_entrega;
    const fechaEntrega = new Date().toISOString();

    const payload = {
      accion: 'entregar_castigo',
      id: registro.id,
      alumno_id: registro.alumno_id,
      alumno_nombre: registro.alumno_nombre,
      curso: registro.curso,
      motivo: registro.motivo,
      fecha_entrega: fechaEntrega,
    };

    vibrate(20);
    scheduleMutationWithUndo({
      payload,
      toastTone: 'pos',
      toastTitle: `Entregado · ${registro.alumno_nombre}`,
      toastSub: `${registro.motivo} · Guardando en breve…`,
      cancelTitle: 'Entrega cancelada',
      applyLocal: () => {
        const rec = state.registros.find((r) => r.id === registro.id);
        if (rec) {
          rec.estado = 'entregado';
          rec.fecha_entrega = fechaEntrega;
        }
      },
      revertLocal: () => {
        const rec = state.registros.find((r) => r.id === registro.id);
        if (rec) {
          rec.estado = prevEstado || 'pendiente';
          rec.fecha_entrega = prevFechaEntrega || '';
        }
      },
    });
  }

  function scheduleReopenCastigo(registro) {
    const prevEstado = registro.estado;
    const prevFechaEntrega = registro.fecha_entrega;

    const payload = {
      accion: 'reabrir_castigo',
      id: registro.id,
      alumno_id: registro.alumno_id,
      alumno_nombre: registro.alumno_nombre,
      curso: registro.curso,
      motivo: registro.motivo,
    };

    vibrate(15);
    scheduleMutationWithUndo({
      payload,
      toastTone: 'neutral',
      toastTitle: `A pendientes · ${registro.alumno_nombre}`,
      toastSub: `${registro.motivo} · Guardando en breve…`,
      cancelTitle: 'Cambio cancelado',
      applyLocal: () => {
        const rec = state.registros.find((r) => r.id === registro.id);
        if (rec) {
          rec.estado = 'pendiente';
          rec.fecha_entrega = '';
        }
      },
      revertLocal: () => {
        const rec = state.registros.find((r) => r.id === registro.id);
        if (rec) {
          rec.estado = prevEstado || 'entregado';
          rec.fecha_entrega = prevFechaEntrega || '';
        }
      },
    });
  }

  // =========================================================================
  // Sincronización GET con Apps Script
  // =========================================================================
  async function syncData({ silent = false } = {}) {
    if (state.isSyncing) return;

    if (!navigator.onLine) {
      updateSyncStatus();
      if (!silent) {
        showStatusToast({
          tone: 'amber',
          title: 'Sin conexión a internet',
          sub:
            state.alumnos.length > 0
              ? 'Usando la caché guardada en el dispositivo.'
              : 'Conéctate para descargar el listado de alumnos.',
          duration: 3000,
        });
      }
      if (state.alumnos.length === 0) {
        renderErrorState('Sin conexión a internet. Conéctate y pulsa reintentar.');
      }
      return;
    }

    state.isSyncing = true;
    els.syncBtn.classList.add('is-syncing');
    els.syncBtn.disabled = true;
    updateSyncStatus('Sincronizando…');

    try {
      const res = await fetchWithTimeout(API_URL, {
        method: 'GET',
        redirect: 'follow',
        cache: 'no-store',
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      if (!data || data.ok !== true || !Array.isArray(data.alumnos)) {
        throw new Error('Formato JSON inesperado del backend');
      }

      const syncedAt = Date.now();
      const hasServerRegs = Array.isArray(data.registros);
      applyDataset(
        data.alumnos,
        data.motivos || [],
        hasServerRegs ? data.registros : null,
        syncedAt,
        hasServerRegs
      );
      persistCurrentCache();
      refreshAllVisibleViews();

      if (!silent) {
        const regText = hasServerRegs
          ? ` · ${state.registros.length} registros`
          : '';
        showStatusToast({
          tone: 'neutral',
          title: 'Datos actualizados',
          sub: `${state.alumnos.length} alumnos${regText}`,
          duration: 2200,
        });
      }
    } catch (err) {
      if (state.alumnos.length === 0) {
        renderErrorState(
          'No se pudo conectar con Google Sheets. Comprueba tu conexión e inténtalo de nuevo.'
        );
      } else if (!silent) {
        showStatusToast({
          tone: 'amber',
          title: 'No se pudo sincronizar',
          sub: 'Se mantienen los datos en caché.',
          duration: 3000,
        });
      }
      console.error('[Carillas 3000] Error al sincronizar (GET):', err);
    } finally {
      state.isSyncing = false;
      els.syncBtn.classList.remove('is-syncing');
      els.syncBtn.disabled = false;
      updateSyncStatus();
    }

    if (!silent && state.queue.length > 0 && navigator.onLine) {
      flushQueue({ source: 'manual', showOfflineToast: false });
    }
  }

  // =========================================================================
  // Refresco unificado de vistas
  // =========================================================================
  function refreshAllVisibleViews() {
    renderHome();
    if (state.entryMode && !els.entryModal.hidden) {
      updateAutocompleteMatches();
    }
    if (!els.positivosModal.hidden) {
      renderPositivosModal();
    }
    if (!els.castigosModal.hidden) {
      renderCastigosModal();
    }
  }

  // =========================================================================
  // Pantalla principal, cursos y contadores
  // =========================================================================
  function updateSyncStatus(customText) {
    if (customText) {
      els.syncStatus.textContent = customText;
      els.syncStatus.classList.remove('is-offline');
      return;
    }

    if (!navigator.onLine) {
      els.syncStatus.textContent = state.lastSyncedAt
        ? `Sin conexión · Caché ${formatTime(state.lastSyncedAt)}`
        : 'Sin conexión';
      els.syncStatus.classList.add('is-offline');
      return;
    }

    els.syncStatus.classList.remove('is-offline');
    if (state.lastSyncedAt) {
      els.syncStatus.textContent = `Actualizado ${formatTime(state.lastSyncedAt)}`;
    } else {
      els.syncStatus.textContent = 'Listo';
    }
  }

  function getActivePool() {
    if (state.selectedCourse === ALL_COURSES || !state.selectedCourse) {
      return state.alumnos;
    }
    return state.alumnos.filter((a) => a.curso === state.selectedCourse);
  }

  function getHomeCounts() {
    let totalPositivos = 0;
    let castigosPendientes = 0;

    for (const r of state.registros) {
      if (!matchesCourseFilter(r.curso)) continue;
      if (isPositiveType(r.tipo, r.puntos)) {
        totalPositivos += 1;
      } else if (r.estado !== 'entregado') {
        castigosPendientes += 1;
      }
    }

    return { totalPositivos, castigosPendientes };
  }

  function renderHome() {
    els.statePanel.hidden = true;
    els.heroActions.hidden = false;

    renderCourseTabs();

    const { totalPositivos, castigosPendientes } = getHomeCounts();
    els.positivosCountBadge.textContent = `${totalPositivos}`;
    els.castigosPendingBadge.textContent = `${castigosPendientes}`;

    const pool = getActivePool();
    if (state.alumnos.length === 0) {
      els.heroFooterMeta.textContent = state.isSyncing
        ? 'Cargando alumnos…'
        : 'Sin alumnos cargados. Pulsa Sincronizar.';
    } else if (state.selectedCourse === ALL_COURSES || state.courses.length <= 1) {
      const courseLabel =
        state.courses.length === 1 ? ` · ${state.courses[0]}` : ' · Todos los cursos';
      els.heroFooterMeta.textContent = `${pool.length} alumno${pool.length === 1 ? '' : 's'} listo${pool.length === 1 ? '' : 's'}${courseLabel}`;
    } else {
      els.heroFooterMeta.textContent = `${pool.length} alumno${pool.length === 1 ? '' : 's'} en ${state.selectedCourse}`;
    }
  }

  function renderCourseTabs() {
    els.courseTabs.textContent = '';

    if (state.courses.length === 0) {
      els.courseBar.hidden = true;
      return;
    }

    els.courseBar.hidden = false;
    const tabs =
      state.courses.length > 1 ? [ALL_COURSES, ...state.courses] : [...state.courses];

    const fragment = document.createDocumentFragment();
    for (const course of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'course-tab';
      btn.role = 'tab';
      btn.dataset.course = course;
      btn.setAttribute(
        'aria-selected',
        state.selectedCourse === course ? 'true' : 'false'
      );
      btn.textContent = course === ALL_COURSES ? 'Todos' : course;

      btn.addEventListener('click', () => {
        if (state.selectedCourse === course) return;
        state.selectedCourse = course;
        safeStorageSet(STORAGE_KEYS.COURSE, course);
        refreshAllVisibleViews();
      });

      fragment.appendChild(btn);
    }

    els.courseTabs.appendChild(fragment);
  }

  function renderErrorState(message) {
    els.heroActions.hidden = true;
    els.heroFooterMeta.textContent = '';
    els.statePanel.hidden = false;
    els.statePanel.textContent = '';

    const title = document.createElement('h2');
    title.className = 'state-title';
    title.textContent = 'No se pudieron cargar los alumnos';

    const desc = document.createElement('p');
    desc.className = 'state-desc';
    desc.textContent = message;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-amber';
    btn.textContent = 'Reintentar conexión';
    btn.addEventListener('click', () => syncData({ silent: false }));

    els.statePanel.append(title, desc, btn);
  }

  // =========================================================================
  // Modal de Registro Rápido (+ Positivo / − Castigo) + Autocompletado
  // =========================================================================
  function openEntryModal(mode) {
    if (state.alumnos.length === 0) {
      showStatusToast({
        tone: 'amber',
        title: 'Aún no hay alumnos cargados',
        sub: 'Espera un momento o pulsa Sincronizar.',
        duration: 2400,
      });
      if (!state.isSyncing) syncData({ silent: false });
      return;
    }

    state.entryMode = mode;
    state.entryQuery = '';
    state.entryActiveIndex = 0;
    state.selectedStudent = null;

    const isPos = mode === 'positivo';
    els.entryModalSheet.classList.toggle('mode-pos', isPos);
    els.entryModalSheet.classList.toggle('mode-neg', !isPos);
    els.entryBadge.textContent = isPos ? '+' : '−';
    els.entryModalTitle.textContent = isPos ? 'Positivo (+1)' : 'Castigo (−1)';
    els.entryModalSubtitle.textContent = isPos
      ? 'Escribe nombre, 1º o 2º apellido y pulsa el alumno'
      : 'Elige el alumno y escribe el castigo a mano';

    els.autocompleteInput.value = '';
    els.autocompleteClear.hidden = true;
    els.selectedStudentChip.hidden = true;
    els.autocompleteWrap.hidden = false;
    els.autocompleteList.hidden = false;

    els.castigoFieldGroup.hidden = isPos;
    els.castigoInput.value = '';
    els.castigoError.hidden = true;
    els.castigoError.textContent = '';

    updateAutocompleteMatches();

    els.entryModal.hidden = false;
    syncBodyModalLock();

    requestAnimationFrame(() => {
      els.autocompleteInput.focus();
    });
  }

  function closeEntryModal() {
    els.entryModal.hidden = true;
    state.entryMode = null;
    state.selectedStudent = null;
    state.entryQuery = '';
    syncBodyModalLock();
  }

  function matchesTokens(normText, words, normCurso, tokens, includeCurso) {
    let score = 0;
    for (const tok of tokens) {
      const startsWord = words.some((w) => w.startsWith(tok));
      if (startsWord) {
        score += 2;
      } else if (normText.includes(tok)) {
        score += 1;
      } else if (includeCurso && normCurso.includes(tok)) {
        score += 0.5;
      } else {
        return -1;
      }
    }
    return score;
  }

  function computeAutocompleteMatches(query) {
    const pool = getActivePool();
    const norm = normalizeText(query);
    const tokens = norm.split(/\s+/).filter(Boolean);

    if (tokens.length === 0) {
      return pool
        .slice()
        .sort((a, b) =>
          a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
        )
        .slice(0, MAX_SUGGESTIONS);
    }

    const includeCurso = state.selectedCourse === ALL_COURSES;
    const scored = [];
    for (const alumno of pool) {
      const score = matchesTokens(
        alumno._normNombre,
        alumno._words,
        alumno._normCurso,
        tokens,
        includeCurso
      );
      if (score > 0) {
        scored.push({ alumno, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.alumno.nombre.localeCompare(b.alumno.nombre, 'es', {
        sensitivity: 'base',
      });
    });

    return scored.slice(0, MAX_SUGGESTIONS).map((item) => item.alumno);
  }

  function buildHighlightedTextNode(fullText, query, className) {
    const container = document.createElement('span');
    container.className = className;

    const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      container.textContent = fullText;
      return container;
    }

    const chars = Array.from(fullText);
    const normChars = chars.map((ch) =>
      ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
    );
    const normJoined = normChars.join('');
    const highlightFlags = new Array(chars.length).fill(false);

    const idxMap = [];
    for (let i = 0; i < normChars.length; i += 1) {
      for (let k = 0; k < normChars[i].length; k += 1) {
        idxMap.push(i);
      }
    }

    for (const tok of tokens) {
      let startPos = 0;
      while (startPos < normJoined.length) {
        const found = normJoined.indexOf(tok, startPos);
        if (found === -1) break;
        for (let p = found; p < found + tok.length; p += 1) {
          const origIdx = idxMap[p];
          if (origIdx !== undefined) highlightFlags[origIdx] = true;
        }
        startPos = found + tok.length;
      }
    }

    let i = 0;
    while (i < chars.length) {
      const isMarked = highlightFlags[i];
      let j = i + 1;
      while (j < chars.length && highlightFlags[j] === isMarked) j += 1;
      const chunk = chars.slice(i, j).join('');
      if (isMarked) {
        const mark = document.createElement('mark');
        mark.className = 'match-mark';
        mark.textContent = chunk;
        container.appendChild(mark);
      } else {
        container.appendChild(document.createTextNode(chunk));
      }
      i = j;
    }

    return container;
  }

  function updateAutocompleteMatches() {
    state.entryMatches = computeAutocompleteMatches(state.entryQuery);
    if (state.entryActiveIndex >= state.entryMatches.length) {
      state.entryActiveIndex = 0;
    }
    renderAutocompleteList();
  }

  function renderAutocompleteList() {
    els.autocompleteList.textContent = '';

    if (state.entryMode === 'castigo' && state.selectedStudent) {
      els.autocompleteList.hidden = true;
      return;
    }

    els.autocompleteList.hidden = false;

    if (state.entryMatches.length === 0) {
      const li = document.createElement('li');
      li.className = 'autocomplete-empty';
      li.textContent = state.entryQuery
        ? `No se encontró ningún alumno con «${state.entryQuery}».`
        : 'No hay alumnos en este curso.';
      els.autocompleteList.appendChild(li);
      return;
    }

    const isPos = state.entryMode === 'positivo';
    const fragment = document.createDocumentFragment();

    state.entryMatches.forEach((alumno, index) => {
      const li = document.createElement('li');
      li.role = 'option';
      li.setAttribute(
        'aria-selected',
        index === state.entryActiveIndex ? 'true' : 'false'
      );

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `autocomplete-option${index === state.entryActiveIndex ? ' is-active' : ''}`;

      const left = document.createElement('span');
      left.className = 'autocomplete-left';

      const avatar = document.createElement('span');
      avatar.className = 'student-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = getInitials(alumno.nombre);

      const textWrap = document.createElement('span');
      textWrap.className = 'autocomplete-text';
      textWrap.appendChild(
        buildHighlightedTextNode(alumno.nombre, state.entryQuery, 'autocomplete-name')
      );

      if (alumno.curso) {
        const courseEl = document.createElement('span');
        courseEl.className = 'autocomplete-course';
        courseEl.textContent = alumno.curso;
        textWrap.appendChild(courseEl);
      }

      left.append(avatar, textWrap);

      const pill = document.createElement('span');
      pill.className = 'autocomplete-action-pill';
      pill.textContent = isPos ? '+1' : 'Elegir';

      btn.append(left, pill);
      btn.addEventListener('click', () => handleStudentPick(alumno));

      li.appendChild(btn);
      fragment.appendChild(li);
    });

    els.autocompleteList.appendChild(fragment);
  }

  function handleStudentPick(alumno) {
    vibrate(18);

    if (state.entryMode === 'positivo') {
      closeEntryModal();
      scheduleCreateRecord(alumno, 'positivo', 'Positivo');
      return;
    }

    state.selectedStudent = alumno;
    els.selectedStudentAvatar.textContent = getInitials(alumno.nombre);
    els.selectedStudentName.textContent = alumno.nombre;
    els.selectedStudentCourse.textContent = alumno.curso || 'Sin curso';

    els.selectedStudentChip.hidden = false;
    els.autocompleteWrap.hidden = true;
    els.autocompleteList.hidden = true;
    els.castigoError.hidden = true;

    requestAnimationFrame(() => {
      els.castigoInput.focus();
    });
  }

  function clearSelectedStudent() {
    state.selectedStudent = null;
    els.selectedStudentChip.hidden = true;
    els.autocompleteWrap.hidden = false;
    els.autocompleteList.hidden = false;
    els.castigoError.hidden = true;
    updateAutocompleteMatches();
    requestAnimationFrame(() => {
      els.autocompleteInput.focus();
    });
  }

  function submitCastigo() {
    if (state.entryMode !== 'castigo') return;

    if (!state.selectedStudent) {
      if (state.entryQuery.trim() && state.entryMatches.length === 1) {
        handleStudentPick(state.entryMatches[0]);
      } else {
        showCastigoError('Selecciona primero un alumno de la lista.');
        els.autocompleteInput.focus();
        return;
      }
    }

    const texto = els.castigoInput.value.trim();
    if (!texto) {
      showCastigoError('Escribe el motivo del castigo antes de registrar.');
      els.castigoInput.focus();
      return;
    }

    const student = state.selectedStudent;
    vibrate(22);
    closeEntryModal();
    scheduleCreateRecord(student, 'castigo', texto);
  }

  function showCastigoError(msg) {
    els.castigoError.textContent = msg;
    els.castigoError.hidden = false;
  }

  // =========================================================================
  // Modal de Positivos: Buscador + Ranking + Quitar (−1)
  // =========================================================================
  function openPositivosModal() {
    state.positivosQuery = '';
    els.positivosSearchInput.value = '';
    els.positivosSearchClear.hidden = true;

    renderPositivosModal();
    els.positivosModal.hidden = false;
    syncBodyModalLock();
    els.positivosModalClose.focus({ preventScroll: true });
  }

  function closePositivosModal() {
    els.positivosModal.hidden = true;
    state.positivosQuery = '';
    syncBodyModalLock();
  }

  function buildPositivosRankingData() {
    const map = new Map();

    // Sembrar todos los alumnos del curso activo para poder buscarlos aunque lleven 0
    for (const a of getActivePool()) {
      const key = makeStudentKey(a.id, a.nombre, a.curso);
      map.set(key, {
        key,
        alumno_id: a.id,
        nombre: a.nombre,
        curso: a.curso,
        _normNombre: a._normNombre,
        _normCurso: a._normCurso,
        _words: a._words,
        count: 0,
      });
    }

    // Contar positivos desde state.registros
    let totalPositivos = 0;
    for (const r of state.registros) {
      if (!matchesCourseFilter(r.curso)) continue;
      if (!isPositiveType(r.tipo, r.puntos)) continue;

      totalPositivos += 1;
      const key = makeStudentKey(r.alumno_id, r.alumno_nombre, r.curso);
      let entry = map.get(key);
      if (!entry) {
        const normNombre = normalizeText(r.alumno_nombre);
        entry = {
          key,
          alumno_id: r.alumno_id,
          nombre: r.alumno_nombre || 'Alumno',
          curso: r.curso,
          _normNombre: normNombre,
          _normCurso: normalizeText(r.curso),
          _words: normNombre.replace(/,/g, ' ').split(/\s+/).filter(Boolean),
          count: 0,
        };
        map.set(key, entry);
      }
      entry.count += 1;
    }

    const allEntries = Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
    });

    // Asignar puesto de ranking a los que tienen >= 1 positivo
    let rankCounter = 0;
    for (const entry of allEntries) {
      if (entry.count > 0) {
        rankCounter += 1;
        entry.rank = rankCounter;
      } else {
        entry.rank = null;
      }
    }

    return { allEntries, totalPositivos, withPositivesCount: rankCounter };
  }

  function renderPositivosModal() {
    const { allEntries, totalPositivos, withPositivesCount } =
      buildPositivosRankingData();

    els.positivosBackendNote.hidden =
      state.hasServerRegistros || state.isSyncing || state.alumnos.length === 0;

    els.positivosModalSubtitle.textContent = `${getActiveCourseLabel()} · ${totalPositivos} positivo${totalPositivos === 1 ? '' : 's'} (${withPositivesCount} alumno${withPositivesCount === 1 ? '' : 's'})`;

    const query = state.positivosQuery;
    const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
    const includeCurso = state.selectedCourse === ALL_COURSES;

    let visible;
    if (tokens.length === 0) {
      visible = allEntries.filter((e) => e.count > 0);
    } else {
      visible = allEntries.filter(
        (e) =>
          matchesTokens(
            e._normNombre,
            e._words,
            e._normCurso,
            tokens,
            includeCurso
          ) > 0
      );
    }

    els.positivosRankingList.textContent = '';

    if (visible.length === 0) {
      const li = document.createElement('li');
      li.className = 'autocomplete-empty';
      li.textContent =
        tokens.length > 0
          ? `No se encontró ningún alumno con «${query}».`
          : 'Todavía no hay alumnos con positivos en este filtro.';
      els.positivosRankingList.appendChild(li);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const entry of visible) {
      const li = document.createElement('li');
      li.className = 'ranking-item';

      const left = document.createElement('div');
      left.className = 'ranking-left';

      const posEl = document.createElement('span');
      const rankClass =
        entry.rank === 1
          ? ' rank-1'
          : entry.rank === 2
            ? ' rank-2'
            : entry.rank === 3
              ? ' rank-3'
              : '';
      posEl.className = `ranking-pos${rankClass}`;
      posEl.textContent = entry.rank ? `#${entry.rank}` : '—';

      const meta = document.createElement('div');
      meta.className = 'ranking-meta';

      const nameNode = buildHighlightedTextNode(
        entry.nombre,
        query,
        'ranking-name'
      );
      meta.appendChild(nameNode);

      if (entry.curso) {
        const courseEl = document.createElement('div');
        courseEl.className = 'ranking-course';
        courseEl.textContent = entry.curso;
        meta.appendChild(courseEl);
      }

      left.append(posEl, meta);

      const right = document.createElement('div');
      right.className = 'ranking-right';

      const countEl = document.createElement('span');
      countEl.className = `ranking-count${entry.count === 0 ? ' is-zero' : ''}`;
      countEl.textContent = entry.count > 0 ? `+${entry.count}` : '0';
      right.appendChild(countEl);

      if (entry.count > 0) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-pos';
        removeBtn.textContent = '−1';
        removeBtn.title = `Quitar 1 positivo a ${entry.nombre}`;
        removeBtn.setAttribute('aria-label', `Quitar 1 positivo a ${entry.nombre}`);
        removeBtn.addEventListener('click', () => scheduleRemovePositive(entry));
        right.appendChild(removeBtn);
      }

      li.append(left, right);
      fragment.appendChild(li);
    }

    els.positivosRankingList.appendChild(fragment);
  }

  // =========================================================================
  // Modal de Castigos: Pendientes y Entregados
  // =========================================================================
  function openCastigosModal(initialTab = 'pendientes') {
    state.castigosTab = initialTab;
    state.castigosQuery = '';
    els.castigosSearchInput.value = '';
    els.castigosSearchClear.hidden = true;

    renderCastigosModal();
    els.castigosModal.hidden = false;
    syncBodyModalLock();
    els.castigosModalClose.focus({ preventScroll: true });
  }

  function closeCastigosModal() {
    els.castigosModal.hidden = true;
    state.castigosQuery = '';
    syncBodyModalLock();
  }

  function renderCastigosModal() {
    els.castigosBackendNote.hidden =
      state.hasServerRegistros || state.isSyncing || state.alumnos.length === 0;

    els.castigosModalSubtitle.textContent = getActiveCourseLabel();

    const pendientes = [];
    const entregados = [];

    for (const r of state.registros) {
      if (!matchesCourseFilter(r.curso)) continue;
      if (isPositiveType(r.tipo, r.puntos)) continue;

      if (r.estado === 'entregado') {
        entregados.push(r);
      } else {
        pendientes.push(r);
      }
    }

    pendientes.sort((a, b) => parseTimestamp(b.fecha) - parseTimestamp(a.fecha));
    entregados.sort(
      (a, b) =>
        (parseTimestamp(b.fecha_entrega) || parseTimestamp(b.fecha)) -
        (parseTimestamp(a.fecha_entrega) || parseTimestamp(a.fecha))
    );

    els.tabPendientesCount.textContent = `${pendientes.length}`;
    els.tabEntregadosCount.textContent = `${entregados.length}`;

    const isPendingTab = state.castigosTab === 'pendientes';
    els.tabCastigosPendientes.setAttribute(
      'aria-selected',
      isPendingTab ? 'true' : 'false'
    );
    els.tabCastigosEntregados.setAttribute(
      'aria-selected',
      isPendingTab ? 'false' : 'true'
    );

    const activeList = isPendingTab ? pendientes : entregados;
    const query = state.castigosQuery;
    const tokens = normalizeText(query).split(/\s+/).filter(Boolean);

    const filtered =
      tokens.length === 0
        ? activeList
        : activeList.filter((r) => {
            const haystack = normalizeText(
              `${r.alumno_nombre} ${r.motivo} ${r.curso} ${r.notas || ''}`
            );
            return tokens.every((tok) => haystack.includes(tok));
          });

    els.castigosList.textContent = '';

    if (filtered.length === 0) {
      const li = document.createElement('li');
      li.className = 'autocomplete-empty';
      if (tokens.length > 0) {
        li.textContent = `No hay castigos que coincidan con «${query}».`;
      } else if (isPendingTab) {
        li.textContent = 'No hay castigos pendientes. ¡Todo al día!';
      } else {
        li.textContent = 'Todavía no hay castigos marcados como entregados.';
      }
      els.castigosList.appendChild(li);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const r of filtered) {
      const li = document.createElement('li');
      li.className = `castigo-card ${isPendingTab ? 'castigo-card-pending' : 'castigo-card-delivered'}`;

      const mainArea = document.createElement('div');
      mainArea.className = 'castigo-main';
      mainArea.title = 'Pulsa para ver o editar notas';
      mainArea.addEventListener('click', () => openNotasModal(r));

      const top = document.createElement('div');
      top.className = 'castigo-top';

      const studentWrap = document.createElement('div');
      studentWrap.className = 'castigo-student';

      const nameEl = buildHighlightedTextNode(
        r.alumno_nombre || 'Alumno',
        query,
        'castigo-name'
      );

      const metaEl = document.createElement('div');
      metaEl.className = 'castigo-meta';
      const dateStr = formatShortDateTime(r.fecha);
      metaEl.textContent = [r.curso, dateStr].filter(Boolean).join(' · ');

      studentWrap.append(nameEl, metaEl);
      top.appendChild(studentWrap);

      const motivoEl = document.createElement('p');
      motivoEl.className = 'castigo-motivo';
      motivoEl.appendChild(
        buildHighlightedTextNode(r.motivo || 'Sin motivo', query, '')
      );

      mainArea.append(top, motivoEl);

      const hasNotes = Boolean(r.notas && r.notas.trim());
      if (hasNotes) {
        const notesPreview = document.createElement('div');
        notesPreview.className = 'castigo-notes-preview';

        const notesLabel = document.createElement('span');
        notesLabel.className = 'castigo-notes-label';
        notesLabel.textContent = 'Notas';

        const notesBody = buildHighlightedTextNode(r.notas.trim(), query, '');
        notesPreview.append(notesLabel, notesBody);
        mainArea.appendChild(notesPreview);
      }

      const footer = document.createElement('div');
      footer.className = 'castigo-footer';

      if (!isPendingTab) {
        const deliveredInfo = document.createElement('span');
        deliveredInfo.className = 'castigo-delivered-date';
        const deliveredStr = formatShortDateTime(r.fecha_entrega);
        deliveredInfo.textContent = deliveredStr
          ? `Entregado · ${deliveredStr}`
          : 'Entregado';
        footer.appendChild(deliveredInfo);
      }

      const actionsRow = document.createElement('div');
      actionsRow.className = 'castigo-actions';

      const notesBtn = document.createElement('button');
      notesBtn.type = 'button';
      notesBtn.className = `btn-notes${hasNotes ? ' has-notes' : ''}`;
      notesBtn.textContent = hasNotes ? '✎ Ver notas' : '✎ Notas';
      notesBtn.setAttribute(
        'aria-label',
        `Abrir notas del castigo de ${r.alumno_nombre}`
      );
      notesBtn.addEventListener('click', () => openNotasModal(r));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-delete-castigo';
      deleteBtn.textContent = 'Quitar';
      deleteBtn.setAttribute(
        'aria-label',
        `Quitar el castigo de ${r.alumno_nombre}`
      );
      deleteBtn.addEventListener('click', () => scheduleRemoveCastigo(r));

      actionsRow.append(notesBtn, deleteBtn);

      if (isPendingTab) {
        const deliverBtn = document.createElement('button');
        deliverBtn.type = 'button';
        deliverBtn.className = 'btn-deliver';
        deliverBtn.textContent = '✓ Entregar';
        deliverBtn.setAttribute(
          'aria-label',
          `Marcar como entregado el castigo de ${r.alumno_nombre}`
        );
        deliverBtn.addEventListener('click', () => scheduleDeliverCastigo(r));
        actionsRow.appendChild(deliverBtn);
      } else {
        const reopenBtn = document.createElement('button');
        reopenBtn.type = 'button';
        reopenBtn.className = 'btn-reopen';
        reopenBtn.textContent = 'Pendiente';
        reopenBtn.title = 'Devolver a castigos pendientes';
        reopenBtn.addEventListener('click', () => scheduleReopenCastigo(r));
        actionsRow.appendChild(reopenBtn);
      }

      footer.appendChild(actionsRow);

      li.append(mainArea, footer);
      fragment.appendChild(li);
    }

    els.castigosList.appendChild(fragment);
  }

  // =========================================================================
  // Modal de Notas de un castigo concreto
  // =========================================================================
  function openNotasModal(registro) {
    state.activeNotasRegistroId = registro.id;
    els.notasModalTitle.textContent = `Notas · ${registro.alumno_nombre || 'Alumno'}`;
    const dateStr = formatShortDateTime(registro.fecha);
    els.notasModalSubtitle.textContent = [registro.curso, dateStr]
      .filter(Boolean)
      .join(' · ');
    els.notasCastigoMotivo.textContent = registro.motivo || 'Sin motivo';
    els.notasTextarea.value = registro.notas || '';

    els.notasModal.hidden = false;
    syncBodyModalLock();

    requestAnimationFrame(() => {
      els.notasTextarea.focus();
      const len = els.notasTextarea.value.length;
      els.notasTextarea.setSelectionRange(len, len);
    });
  }

  function closeNotasModal() {
    els.notasModal.hidden = true;
    state.activeNotasRegistroId = null;
    syncBodyModalLock();
  }

  function saveNotasFromModal() {
    const id = state.activeNotasRegistroId;
    if (!id) {
      closeNotasModal();
      return;
    }

    const rec = state.registros.find((r) => r.id === id);
    if (!rec) {
      closeNotasModal();
      return;
    }

    const newNotas = els.notasTextarea.value.trim();
    if (newNotas === (rec.notas || '').trim()) {
      closeNotasModal();
      return;
    }

    rec.notas = newNotas;
    persistCurrentCache();
    refreshAllVisibleViews();
    vibrate(15);
    closeNotasModal();

    const payload = {
      accion: 'actualizar_notas',
      id: rec.id,
      alumno_id: rec.alumno_id,
      alumno_nombre: rec.alumno_nombre,
      curso: rec.curso,
      motivo: rec.motivo,
      notas: newNotas,
    };

    enqueueRecord(payload, {
      autoFlush: true,
      showOfflineToast: true,
    });
  }

  // =========================================================================
  // UI de Cola Offline
  // =========================================================================
  function renderQueueUI() {
    const count = state.queue.length;
    if (count === 0) {
      els.queueBanner.hidden = true;
      if (!els.queueModal.hidden) {
        closeQueueModal();
      }
      return;
    }

    els.queueBanner.hidden = false;
    els.queueBannerText.textContent =
      count === 1
        ? '1 registro pendiente de envío'
        : `${count} registros pendientes de envío`;

    if (!els.queueModal.hidden) {
      renderQueueModalList();
    }
  }

  function updateQueueButtons(busy) {
    els.queueRetryBtn.disabled = busy;
    els.queueRetryBtn.textContent = busy ? 'Enviando…' : 'Reintentar';
    els.queueModalRetry.disabled = busy;
    els.queueModalRetry.textContent = busy
      ? 'Enviando pendientes…'
      : 'Reintentar todos ahora';
  }

  function openQueueModal() {
    renderQueueModalList();
    els.queueModal.hidden = false;
    syncBodyModalLock();
    els.queueModalClose.focus({ preventScroll: true });
  }

  function closeQueueModal() {
    els.queueModal.hidden = true;
    syncBodyModalLock();
  }

  function renderQueueModalList() {
    els.queueList.textContent = '';
    const fragment = document.createDocumentFragment();

    for (const item of state.queue) {
      const p = item.payload;
      const accion = normalizeText(p.accion || 'crear');

      const li = document.createElement('li');
      li.className = 'queue-item';

      const meta = document.createElement('div');
      meta.className = 'queue-item-meta';

      const title = document.createElement('div');
      title.className = 'queue-item-title';
      title.textContent = p.curso
        ? `${p.alumno_nombre} (${p.curso})`
        : p.alumno_nombre || 'Registro';

      const sub = document.createElement('div');
      sub.className = 'queue-item-sub';

      const badgeSpan = document.createElement('span');
      let detailText = '';

      if (accion === 'quitar_positivo') {
        badgeSpan.className = 'queue-item-points-neg';
        badgeSpan.textContent = 'Quitar +1';
        detailText = ` · ${formatTime(item.createdAt)}`;
      } else if (accion === 'quitar_castigo') {
        badgeSpan.className = 'queue-item-points-neg';
        badgeSpan.textContent = 'Quitar castigo';
        detailText = ` · ${p.motivo || 'Castigo'} · ${formatTime(item.createdAt)}`;
      } else if (accion === 'actualizar_notas') {
        badgeSpan.className = 'queue-item-points-pos';
        badgeSpan.textContent = 'Notas';
        detailText = ` · ${p.motivo || 'Castigo'} · ${formatTime(item.createdAt)}`;
      } else if (accion === 'entregar_castigo') {
        badgeSpan.className = 'queue-item-points-pos';
        badgeSpan.textContent = 'Entregar';
        detailText = ` · ${p.motivo || 'Castigo'} · ${formatTime(item.createdAt)}`;
      } else if (accion === 'reabrir_castigo') {
        badgeSpan.className = 'queue-item-points-neg';
        badgeSpan.textContent = 'Reabrir';
        detailText = ` · ${p.motivo || 'Castigo'} · ${formatTime(item.createdAt)}`;
      } else {
        const pos = isPositiveType(p.tipo, p.puntos);
        badgeSpan.className = pos
          ? 'queue-item-points-pos'
          : 'queue-item-points-neg';
        badgeSpan.textContent = formatPoints(p.puntos, pos);
        detailText = ` · ${p.motivo} · ${formatTime(item.createdAt)}`;
      }

      sub.append(badgeSpan, document.createTextNode(detailText));
      meta.append(title, sub);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'queue-delete-btn';
      delBtn.title = 'Descartar este registro';
      delBtn.setAttribute('aria-label', `Descartar acción de ${p.alumno_nombre}`);
      delBtn.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      delBtn.addEventListener('click', () => {
        removeQueueItem(item.queueId);
      });

      li.append(meta, delBtn);
      fragment.appendChild(li);
    }

    els.queueList.appendChild(fragment);
  }

  // =========================================================================
  // Toasts
  // =========================================================================
  function createUndoToastElement({ tone, title, sub, durationMs, onUndo }) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.style.setProperty('--undo-ms', `${durationMs}ms`);
    toast.setAttribute('role', 'status');

    const body = document.createElement('div');
    body.className = 'toast-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;

    const subEl = document.createElement('div');
    subEl.className = 'toast-sub';
    subEl.textContent = sub;

    body.append(titleEl, subEl);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo-btn';
    undoBtn.textContent = 'Deshacer';
    undoBtn.addEventListener('click', onUndo);

    const progress = document.createElement('div');
    progress.className = 'toast-progress';
    progress.setAttribute('aria-hidden', 'true');

    toast.append(body, undoBtn, progress);
    els.toastContainer.appendChild(toast);

    return toast;
  }

  function showStatusToast({ tone = 'neutral', title, sub = '', duration = 2500 }) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.setAttribute('role', 'status');

    const body = document.createElement('div');
    body.className = 'toast-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    body.appendChild(titleEl);

    if (sub) {
      const subEl = document.createElement('div');
      subEl.className = 'toast-sub';
      subEl.textContent = sub;
      body.appendChild(subEl);
    }

    toast.appendChild(body);
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      dismissToastElement(toast);
    }, duration);
  }

  function dismissToastElement(toastEl) {
    if (!toastEl || !toastEl.isConnected || toastEl.dataset.leaving) return;
    toastEl.dataset.leaving = '1';
    toastEl.classList.add('toast-leaving');
    setTimeout(() => {
      toastEl.remove();
    }, 180);
  }

  // =========================================================================
  // Eventos
  // =========================================================================
  function bindEvents() {
    els.syncBtn.addEventListener('click', () => syncData({ silent: false }));
    els.themeBtn.addEventListener('click', toggleTheme);

    // Botones principales (+ / −) y botones inferiores (Ver positivos / Ver castigos)
    els.btnPositivo.addEventListener('click', () => openEntryModal('positivo'));
    els.btnCastigo.addEventListener('click', () => openEntryModal('castigo'));
    els.btnViewPositivos.addEventListener('click', openPositivosModal);
    els.btnViewCastigos.addEventListener('click', () =>
      openCastigosModal('pendientes')
    );

    // Modal de entrada
    els.entryModalClose.addEventListener('click', closeEntryModal);
    els.entryModal.addEventListener('click', (e) => {
      if (e.target === els.entryModal) closeEntryModal();
    });

    els.autocompleteInput.addEventListener('input', (e) => {
      state.entryQuery = e.target.value;
      state.entryActiveIndex = 0;
      els.autocompleteClear.hidden = state.entryQuery.length === 0;
      els.castigoError.hidden = true;
      updateAutocompleteMatches();
    });

    els.autocompleteClear.addEventListener('click', () => {
      state.entryQuery = '';
      state.entryActiveIndex = 0;
      els.autocompleteInput.value = '';
      els.autocompleteClear.hidden = true;
      updateAutocompleteMatches();
      els.autocompleteInput.focus();
    });

    els.autocompleteInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        if (state.entryMatches.length === 0) return;
        e.preventDefault();
        state.entryActiveIndex =
          (state.entryActiveIndex + 1) % state.entryMatches.length;
        renderAutocompleteList();
        scrollActiveOptionIntoView();
      } else if (e.key === 'ArrowUp') {
        if (state.entryMatches.length === 0) return;
        e.preventDefault();
        state.entryActiveIndex =
          (state.entryActiveIndex - 1 + state.entryMatches.length) %
          state.entryMatches.length;
        renderAutocompleteList();
        scrollActiveOptionIntoView();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const picked = state.entryMatches[state.entryActiveIndex];
        if (picked) {
          handleStudentPick(picked);
        }
      }
    });

    els.changeStudentBtn.addEventListener('click', clearSelectedStudent);

    els.castigoInput.addEventListener('input', () => {
      if (!els.castigoError.hidden) els.castigoError.hidden = true;
    });

    els.castigoInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitCastigo();
      }
    });

    els.entryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.entryMode === 'castigo') {
        submitCastigo();
      } else if (state.entryMatches[state.entryActiveIndex]) {
        handleStudentPick(state.entryMatches[state.entryActiveIndex]);
      }
    });

    // Modal de positivos y ranking
    els.positivosModalClose.addEventListener('click', closePositivosModal);
    els.positivosModal.addEventListener('click', (e) => {
      if (e.target === els.positivosModal) closePositivosModal();
    });
    els.positivosSearchInput.addEventListener('input', (e) => {
      state.positivosQuery = e.target.value;
      els.positivosSearchClear.hidden = state.positivosQuery.length === 0;
      renderPositivosModal();
    });
    els.positivosSearchClear.addEventListener('click', () => {
      state.positivosQuery = '';
      els.positivosSearchInput.value = '';
      els.positivosSearchClear.hidden = true;
      renderPositivosModal();
      els.positivosSearchInput.focus();
    });

    // Modal de castigos
    els.castigosModalClose.addEventListener('click', closeCastigosModal);
    els.castigosModal.addEventListener('click', (e) => {
      if (e.target === els.castigosModal) closeCastigosModal();
    });
    els.tabCastigosPendientes.addEventListener('click', () => {
      if (state.castigosTab === 'pendientes') return;
      state.castigosTab = 'pendientes';
      renderCastigosModal();
    });
    els.tabCastigosEntregados.addEventListener('click', () => {
      if (state.castigosTab === 'entregados') return;
      state.castigosTab = 'entregados';
      renderCastigosModal();
    });
    els.castigosSearchInput.addEventListener('input', (e) => {
      state.castigosQuery = e.target.value;
      els.castigosSearchClear.hidden = state.castigosQuery.length === 0;
      renderCastigosModal();
    });
    els.castigosSearchClear.addEventListener('click', () => {
      state.castigosQuery = '';
      els.castigosSearchInput.value = '';
      els.castigosSearchClear.hidden = true;
      renderCastigosModal();
      els.castigosSearchInput.focus();
    });

    // Modal de notas
    els.notasModalClose.addEventListener('click', closeNotasModal);
    els.notasCancelBtn.addEventListener('click', closeNotasModal);
    els.notasModal.addEventListener('click', (e) => {
      if (e.target === els.notasModal) closeNotasModal();
    });
    els.notasForm.addEventListener('submit', (e) => {
      e.preventDefault();
      saveNotasFromModal();
    });

    // Cola offline
    els.queueViewBtn.addEventListener('click', openQueueModal);
    els.queueRetryBtn.addEventListener('click', () =>
      flushQueue({ source: 'manual', showOfflineToast: true })
    );
    els.queueModalClose.addEventListener('click', closeQueueModal);
    els.queueModal.addEventListener('click', (e) => {
      if (e.target === els.queueModal) closeQueueModal();
    });
    els.queueModalRetry.addEventListener('click', () =>
      flushQueue({ source: 'manual', showOfflineToast: true })
    );

    // Atajos de teclado en PC
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!els.notasModal.hidden) closeNotasModal();
        else if (!els.entryModal.hidden) closeEntryModal();
        else if (!els.positivosModal.hidden) closePositivosModal();
        else if (!els.castigosModal.hidden) closeCastigosModal();
        else if (!els.queueModal.hidden) closeQueueModal();
        return;
      }

      const tag = document.activeElement?.tagName;
      if (!isAnyModalOpen() && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        if (e.key === '+' || e.key.toLowerCase() === 'p') {
          e.preventDefault();
          openEntryModal('positivo');
        } else if (e.key === '-' || e.key.toLowerCase() === 'c') {
          e.preventDefault();
          openEntryModal('castigo');
        }
      }
    });

    // Conectividad
    window.addEventListener('online', () => {
      updateSyncStatus();
      if (state.queue.length > 0) {
        flushQueue({ source: 'online', showOfflineToast: false });
      }
      if (state.alumnos.length === 0) {
        syncData({ silent: true });
      }
    });

    window.addEventListener('offline', () => {
      updateSyncStatus();
    });

    window.addEventListener('pagehide', () => {
      commitAllPendingUndosToStorage();
    });
  }

  function scrollActiveOptionIntoView() {
    const active = els.autocompleteList.querySelector('.is-active');
    if (active) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  // =========================================================================
  // Registro del Service Worker
  // =========================================================================
  function registerServiceWorker() {
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1')
    ) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
          console.warn('[Carillas 3000] Error registrando Service Worker:', err);
        });
      });
    }
  }

  // =========================================================================
  // Arranque
  // =========================================================================
  function init() {
    initTheme();
    bindEvents();
    loadQueue();

    const hasCache = loadCache();
    renderHome();
    updateSyncStatus();

    syncData({ silent: hasCache });

    if (state.queue.length > 0 && navigator.onLine) {
      flushQueue({ source: 'startup', showOfflineToast: false });
    }

    registerServiceWorker();
  }

  init();
})();
