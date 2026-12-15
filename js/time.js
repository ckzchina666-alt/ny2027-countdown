(function (global) {
  'use strict';

  const NY = (global.NY2027 = global.NY2027 || {});

  const TARGET_TS = Date.parse('2027-01-01T00:00:00+08:00');
  const BEIJING_OFFSET_MS = 8 * 3600 * 1000;

  function pad2(num) {
    return num < 10 ? '0' + num : String(num);
  }

  /**
   * 纯 UTC+8 偏移格式化北京时间，避免老旧微信 WebView 缺失 IANA 时区库导致异常
   */
  function formatBeijingClock(ts) {
    const bj = new Date(ts + BEIJING_OFFSET_MS);
    const y = bj.getUTCFullYear();
    const m = pad2(bj.getUTCMonth() + 1);
    const d = pad2(bj.getUTCDate());
    const hh = pad2(bj.getUTCHours());
    const mm = pad2(bj.getUTCMinutes());
    const ss = pad2(bj.getUTCSeconds());
    return `${y}.${m}.${d} ${hh}:${mm}:${ss}`;
  }

  class TimeService {
    constructor(options) {
      this.onTick = (options && options.onTick) || function () {};
      this.onMidnight = (options && options.onMidnight) || function () {};
      this.serverOffsetMs = 0;
      this.previewTargetTs = null;
      this.midnightFired = false;
      this.timerId = null;
    }

    /**
     * 预留第二阶段云端时间校准接口
     */
    setServerOffset(offsetMs) {
      this.serverOffsetMs = Number(offsetMs) || 0;
    }

    getNowTs() {
      return Date.now() + this.serverOffsetMs;
    }

    isPreviewing() {
      return this.previewTargetTs !== null;
    }

    startPreview(seconds) {
      const durationSec = typeof seconds === 'number' && seconds > 0 ? seconds : 5;
      this.previewTargetTs = this.getNowTs() + durationSec * 1000;
      this.midnightFired = false;
      this.tick();
    }

    exitPreview() {
      this.previewTargetTs = null;
      this.midnightFired = this.getNowTs() >= TARGET_TS;
      this.tick();
    }

    getSnapshot() {
      const nowTs = this.getNowTs();
      const effectiveTarget = this.previewTargetTs !== null ? this.previewTargetTs : TARGET_TS;
      const diffMs = Math.max(0, effectiveTarget - nowTs);

      const totalSeconds = Math.ceil(diffMs / 1000);
      const isMidnight = diffMs <= 0;

      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      const displayClockTs =
        this.previewTargetTs !== null
          ? TARGET_TS - diffMs
          : nowTs;

      return {
        isPreview: this.isPreviewing(),
        isMidnight: isMidnight,
        totalSeconds: totalSeconds,
        days: pad2(days),
        hours: pad2(hours),
        minutes: pad2(minutes),
        seconds: pad2(seconds),
        beijingClock: formatBeijingClock(displayClockTs)
      };
    }

    tick() {
      const snap = this.getSnapshot();
      this.onTick(snap);
      if (snap.isMidnight && !this.midnightFired) {
        this.midnightFired = true;
        this.onMidnight(snap);
      }
    }

    start() {
      this.stop();
      this.tick();
      this.timerId = global.setInterval(() => this.tick(), 200);
    }

    stop() {
      if (this.timerId !== null) {
        global.clearInterval(this.timerId);
        this.timerId = null;
      }
    }
  }

  NY.TimeService = TimeService;
})(window);
