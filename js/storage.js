(function (global) {
  'use strict';

  const NY = (global.NY2027 = global.NY2027 || {});
  const STORAGE_KEY = 'ny2027_danmaku_v1';
  const MAX_CUSTOM_ITEMS = 120;
  const POLL_INTERVAL_MS = 8000;
  const POLL_JITTER_MS = 2500;

  const PRESET_WISHES = [
    '愿 2027 的每一场相遇都恰逢其时',
    '2027 元旦快乐，所念皆所愿 ✨',
    '新的一年，慢一点也没关系，保持热爱',
    '愿家人平安顺遂，万事尽意',
    '愿新年胜旧年，山河远阔，烟火温柔',
    '2027 祝我们都闪闪发光',
    '旧岁千般皆如愿，新年万事定称心',
    '愿财源滚滚，更愿自在欢喜',
    '把遗憾留在 2026，把星光带进 2027',
    '岁岁常欢愉，年年皆胜意',
    '祝屏幕前的你，新年顺风顺水',
    '愿 2027 所有的奔赴都有回响'
  ];

  function isHttpOrigin() {
    const p = global.location && global.location.protocol;
    return p === 'http:' || p === 'https:';
  }

  /**
   * 双模弹幕存储适配器：
   * - 公网/HTTP 服务且后端 D1 就绪时自动使用云端 /api/danmaku + 增量轮询
   * - 本地双击 file:// 或后端未绑定时静默回退到 localStorage
   */
  class DanmakuStore {
    constructor() {
      this.mode = 'local';
      this.listeners = new Set();
      this.customItems = this._loadCustom();
      this.cloudItems = [];
      this.seenIds = new Set();
      this.lastId = 0;
      this.pollTimer = null;
      this.onRemoteItem = null;
    }

    _loadCustom() {
      try {
        const raw = global.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter((item) => item && typeof item.text === 'string' && item.text.trim())
          .slice(-MAX_CUSTOM_ITEMS);
      } catch (err) {
        return [];
      }
    }

    _saveCustom() {
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.customItems));
      } catch (err) {
        // 隐私模式或受限 WebView 静默忽略存储异常
      }
    }

    _saveLocalEntry(text) {
      const entry = {
        id: 'u_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        text: text,
        isSelf: true,
        createdAt: Date.now()
      };
      this.customItems.push(entry);
      if (this.customItems.length > MAX_CUSTOM_ITEMS) {
        this.customItems = this.customItems.slice(-MAX_CUSTOM_ITEMS);
      }
      this._saveCustom();
      this.listeners.forEach((fn) => fn(entry));
      return entry;
    }

    getAll() {
      const presets = PRESET_WISHES.map((text, idx) => ({
        id: 'preset_' + idx,
        text: text,
        isSelf: false
      }));
      const dynamicItems = this.mode === 'cloud' ? this.cloudItems : this.customItems;
      return presets.concat(dynamicItems);
    }

    async initCloud(options) {
      const onModeChange = (options && options.onModeChange) || function () {};
      this.onRemoteItem = (options && options.onRemoteItem) || function () {};

      if (!isHttpOrigin() || typeof global.fetch !== 'function') {
        onModeChange('local');
        return 'local';
      }

      try {
        const res = await global.fetch('/api/danmaku');
        if (!res.ok) {
          onModeChange('local');
          return 'local';
        }
        const data = await res.json();
        if (!data || !data.ok || !Array.isArray(data.items)) {
          onModeChange('local');
          return 'local';
        }

        this.mode = 'cloud';
        this.cloudItems = [];
        this.seenIds.clear();
        this.lastId = 0;

        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          if (!item || typeof item.text !== 'string') continue;
          const idNum = Number(item.id);
          if (Number.isFinite(idNum) && idNum > 0) {
            this.seenIds.add(idNum);
            if (idNum > this.lastId) this.lastId = idNum;
          }
          this.cloudItems.push({
            id: 'c_' + item.id,
            text: item.text,
            isSelf: false,
            createdAt: item.createdAt || Date.now()
          });
        }

        onModeChange('cloud');
        this._startPolling();
        return 'cloud';
      } catch (err) {
        onModeChange('local');
        return 'local';
      }
    }

    _startPolling() {
      this._stopPolling();
      const scheduleNext = () => {
        const delay = POLL_INTERVAL_MS + Math.floor(Math.random() * POLL_JITTER_MS);
        this.pollTimer = global.setTimeout(async () => {
          if (this.mode === 'cloud' && !document.hidden) {
            await this._pollUpdates();
          }
          if (this.mode === 'cloud') {
            scheduleNext();
          }
        }, delay);
      };
      scheduleNext();
    }

    _stopPolling() {
      if (this.pollTimer !== null) {
        global.clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
    }

    async _pollUpdates() {
      try {
        const res = await global.fetch('/api/danmaku');
        if (!res.ok) return;
        const data = await res.json();
        if (!data || !data.ok || !Array.isArray(data.items) || data.items.length === 0) {
          return;
        }

        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          if (!item || typeof item.text !== 'string') continue;
          const idNum = Number(item.id);
          if (Number.isFinite(idNum) && idNum > 0) {
            if (idNum > this.lastId) this.lastId = idNum;
            if (this.seenIds.has(idNum)) {
              continue;
            }
            this.seenIds.add(idNum);
          }

          const entry = {
            id: 'c_' + item.id,
            text: item.text,
            isSelf: false,
            createdAt: item.createdAt || Date.now()
          };
          this.cloudItems.push(entry);
          if (this.cloudItems.length > MAX_CUSTOM_ITEMS) {
            this.cloudItems = this.cloudItems.slice(-MAX_CUSTOM_ITEMS);
          }
          if (this.onRemoteItem) {
            this.onRemoteItem(entry);
          }
        }
      } catch (err) {
        // 弱网下静默等待下一轮轮询
      }
    }

    async add(text, website) {
      if (this.mode !== 'cloud') {
        const entry = this._saveLocalEntry(text);
        return { ok: true, entry: entry };
      }

      try {
        const res = await global.fetch('/api/danmaku', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: text, website: website || '' })
        });
        const data = await res.json().catch(() => null);

        if (
          res.status === 400 ||
          res.status === 403 ||
          res.status === 413 ||
          res.status === 415 ||
          res.status === 429 ||
          (res.status === 503 && data && data.error === 'READONLY_MODE')
        ) {
          return {
            ok: false,
            reason: (data && data.reason) || '发送失败，请稍后再试'
          };
        }

        if (!res.ok || !data || !data.ok || !data.item) {
          const fallbackEntry = this._saveLocalEntry(text);
          return { ok: true, entry: fallbackEntry };
        }

        const item = data.item;
        const idNum = Number(item.id);
        if (Number.isFinite(idNum) && idNum > 0) {
          this.seenIds.add(idNum);
          if (idNum > this.lastId) this.lastId = idNum;
        }

        const entry = {
          id: 'c_' + item.id,
          text: item.text,
          isSelf: true,
          createdAt: item.createdAt || Date.now()
        };
        this.cloudItems.push(entry);
        if (this.cloudItems.length > MAX_CUSTOM_ITEMS) {
          this.cloudItems = this.cloudItems.slice(-MAX_CUSTOM_ITEMS);
        }
        this.listeners.forEach((fn) => fn(entry));
        return { ok: true, entry: entry };
      } catch (err) {
        const fallbackEntry = this._saveLocalEntry(text);
        return { ok: true, entry: fallbackEntry };
      }
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }
  }

  NY.DanmakuStore = DanmakuStore;
})(window);
