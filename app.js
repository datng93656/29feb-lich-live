(() => {
  'use strict';

  const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxdOYe7FG-IAkmO71_w4a-Ju24qy64G87EM8bEgnPYvYqv4PBYhgg-QHz0dWgnJxBxv/exec';
  const STORAGE_MODEL_KEY = '29feb_live_selected_model_id';
  const STORAGE_GAS_URL_KEY = '29feb_live_gas_url';
  const STORAGE_LOCAL_CLAIMS_KEY = '29feb_live_local_claims_v1';
  const STORAGE_THEME_KEY = '29feb_live_theme';
  const WEB_ERA_START_DATE = '2026-12-05';
  const POLL_INTERVAL_MS = 15000;

  const state = {
    models: [],
    shifts: [],
    selectedModelId: null,
    filter: 'all',
    dateFilter: 'upcoming',
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
    updatedAt: '',
    isCloudMode: false,
    pendingShiftKey: null,
    pendingAction: 'claim',
    theme: 'light',
    pollTimer: null,
  };

  const els = {
    metaThemeColor: document.getElementById('metaThemeColor'),
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    themeIcon: document.getElementById('themeIcon'),
    themeLabel: document.getElementById('themeLabel'),
    modelSelect: document.getElementById('modelSelect'),
    dateFilter: document.getElementById('dateFilter'),
    statusFilterRow: document.getElementById('statusFilterRow'),
    shiftContainer: document.getElementById('shiftContainer'),
    syncDot: document.getElementById('syncDot'),
    syncText: document.getElementById('syncText'),
    statUnassigned: document.getElementById('statUnassigned'),
    statAssigned: document.getElementById('statAssigned'),
    statMine: document.getElementById('statMine'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnIslandRefresh: document.getElementById('btnIslandRefresh'),
    btnSettings: document.getElementById('btnSettings'),
    claimModal: document.getElementById('claimModal'),
    modalTitle: document.getElementById('modalTitle'),
    modalDesc: document.getElementById('modalDesc'),
    coHostOptions: document.getElementById('coHostOptions'),
    replaceSubtext: document.getElementById('replaceSubtext'),
    cohostSubtext: document.getElementById('cohostSubtext'),
    noteWrap: document.getElementById('noteWrap'),
    claimNoteInput: document.getElementById('claimNoteInput'),
    btnModalCancel: document.getElementById('btnModalCancel'),
    btnModalConfirm: document.getElementById('btnModalConfirm'),
    settingsModal: document.getElementById('settingsModal'),
    gasUrlInput: document.getElementById('gasUrlInput'),
    btnSettingsClose: document.getElementById('btnSettingsClose'),
    btnSettingsSave: document.getElementById('btnSettingsSave'),
    btnExportLocal: document.getElementById('btnExportLocal'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2800);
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
      els.metaThemeColor.setAttribute('content', next === 'dark' ? '#070911' : '#f5f1f8');
    }
    if (els.themeIcon && els.themeLabel) {
      els.themeIcon.textContent = next === 'dark' ? '🌙' : '☀️';
      els.themeLabel.textContent = next === 'dark' ? 'Tối' : 'Sáng';
    }
    if (persist) {
      try {
        localStorage.setItem(STORAGE_THEME_KEY, next);
      } catch (e) {}
    }
  }

  function initTheme() {
    let initial = 'light';
    try {
      const params = new URLSearchParams(window.location.search);
      const qTheme = params.get('theme');
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (qTheme === 'dark' || qTheme === 'light') {
        initial = qTheme;
      } else if (saved === 'dark' || saved === 'light') {
        initial = saved;
      } else if (sysDark) {
        initial = 'dark';
      }
    } catch (e) {}
    applyTheme(initial, false);
  }

  function formatDuration(minutes, isLive) {
    const m = Math.max(0, Number(minutes) || 0);
    if (isLive && m === 0) return 'Đang diễn ra';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    const base = h > 0 ? (rem > 0 ? `${h}g ${rem}p` : `${h}g 00p`) : `${rem} phút`;
    return isLive ? `${base} (đang live)` : base;
  }

  function formatDateHeading(isoDate) {
    const parts = String(isoDate || '').split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const days = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    const dd = String(parts[2]).padStart(2, '0');
    const mm = String(parts[1]).padStart(2, '0');
    return `${days[d.getDay()]} · ${dd}/${mm}/${parts[0]}`;
  }

  function formatClock(isoStr) {
    if (!isoStr) return '';
    const m = String(isoStr).match(/T(\d{2}:\d{2})/);
    return m ? m[1] : '';
  }

  function modelDisplayLabel(m) {
    if (!m) return '';
    if (m.displayName) return m.displayName;
    if (Number(m.id) === 79) return 'Lê Thị Liên (Hải Liên)';
    return m.name || '';
  }

  function getSelectedModel() {
    if (!state.selectedModelId) return null;
    return state.models.find(m => Number(m.id) === Number(state.selectedModelId)) || null;
  }

  function loadLocalOverrides() {
    try {
      const raw = localStorage.getItem(STORAGE_LOCAL_CLAIMS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveLocalOverrides(map) {
    try {
      localStorage.setItem(STORAGE_LOCAL_CLAIMS_KEY, JSON.stringify(map));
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
          state.models = Array.isArray(cloudData.models) ? cloudData.models : [];
          state.shifts = Array.isArray(cloudData.shifts) ? cloudData.shifts : [];
          state.updatedAt = cloudData.updatedAt || '';
          const hhmm = formatClock(state.updatedAt);
          updateSyncBadge('live', `Trực tiếp · ${state.shifts.length} ca · ${hhmm || 'vừa xong'}`);
          renderAll();
          if (!silent) showToast('Đã làm mới lịch ca trực tiếp.');
          return;
        }
      }

      const staticResp = await fetch('shifts.json?v=' + Date.now(), { cache: 'no-store' });
      const staticData = await staticResp.json();
      state.isCloudMode = false;
      state.models = staticData.models || [];
      state.shifts = applyLocalOverrides(staticData.shifts || []);
      state.updatedAt = staticData.updatedAt || '';
      const hhmm = formatClock(state.updatedAt);
      updateSyncBadge('local', `Dự phòng · ${state.shifts.length} ca · ${hhmm || 'mới nhất'}`);
      renderAll();
      if (!silent) showToast('Đã tải danh sách ca live.');
    } catch (err) {
      updateSyncBadge('local', 'Đang kết nối lại... Chạm Làm mới.');
      if (!silent) showToast('Lỗi tải lịch ca: ' + err.message);
    }
  }

  function renderModelSelect() {
    const prev = state.selectedModelId;
    els.modelSelect.innerHTML = '<option value="">-- Chọn tên trong danh sách 10 mẫu --</option>';
    state.models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = String(m.id);
      opt.textContent = modelDisplayLabel(m);
      if (prev && Number(prev) === Number(m.id)) {
        opt.selected = true;
      }
      els.modelSelect.appendChild(opt);
    });
  }

  function renderDateFilter() {
    const todayIso = getTodayVnIso();
    const dates = [...new Set(state.shifts.map(s => s.date).filter(Boolean))].sort().reverse();
    const upcomingCount = state.shifts.filter(s => (s.date || '') >= todayIso).length;
    const cur = state.dateFilter;
    els.dateFilter.innerHTML =
      `<option value="upcoming">Từ hôm nay trở đi (${upcomingCount} ca)</option>` +
      `<option value="all">Tất cả các ngày (${dates.length} ngày)</option>`;
    dates.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = formatDateHeading(d);
      els.dateFilter.appendChild(opt);
    });
    if ([...els.dateFilter.options].some(o => o.value === cur)) {
      els.dateFilter.value = cur;
    } else {
      state.dateFilter = 'upcoming';
      els.dateFilter.value = 'upcoming';
    }
  }

  function getDateScopedShifts() {
    const todayIso = getTodayVnIso();
    return state.shifts.filter(s => {
      if (state.dateFilter === 'upcoming') return (s.date || '') >= todayIso;
      if (state.dateFilter !== 'all' && s.date !== state.dateFilter) return false;
      return true;
    });
  }

  function renderStats() {
    const myId = Number(state.selectedModelId || 0);
    const scoped = getDateScopedShifts();
    let unassigned = 0;
    let assigned = 0;
    let mine = 0;
    scoped.forEach(s => {
      const list = s.assignedModels || [];
      if (list.length === 0) unassigned++;
      else assigned++;
      if (myId && list.some(m => Number(m.id) === myId)) mine++;
    });
    els.statUnassigned.textContent = String(unassigned);
    els.statAssigned.textContent = String(assigned);
    els.statMine.textContent = String(mine);
  }

  function getFilteredShifts() {
    const myId = Number(state.selectedModelId || 0);
    return getDateScopedShifts().filter(s => {
      const list = s.assignedModels || [];
      if (state.filter === 'unassigned') return list.length === 0;
      if (state.filter === 'mine') return myId > 0 && list.some(m => Number(m.id) === myId);
      if (state.filter === 'shopee') return String(s.platform || '').toLowerCase() === 'shopee';
      if (state.filter === 'tiktok') return String(s.platform || '').toLowerCase() === 'tiktok';
      return true;
    });
  }

  function renderShiftCard(s, myId, showDateSubline) {
    const assigned = s.assignedModels || [];
    const isMine = myId > 0 && assigned.some(m => Number(m.id) === myId);
    const isUnassigned = assigned.length === 0;
    const isLiveNow = Boolean(s.isLive || s.endTime === 'Đang live');
    const platLow = String(s.platform || 'Shopee').toLowerCase();
    const platCls = platLow === 'tiktok' ? 'plat-tiktok' : 'plat-shopee';
    const cardCls = isMine
      ? 'shift-card glass-surface is-mine'
      : (isLiveNow ? 'shift-card glass-surface is-live-now' : (isUnassigned ? 'shift-card glass-surface is-unassigned' : 'shift-card glass-surface'));

    const assignedHtml = isUnassigned
      ? `<span class="unassigned-pill">Chưa có mẫu nhận ca</span>`
      : assigned.map(m => {
          const cls = Number(m.id) === myId ? 'model-chip mine' : 'model-chip';
          const fullObj = state.models.find(x => Number(x.id) === Number(m.id));
          return `<span class="${cls}">${escapeHtml(fullObj ? modelDisplayLabel(fullObj) : m.name)}</span>`;
        }).join('');

    let actionHtml = '';
    if (isMine) {
      actionHtml = `
        <button class="btn-glass-danger" data-action="unclaim" data-key="${escapeHtml(s.shiftKey)}" type="button">✕ Hủy nhầm tên</button>
        <button class="btn-glass-secondary btn-note-compact" data-action="edit-note" data-key="${escapeHtml(s.shiftKey)}" type="button">✎ Ghi chú</button>
      `;
    } else if (isUnassigned) {
      actionHtml = `<button class="btn-glass-primary" data-action="claim" data-key="${escapeHtml(s.shiftKey)}" type="button">✓ Nhận ca này</button>`;
    } else {
      actionHtml = `<button class="btn-glass-secondary" data-action="claim" data-key="${escapeHtml(s.shiftKey)}" type="button">⇄ Đổi người trực / Ghép đôi</button>`;
    }

    const timeLabel = isLiveNow
      ? `${escapeHtml(s.startTime)} – Đang live`
      : `${escapeHtml(s.startTime)} – ${escapeHtml(s.endTime)}`;

    return `
      <article class="${cardCls}" data-shift-key="${escapeHtml(s.shiftKey)}">
        <span class="glass-sheen" aria-hidden="true"></span>
        <span class="glass-rim" aria-hidden="true"></span>
        <div class="card-top">
          <div class="time-block">
            <span class="time-range">${timeLabel}</span>
            ${isLiveNow ? '<span class="live-pill"><span class="live-dot"></span>Đang live</span>' : `<span class="duration-pill">${escapeHtml(formatDuration(s.durationMin, false))}</span>`}
          </div>
          <div class="badge-row">
            <span class="slot-tag">${escapeHtml(s.slotLabel || 'Ca live')}</span>
            <span class="plat-badge ${platCls}">${escapeHtml(s.platform || 'Shopee')}</span>
          </div>
        </div>
        ${showDateSubline ? `<p class="date-subline">${escapeHtml(formatDateHeading(s.date))}</p>` : ''}
        <p class="shift-title">${escapeHtml(s.title || 'Phiên livestream 29feb.closet')}</p>
        <div class="assigned-row">${assignedHtml}</div>
        ${s.note ? `<p class="shift-note">Ghi chú: ${escapeHtml(s.note)}</p>` : ''}
        <div class="card-actions">${actionHtml}</div>
      </article>
    `;
  }

  function renderShifts() {
    const todayIso = getTodayVnIso();
    const earlierUnassigned = state.dateFilter === 'upcoming'
      ? state.shifts.filter(s => (s.date || '') >= WEB_ERA_START_DATE && (s.date || '') < todayIso && (s.assignedModels || []).length === 0).length
      : 0;

    const list = getFilteredShifts();
    if (list.length === 0) {
      const extraBtn = state.dateFilter === 'upcoming'
        ? '<div class="empty-extra"><button type="button" class="btn-glass-secondary" data-action="show-all-dates">Xem tất cả các ngày trước đó</button></div>'
        : '';
      els.shiftContainer.innerHTML = `<div class="empty-state glass-surface"><span class="glass-rim" aria-hidden="true"></span><span>Không có ca live nào khớp bộ lọc đang chọn.</span>${extraBtn}</div>`;
      return;
    }

    const myId = Number(state.selectedModelId || 0);
    let html = '';

    if (earlierUnassigned > 0 && (state.filter === 'all' || state.filter === 'unassigned')) {
      html += `
        <button type="button" class="prev-open-banner glass-surface" data-action="show-all-unassigned">
          <span class="glass-rim" aria-hidden="true"></span>
          <span class="prev-open-text">⏳ Còn ${earlierUnassigned} ca ngày trước chưa điền tên</span>
          <span class="prev-open-cta">Xem ngay</span>
        </button>
      `;
    }

    let remainder = list;
    if (state.filter === 'all' || state.filter === 'shopee' || state.filter === 'tiktok') {
      const pinned = list.filter(s => (s.assignedModels || []).length === 0);
      if (pinned.length > 0) {
        html += `<section class="day-group" id="pinnedUnassignedGroup">`;
        html += `<div class="priority-banner glass-surface"><span class="glass-rim" aria-hidden="true"></span><h2 class="priority-title">Ưu tiên · Ca chờ điền tên</h2><span class="priority-badge">${pinned.length} ca trống</span></div>`;
        pinned.forEach(s => { html += renderShiftCard(s, myId, true); });
        html += `</section>`;
        remainder = list.filter(s => (s.assignedModels || []).length > 0);
      }
    }

    const groups = new Map();
    remainder.forEach(s => {
      const d = s.date || 'Khác';
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(s);
    });

    groups.forEach((items, dateStr) => {
      const openCount = items.filter(x => (x.assignedModels || []).length === 0).length;
      const badgeText = openCount > 0 ? `${openCount} ca chờ điền tên` : `${items.length} ca đã đủ`;
      html += `<section class="day-group">`;
      html += `<div class="day-header"><h2 class="day-title">${escapeHtml(formatDateHeading(dateStr))}</h2><span class="day-badge">${escapeHtml(badgeText)}</span></div>`;
      items.forEach(s => { html += renderShiftCard(s, myId, false); });
      html += `</section>`;
    });

    els.shiftContainer.innerHTML = html;
  }

  function renderAll() {
    renderModelSelect();
    renderDateFilter();
    renderStats();
    renderShifts();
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
        ? '👯‍♀️ Xác nhận ghép live đôi'
        : '🔄 Xác nhận đổi sang tên em';
    }
  }

  function openActionModal(action, shiftKey) {
    const model = getSelectedModel();
    if (!model) {
      showToast('Em hãy chọn tên của mình ở ô phía trên trước nhé!');
      els.modelSelect.focus();
      return;
    }
    const shift = state.shifts.find(s => s.shiftKey === shiftKey);
    if (!shift) return;

    state.pendingShiftKey = shiftKey;
    state.pendingAction = action;
    const assigned = shift.assignedModels || [];
    const modelLabel = modelDisplayLabel(model);
    const timeStr = (shift.isLive || shift.endTime === 'Đang live')
      ? `${shift.startTime} – Đang live`
      : `${shift.startTime} – ${shift.endTime}`;

    if (action === 'unclaim') {
      els.modalTitle.textContent = 'Hủy nhầm tên khỏi ca này?';
      els.modalDesc.textContent = `Gỡ tên ${modelLabel} khỏi ca ${shift.platform} · ${formatDateHeading(shift.date)} · ${timeStr}. Sau khi hủy, chị khác có thể nhận lại ca ngay.`;
      els.coHostOptions.classList.add('hidden');
      els.noteWrap.classList.add('hidden');
      els.btnModalConfirm.textContent = '✕ Xác nhận hủy nhầm tên';
      els.btnModalConfirm.className = 'btn-glass-danger';
    } else if (action === 'edit-note') {
      els.modalTitle.textContent = 'Ghi chú ca live';
      els.modalDesc.textContent = `${shift.platform} · ${formatDateHeading(shift.date)} · ${timeStr} · Ca của ${modelLabel}`;
      els.claimNoteInput.value = shift.note || '';
      els.coHostOptions.classList.add('hidden');
      els.noteWrap.classList.remove('hidden');
      els.btnModalConfirm.textContent = '✓ Lưu ghi chú';
      els.btnModalConfirm.className = 'btn-glass-primary';
    } else {
      const hasOther = assigned.length > 0;
      els.modalTitle.textContent = hasOther ? 'Đổi người trực hoặc ghép đôi' : 'Xác nhận nhận ca live';
      els.modalDesc.textContent = `${shift.platform} · ${formatDateHeading(shift.date)} · ${timeStr} · Tên chọn: ${modelLabel}`;
      els.claimNoteInput.value = shift.note || '';
      els.noteWrap.classList.remove('hidden');
      els.btnModalConfirm.className = 'btn-glass-primary';

      if (hasOther) {
        const currentNames = assigned.map(m => m.name).join(', ');
        if (els.replaceSubtext) {
          els.replaceSubtext.textContent = `Thay ${currentNames} bằng ${model.shortName || modelLabel}`;
        }
        if (els.cohostSubtext) {
          els.cohostSubtext.textContent = `Giữ ${currentNames} và thêm ${model.shortName || modelLabel}`;
        }
        els.coHostOptions.classList.remove('hidden');
        const replaceRadio = els.coHostOptions.querySelector('input[value="replace"]');
        if (replaceRadio) replaceRadio.checked = true;
        syncTapCardState();
      } else {
        els.coHostOptions.classList.add('hidden');
        els.btnModalConfirm.textContent = '✓ Xác nhận nhận ca';
      }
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
      showToast('Vui lòng chọn tên của em trước.');
      return;
    }

    if (state.isCloudMode && state.appsScriptUrl) {
      try {
        els.btnModalConfirm.disabled = true;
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
        if (!data.ok) {
          throw new Error(data.error || 'Không lưu được');
        }
        if (Array.isArray(data.shifts)) {
          state.shifts = data.shifts;
        }
        state.updatedAt = data.updatedAt || '';
        updateSyncBadge('live', `Trực tiếp · ${state.shifts.length} ca · ${formatClock(state.updatedAt) || 'vừa xong'}`);
        renderAll();
        if (action === 'unclaim') {
          showToast('Đã hủy tên khỏi ca live.');
        } else if (options.isNoteOnly) {
          showToast('Đã lưu ghi chú ca trực.');
        } else {
          showToast(`Đã ghi tên ${model.shortName || model.name} vào ca!`);
        }
      } catch (err) {
        showToast('Lỗi đồng bộ: ' + err.message);
      } finally {
        els.btnModalConfirm.disabled = false;
      }
      return;
    }

    const shift = state.shifts.find(s => s.shiftKey === shiftKey);
    if (!shift) return;
    let assigned = Array.isArray(shift.assignedModels) ? [...shift.assignedModels] : [];
    if (action === 'claim') {
      const exists = assigned.some(m => Number(m.id) === Number(model.id));
      if (!exists) {
        if (options.coHost || assigned.length === 0) {
          assigned.push({ id: model.id, name: model.name });
        } else {
          assigned = [{ id: model.id, name: model.name }];
        }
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
    renderAll();
    showToast(action === 'claim' ? `Đã lưu tạm trên máy: ${model.shortName || model.name}` : 'Đã gỡ tên khỏi ca.');
  }

  function exportLocalJson() {
    const payload = {
      shop: '29feb.closet',
      exportedAt: new Date().toISOString(),
      models: state.models,
      shifts: state.shifts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lich_ca_live_29feb.json';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Đã tải tệp JSON lịch ca live.');
  }

  function bindEvents() {
    if (els.btnThemeToggle) {
      els.btnThemeToggle.addEventListener('click', () => {
        applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
      });
    }

    els.modelSelect.addEventListener('change', () => {
      const val = els.modelSelect.value;
      state.selectedModelId = val ? Number(val) : null;
      if (state.selectedModelId) {
        localStorage.setItem(STORAGE_MODEL_KEY, String(state.selectedModelId));
      } else {
        localStorage.removeItem(STORAGE_MODEL_KEY);
      }
      renderStats();
      renderShifts();
    });

    els.statusFilterRow.addEventListener('click', e => {
      const btn = e.target.closest('button[data-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-filter') || 'all';
      els.statusFilterRow.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === btn));
      renderShifts();
    });

    els.dateFilter.addEventListener('change', () => {
      state.dateFilter = els.dateFilter.value || 'upcoming';
      renderStats();
      renderShifts();
    });

    els.shiftContainer.addEventListener('click', e => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      if (action === 'show-all-dates') {
        state.dateFilter = 'all';
        els.dateFilter.value = 'all';
        renderStats();
        renderShifts();
        return;
      }
      if (action === 'show-all-unassigned') {
        state.dateFilter = 'all';
        state.filter = 'unassigned';
        els.dateFilter.value = 'all';
        els.statusFilterRow.querySelectorAll('.chip').forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-filter') === 'unassigned');
        });
        renderStats();
        renderShifts();
        return;
      }
      const shiftKey = btn.getAttribute('data-key');
      if (action === 'claim' || action === 'unclaim' || action === 'edit-note') {
        openActionModal(action, shiftKey);
      }
    });

    els.coHostOptions.addEventListener('change', syncTapCardState);

    els.btnRefresh.addEventListener('click', () => fetchState(false));
    if (els.btnIslandRefresh) {
      els.btnIslandRefresh.addEventListener('click', () => fetchState(false));
    }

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

    els.btnSettings.addEventListener('click', () => {
      els.gasUrlInput.value = state.appsScriptUrl || '';
      els.settingsModal.classList.remove('hidden');
    });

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
    if (savedId) state.selectedModelId = Number(savedId);
    bindEvents();
    fetchState(true);
    state.pollTimer = setInterval(() => {
      if (!document.hidden && state.isCloudMode) {
        fetchState(true);
      }
    }, POLL_INTERVAL_MS);
  }

  init();
})();
