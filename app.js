(function () {
  'use strict';

  const TOTAL_DAYS = 365;
  const TOTAL_TARGET = 66795; // sum(1..365)
  const STATE_KEY = 'savings_365_2027_state_v1';
  const LEGACY_KEY = 'savings_365_2027_completed';

  const STAGES = [
    { id: 1, title: 'Slot 1: 1–100', shortTitle: 'Slot 1', start: 1, end: 100, total: 100 },
    { id: 2, title: 'Slot 2: 101–200', shortTitle: 'Slot 2', start: 101, end: 200, total: 100 },
    { id: 3, title: 'Slot 3: 201–300', shortTitle: 'Slot 3', start: 201, end: 300, total: 100 },
    { id: 4, title: 'Slot 4: 301–365', shortTitle: 'Slot 4', start: 301, end: 365, total: 65 },
  ];

  // -------------------- State --------------------
  function createDefaultState() {
    return {
      completed: {}, // { [num]: { savedAt: ISOString } }
      notes: {},     // { [num]: string }
      activity: [],  // [{ id, num, type: 'saved'|'removed'|'note', at: ISOString }]
      soundEnabled: true,
      darkMode: false,
    };
  }

  function normalizeState(parsed) {
    const base = createDefaultState();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return base;

    if (parsed.completed && typeof parsed.completed === 'object' && !Array.isArray(parsed.completed)) {
      Object.keys(parsed.completed).forEach(function (k) {
        const n = Number(k);
        if (Number.isInteger(n) && n >= 1 && n <= TOTAL_DAYS) {
          const entry = parsed.completed[k];
          const savedAt = entry && typeof entry === 'object' && typeof entry.savedAt === 'string' && !Number.isNaN(Date.parse(entry.savedAt))
            ? entry.savedAt
            : new Date().toISOString();
          base.completed[n] = { savedAt: savedAt };
        }
      });
    }

    if (parsed.notes && typeof parsed.notes === 'object' && !Array.isArray(parsed.notes)) {
      Object.keys(parsed.notes).forEach(function (k) {
        const n = Number(k);
        if (Number.isInteger(n) && n >= 1 && n <= TOTAL_DAYS && typeof parsed.notes[k] === 'string') {
          base.notes[n] = parsed.notes[k];
        }
      });
    }

    if (Array.isArray(parsed.activity)) {
      base.activity = parsed.activity
        .filter(function (entry) {
          return entry && typeof entry === 'object' &&
            Number.isInteger(Number(entry.num)) && Number(entry.num) >= 1 && Number(entry.num) <= TOTAL_DAYS &&
            (entry.type === 'saved' || entry.type === 'removed' || entry.type === 'note') &&
            typeof entry.at === 'string' && !Number.isNaN(Date.parse(entry.at));
        })
        .slice(0, 60)
        .map(function (entry, index) {
          return {
            id: typeof entry.id === 'string' && entry.id ? entry.id : 'imported-' + index,
            num: Number(entry.num),
            type: entry.type,
            at: entry.at,
          };
        });
    }

    if (typeof parsed.soundEnabled === 'boolean') base.soundEnabled = parsed.soundEnabled;
    if (typeof parsed.darkMode === 'boolean') base.darkMode = parsed.darkMode;
    return base;
  }

  function loadState() {
    const base = createDefaultState();
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }

      // Migrate legacy array-only storage key if present
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        const arr = JSON.parse(legacy);
        if (Array.isArray(arr)) {
          const now = new Date().toISOString();
          arr.forEach(function (n) {
            const num = Number(n);
            if (Number.isInteger(num) && num >= 1 && num <= TOTAL_DAYS) {
              base.completed[num] = { savedAt: now };
              base.activity.push({ id: 'mig-' + num, num: num, type: 'saved', at: now });
            }
          });
        }
      }
    } catch (e) {
      // ignore corrupted storage
    }
    return base;
  }

  let state = loadState();
  let activeStageId = 1;
  let currentFilter = 'all';
  let searchQuery = '';
  let selectedNumber = null;
  let currentDetailNumber = null;
  let lastDashboardScrollY = 0;

  function persist() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
      // Keep legacy key synced for backwards compatibility
      const nums = Object.keys(state.completed).map(Number).sort(function (a, b) { return a - b; });
      localStorage.setItem(LEGACY_KEY, JSON.stringify(nums));
    } catch (e) {
      // ignore quota errors
    }
  }

  // -------------------- Helpers --------------------
  function formatINR(num) {
    return '₹' + Number(num).toLocaleString('en-IN');
  }

  function formatProgressPercent(pct) {
    if (pct <= 0) return '0%';
    if (pct < 0.01) return '<0.01%';
    if (pct < 10) return pct.toFixed(2) + '%';
    if (pct >= 100) return '100%';
    return pct.toFixed(1) + '%';
  }

  function isCompleted(num) {
    return Boolean(state.completed[num]);
  }

  function getStageForNumber(num) {
    for (let i = 0; i < STAGES.length; i++) {
      if (num >= STAGES[i].start && num <= STAGES[i].end) return STAGES[i];
    }
    return STAGES[0];
  }

  function getStageCompletedCount(stage) {
    let count = 0;
    for (let i = stage.start; i <= stage.end; i++) {
      if (isCompleted(i)) count++;
    }
    return count;
  }

  function isStageUnlocked(stageId) {
    if (stageId === 1) return true;
    for (let s = 1; s < stageId; s++) {
      const prev = STAGES[s - 1];
      if (getStageCompletedCount(prev) < prev.total) return false;
    }
    return true;
  }

  function getUnlockedMaxDay() {
    let maxEnd = 100;
    STAGES.forEach(function (stage) {
      if (isStageUnlocked(stage.id)) maxEnd = stage.end;
    });
    return maxEnd;
  }

  function getMilestoneLabel(num) {
    if (num === 1) return 'Day 1 Kickoff';
    if (num === 50) return 'Half-Century';
    if (num === 100) return 'Century #100';
    if (num === 183) return 'Midpoint Day';
    if (num === 200) return 'Slot 2 Complete';
    if (num === 300) return 'Slot 3 Complete';
    if (num === 365) return 'Grand Finale';
    if (num % 25 === 0) return 'Milestone #' + num;
    return 'Day #' + num;
  }

  function formatRelativeDate(isoString) {
    if (!isoString) return 'Just now';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'Saved';
    const now = new Date();
    const diffSec = Math.floor((now - d) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';

    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return 'Today';

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';

    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  function addActivity(num, type) {
    state.activity.unshift({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      num: num,
      type: type,
      at: new Date().toISOString(),
    });
    if (state.activity.length > 60) state.activity.length = 60;
  }

  // -------------------- Audio & Celebration --------------------
  let audioCtx = null;
  let toastTimer = null;

  function getAudioContext() {
    if (!state.soundEnabled) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }

  function playTapSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  function playCashSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [
      { freq: 1318.5, delay: 0, dur: 0.14, gain: 0.11 },
      { freq: 1975.5, delay: 0.065, dur: 0.24, gain: 0.13 },
      { freq: 2637.0, delay: 0.12, dur: 0.34, gain: 0.09 },
    ];
    notes.forEach(function (n) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.001, now + n.delay);
      gain.gain.linearRampToValueAtTime(n.gain, now + n.delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.02);
    });
  }

  function showToast(message) {
    const toast = document.getElementById('save-toast');
    const text = document.getElementById('save-toast-text');
    if (!toast || !text) return;
    text.textContent = message;
    toast.classList.remove('hidden');
    toast.classList.add('flex');
    toast.classList.remove('animate-toast-pop');
    void toast.offsetWidth;
    toast.classList.add('animate-toast-pop');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.add('hidden');
      toast.classList.remove('flex');
    }, 2400);
  }

  function triggerSaveCelebration(amount) {
    const layer = document.getElementById('celebration-layer');
    if (layer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const colors = ['#FACC15', '#111116', '#6D28D9', '#FEF08A', '#C084FC'];
      const symbols = ['₹', '★', '●', '◆'];
      const originX = window.innerWidth * 0.5;
      const originY = window.innerHeight * 0.44;
      for (let i = 0; i < 18; i++) {
        const p = document.createElement('span');
        const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.25;
        const dist = 70 + Math.random() * 115;
        p.textContent = symbols[i % symbols.length];
        p.style.position = 'fixed';
        p.style.left = originX + 'px';
        p.style.top = originY + 'px';
        p.style.fontSize = i % 3 === 0 ? '18px' : '13px';
        p.style.fontWeight = '700';
        p.style.color = colors[i % colors.length];
        p.style.setProperty('--tx', Math.cos(angle) * dist + 'px');
        p.style.setProperty('--ty', (Math.sin(angle) * dist - 40) + 'px');
        p.style.setProperty('--rot', (Math.random() * 360 - 180) + 'deg');
        p.style.animation = 'particleBurst 750ms cubic-bezier(0.16, 1, 0.3, 1) forwards';
        layer.appendChild(p);
        setTimeout(function () {
          if (p.parentNode) p.parentNode.removeChild(p);
        }, 780);
      }
    }

    showToast('Saved ' + formatINR(amount) + '!');

    ['stat-total-saved', 'm-stat-total-saved'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) {
        el.classList.remove('animate-stat-bump');
        void el.offsetWidth;
        el.classList.add('animate-stat-bump');
      }
    });
  }

  // -------------------- Preferences (Sound & Theme) --------------------
  function applyThemeAndSound() {
    document.documentElement.classList.toggle('dark', Boolean(state.darkMode));

    const soundIcon = document.getElementById('sound-icon');
    const btnSound = document.getElementById('btn-sound-toggle');
    const settingsSound = document.getElementById('settings-sound-toggle');
    if (soundIcon) soundIcon.textContent = state.soundEnabled ? 'volume_up' : 'volume_off';
    if (btnSound) btnSound.setAttribute('aria-pressed', String(state.soundEnabled));
    if (settingsSound) {
      settingsSound.textContent = state.soundEnabled ? 'On' : 'Off';
      settingsSound.setAttribute('aria-pressed', String(state.soundEnabled));
    }

    const themeIcon = document.getElementById('theme-icon');
    const btnTheme = document.getElementById('btn-theme-toggle');
    const settingsTheme = document.getElementById('settings-theme-toggle');
    if (themeIcon) themeIcon.textContent = state.darkMode ? 'light_mode' : 'dark_mode';
    if (btnTheme) btnTheme.setAttribute('aria-pressed', String(state.darkMode));
    if (settingsTheme) {
      settingsTheme.textContent = state.darkMode ? 'Dark (Violet)' : 'Light (Yellow)';
      settingsTheme.setAttribute('aria-pressed', String(state.darkMode));
    }
  }

  function toggleSound() {
    state.soundEnabled = !state.soundEnabled;
    persist();
    applyThemeAndSound();
    if (state.soundEnabled) playTapSound();
    showToast(state.soundEnabled ? 'Sound effects on' : 'Sound muted');
  }

  function toggleTheme() {
    playTapSound();
    state.darkMode = !state.darkMode;
    persist();
    applyThemeAndSound();
  }

  // -------------------- DOM Refs --------------------
  const headerDashboard = document.getElementById('header-dashboard');
  const headerDetail = document.getElementById('header-detail');
  const viewDashboard = document.getElementById('view-dashboard');
  const viewDetail = document.getElementById('view-detail');
  const mobileBottomNav = document.getElementById('mobile-bottom-nav');

  const stageSelectorEl = document.getElementById('stage-selector');
  const lockBannerEl = document.getElementById('stage-lock-banner');
  const lockTextEl = document.getElementById('stage-lock-text');
  const gridEl = document.getElementById('number-grid');
  const emptyEl = document.getElementById('grid-empty');
  const emptyTextEl = document.getElementById('grid-empty-text');
  const countEl = document.getElementById('grid-showing-count');
  const activityListEl = document.getElementById('recent-activity-list');
  const activityEmptyEl = document.getElementById('activity-empty');

  const saveModal = document.getElementById('save-modal');
  const resetModal = document.getElementById('reset-modal');
  const settingsModal = document.getElementById('settings-modal');

  // -------------------- Rendering: Dashboard --------------------
  function updateStats() {
    const completedKeys = Object.keys(state.completed).map(Number);
    let totalSaved = 0;
    completedKeys.forEach(function (n) { totalSaved += n; });
    const remaining = TOTAL_TARGET - totalSaved;
    const completedCount = completedKeys.length;
    const unlockedMax = getUnlockedMaxDay();
    const activeStage = STAGES[activeStageId - 1] || STAGES[0];
    const slotDone = getStageCompletedCount(activeStage);
    const rawPct = totalSaved <= 0 ? 0 : Math.min(100, (totalSaved / TOTAL_TARGET) * 100);
    const pctLabel = formatProgressPercent(rawPct);
    const barWidth = rawPct <= 0 ? 0 : Math.max(rawPct, 0.4);

    // Desktop stats
    document.getElementById('stat-total-saved').textContent = formatINR(totalSaved);
    document.getElementById('stat-remaining').textContent = formatINR(remaining);
    document.getElementById('stat-completed').textContent = 'Slot progress: ' + slotDone + ' / ' + activeStage.total;
    document.getElementById('stat-completed-total').textContent = 'Overall: ' + completedCount + ' / ' + TOTAL_DAYS;
    document.getElementById('stat-progress').textContent = pctLabel;
    document.getElementById('progress-label').textContent = formatINR(totalSaved) + ' of ' + formatINR(TOTAL_TARGET);
    document.getElementById('progress-fill').style.width = barWidth + '%';
    document.getElementById('progress-track').setAttribute('aria-valuenow', rawPct.toFixed(2));

    // Mobile vault stats
    document.getElementById('m-stat-total-saved').textContent = formatINR(totalSaved);
    document.getElementById('m-stat-remaining').textContent = formatINR(remaining);
    document.getElementById('m-stat-completed').textContent = slotDone + ' / ' + activeStage.total;
    document.getElementById('m-stat-completed-total').textContent = 'Overall: ' + completedCount + ' / ' + TOTAL_DAYS;
    document.getElementById('m-stat-progress').textContent = pctLabel;
    document.getElementById('m-progress-label').textContent = formatINR(totalSaved) + ' / ' + formatINR(TOTAL_TARGET);
    document.getElementById('m-progress-fill').style.width = barWidth + '%';

    const searchEl = document.getElementById('number-search');
    if (searchEl) searchEl.placeholder = 'Find number (1–' + unlockedMax + ')...';
  }

  function renderStages() {
    if (!isStageUnlocked(activeStageId)) activeStageId = 1;
    const unlockedStages = STAGES.filter(function (s) { return isStageUnlocked(s.id); });
    const frag = document.createDocumentFragment();

    unlockedStages.forEach(function (stage) {
      const done = getStageCompletedCount(stage);
      const isComplete = done === stage.total;
      const isActive = activeStageId === stage.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.className = 'slot-btn rounded-xl p-3 text-left flex flex-col gap-1 active:scale-95' + (isActive ? ' is-active' : '');

      const iconName = isComplete ? 'check_circle' : 'lock_open';
      const iconCls = isActive ? '' : (isComplete ? 'text-accent' : 'text-muted');
      const subOpacity = isActive ? 'opacity-80' : 'text-muted';

      btn.innerHTML =
        '<div class="flex items-center justify-between gap-1.5 w-full">' +
          '<span class="text-xs sm:text-sm font-semibold truncate">' + stage.title + '</span>' +
          '<span class="material-symbols-outlined text-[16px] shrink-0 ' + iconCls + '" aria-hidden="true">' + iconName + '</span>' +
        '</div>' +
        '<span class="text-[11px] tabular-nums ' + subOpacity + '">' + done + ' / ' + stage.total + ' saved</span>';

      btn.addEventListener('click', function () {
        playTapSound();
        activeStageId = stage.id;
        updateStats();
        renderStages();
        renderGrid();
      });

      frag.appendChild(btn);
    });

    stageSelectorEl.innerHTML = '';
    stageSelectorEl.appendChild(frag);

    const unlockedMax = getUnlockedMaxDay();
    if (unlockedMax < TOTAL_DAYS) {
      lockBannerEl.hidden = false;
      lockTextEl.textContent = 'Complete all numbers in your current slot to unlock and reveal the next days.';
    } else {
      lockBannerEl.hidden = true;
    }
  }

  function renderGrid() {
    const frag = document.createDocumentFragment();
    let visibleCount = 0;
    const query = searchQuery.trim();
    const activeStage = STAGES[activeStageId - 1];
    const unlockedMax = getUnlockedMaxDay();

    const loopStart = query ? 1 : activeStage.start;
    const loopEnd = query ? unlockedMax : activeStage.end;

    for (let i = loopStart; i <= loopEnd; i++) {
      const done = isCompleted(i);
      if (currentFilter === 'completed' && !done) continue;
      if (currentFilter === 'remaining' && done) continue;
      if (query && String(i).indexOf(query) === -1) continue;

      visibleCount++;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.number = String(i);
      btn.setAttribute('aria-label', 'Day ' + i + ', ' + formatINR(i) + (done ? ' (Completed)' : ' (Pending)'));
      btn.className = 'num-tile' + (done ? ' is-completed' : '') + (selectedNumber === i && saveModal.open ? ' is-selected' : '');

      if (done) {
        btn.innerHTML =
          '<span class="text-xs sm:text-[13px] font-semibold tabular-nums leading-none">' + i + '</span>' +
          '<span class="material-symbols-outlined text-[15px] text-accent leading-none" aria-hidden="true">check_circle</span>';
      } else {
        btn.innerHTML =
          '<span class="text-sm font-medium tabular-nums leading-none">' + i + '</span>';
      }

      btn.addEventListener('click', function () {
        playTapSound();
        openSaveModal(i);
      });

      frag.appendChild(btn);
    }

    gridEl.innerHTML = '';
    gridEl.appendChild(frag);
    countEl.textContent = 'Showing ' + visibleCount + (visibleCount === 1 ? ' number' : ' numbers');

    if (visibleCount === 0) {
      emptyEl.hidden = false;
      const completedCount = Object.keys(state.completed).length;
      emptyTextEl.textContent = currentFilter === 'completed' && completedCount === 0
        ? 'No completed numbers yet. Select any unlocked number to mark your first saving.'
        : 'No numbers match your current filter.';
    } else {
      emptyEl.hidden = true;
    }
  }

  function renderActivity() {
    const recent = state.activity.slice(0, 8);
    activityListEl.innerHTML = '';

    if (recent.length === 0) {
      activityEmptyEl.hidden = false;
      return;
    }
    activityEmptyEl.hidden = true;

    const frag = document.createDocumentFragment();
    recent.forEach(function (entry) {
      const li = document.createElement('li');
      const isSavedEntry = entry.type === 'saved';
      const isNoteEntry = entry.type === 'note';

      let icon = 'check_circle';
      let iconWrap = 'bg-accent-soft text-accent';
      let label = formatINR(entry.num) + ' – Saved';
      if (entry.type === 'removed') {
        icon = 'undo';
        iconWrap = 'surface-sub text-muted';
        label = formatINR(entry.num) + ' – Unmarked';
      } else if (isNoteEntry) {
        icon = 'edit_note';
        iconWrap = 'surface-sub text-muted';
        label = 'Note updated for #' + entry.num;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'w-full py-3 flex items-center justify-between gap-3 text-left rounded-lg hover:opacity-80 transition-opacity';
      btn.innerHTML =
        '<div class="flex items-center gap-3 min-w-0">' +
          '<span class="w-8 h-8 rounded-full ' + iconWrap + ' inline-flex items-center justify-center shrink-0">' +
            '<span class="material-symbols-outlined text-[17px]" aria-hidden="true">' + icon + '</span>' +
          '</span>' +
          '<span class="text-sm font-medium tabular-nums truncate">' + label + '</span>' +
        '</div>' +
        '<span class="text-xs text-muted whitespace-nowrap shrink-0">' + formatRelativeDate(entry.at) + '</span>';

      btn.addEventListener('click', function () {
        playTapSound();
        navigateToDetail(entry.num);
      });

      li.appendChild(btn);
      frag.appendChild(li);
    });

    activityListEl.appendChild(frag);
  }

  function renderDashboard() {
    updateStats();
    renderStages();
    renderGrid();
    renderActivity();
  }

  // -------------------- Toggle Saved Action --------------------
  function toggleNumberSaved(num, options) {
    const opts = options || {};
    const wasSaved = isCompleted(num);
    const prevUnlockedMax = getUnlockedMaxDay();

    if (wasSaved) {
      delete state.completed[num];
      addActivity(num, 'removed');
      playTapSound();
      if (!opts.silent) showToast('Unmarked ' + formatINR(num));
    } else {
      state.completed[num] = { savedAt: new Date().toISOString() };
      addActivity(num, 'saved');
      playCashSound();
      if (!opts.silent) triggerSaveCelebration(num);
    }

    const newUnlockedMax = getUnlockedMaxDay();
    if (newUnlockedMax > prevUnlockedMax) {
      const nextStage = STAGES.find(function (s) { return s.end === newUnlockedMax; });
      if (nextStage) {
        activeStageId = nextStage.id;
        setTimeout(function () {
          showToast(nextStage.title + ' unlocked!');
        }, 1200);
      }
    }

    persist();
    renderDashboard();
    if (currentDetailNumber === num) renderDetail(num);
  }

  // -------------------- Screen 2: Selection Modal --------------------
  function openSaveModal(num) {
    selectedNumber = num;
    const done = isCompleted(num);
    const stage = getStageForNumber(num);

    document.getElementById('save-modal-amount').textContent = formatINR(num);
    document.getElementById('save-modal-meta').textContent = 'Day #' + num + ' · ' + stage.shortTitle;

    if (done) {
      document.getElementById('save-modal-title').textContent = 'Already saved';
      document.getElementById('save-modal-desc').textContent = 'Do you want to unmark this amount?';
      document.getElementById('save-modal-confirm').textContent = 'Remove Saved';
    } else {
      document.getElementById('save-modal-title').textContent = 'Ready to save?';
      document.getElementById('save-modal-desc').textContent = 'Have you saved this amount?';
      document.getElementById('save-modal-confirm').textContent = 'Mark as Saved';
    }

    if (typeof saveModal.showModal === 'function') {
      saveModal.showModal();
    }
    renderGrid();
  }

  function closeSaveModal() {
    if (saveModal.open) saveModal.close();
    selectedNumber = null;
    renderGrid();
  }

  // -------------------- Screen 3: Detail View --------------------
  function renderDetail(num) {
    const clamped = Math.max(1, Math.min(TOTAL_DAYS, num));
    currentDetailNumber = clamped;

    const done = isCompleted(clamped);
    const pctShare = formatProgressPercent((clamped / TOTAL_TARGET) * 100);
    const note = state.notes[clamped] || '';
    const savedInfo = state.completed[clamped];

    document.getElementById('detail-header-title').textContent = 'Day #' + clamped + ' Detail';
    document.getElementById('detail-title').textContent = 'Number #' + clamped;
    document.getElementById('detail-subtitle').textContent = done
      ? 'Great job! You set aside ' + formatINR(clamped) + ' toward your 2027 savings goal.'
      : 'Complete this number by setting aside ' + formatINR(clamped) + ' toward your 2027 savings goal.';
    document.getElementById('detail-amount').textContent = formatINR(clamped);
    document.getElementById('detail-share').textContent = pctShare;
    document.getElementById('detail-milestone').textContent = getMilestoneLabel(clamped);
    document.getElementById('detail-updated').textContent = savedInfo ? formatRelativeDate(savedInfo.savedAt) : 'Not saved yet';

    const badge = document.getElementById('detail-status-badge');
    if (done) {
      badge.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-xs font-semibold';
      badge.innerHTML = '<span class="material-symbols-outlined text-[14px]" aria-hidden="true">check_circle</span> Completed';
    } else {
      badge.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full surface-sub text-muted text-xs font-medium';
      badge.textContent = 'Pending';
    }

    document.getElementById('detail-btn-toggle-label').textContent = done
      ? 'Completed (Undo)'
      : 'Mark ' + formatINR(clamped) + ' as Saved';

    const prevBtn = document.getElementById('detail-btn-prev');
    const nextBtn = document.getElementById('detail-btn-next');
    const unlockedMax = getUnlockedMaxDay();

    prevBtn.disabled = clamped <= 1;
    prevBtn.classList.toggle('opacity-40', clamped <= 1);
    prevBtn.classList.toggle('cursor-not-allowed', clamped <= 1);

    const nextNum = clamped + 1;
    const nextLocked = nextNum > unlockedMax;
    const nextDisabled = clamped >= TOTAL_DAYS || nextLocked;
    nextBtn.disabled = nextDisabled;
    nextBtn.classList.toggle('opacity-40', nextDisabled);
    nextBtn.classList.toggle('cursor-not-allowed', nextDisabled);

    const currentStage = getStageForNumber(clamped);
    document.getElementById('detail-btn-next-label').textContent = clamped >= TOTAL_DAYS
      ? 'Final Day'
      : nextLocked
        ? 'Locked — complete ' + currentStage.shortTitle + ' first'
        : 'Next Number (#' + nextNum + ')';

    // Note
    document.getElementById('saving-note-input').value = note;
    document.getElementById('note-status').textContent = note ? 'Saved locally' : 'No note yet';

    // Item History
    const historyList = document.getElementById('item-history-list');
    historyList.innerHTML = '';
    const itemEvents = state.activity.filter(function (ev) { return ev.num === clamped; });
    const frag = document.createDocumentFragment();

    itemEvents.forEach(function (ev) {
      const li = document.createElement('li');
      li.className = 'py-3 flex items-center justify-between gap-3';
      let icon = 'check_circle';
      let iconCls = 'bg-accent-soft text-accent';
      let text = 'Marked ' + formatINR(clamped) + ' as saved';
      if (ev.type === 'removed') {
        icon = 'undo';
        iconCls = 'surface-sub text-muted';
        text = 'Unmarked ' + formatINR(clamped);
      } else if (ev.type === 'note') {
        icon = 'edit_note';
        iconCls = 'surface-sub text-muted';
        text = 'Updated saving note';
      }
      li.innerHTML =
        '<div class="flex items-center gap-3">' +
          '<span class="w-7 h-7 rounded-full ' + iconCls + ' inline-flex items-center justify-center shrink-0">' +
            '<span class="material-symbols-outlined text-[16px]" aria-hidden="true">' + icon + '</span>' +
          '</span>' +
          '<span class="text-sm">' + text + '</span>' +
        '</div>' +
        '<span class="text-xs text-muted whitespace-nowrap">' + formatRelativeDate(ev.at) + '</span>';
      frag.appendChild(li);
    });

    // Always append baseline entry
    const baseLi = document.createElement('li');
    baseLi.className = 'py-3 flex items-center justify-between gap-3';
    baseLi.innerHTML =
      '<div class="flex items-center gap-3">' +
        '<span class="w-7 h-7 rounded-full surface-sub text-muted inline-flex items-center justify-center shrink-0">' +
          '<span class="material-symbols-outlined text-[16px]" aria-hidden="true">flag</span>' +
        '</span>' +
        '<span class="text-sm">Added to 2027 Challenge</span>' +
      '</div>' +
      '<span class="text-xs text-muted whitespace-nowrap">Jan 1, 2027</span>';
    frag.appendChild(baseLi);

    historyList.appendChild(frag);
  }

  // -------------------- Hash Routing (Screen Sequence) --------------------
  function showDashboardView() {
    currentDetailNumber = null;
    viewDetail.hidden = true;
    viewDashboard.hidden = false;
    headerDetail.classList.add('hidden');
    headerDetail.classList.remove('flex');
    headerDashboard.classList.remove('hidden');
    mobileBottomNav.classList.remove('hidden');
    renderDashboard();
    window.scrollTo({ top: lastDashboardScrollY, behavior: 'auto' });
  }

  function showDetailView(num) {
    if (viewDashboard && !viewDashboard.hidden) {
      lastDashboardScrollY = window.scrollY || 0;
    }
    if (saveModal.open) saveModal.close();
    selectedNumber = null;
    viewDashboard.hidden = true;
    viewDetail.hidden = false;
    headerDashboard.classList.add('hidden');
    headerDetail.classList.remove('hidden');
    headerDetail.classList.add('flex');
    mobileBottomNav.classList.add('hidden');
    renderDetail(num);
    window.scrollTo({ top: 0, behavior: 'auto' });
    const titleEl = document.getElementById('detail-title');
    if (titleEl) titleEl.focus({ preventScroll: true });
  }

  function navigateToDashboard() {
    if (window.location.hash !== '#dashboard') {
      window.location.hash = '#dashboard';
    } else {
      showDashboardView();
    }
  }

  function navigateToDetail(num) {
    const unlockedMax = getUnlockedMaxDay();
    if (num > unlockedMax && !isCompleted(num)) {
      const lockedStage = getStageForNumber(num);
      const prevStage = STAGES[Math.max(0, lockedStage.id - 2)];
      showToast('Locked — complete ' + prevStage.shortTitle + ' first');
      return;
    }
    const targetHash = '#day/' + num;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      showDetailView(num);
    }
  }

  function handleHashChange() {
    const hash = window.location.hash || '#dashboard';
    const match = hash.match(/^#day\/(\d+)$/);
    if (match) {
      const num = Number(match[1]);
      if (num >= 1 && num <= TOTAL_DAYS) {
        if (num > getUnlockedMaxDay() && !isCompleted(num)) {
          const lockedStage = getStageForNumber(num);
          const prevStage = STAGES[Math.max(0, lockedStage.id - 2)];
          showToast('Locked — complete ' + prevStage.shortTitle + ' first');
          window.location.hash = '#dashboard';
          return;
        }
        showDetailView(num);
        return;
      }
    }
    showDashboardView();
  }

  // -------------------- Event Bindings --------------------
  // Header controls
  document.getElementById('btn-sound-toggle').addEventListener('click', toggleSound);
  document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
  document.getElementById('settings-sound-toggle').addEventListener('click', toggleSound);
  document.getElementById('settings-theme-toggle').addEventListener('click', toggleTheme);

  document.getElementById('btn-back-dashboard').addEventListener('click', function () {
    playTapSound();
    navigateToDashboard();
  });

  // Save Modal controls
  document.getElementById('save-modal-confirm').addEventListener('click', function () {
    if (selectedNumber !== null) {
      const num = selectedNumber;
      closeSaveModal();
      toggleNumberSaved(num);
    }
  });
  document.getElementById('save-modal-cancel').addEventListener('click', function () {
    playTapSound();
    closeSaveModal();
  });
  document.getElementById('save-modal-close').addEventListener('click', function () {
    playTapSound();
    closeSaveModal();
  });
  document.getElementById('save-modal-details').addEventListener('click', function () {
    if (selectedNumber !== null) {
      const num = selectedNumber;
      playTapSound();
      closeSaveModal();
      navigateToDetail(num);
    }
  });
  saveModal.addEventListener('click', function (e) {
    if (e.target === saveModal) closeSaveModal();
  });
  saveModal.addEventListener('cancel', function () {
    selectedNumber = null;
    renderGrid();
  });

  // Detail View controls
  document.getElementById('detail-btn-toggle-save').addEventListener('click', function () {
    if (currentDetailNumber !== null) toggleNumberSaved(currentDetailNumber);
  });
  document.getElementById('detail-btn-prev').addEventListener('click', function () {
    if (currentDetailNumber && currentDetailNumber > 1) {
      playTapSound();
      navigateToDetail(currentDetailNumber - 1);
    }
  });
  document.getElementById('detail-btn-next').addEventListener('click', function () {
    if (currentDetailNumber && currentDetailNumber < TOTAL_DAYS) {
      playTapSound();
      navigateToDetail(currentDetailNumber + 1);
    }
  });
  document.getElementById('detail-btn-cancel').addEventListener('click', function () {
    playTapSound();
    navigateToDashboard();
  });
  document.getElementById('btn-save-note').addEventListener('click', function () {
    if (currentDetailNumber === null) return;
    const text = document.getElementById('saving-note-input').value.trim();
    if (text) {
      state.notes[currentDetailNumber] = text;
    } else {
      delete state.notes[currentDetailNumber];
    }
    addActivity(currentDetailNumber, 'note');
    persist();
    playTapSound();
    renderDetail(currentDetailNumber);
    document.getElementById('note-status').textContent = 'Note saved just now';
    showToast('Note saved');
    renderActivity();
  });

  // Filter Tabs
  const tabs = document.querySelectorAll('[role="tab"][data-filter]');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      playTapSound();
      currentFilter = tab.dataset.filter;
      tabs.forEach(function (t) {
        const active = t === tab;
        t.setAttribute('aria-selected', active ? 'true' : 'false');
        t.classList.toggle('is-active', active);
      });
      renderGrid();
    });
  });

  // Search
  const searchInput = document.getElementById('number-search');
  searchInput.addEventListener('input', function () {
    searchQuery = searchInput.value;
    renderGrid();
  });
  document.getElementById('search-form').addEventListener('submit', function (e) {
    e.preventDefault();
    searchQuery = searchInput.value;
    renderGrid();
  });

  // Reset Modal
  document.getElementById('btn-reset').addEventListener('click', function () {
    playTapSound();
    if (typeof resetModal.showModal === 'function') resetModal.showModal();
  });
  document.getElementById('reset-modal-cancel').addEventListener('click', function () {
    playTapSound();
    resetModal.close();
  });
  document.getElementById('reset-modal-confirm').addEventListener('click', function () {
    const keepSound = state.soundEnabled;
    const keepDark = state.darkMode;
    state = createDefaultState();
    state.soundEnabled = keepSound;
    state.darkMode = keepDark;
    activeStageId = 1;
    persist();
    playTapSound();
    resetModal.close();
    if (currentDetailNumber !== null) {
      navigateToDashboard();
    } else {
      renderDashboard();
    }
    showToast('Challenge reset to ₹0');
  });
  resetModal.addEventListener('click', function (e) {
    if (e.target === resetModal) resetModal.close();
  });

  // Settings Modal
  document.getElementById('btn-settings').addEventListener('click', function () {
    playTapSound();
    if (typeof settingsModal.showModal === 'function') settingsModal.showModal();
  });
  document.getElementById('settings-modal-close').addEventListener('click', function () {
    settingsModal.close();
  });
  document.getElementById('settings-modal-done').addEventListener('click', function () {
    settingsModal.close();
  });
  settingsModal.addEventListener('click', function (e) {
    if (e.target === settingsModal) settingsModal.close();
  });

  // Export / Import Backup
  document.getElementById('btn-export-data').addEventListener('click', function () {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '365-savings-2027-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  });

  document.getElementById('input-import-data').addEventListener('change', function (e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const imported = JSON.parse(String(reader.result));
        if (!imported || typeof imported !== 'object' || Array.isArray(imported)) throw new Error('Invalid');
        state = normalizeState(imported);
        persist();
        applyThemeAndSound();
        renderDashboard();
        if (currentDetailNumber !== null) renderDetail(currentDetailNumber);
        settingsModal.close();
        showToast('Backup restored!');
      } catch (err) {
        showToast('Invalid backup file');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });

  // Mobile Bottom Nav
  const mobileNavBtns = document.querySelectorAll('.mobile-nav-btn');
  mobileNavBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      playTapSound();
      const target = btn.dataset.nav;
      mobileNavBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      if (target === 'settings') {
        if (typeof settingsModal.showModal === 'function') settingsModal.showModal();
        return;
      }
      if (target === 'vault') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (target === 'grid') {
        document.getElementById('section-grid').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (target === 'activity') {
        document.getElementById('section-activity').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // Keyboard shortcuts for Detail view
  document.addEventListener('keydown', function (e) {
    if (currentDetailNumber === null) return;
    if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) return;
    if (e.key === 'ArrowLeft' && currentDetailNumber > 1) {
      navigateToDetail(currentDetailNumber - 1);
    } else if (e.key === 'ArrowRight' && currentDetailNumber < getUnlockedMaxDay()) {
      navigateToDetail(currentDetailNumber + 1);
    } else if (e.key === 'Escape') {
      navigateToDashboard();
    }
  });

  window.addEventListener('hashchange', handleHashChange);

  // -------------------- Init --------------------
  applyThemeAndSound();
  handleHashChange();

  // Register Service Worker for PWA installability & offline support
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then(function (registration) { return registration.update(); })
        .catch(function () {});
    });
  }
})();
