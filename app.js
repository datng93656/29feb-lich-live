(() => {
  'use strict';

  const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxdOYe7FG-IAkmO71_w4a-Ju24qy64G87EM8bEgnPYvYqv4PBYhgg-QHz0dWgnJxBxv/exec';
  const STORAGE_MODEL_KEY = '29feb_live_selected_model_id';
  const STORAGE_GAS_URL_KEY = '29feb_live_gas_url';
  const STORAGE_LOCAL_CLAIMS_KEY = '29feb_live_local_claims_v1';
  const STORAGE_LOCAL_AUDIT_KEY = '29feb_live_local_audit_v1';
  const STORAGE_THEME_KEY = '29feb_live_theme';
  const WEB_ERA_START_DATE = '2026-12-05';
  const POLL_INTERVAL_MS = 15000;
  const UNDO_WINDOW_MS = 5000;

  const ALLOWED_HOST_IDS = new Set([77, 78, 79, 81, 83, 93]);
  const HOST_SHORT_ALIAS = {
    79: 'Hải Liên',
    81: 'Ngọc Ánh',
    78: 'Ngọc Hân',
    77: 'Hải Yến',
    83: 'Thu Trang',
    93: 'Minh Hằng',
  };
  const BOILERPLATE_TITLES = new Set([
    '',
    'săn sale áo xinh ❤️',
    'shopee live',
    'phiên shopee live',
    'phien shopee live',
  ]);

  const state = {
    models: [],
    shifts: [],
    auditLog: [],
    selectedModelId: null,
    filter: 'all',
    dateFilter: 'recent',
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
    updatedAt: '',
    isCloudMode: false,
    pendingShiftKey: null,
    pendingAction: 'claim',
    theme: 'light',
    busy: false,
    undoState: null,
  };

  const els = {
    metaThemeColor: document.getElementById('metaThemeColor'),
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    themeIconWrap: document.getElementById('themeIconWrap'),
    btnHistory: document.getElementById('btnHistory'),
    historyCountBadge: document.getElementById('historyCountBadge'),
    hostBarCard: document.getElementById('hostBarCard'),
    hostPillGrid: document.getElementById('hostPillGrid'),
    selectedHostStatus: document.getElementById('selectedHostStatus'),
    dateFilter: document.getElementById('dateFilter'),
    statusFilterRow: document.getElementById('statusFilterRow'),
    cntAll: document.getElementById('cntAll'),
    cntOpen: document.getElementById('cntOpen'),
    cntMine: document.getElementById('cntMine'),
    shiftContainer: document.getElementById('shiftContainer'),
    syncDot: document.getElementById('syncDot'),
    syncText: document.getElementById('syncText'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnSettings: document.getElementById('btnSettings'),
    claimModal: document.getElementById('claimModal'),
    modalTitle: document.getElementById('modalTitle'),
    modalDesc: document.getElementById('modalDesc'),
    overwriteWarn: document.getElementById('overwriteWarn'),
    overwriteWarnText: document.getElementById('overwriteWarnText'),
    coHostOptions: document.getElementById('coHostOptions'),
    replaceSubtext: document.getElementById('replaceSubtext'),
    cohostSubtext: document.getElementById('cohostSubtext'),
    noteWrap: document.getElementById('noteWrap'),
    claimNoteInput: document.getElementById('claimNoteInput'),
    btnModalCancel: document.getElementById('btnModalCancel'),
    btnModalConfirm: document.getElementById('btnModalConfirm'),
    historyModal: document.getElementById('historyModal'),
    btnHistoryClose: document.getElementById('btnHistoryClose'),
    historyList: document.getElementById('historyList'),
    settingsModal: document.getElementById('settingsModal'),
    gasUrlInput: document.getElementById('gasUrlInput'),
    btnSettingsClose: document.getElementById('btnSettingsClose'),
    btnSettingsSave: document.getElementById('btnSettingsSave'),
    btnExportLocal: document.getElementById('btnExportLocal'),
    toast: document.getElementById('toast'),
    toastText: document.getElementById('toastText'),
    btnToastUndo: document.getElementById('btnToastUndo'),
  };

  let toastTimer = null;

  const SUN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>';
  const MOON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';

  function showToast(message, undoPayload = null) {
    els.toastText.textContent = message;
    if (undoPayload) {
      state.undoState = undoPayload;
      els.btnToastUndo.classList.remove('hidden');
    } else {
      state.undoState = null;
      els.btnToastUndo.classList.add('hidden');
    }
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.undoState = null;
      els.toast.classList.add('hidden');
    }, undoPayload ? UNDO_WINDOW_MS : 2800);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function applyTheme(theme, persist = false) {
    const next = theme === 'dark' ? 'dark' : 'light';
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
    if (els.metaThemeColor) {
      els.metaThemeColor.setAttribute('content', next === 'dark' ? '#0d1017' : '#f6f4f1');
    }
    if (els.themeIconWrap) {
      els.themeIconWrap.innerHTML = next === 'dark' ? MOON_SVG : SUN_SVG;
    }
    if (persist) {
      try { localStorage.setItem(STORAGE_THEME_KEY, next); } catch (e) {}
    }
  }

  function initTheme() {
    let initial = 'light';
    try {
      const params = new URLSearchParams(window.location.search);
      const qTheme = params.get('theme');
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (qTheme === 'dark' || qTheme === 'light') initial = qTheme;
      else if (saved === 'dark' || saved === 'light') initial = saved;
      else if (sysDark) initial = 'dark';
    } catch (e) {}
    applyTheme(initial, false);
  }

  function isShopeeShift(s) {
    const plat = String((s && s.platform) || 'Shopee').trim().toLowerCase();
    const key = String((s && s.shiftKey) || '').trim().toLowerCase();
    return plat === 'shopee' && (!key || key.startsWith('shopee_'));
  }

  function filterShopeeModels(models) {
    return (models || []).filter(m => ALLOWED_HOST_IDS.has(Number(m.id)));
  }

  function filterShopeeShifts(shifts) {
    return (shifts || []).filter(isShopeeShift).map(s => ({
      ...s,
      platform: 'Shopee',
      assignedModels: (s.assignedModels || []).filter(m => ALLOWED_HOST_IDS.has(Number(m.id))),
    }));
  }

  function hostClass(id) {
    const num = Number(id);
    return ALLOWED_HOST_IDS.has(num) ? `host-${num}` : 'host-default';
  }

  function hostShortLabel(mOrId, fallbackName = '') {
    const id = typeof mOrId === 'object' ? Number(mOrId && mOrId.id) : Number(mOrId);
    if (HOST_SHORT_ALIAS[id]) return HOST_SHORT_ALIAS[id];
    const m = typeof mOrId === 'object' ? mOrId : state.models.find(x => Number(x.id) === id);
    if (m && m.shortName) return m.shortName;
    const raw = (m && m.name) || fallbackName || '';
    const parts = raw.trim().split(/\s+/).filter(Boolean);
    return parts.length >= 2 ? parts.slice(-2).join(' ') : raw;
  }

  function hostFullLabel(m) {
    if (!m) return '';
    if (m.displayName) return m.displayName;
    if (Number(m.id) === 79) return 'Lê Thị Liên (Hải Liên)';
    return m.name || '';
  }

  function formatDuration(minutes, isLive) {
    const m = Math.max(0, Number(minutes) || 0);
    if (isLive && m === 0) return 'Đang live';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0) return rem > 0 ? `${h}g${String(rem).padStart(2, '0')}p` : `${h}g`;
    return `${rem}p`;
  }

  function getTodayVnIso() {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const y = parts.find(p => p.type === 'year')?.value;
      const m = parts.find(p => p.type === 'month')?.value;
      const d = parts.find(p => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch (e) {}
    const vn = new Date(Date.now() + 7 * 3600 * 1000);
    return vn.toISOString().slice(0, 10);
  }

  function shiftIsoDate(iso, deltaDays) {
    const p = String(iso || '').split('-').map(Number);
    if (p.length !== 3) return iso;
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + deltaDays));
    return d.toISOString().slice(0, 10);
  }

  function formatDateHeading(isoDate) {
    const parts = String(isoDate || '').split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const days = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    const dd = String(parts[2]).padStart(2, '0');
    const mm = String(parts[1]).padStart(2, '0');
    const todayIso = getTodayVnIso();
    const yestIso = shiftIsoDate(todayIso, -1);
    const prefix = isoDate === todayIso ? 'Hôm nay · ' : (isoDate === yestIso ? 'Hôm qua · ' : '');
    return `${prefix}${days[d.getDay()]} ${dd}/${mm}`;
  }

  function formatClock(isoStr) {
    const m = String(isoStr || '').match(/T(\d{2}:\d{2})/);
    return m ? m[1] : '';
  }

  function formatAuditTimestamp(isoStr) {
    const m = String(isoStr || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
    if (!m) return isoStr || '';
    return `${m[4]} · ${m[3]}/${m[2]}`;
  }

  function formatShiftKeyLabel(shiftKey) {
    const m = String(shiftKey || '').match(/^shopee_(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})$/);
    if (!m) return shiftKey;
    return `${m[3]}/${m[2]} · ${m[4]}:${m[5]}`;
  }

  function getSelectedModel() {
    if (!state.selectedModelId) return null;
    return state.models.find(m => Number(m.id) === Number(state.selectedModelId)) || null;
  }

  function loadLocalOverrides() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_LOCAL_CLAIMS_KEY) || '{}');
    } catch (e) { return {}; }
  }

  function saveLocalOverrides(map) {
    try { localStorage.setItem(STORAGE_LOCAL_CLAIMS_KEY, JSON.stringify(map)); } catch (e) {}
  }

  function loadLocalAudit() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_LOCAL_AUDIT_KEY) || '[]');
    } catch (e) { return []; }
  }

  function pushLocalAudit(entry) {
    try {
      const arr = loadLocalAudit();
      arr.unshift(entry);
      localStorage.setItem(STORAGE_LOCAL_AUDIT_KEY, JSON.stringify(arr.slice(0, 30)));
    } catch (e) {}
  }

  function applyLocalOverrides(shifts) {
    const overrides = loadLocalOverrides();
    return shifts.map(s => {
      const ov = overrides[s.shiftKey];
      if (!ov) return s;
      const assigned = Array.isArray(ov.assignedModels) ? ov.assignedModels : s.assignedModels;
      return {
        ...s,
        assignedModels: assigned,
        status: assigned.length > 0 ? 'assigned' : 'unassigned',
        note: ov.note !== undefined ? ov.note : s.note,
        updatedAt: ov.updatedAt || s.updatedAt,
      };
    });
  }

  function resolveGasUrl(jsonDefaultUrl) {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('api') || '').trim();
    if (fromQuery) {
      localStorage.setItem(STORAGE_GAS_URL_KEY, fromQuery);
      return fromQuery;
    }
    const fromStorage = (localStorage.getItem(STORAGE_GAS_URL_KEY) || '').trim();
    return fromStorage || (jsonDefaultUrl || '').trim() || DEFAULT_APPS_SCRIPT_URL;
  }

  function updateSyncBadge(mode, text) {
    els.syncDot.className = 'sync-dot ' + (mode === 'live' ? 'live' : 'local');
    els.syncText.textContent = text;
  }

  async function fetchState(silent = false) {
    try {
      const gasUrl = resolveGasUrl(DEFAULT_APPS_SCRIPT_URL);
      state.appsScriptUrl = gasUrl;

      if (gasUrl) {
        const sep = gasUrl.includes('?') ? '&' : '?';
        const cloudResp = await fetch(gasUrl + sep + 'format=json&action=state&_t=' + Date.now(), {
          method: 'GET',
          credentials: 'omit',
          redirect: 'follow',
          cache: 'no-store',
        });
        const cloudData = await cloudResp.json();
        if (cloudData && cloudData.ok) {
          state.isCloudMode = true;
          state.models = filterShopeeModels(cloudData.models);
          state.shifts = filterShopeeShifts(cloudData.shifts);
          state.auditLog = Array.isArray(cloudData.auditLog) ? cloudData.auditLog : loadLocalAudit();
          state.updatedAt = cloudData.updatedAt || '';
          const hhmm = formatClock(state.updatedAt);
          updateSyncBadge('live', `Trực tiếp · ${state.shifts.length} ca · ${hhmm || 'vừa xong'}`);
          renderAll();
          if (!silent) showToast('Đã làm mới lịch ca Shopee.');
          return;
        }
      }

      const staticResp = await fetch('shifts.json?v=' + Date.now(), { cache: 'no-store' });
      const staticData = await staticResp.json();
      state.isCloudMode = false;
      state.models = filterShopeeModels(staticData.models);
      state.shifts = applyLocalOverrides(filterShopeeShifts(staticData.shifts));
      state.auditLog = loadLocalAudit();
      state.updatedAt = staticData.updatedAt || '';
      const hhmm = formatClock(state.updatedAt);
      updateSyncBadge('local', `Dự phòng · ${state.shifts.length} ca · ${hhmm || 'mới nhất'}`);
      renderAll();
      if (!silent) showToast('Đã tải danh sách ca Shopee.');
    } catch (err) {
      updateSyncBadge('local', 'Đang kết nối lại...');
      if (!silent) showToast('Lỗi tải lịch ca: ' + err.message);
    }
  }

  function renderHostPills() {
    const myId = Number(state.selectedModelId || 0);
    const selected = getSelectedModel();
    els.selectedHostStatus.textContent = selected ? `Đang chọn: ${hostFullLabel(selected)}` : 'Chưa chọn tên';

    els.hostPillGrid.innerHTML = state.models.map(m => {
      const id = Number(m.id);
      const active = myId === id;
      const cls = `host-pick-pill ${hostClass(id)}${active ? ' is-selected' : ''}`;
      return `
        <button type="button" class="${cls}" data-host-id="${id}" role="radio" aria-checked="${active}">
          ${active ? '<span class="host-pick-check" aria-hidden="true">✓</span>' : ''}
          <span>${escapeHtml(hostShortLabel(m))}</span>
        </button>
      `;
    }).join('');
  }

  function renderDateFilter() {
    const todayIso = getTodayVnIso();
    const yestIso = shiftIsoDate(todayIso, -1);
    const dates = [...new Set(state.shifts.map(s => s.date).filter(Boolean))].sort().reverse();
    const recentCount = state.shifts.filter(s =>
      (s.date || '') >= yestIso || ((s.date || '') >= WEB_ERA_START_DATE && (s.assignedModels || []).length === 0)
    ).length;
    const todayCount = state.shifts.filter(s => s.date === todayIso).length;
    const cur = state.dateFilter;

    els.dateFilter.innerHTML =
      `<option value="recent">Hôm nay &amp; gần đây (${recentCount})</option>` +
      `<option value="today">Chỉ hôm nay (${todayCount})</option>` +
      `<option value="7d">7 ngày qua (${dates.slice(0, 7).length} ngày)</option>` +
      `<option value="all">Tất cả (${dates.length} ngày)</option>`;

    dates.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = formatDateHeading(d);
      els.dateFilter.appendChild(opt);
    });

    if ([...els.dateFilter.options].some(o => o.value === cur)) {
      els.dateFilter.value = cur;
    } else {
      state.dateFilter = 'recent';
      els.dateFilter.value = 'recent';
    }
  }

  function getDateScopedShifts() {
    const todayIso = getTodayVnIso();
    const yestIso = shiftIsoDate(todayIso, -1);
    const weekIso = shiftIsoDate(todayIso, -6);
    return state.shifts.filter(s => {
      const d = s.date || '';
      if (state.dateFilter === 'recent') {
        return d >= yestIso || (d >= WEB_ERA_START_DATE && (s.assignedModels || []).length === 0);
      }
      if (state.dateFilter === 'today') return d === todayIso;
      if (state.dateFilter === '7d') return d >= weekIso;
      if (state.dateFilter !== 'all') return d === state.dateFilter;
      return true;
    });
  }

  function renderFilterCounts() {
    const myId = Number(state.selectedModelId || 0);
    const scoped = getDateScopedShifts();
    let open = 0;
    let mine = 0;
    scoped.forEach(s => {
      const list = s.assignedModels || [];
      if (list.length === 0) open++;
      if (myId && list.some(m => Number(m.id) === myId)) mine++;
    });
    els.cntAll.textContent = String(scoped.length);
    els.cntOpen.textContent = String(open);
    els.cntMine.textContent = String(mine);

    if (els.historyCountBadge) {
      const hLen = state.auditLog.length;
      els.historyCountBadge.textContent = String(hLen);
      els.historyCountBadge.classList.toggle('hidden', hLen === 0);
    }
  }

  function getFilteredShifts() {
    const myId = Number(state.selectedModelId || 0);
    return getDateScopedShifts().filter(s => {
      const list = s.assignedModels || [];
      if (state.filter === 'unassigned') return list.length === 0;
      if (state.filter === 'mine') return myId > 0 && list.some(m => Number(m.id) === myId);
      return true;
    });
  }

  function renderShiftRow(s, myId) {
    const assigned = s.assignedModels || [];
    const isMine = myId > 0 && assigned.some(m => Number(m.id) === myId);
    const isUnassigned = assigned.length === 0;
    const isLiveNow = Boolean(s.isLive || s.endTime === 'Đang live');

    const rowCls = isLiveNow
      ? 'shift-row is-live-now'
      : (isMine ? 'shift-row is-mine' : (isUnassigned ? 'shift-row is-unassigned' : 'shift-row is-claimed'));

    const timeLabel = isLiveNow
      ? `${escapeHtml(s.startTime)} – Đang live`
      : `${escapeHtml(s.startTime)} – ${escapeHtml(s.endTime)}`;

    const titleRaw = String(s.title || '').trim();
    const customTitle = !BOILERPLATE_TITLES.has(titleRaw.toLowerCase()) ? titleRaw : '';

    let rightHtml = '';
    if (isUnassigned) {
      rightHtml = `<button class="row-btn-claim" data-action="quick-claim" data-key="${escapeHtml(s.shiftKey)}" type="button">+ Nhận ca</button>`;
    } else if (isMine) {
      const chips = assigned.map(m => {
        const cls = Number(m.id) === myId ? `host-badge ${hostClass(m.id)} is-mine-badge` : `host-badge ${hostClass(m.id)}`;
        return `<span class="${cls}">${escapeHtml(hostShortLabel(m.id, m.name))}</span>`;
      }).join('');
      rightHtml = `
        ${chips}
        <button class="row-btn-ghost" data-action="edit-note" data-key="${escapeHtml(s.shiftKey)}" type="button" title="Ghi chú" aria-label="Ghi chú ca này">✎</button>
        <button class="row-btn-danger-sm" data-action="unclaim" data-key="${escapeHtml(s.shiftKey)}" type="button" title="Hủy nhầm tên" aria-label="Hủy nhầm tên">✕</button>
      `;
    } else {
      const chips = assigned.map(m => `<span class="host-badge ${hostClass(m.id)}">${escapeHtml(hostShortLabel(m.id, m.name))}</span>`).join('');
      rightHtml = `
        ${chips}
        <button class="row-btn-ghost" data-action="overwrite-guard" data-key="${escapeHtml(s.shiftKey)}" type="button">Đổi</button>
      `;
    }

    return `
      <article class="${rowCls}" data-shift-key="${escapeHtml(s.shiftKey)}">
        <div class="shift-main">
          <div class="shift-time-col">
            <div class="time-line">
              <span class="shift-clock">${timeLabel}</span>
              ${isLiveNow ? '<span class="live-badge"><span class="live-dot"></span>LIVE</span>' : ''}
            </div>
            <span class="shift-meta">${escapeHtml(s.slotLabel || 'Ca live')} · ${escapeHtml(formatDuration(s.durationMin, isLiveNow))}</span>
          </div>
          <div class="shift-right">${rightHtml}</div>
        </div>
        ${customTitle ? `<div class="shift-subline">${escapeHtml(customTitle)}</div>` : ''}
        ${s.note ? `<div class="shift-subline">Ghi chú: ${escapeHtml(s.note)}</div>` : ''}
      </article>
    `;
  }

  function renderShifts() {
    const todayIso = getTodayVnIso();
    const totalUnassignedEra = state.shifts.filter(
      s => (s.date || '') >= WEB_ERA_START_DATE && !s.isLive && (s.assignedModels || []).length === 0
    ).length;

    const list = getFilteredShifts();
    if (list.length === 0) {
      const extraBtn = state.dateFilter !== 'all'
        ? '<div class="empty-extra"><button type="button" class="btn-secondary" data-action="show-all-dates">Xem tất cả các ngày</button></div>'
        : '';
      els.shiftContainer.innerHTML = `<div class="empty-state">Không có ca Shopee Live nào khớp bộ lọc đang chọn.${extraBtn}</div>`;
      return;
    }

    const myId = Number(state.selectedModelId || 0);
    let html = '';

    if (totalUnassignedEra > 0 && state.filter !== 'unassigned') {
      html += `
        <button type="button" class="open-alert-banner" data-action="show-all-unassigned">
          <span>Có ${totalUnassignedEra} ca Shopee chưa điền tên mẫu</span>
          <span class="open-alert-cta">Điền ngay</span>
        </button>
      `;
    }

    const groups = new Map();
    list.forEach(s => {
      const d = s.date || 'Khác';
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(s);
    });

    const sortedDates = [...groups.keys()].sort().reverse();
    sortedDates.forEach(dateStr => {
      const items = [...groups.get(dateStr)].sort((a, b) => {
        const aOpen = (a.assignedModels || []).length === 0 ? 0 : 1;
        const bOpen = (b.assignedModels || []).length === 0 ? 0 : 1;
        if (dateStr === todayIso && aOpen !== bOpen) return aOpen - bOpen;
        return String(b.startTime || '').localeCompare(String(a.startTime || ''));
      });
      const openCount = items.filter(x => (x.assignedModels || []).length === 0).length;
      const sumText = openCount > 0 ? `${openCount} trống / ${items.length} ca` : `Đủ ${items.length}/${items.length} ca`;
      const sumCls = openCount > 0 ? 'day-summary has-open' : 'day-summary';

      html += `<section class="day-section">`;
      html += `<div class="day-head"><h2 class="day-title">${escapeHtml(formatDateHeading(dateStr))}</h2><span class="${sumCls}">${escapeHtml(sumText)}</span></div>`;
      html += `<div class="shift-list">`;
      items.forEach(s => { html += renderShiftRow(s, myId); });
      html += `</div></section>`;
    });

    els.shiftContainer.innerHTML = html;
  }

  function renderHistoryDrawer() {
    const items = state.auditLog || [];
    if (items.length === 0) {
      els.historyList.innerHTML = '<div class="empty-state">Chưa có nhật ký thay đổi gần đây.</div>';
      return;
    }
    els.historyList.innerHTML = items.map(it => {
      const isUnclaim = it.action === 'unclaim';
      const actText = isUnclaim ? '✕ Hủy ca' : '+ Nhận ca';
      const actCls = isUnclaim ? 'act-unclaim' : 'act-claim';
      const hCls = hostClass(it.modelId);
      const shortName = hostShortLabel(it.modelId, it.modelName);
      return `
        <div class="history-item">
          <div class="history-top">
            <span class="history-action-tag ${actCls}">${actText}</span>
            <span class="history-time">${escapeHtml(formatAuditTimestamp(it.timestamp))}</span>
          </div>
          <div class="history-body">
            <span class="host-badge ${hCls}">${escapeHtml(shortName)}</span>
            <span>${escapeHtml(formatShiftKeyLabel(it.shiftKey))}</span>
          </div>
          ${it.note ? `<div class="history-note">Ghi chú: ${escapeHtml(it.note)}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  function renderAll() {
    renderHostPills();
    renderDateFilter();
    renderFilterCounts();
    renderShifts();
  }

  function promptHostSelection() {
    showToast('Em chạm chọn tên của mình ở khung trên trước nhé!');
    if (els.hostBarCard) {
      els.hostBarCard.classList.remove('needs-attention');
      void els.hostBarCard.offsetWidth;
      els.hostBarCard.classList.add('needs-attention');
      els.hostBarCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function syncTapCardState() {
    const cards = els.coHostOptions.querySelectorAll('.tap-card');
    let selectedMode = 'replace';
    cards.forEach(card => {
      const radio = card.querySelector('input[type="radio"]');
      const checked = Boolean(radio && radio.checked);
      card.classList.toggle('is-selected', checked);
      if (checked && radio) selectedMode = radio.value;
    });
    if (state.pendingAction === 'claim' && !els.coHostOptions.classList.contains('hidden')) {
      els.btnModalConfirm.textContent = selectedMode === 'cohost'
        ? 'Xác nhận ghép live đôi'
        : 'Xác nhận đổi sang tên em';
    }
  }

  function openActionModal(action, shiftKey) {
    const model = getSelectedModel();
    if (!model) {
      promptHostSelection();
      return;
    }
    const shift = state.shifts.find(s => s.shiftKey === shiftKey);
    if (!shift) return;

    state.pendingShiftKey = shiftKey;
    state.pendingAction = action;
    const assigned = shift.assignedModels || [];
    const modelLabel = hostShortLabel(model);
    const timeStr = (shift.isLive || shift.endTime === 'Đang live')
      ? `${shift.startTime} – Đang live`
      : `${shift.startTime} – ${shift.endTime}`;

    if (action === 'unclaim') {
      els.modalTitle.textContent = 'Hủy nhầm tên khỏi ca này?';
      els.modalDesc.textContent = `Gỡ tên ${modelLabel} khỏi ca ${formatDateHeading(shift.date)} · ${timeStr}.`;
      els.overwriteWarn.classList.add('hidden');
      els.coHostOptions.classList.add('hidden');
      els.noteWrap.classList.add('hidden');
      els.btnModalConfirm.textContent = 'Xác nhận hủy nhầm tên';
      els.btnModalConfirm.className = 'btn-danger';
    } else if (action === 'edit-note') {
      els.modalTitle.textContent = 'Ghi chú ca Shopee Live';
      els.modalDesc.textContent = `${formatDateHeading(shift.date)} · ${timeStr} · ${modelLabel}`;
      els.claimNoteInput.value = shift.note || '';
      els.overwriteWarn.classList.add('hidden');
      els.coHostOptions.classList.add('hidden');
      els.noteWrap.classList.remove('hidden');
      els.btnModalConfirm.textContent = 'Lưu ghi chú';
      els.btnModalConfirm.className = 'btn-primary';
    } else {
      const currentNames = assigned.map(m => hostShortLabel(m.id, m.name)).join(', ');
      els.modalTitle.textContent = 'Xác nhận đổi hoặc ghép ca';
      els.modalDesc.textContent = `${formatDateHeading(shift.date)} · ${timeStr} · Tên em: ${modelLabel}`;
      els.overwriteWarnText.textContent = `Ca này đang ghi tên chị ${currentNames}. Hãy chọn đổi người hoặc ghép live đôi.`;
      els.overwriteWarn.classList.remove('hidden');
      els.claimNoteInput.value = shift.note || '';
      els.noteWrap.classList.remove('hidden');
      els.btnModalConfirm.className = 'btn-primary';
      if (els.replaceSubtext) els.replaceSubtext.textContent = `Thay ${currentNames} bằng ${modelLabel}`;
      if (els.cohostSubtext) els.cohostSubtext.textContent = `Giữ ${currentNames} và thêm ${modelLabel}`;
      els.coHostOptions.classList.remove('hidden');
      const replaceRadio = els.coHostOptions.querySelector('input[value="replace"]');
      if (replaceRadio) replaceRadio.checked = true;
      syncTapCardState();
    }
    els.claimModal.classList.remove('hidden');
  }

  function closeClaimModal() {
    state.pendingShiftKey = null;
    els.claimModal.classList.add('hidden');
  }

  async function submitAction(action, shiftKey, options = {}) {
    const model = getSelectedModel();
    if (!model) {
      promptHostSelection();
      return;
    }
    const shift = state.shifts.find(s => s.shiftKey === shiftKey);
    const timeLabel = shift ? `${shift.startTime}–${shift.endTime}` : '';
    const shortName = hostShortLabel(model);

    if (state.isCloudMode && state.appsScriptUrl) {
      if (state.busy) return;
      state.busy = true;
      els.btnModalConfirm.disabled = true;
      updateSyncBadge('local', action === 'claim' ? 'Đang lưu...' : 'Đang hủy...');
      try {
        const resp = await fetch(state.appsScriptUrl, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          body: JSON.stringify({
            action,
            shiftKey,
            modelId: model.id,
            modelName: model.name,
            coHost: Boolean(options.coHost),
            note: String(options.note || '').trim(),
          }),
        });
        const data = await resp.json();
        if (!data.ok) throw new Error(data.error || 'Không lưu được');

        if (Array.isArray(data.shifts)) state.shifts = filterShopeeShifts(data.shifts);
        if (Array.isArray(data.auditLog)) state.auditLog = data.auditLog;
        state.updatedAt = data.updatedAt || '';
        updateSyncBadge('live', `Trực tiếp · ${state.shifts.length} ca · ${formatClock(state.updatedAt) || 'vừa xong'}`);
        renderAll();

        if (options.isUndo) {
          showToast(`Đã hoàn tác ca ${timeLabel}`);
        } else if (action === 'unclaim') {
          showToast(`Đã hủy tên khỏi ca ${timeLabel}`);
        } else if (options.isNoteOnly) {
          showToast('Đã lưu ghi chú ca trực.');
        } else if (options.allowUndo) {
          showToast(`Đã nhận ca ${timeLabel} (${shortName})`, { shiftKey, modelId: model.id });
        } else {
          showToast(`Đã cập nhật ca cho ${shortName}`);
        }
      } catch (err) {
        updateSyncBadge('local', 'Lỗi lưu · Chạm Làm mới');
        showToast('Lỗi đồng bộ: ' + err.message);
      } finally {
        state.busy = false;
        els.btnModalConfirm.disabled = false;
      }
      return;
    }

    if (!shift) return;
    let assigned = Array.isArray(shift.assignedModels) ? [...shift.assignedModels] : [];
    if (action === 'claim') {
      const exists = assigned.some(m => Number(m.id) === Number(model.id));
      if (!exists) {
        if (options.coHost || assigned.length === 0) assigned.push({ id: model.id, name: model.name });
        else assigned = [{ id: model.id, name: model.name }];
      }
    } else if (action === 'unclaim') {
      assigned = assigned.filter(m => Number(m.id) !== Number(model.id));
    }

    const nowIso = new Date().toISOString();
    const overrides = loadLocalOverrides();
    overrides[shiftKey] = {
      assignedModels: assigned,
      note: action === 'claim' ? String(options.note || '').trim() : (assigned.length === 0 ? '' : (shift.note || '')),
      updatedAt: nowIso,
    };
    saveLocalOverrides(overrides);

    shift.assignedModels = assigned;
    shift.status = assigned.length > 0 ? 'assigned' : 'unassigned';
    if (action === 'claim') shift.note = String(options.note || '').trim();
    else if (assigned.length === 0) shift.note = '';
    shift.updatedAt = nowIso;

    pushLocalAudit({
      timestamp: nowIso,
      action,
      shiftKey,
      modelId: model.id,
      modelName: model.name,
      note: String(options.note || '').trim(),
    });
    state.auditLog = loadLocalAudit();
    renderAll();

    if (options.isUndo) showToast(`Đã hoàn tác ca ${timeLabel}`);
    else if (options.allowUndo) showToast(`Đã nhận ca ${timeLabel} (${shortName})`, { shiftKey, modelId: model.id });
    else showToast(action === 'claim' ? `Đã lưu tạm ca cho ${shortName}` : 'Đã gỡ tên khỏi ca.');
  }

  function exportLocalJson() {
    const payload = {
      shop: '29feb.closet',
      platform: 'Shopee',
      exportedAt: new Date().toISOString(),
      models: state.models,
      shifts: state.shifts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lich_live_shopee_29feb.json';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Đã tải tệp JSON lịch Shopee Live.');
  }

  function bindEvents() {
    if (els.btnThemeToggle) {
      els.btnThemeToggle.addEventListener('click', () => {
        applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
      });
    }

    els.hostPillGrid.addEventListener('click', e => {
      const btn = e.target.closest('button[data-host-id]');
      if (!btn) return;
      const nextId = Number(btn.getAttribute('data-host-id'));
      state.selectedModelId = nextId;
      try { localStorage.setItem(STORAGE_MODEL_KEY, String(nextId)); } catch (err) {}
      renderHostPills();
      renderFilterCounts();
      renderShifts();
    });

    els.statusFilterRow.addEventListener('click', e => {
      const btn = e.target.closest('button[data-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-filter') || 'all';
      els.statusFilterRow.querySelectorAll('.seg-btn').forEach(c => c.classList.toggle('active', c === btn));
      renderShifts();
    });

    els.dateFilter.addEventListener('change', () => {
      state.dateFilter = els.dateFilter.value || 'recent';
      renderFilterCounts();
      renderShifts();
    });

    els.shiftContainer.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'show-all-dates') {
        state.dateFilter = 'all';
        els.dateFilter.value = 'all';
        renderFilterCounts();
        renderShifts();
        return;
      }
      if (action === 'show-all-unassigned') {
        state.dateFilter = 'all';
        state.filter = 'unassigned';
        els.dateFilter.value = 'all';
        els.statusFilterRow.querySelectorAll('.seg-btn').forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-filter') === 'unassigned');
        });
        renderFilterCounts();
        renderShifts();
        return;
      }
      const shiftKey = btn.getAttribute('data-key');
      if (action === 'quick-claim') {
        await submitAction('claim', shiftKey, { coHost: false, note: '', allowUndo: true });
        return;
      }
      if (action === 'overwrite-guard') {
        openActionModal('claim', shiftKey);
        return;
      }
      if (action === 'unclaim' || action === 'edit-note') {
        openActionModal(action, shiftKey);
      }
    });

    els.btnToastUndo.addEventListener('click', async () => {
      const u = state.undoState;
      if (!u) return;
      state.undoState = null;
      clearTimeout(toastTimer);
      els.toast.classList.add('hidden');
      await submitAction('unclaim', u.shiftKey, { isUndo: true });
    });

    els.coHostOptions.addEventListener('change', syncTapCardState);
    els.btnRefresh.addEventListener('click', () => fetchState(false));

    els.btnModalCancel.addEventListener('click', closeClaimModal);
    els.claimModal.addEventListener('click', e => {
      if (e.target === els.claimModal) closeClaimModal();
    });

    els.btnModalConfirm.addEventListener('click', async () => {
      const key = state.pendingShiftKey;
      const action = state.pendingAction;
      if (!key) return;
      const note = els.claimNoteInput.value.trim();

      if (action === 'unclaim') {
        closeClaimModal();
        await submitAction('unclaim', key);
        return;
      }
      if (action === 'edit-note') {
        closeClaimModal();
        await submitAction('claim', key, { coHost: true, note, isNoteOnly: true });
        return;
      }
      const modeEl = els.coHostOptions.querySelector('input[name="claimMode"]:checked');
      const coHost = !els.coHostOptions.classList.contains('hidden') && modeEl && modeEl.value === 'cohost';
      closeClaimModal();
      await submitAction('claim', key, { coHost, note });
    });

    els.btnHistory.addEventListener('click', () => {
      renderHistoryDrawer();
      els.historyModal.classList.remove('hidden');
    });
    els.btnHistoryClose.addEventListener('click', () => els.historyModal.classList.add('hidden'));
    els.historyModal.addEventListener('click', e => {
      if (e.target === els.historyModal) els.historyModal.classList.add('hidden');
    });

    if (els.btnSettings) {
      els.btnSettings.addEventListener('click', () => {
        els.gasUrlInput.value = state.appsScriptUrl || '';
        els.settingsModal.classList.remove('hidden');
      });
    }
    els.btnSettingsClose.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
    els.settingsModal.addEventListener('click', e => {
      if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
    });
    els.btnSettingsSave.addEventListener('click', () => {
      const url = els.gasUrlInput.value.trim();
      if (url) localStorage.setItem(STORAGE_GAS_URL_KEY, url);
      else localStorage.removeItem(STORAGE_GAS_URL_KEY);
      els.settingsModal.classList.add('hidden');
      fetchState(false);
    });
    els.btnExportLocal.addEventListener('click', exportLocalJson);
  }

  function init() {
    initTheme();
    const params = new URLSearchParams(window.location.search);
    if (params.get('admin') === '1' && els.btnSettings) {
      els.btnSettings.classList.remove('hidden');
    }
    const savedId = localStorage.getItem(STORAGE_MODEL_KEY);
    if (savedId && ALLOWED_HOST_IDS.has(Number(savedId))) {
      state.selectedModelId = Number(savedId);
    } else if (savedId) {
      localStorage.removeItem(STORAGE_MODEL_KEY);
    }
    bindEvents();
    fetchState(true);
    state.pollTimer = setInterval(() => {
      if (!document.hidden && state.isCloudMode && !state.busy) {
        fetchState(true);
      }
    }, POLL_INTERVAL_MS);
  }

  init();
})();
