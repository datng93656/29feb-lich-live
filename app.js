(() => {
  'use strict';

  const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxdOYe7FG-IAkmO71_w4a-Ju24qy64G87EM8bEgnPYvYqv4PBYhgg-QHz0dWgnJxBxv/exec';
  const STORAGE_MODEL_KEY = '29feb_live_selected_model_id';
  const STORAGE_GAS_URL_KEY = '29feb_live_gas_url';
  const STORAGE_LOCAL_CLAIMS_KEY = '29feb_live_local_claims_v1';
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
    pollTimer: null,
  };

  const els = {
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
    btnSettings: document.getElementById('btnSettings'),
    claimModal: document.getElementById('claimModal'),
    modalTitle: document.getElementById('modalTitle'),
    modalDesc: document.getElementById('modalDesc'),
    coHostOptions: document.getElementById('coHostOptions'),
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

  function formatDuration(minutes) {
    const m = Math.max(0, Number(minutes) || 0);
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0 && rem > 0) return `${h}g ${rem}p`;
    if (h > 0) return `${h}g 00p`;
    return `${rem} phút`;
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
          updateSyncBadge('live', `Đồng bộ trực tiếp · Cập nhật ${hhmm || 'vừa xong'}`);
          renderAll();
          if (!silent) showToast('Đã làm mới lịch ca trực tiếp.');
          return;
        }
      }

      // Fallback cục bộ khi chạy offline
      const staticResp = await fetch('shifts.json?v=' + Date.now(), { cache: 'no-store' });
      const staticData = await staticResp.json();
      state.isCloudMode = false;
      state.models = staticData.models || [];
      state.shifts = applyLocalOverrides(staticData.shifts || []);
      state.updatedAt = staticData.updatedAt || '';
      const hhmm = formatClock(state.updatedAt);
      updateSyncBadge('local', `Chế độ dự phòng · Dữ liệu lịch ${hhmm || 'mới nhất'}`);
      renderAll();
      if (!silent) showToast('Đã tải danh sách ca live.');
    } catch (err) {
      updateSyncBadge('local', 'Đang kết nối lại... Hãy bấm Làm mới.');
      if (!silent) showToast('Lỗi tải lịch ca: ' + err.message);
    }
  }

  function modelDisplayLabel(m) {
    if (!m) return '';
    if (m.displayName) return m.displayName;
    if (Number(m.id) === 79) return 'Lê Thị Liên (Hải Liên)';
    return m.name || '';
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

  function renderShifts() {
    const list = getFilteredShifts();
    if (list.length === 0) {
      const extraBtn = state.dateFilter === 'upcoming'
        ? '<div style="margin-top:10px;"><button type="button" class="btn-secondary" data-action="show-all-dates">Xem tất cả các ngày trước đó</button></div>'
        : '';
      els.shiftContainer.innerHTML = `<div class="empty-state">Không có ca live nào khớp bộ lọc đang chọn.${extraBtn}</div>`;
      return;
    }

    const myId = Number(state.selectedModelId || 0);
    const groups = new Map();
    list.forEach(s => {
      const d = s.date || 'Khác';
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(s);
    });

    let html = '';
    groups.forEach((items, dateStr) => {
      const openCount = items.filter(x => (x.assignedModels || []).length === 0).length;
      const badgeText = openCount > 0 ? `${openCount} ca chờ điền tên` : `${items.length} ca đã đủ`;
      html += `<section class="day-group">`;
      html += `<div class="day-header"><h2 class="day-title">${escapeHtml(formatDateHeading(dateStr))}</h2><span class="day-badge">${escapeHtml(badgeText)}</span></div>`;

      items.forEach(s => {
        const assigned = s.assignedModels || [];
        const isMine = myId > 0 && assigned.some(m => Number(m.id) === myId);
        const isUnassigned = assigned.length === 0;
        const platLow = String(s.platform || 'Shopee').toLowerCase();
        const platCls = platLow === 'tiktok' ? 'plat-tiktok' : 'plat-shopee';
        const cardCls = isMine ? 'shift-card is-mine' : (isUnassigned ? 'shift-card is-unassigned' : 'shift-card');

        const assignedHtml = isUnassigned
          ? `<span class="unassigned-pill">Chưa có mẫu nhận ca</span>`
          : assigned.map(m => {
              const cls = Number(m.id) === myId ? 'model-chip mine' : 'model-chip';
              return `<span class="${cls}">${escapeHtml(m.name)}</span>`;
            }).join('');

        let actionHtml = '';
        if (isMine) {
          actionHtml = `<button class="btn-danger-soft" data-action="unclaim" data-key="${escapeHtml(s.shiftKey)}" type="button">Hủy tên mình khỏi ca này</button>`;
        } else if (isUnassigned) {
          actionHtml = `<button class="btn-primary" data-action="claim" data-key="${escapeHtml(s.shiftKey)}" type="button">Nhận ca này</button>`;
        } else {
          actionHtml = `<button class="btn-secondary" data-action="claim" data-key="${escapeHtml(s.shiftKey)}" type="button">Ghép ca đôi / Đổi người trực</button>`;
        }

        html += `
          <article class="${cardCls}">
            <div class="card-top">
              <div class="time-block">
                <span class="time-range">${escapeHtml(s.startTime)} – ${escapeHtml(s.endTime)}</span>
                <span class="duration-pill">${escapeHtml(formatDuration(s.durationMin))}</span>
              </div>
              <div class="badge-row">
                <span class="slot-tag">${escapeHtml(s.slotLabel || 'Ca live')}</span>
                <span class="plat-badge ${platCls}">${escapeHtml(s.platform || 'Shopee')}</span>
              </div>
            </div>
            <p class="shift-title">${escapeHtml(s.title || 'Phiên livestream 29feb.closet')}</p>
            <div class="assigned-row">${assignedHtml}</div>
            ${s.note ? `<p class="shift-note">Ghi chú: ${escapeHtml(s.note)}</p>` : ''}
            <div class="card-actions">${actionHtml}</div>
          </article>
        `;
      });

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

  function openClaimModal(shiftKey) {
    const model = getSelectedModel();
    if (!model) {
      showToast('Bạn hãy chọn tên của mình ở ô phía trên trước nhé!');
      els.modelSelect.focus();
      return;
    }
    const shift = state.shifts.find(s => s.shiftKey === shiftKey);
    if (!shift) return;

    state.pendingShiftKey = shiftKey;
    const assigned = shift.assignedModels || [];
    els.modalTitle.textContent = assigned.length === 0 ? 'Xác nhận nhận ca live' : 'Cập nhật mẫu trực ca';
    els.modalDesc.textContent = `${shift.platform} · ${formatDateHeading(shift.date)} · ${shift.startTime} – ${shift.endTime} · Mẫu chọn: ${model.name}`;
    els.claimNoteInput.value = shift.note || '';

    if (assigned.length > 0) {
      els.coHostOptions.classList.remove('hidden');
      const coRadio = els.coHostOptions.querySelector('input[value="cohost"]');
      if (coRadio) coRadio.checked = true;
    } else {
      els.coHostOptions.classList.add('hidden');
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
      showToast('Vui lòng chọn tên của bạn trước.');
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
        updateSyncBadge('live', `Đồng bộ trực tiếp · Cập nhật ${formatClock(state.updatedAt) || 'vừa xong'}`);
        renderAll();
        showToast(action === 'claim' ? `Đã ghi tên ${model.shortName || model.name} vào ca!` : 'Đã hủy tên khỏi ca live.');
      } catch (err) {
        showToast('Lỗi đồng bộ: ' + err.message);
      } finally {
        els.btnModalConfirm.disabled = false;
      }
      return;
    }

    // Chế độ lưu cục bộ (khi chưa gắn Apps Script URL)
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
      note: action === 'claim' ? String(options.note || '').trim() : (shift.note || ''),
      updatedAt: nowIso,
    };
    saveLocalOverrides(overrides);

    shift.assignedModels = assigned;
    shift.status = assigned.length > 0 ? 'assigned' : 'unassigned';
    if (action === 'claim') shift.note = String(options.note || '').trim();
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
      const shiftKey = btn.getAttribute('data-key');
      if (action === 'claim') {
        openClaimModal(shiftKey);
      } else if (action === 'unclaim') {
        if (window.confirm('Bạn muốn hủy tên của mình khỏi ca live này?')) {
          submitAction('unclaim', shiftKey);
        }
      }
    });

    els.btnRefresh.addEventListener('click', () => fetchState(false));
    els.btnModalCancel.addEventListener('click', closeClaimModal);
    els.claimModal.addEventListener('click', e => {
      if (e.target === els.claimModal) closeClaimModal();
    });

    els.btnModalConfirm.addEventListener('click', async () => {
      const key = state.pendingShiftKey;
      if (!key) return;
      const modeEl = els.coHostOptions.querySelector('input[name="claimMode"]:checked');
      const coHost = !els.coHostOptions.classList.contains('hidden') && modeEl && modeEl.value === 'cohost';
      const note = els.claimNoteInput.value.trim();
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
