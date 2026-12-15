(function (global) {
  'use strict';

  const NY = (global.NY2027 = global.NY2027 || {});

  const MAX_LENGTH = 36;
  const COOLDOWN_MS = 5000;
  const INVISIBLE_CHAR_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
  const HTML_SCRIPT_RE = /<[^>]*>|<script|javascript:|vbscript:|data:text\/html|on[a-z]+\s*=/i;
  const URL_DOMAIN_RE =
    /https?:\/\/|www\.|[a-z0-9-]+\.(?:com|cn|net|org|vip|top|xyz|cc|tv|me|app|io|icu|buzz|shop|site|club|live|fun|hk|tw)(?:[^a-z0-9]|$)|点(?:com|cn|net|org|vip|top|xyz|cc|tv|icu)/i;
  const BLOCKED_WORDS = [
    '傻逼',
    '操你',
    '妈逼',
    '草泥马',
    '滚蛋',
    '色情',
    '黄网',
    '裸聊',
    '约炮',
    '博彩',
    '菠菜',
    '网赌',
    '赌场',
    '葡京',
    '威尼斯人',
    '加微',
    '加v',
    'v信',
    'vx',
    '微信号',
    'qq群',
    '刷单',
    '代刷',
    '兼职日结',
    '成人视频',
    '嫖娼',
    '卖淫',
    '迷药'
  ];

  function sanitizeInputText(raw) {
    return String(raw || '')
      .replace(INVISIBLE_CHAR_RE, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toHalfWidthLower(text) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code === 0x3000) {
        out += ' ';
      } else if (code >= 0xff01 && code <= 0xff5e) {
        out += String.fromCharCode(code - 0xfee0);
      } else {
        out += text[i];
      }
    }
    return out.toLowerCase();
  }

  class DanmakuEngine {
    constructor(layerEl, store) {
      this.layerEl = layerEl;
      this.store = store;
      this.visible = true;
      this.lastSendTs = 0;
      this.laneReadyAt = [];
      this.ambientTimer = null;
      this.cursor = 0;
      this.pool = [];
      this._refreshPool();
    }

    _refreshPool() {
      const list = this.store.getAll();
      // 打乱预置顺序但保留用户自定义条目的出现机会
      this.pool = list.slice().sort(() => Math.random() - 0.5);
      this.cursor = 0;
    }

    _getLaneMetrics() {
      const w = global.innerWidth || 390;
      const h = global.innerHeight || 844;
      const isMobile = w <= 640;
      const laneHeight = isMobile ? 40 : 46;

      const topBarEl = document.querySelector('.top-bar');
      const heroEl = document.querySelector('.hero');
      const dockEl = document.querySelector('.wish-dock');

      const topSafe = topBarEl ? Math.ceil(topBarEl.getBoundingClientRect().bottom) + 12 : isMobile ? 68 : 80;
      const bottomLimit = dockEl ? Math.floor(dockEl.getBoundingClientRect().top) - 12 : h - (isMobile ? 168 : 176);

      const laneTops = [];
      if (heroEl) {
        const heroRect = heroEl.getBoundingClientRect();
        const heroTop = Math.floor(heroRect.top) - 8;
        const heroBottom = Math.ceil(heroRect.bottom) + 8;

        for (let y = topSafe; y + laneHeight <= heroTop; y += laneHeight) {
          laneTops.push(y);
        }
        for (let y = heroBottom; y + laneHeight <= bottomLimit; y += laneHeight) {
          laneTops.push(y);
        }
      }

      if (laneTops.length === 0) {
        for (let y = topSafe; y + laneHeight <= Math.max(topSafe + laneHeight * 2, bottomLimit) && laneTops.length < 3; y += laneHeight) {
          laneTops.push(y);
        }
      }

      const count = laneTops.length;
      if (this.laneReadyAt.length !== count) {
        this.laneReadyAt = new Array(count).fill(0);
      }

      return { laneTops, count, viewportWidth: w };
    }

    _pickLane(count) {
      const now = Date.now();
      const freeLanes = [];
      let earliestIdx = 0;
      let earliestTime = Infinity;

      for (let i = 0; i < count; i++) {
        const readyAt = this.laneReadyAt[i] || 0;
        if (readyAt <= now) {
          freeLanes.push(i);
        }
        if (readyAt < earliestTime) {
          earliestTime = readyAt;
          earliestIdx = i;
        }
      }

      if (freeLanes.length > 0) {
        return freeLanes[Math.floor(Math.random() * freeLanes.length)];
      }
      return earliestIdx;
    }

    _inspectContentRisk(text) {
      const normalized = toHalfWidthLower(text);
      const compact = normalized.replace(/[\s\-_*~|/\\·•]+/g, '');

      if (HTML_SCRIPT_RE.test(normalized) || HTML_SCRIPT_RE.test(compact)) {
        return '请勿包含网页标签或脚本内容';
      }
      if (URL_DOMAIN_RE.test(normalized) || URL_DOMAIN_RE.test(compact)) {
        return '请勿在弹幕中发送网址或推广链接';
      }
      if (BLOCKED_WORDS.some((word) => normalized.includes(word) || compact.includes(word))) {
        return '请发送友善温暖的新年祝福';
      }
      return null;
    }

    getRemainingCooldownMs() {
      return Math.max(0, COOLDOWN_MS - (Date.now() - this.lastSendTs));
    }

    syncPool() {
      this._refreshPool();
    }

    handleRemoteEntry(entry) {
      if (!entry || !entry.text) return;
      this.pool.push(entry);
      if (this.visible && !document.hidden) {
        this.emit(entry.text, false);
      }
    }

    async submit(rawText, honeypot) {
      const text = sanitizeInputText(rawText);
      if (!text) {
        return { ok: false, reason: '请输入新年愿望后再发送' };
      }
      if (text.length > MAX_LENGTH) {
        return { ok: false, reason: `弹幕请控制在 ${MAX_LENGTH} 字以内` };
      }
      const riskReason = this._inspectContentRisk(text);
      if (riskReason) {
        return { ok: false, reason: riskReason };
      }

      const remain = this.getRemainingCooldownMs();
      if (remain > 0) {
        const sec = Math.ceil(remain / 1000);
        return { ok: false, reason: `发送太快啦，请 ${sec} 秒后再试` };
      }

      const result = await this.store.add(text, honeypot);
      if (!result || !result.ok) {
        return {
          ok: false,
          reason: (result && result.reason) || '发送失败，请稍后再试'
        };
      }

      this.lastSendTs = Date.now();
      this.pool.push(result.entry);
      if (!this.visible) {
        this.setVisible(true);
      }
      this.emit(result.entry.text, true);
      return { ok: true, entry: result.entry };
    }

    emit(text, isSelf) {
      if (!this.visible || !this.layerEl || document.hidden) return;

      const metrics = this._getLaneMetrics();
      const laneIdx = this._pickLane(metrics.count);

      const el = document.createElement('div');
      el.className = isSelf ? 'danmaku-item danmaku-item--self' : 'danmaku-item';
      el.textContent = text;

      const top = metrics.laneTops[laneIdx] || 72;
      el.style.top = top + 'px';

      const baseDuration = metrics.viewportWidth <= 640 ? 9.5 : 13.5;
      const duration = baseDuration + Math.random() * 2.5;

      this.layerEl.appendChild(el);
      const itemWidth = el.offsetWidth || 160;

      // 估算整条弹幕完全进入屏幕所需时间 + 安全间距，避免同轨重叠
      const totalDistance = metrics.viewportWidth + itemWidth + 40;
      const speedPxPerMs = totalDistance / (duration * 1000);
      const safeGapMs = (itemWidth + 56) / speedPxPerMs;
      this.laneReadyAt[laneIdx] = Date.now() + safeGapMs;

      el.style.setProperty('--start-x', metrics.viewportWidth + 24 + 'px');
      el.style.setProperty('--end-x', -(itemWidth + 40) + 'px');
      el.style.animationDuration = duration.toFixed(2) + 's';

      el.addEventListener(
        'animationend',
        function () {
          if (el.parentNode) {
            el.parentNode.removeChild(el);
          }
        },
        { once: true }
      );
    }

    _scheduleAmbient() {
      if (this.ambientTimer !== null) {
        global.clearTimeout(this.ambientTimer);
      }
      const delay = 1900 + Math.random() * 1100;
      this.ambientTimer = global.setTimeout(() => {
        if (this.visible && !document.hidden && this.pool.length > 0) {
          if (this.cursor >= this.pool.length) {
            this._refreshPool();
          }
          const nextItem = this.pool[this.cursor++];
          if (nextItem) {
            this.emit(nextItem.text, false);
          }
        }
        this._scheduleAmbient();
      }, delay);
    }

    start() {
      // 首屏先飘出 2 条营造氛围，避免冷清
      if (this.pool.length >= 2) {
        this.emit(this.pool[0].text, false);
        global.setTimeout(() => this.emit(this.pool[1].text, false), 900);
        this.cursor = 2;
      }
      this._scheduleAmbient();
    }

    setVisible(nextVisible) {
      this.visible = Boolean(nextVisible);
      if (this.layerEl) {
        this.layerEl.classList.toggle('is-hidden', !this.visible);
      }
      return this.visible;
    }

    toggleVisible() {
      return this.setVisible(!this.visible);
    }
  }

  NY.DanmakuEngine = DanmakuEngine;
})(window);
