(function (global) {
  'use strict';

  const NY = (global.NY2027 = global.NY2027 || {});
  const FONT_STORAGE_KEY = 'ny2027_font_style_v1';
  const DEFAULT_FONT_STYLE = 'art-deco';
  const ALLOWED_FONT_STYLES = [
    'art-deco',
    'neon-lines',
    'shadow-3d',
    'cyber-glow',
    'retro-pixel',
    'minimal-sans'
  ];

  function initApp() {
    const els = {
      statusBadge: document.getElementById('status-badge'),
      beijingClock: document.getElementById('beijing-clock'),
      countdownView: document.getElementById('countdown-view'),
      countdownGrid: document.getElementById('countdown-grid'),
      celebrationView: document.getElementById('celebration-view'),
      cdDays: document.getElementById('cd-days'),
      cdHours: document.getElementById('cd-hours'),
      cdMinutes: document.getElementById('cd-minutes'),
      cdSeconds: document.getElementById('cd-seconds'),
      btnFontPicker: document.getElementById('btn-font-picker'),
      fontPickerPanel: document.getElementById('font-picker-panel'),
      fontOptions: document.querySelectorAll('.font-option'),
      btnToggleDanmaku: document.getElementById('btn-toggle-danmaku'),
      btnFullscreen: document.getElementById('btn-fullscreen'),
      btnExitFullscreen: document.getElementById('btn-exit-fullscreen'),
      btnPreviewMidnight: document.getElementById('btn-preview-midnight'),
      danmakuLayer: document.getElementById('danmaku-layer'),
      danmakuForm: document.getElementById('danmaku-form'),
      danmakuInput: document.getElementById('danmaku-input'),
      danmakuHp: document.getElementById('danmaku-hp'),
      btnSend: document.getElementById('btn-send'),
      formHint: document.getElementById('form-hint'),
      skyCanvas: document.getElementById('sky-canvas'),
      wishChips: document.querySelectorAll('.wish-chip')
    };

    const store = new NY.DanmakuStore();
    const danmaku = new NY.DanmakuEngine(els.danmakuLayer, store);
    const sky = new NY.SkyCanvas(els.skyCanvas);

    let hintTimer = null;
    let defaultHint = '弹幕最多 36 字 · 仅保存于当前设备';
    let isSubmitting = false;
    let isEmbedded = false;

    try {
      isEmbedded = global.top !== global.self;
    } catch (err) {
      isEmbedded = true;
    }

    // 倒计时艺术字切换与本地记忆
    function loadSavedFont() {
      try {
        const saved = global.localStorage.getItem(FONT_STORAGE_KEY);
        if (saved && ALLOWED_FONT_STYLES.indexOf(saved) !== -1) {
          return saved;
        }
      } catch (err) {
        // 隐私模式静默回退默认字体
      }
      return DEFAULT_FONT_STYLE;
    }

    function applyCountdownFont(fontId, persist) {
      const target =
        ALLOWED_FONT_STYLES.indexOf(fontId) !== -1 ? fontId : DEFAULT_FONT_STYLE;
      document.body.dataset.countdownFont = target;

      els.fontOptions.forEach(function (opt) {
        const active = opt.getAttribute('data-font') === target;
        opt.classList.toggle('is-selected', active);
        opt.setAttribute('aria-checked', String(active));
      });

      if (persist) {
        try {
          global.localStorage.setItem(FONT_STORAGE_KEY, target);
        } catch (err) {
          // 静默忽略存储异常
        }
      }
    }

    function setFontPickerOpen(open) {
      if (!els.fontPickerPanel || !els.btnFontPicker) return;
      const next = Boolean(open);
      els.fontPickerPanel.classList.toggle('is-hidden', !next);
      els.btnFontPicker.setAttribute('aria-expanded', String(next));
      els.btnFontPicker.classList.toggle('is-active', next);
    }

    applyCountdownFont(loadSavedFont(), false);

    if (els.btnFontPicker && els.fontPickerPanel) {
      els.btnFontPicker.addEventListener('click', function () {
        const isClosed = els.fontPickerPanel.classList.contains('is-hidden');
        setFontPickerOpen(isClosed);
      });

      els.fontOptions.forEach(function (opt) {
        opt.addEventListener('click', function () {
          const nextFont = opt.getAttribute('data-font');
          applyCountdownFont(nextFont, true);
          setFontPickerOpen(false);
        });
      });
    }

    function setFormHint(message, isWarn) {
      els.formHint.textContent = message;
      els.formHint.classList.toggle('is-warn', Boolean(isWarn));
      if (hintTimer !== null) {
        global.clearTimeout(hintTimer);
      }
      if (message !== defaultHint) {
        hintTimer = global.setTimeout(() => {
          els.formHint.textContent = defaultHint;
          els.formHint.classList.remove('is-warn');
        }, 2600);
      }
    }

    function updateCountdownView(snap) {
      els.beijingClock.textContent = snap.beijingClock;

      if (snap.isPreview) {
        els.statusBadge.textContent = '零点预览模式 · UTC+8';
        els.statusBadge.classList.add('is-preview');
        els.btnPreviewMidnight.textContent = '返回真实时间';
        els.btnPreviewMidnight.classList.add('is-active');
      } else {
        els.statusBadge.textContent = '北京时间 · UTC+8';
        els.statusBadge.classList.remove('is-preview');
        els.btnPreviewMidnight.textContent = '预览零点';
        els.btnPreviewMidnight.classList.remove('is-active');
      }

      if (snap.isMidnight) {
        els.countdownView.classList.add('is-hidden');
        els.celebrationView.classList.remove('is-hidden');
        els.celebrationView.setAttribute('aria-hidden', 'false');
        els.countdownGrid.classList.remove('is-final-countdown');
        sky.setCelebration(true);
      } else {
        els.celebrationView.classList.add('is-hidden');
        els.celebrationView.setAttribute('aria-hidden', 'true');
        els.countdownView.classList.remove('is-hidden');
        sky.setCelebration(false);

        els.cdDays.textContent = snap.days;
        els.cdHours.textContent = snap.hours;
        els.cdMinutes.textContent = snap.minutes;
        els.cdSeconds.textContent = snap.seconds;

        const isFinal = snap.totalSeconds > 0 && snap.totalSeconds <= 5;
        els.countdownGrid.classList.toggle('is-final-countdown', isFinal);
      }
    }

    const timeService = new NY.TimeService({
      onTick: updateCountdownView,
      onMidnight: function () {
        sky.setCelebration(true);
      }
    });

    // 弹幕开关
    els.btnToggleDanmaku.addEventListener('click', function () {
      const visible = danmaku.toggleVisible();
      els.btnToggleDanmaku.textContent = visible ? '隐藏弹幕' : '显示弹幕';
      els.btnToggleDanmaku.setAttribute('aria-pressed', String(visible));
    });

    // 一键预览零点 / 返回真实时间
    els.btnPreviewMidnight.addEventListener('click', function () {
      if (timeService.isPreviewing()) {
        timeService.exitPreview();
      } else {
        timeService.startPreview(5);
      }
    });

    // 拍照全屏模式（跨年拍照发朋友圈专用）
    let isPhotoMode = false;

    function setPhotoMode(active, syncNative) {
      const next = Boolean(active);
      isPhotoMode = next;
      if (next) {
        setFontPickerOpen(false);
      }
      document.body.classList.toggle('is-photo-mode', next);
      if (els.btnExitFullscreen) {
        els.btnExitFullscreen.classList.toggle('is-hidden', !next);
      }

      if (!syncNative) return;
      if (next) {
        const root = document.documentElement;
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        if (typeof req === 'function') {
          try {
            const p = req.call(root);
            if (p && typeof p.catch === 'function') p.catch(function () {});
          } catch (err) {
            // 微信内置浏览器或 iOS Safari 不支持原生 Fullscreen 时保留纯视觉全屏态
          }
        }
      } else {
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
          const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
          if (typeof exitFn === 'function') {
            try {
              const p = exitFn.call(document);
              if (p && typeof p.catch === 'function') p.catch(function () {});
            } catch (err) {
              // 静默忽略退出异常
            }
          }
        }
      }
    }

    if (els.btnFullscreen) {
      els.btnFullscreen.addEventListener('click', function () {
        setPhotoMode(true, true);
      });
    }

    if (els.btnExitFullscreen) {
      els.btnExitFullscreen.addEventListener('click', function () {
        setPhotoMode(false, true);
      });
    }

    function handleFullscreenChange() {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (!fsEl && isPhotoMode) {
        setPhotoMode(false, false);
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        setFontPickerOpen(false);
        if (isPhotoMode) {
          setPhotoMode(false, true);
        }
      }
    });

    // 防 iframe 点击劫持兜底保护
    if (isEmbedded) {
      defaultHint = '检测到页面处于嵌套框架中，为防劫持已禁用发送功能';
      els.formHint.textContent = defaultHint;
      els.formHint.classList.add('is-warn');
      if (els.btnSend) els.btnSend.disabled = true;
      if (els.danmakuInput) els.danmakuInput.disabled = true;
      els.wishChips.forEach(function (chip) {
        chip.disabled = true;
      });
    }

    // 发送自定义弹幕
    async function handleSubmitWish(text, clearInput) {
      if (isEmbedded || isSubmitting) return;
      isSubmitting = true;
      els.btnSend.disabled = true;
      const hpValue = els.danmakuHp ? els.danmakuHp.value : '';
      try {
        const res = await danmaku.submit(text, hpValue);
        if (res.ok) {
          if (clearInput) {
            els.danmakuInput.value = '';
          }
          setFormHint('你的新年愿望已飘向夜空 ✨', true);
        } else {
          setFormHint(res.reason, true);
        }
      } finally {
        isSubmitting = false;
        els.btnSend.disabled = isEmbedded;
      }
    }

    els.danmakuForm.addEventListener('submit', function (e) {
      e.preventDefault();
      handleSubmitWish(els.danmakuInput.value, true);
    });

    // 快捷祝福点击发送
    els.wishChips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        const wish = chip.getAttribute('data-wish') || chip.textContent;
        handleSubmitWish(wish, false);
      });
    });

    // 点击面板外自动收起字体选择器；点击夜空空白处放一朵烟花
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.font-picker-wrap')) {
        setFontPickerOpen(false);
      }
      if (e.target.closest('button, input, form, a, .wish-dock, .top-bar, .font-picker-wrap, .font-picker-panel')) {
        return;
      }
      sky.launchAt(e.clientX, e.clientY);
    });

    async function syncServerTime() {
      const p = global.location && global.location.protocol;
      if ((p !== 'http:' && p !== 'https:') || typeof global.fetch !== 'function') {
        return;
      }
      try {
        const t0 = Date.now();
        const res = await global.fetch('/api/time', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const t1 = Date.now();
        if (data && data.ok && typeof data.now === 'number') {
          const halfRtt = Math.round((t1 - t0) / 2);
          timeService.setServerOffset(data.now + halfRtt - t1);
        }
      } catch (err) {
        // 离线或无服务端时静默使用本地时间
      }
    }

    sky.init();
    danmaku.start();
    timeService.start();

    syncServerTime();
    store.initCloud({
      onModeChange: function (mode) {
        if (mode === 'cloud') {
          defaultHint = '多人实时弹幕已连接 · 最多 36 字';
          els.formHint.textContent = defaultHint;
          els.formHint.classList.remove('is-warn');
          danmaku.syncPool();
        }
      },
      onRemoteItem: function (entry) {
        danmaku.handleRemoteEntry(entry);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', initApp);
})(window);
