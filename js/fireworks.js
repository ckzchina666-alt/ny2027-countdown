(function (global) {
  'use strict';

  const NY = (global.NY2027 = global.NY2027 || {});

  // 璀璨高级夜空配色：香槟金、流光金、星光白、玫瑰粉金、极光冰蓝、星云紫、暖桃金
  const LUXURY_PALETTE = [
    '#FFE5B4',
    '#FFD166',
    '#FFFFFF',
    '#FF9EBB',
    '#8FD3FF',
    '#C9A7FF',
    '#FFBA82'
  ];

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255
    };
  }

  function createGlowSprite(size, rgb, stopMidAlpha) {
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d');
    const half = size * 0.5;
    const grad = octx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 1)`);
    grad.addColorStop(0.38, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${stopMidAlpha})`);
    grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
    octx.fillStyle = grad;
    octx.fillRect(0, 0, size, size);
    return off;
  }

  function swapRemove(arr, index) {
    const last = arr.length - 1;
    if (index !== last) {
      arr[index] = arr[last];
    }
    arr.pop();
  }

  class SkyCanvas {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      this.width = global.innerWidth || 390;
      this.height = global.innerHeight || 844;
      this.dpr = 1;
      this.isMobile = this.width <= 640;

      this.stars = [];
      this.snowflakes = [];
      this.rockets = [];
      this.particles = [];
      this.flashes = [];
      this.scheduledLaunches = [];

      this.celebrating = false;
      this.nextAutoBurstAt = 0;
      this.rafId = null;
      this.lastFrameTs = 0;

      this.snowSprites = null;
      this.flashSprites = new Map();

      this._handleResize = this.resize.bind(this);
      this._loop = this.loop.bind(this);
    }

    _initSprites() {
      if (this.snowSprites) return;
      this.snowSprites = {
        cool: createGlowSprite(24, { r: 232, g: 238, b: 248 }, 0.45),
        warm: createGlowSprite(24, { r: 243, g: 223, b: 193 }, 0.45)
      };
      for (let i = 0; i < LUXURY_PALETTE.length; i++) {
        const hex = LUXURY_PALETTE[i];
        this.flashSprites.set(hex, createGlowSprite(64, hexToRgb(hex), 0.35));
      }
    }

    init() {
      this._initSprites();
      this.resize();
      global.addEventListener('resize', this._handleResize);
      this.lastFrameTs = performance.now();
      this.rafId = global.requestAnimationFrame(this._loop);
    }

    resize() {
      this.width = global.innerWidth || 390;
      this.height = global.innerHeight || 844;
      this.isMobile = this.width <= 640;
      this.dpr = Math.min(global.devicePixelRatio || 1, 1.5);

      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = this.width + 'px';
      this.canvas.style.height = this.height + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this._buildStars();
      this._buildSnowflakes();
    }

    _buildStars() {
      const targetCount = this.isMobile ? 36 : 64;
      this.stars = [];
      for (let i = 0; i < targetCount; i++) {
        this.stars.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height * 0.85,
          r: 0.6 + Math.random() * 1.1,
          alpha: 0.16 + Math.random() * 0.44,
          phase: Math.random() * Math.PI * 2,
          speed: 0.6 + Math.random() * 1.4
        });
      }
    }

    _createSnowflake(randomY) {
      // 3 层景深：0=远景微粒，1=中景柔雪，2=近景柔光雪花
      const r = Math.random();
      const layer = r < 0.48 ? 0 : r < 0.84 ? 1 : 2;
      const radiusByLayer = [1.0 + Math.random() * 0.8, 2.2 + Math.random() * 1.4, 3.6 + Math.random() * 2.2];
      const speedYByLayer = [14 + Math.random() * 12, 24 + Math.random() * 16, 36 + Math.random() * 22];
      const alphaByLayer = [0.22 + Math.random() * 0.16, 0.34 + Math.random() * 0.22, 0.46 + Math.random() * 0.26];

      return {
        layer: layer,
        x: Math.random() * this.width,
        y: randomY ? Math.random() * this.height : -12 - Math.random() * 24,
        radius: radiusByLayer[layer],
        vy: speedYByLayer[layer],
        vx: (Math.random() - 0.35) * (6 + layer * 4),
        alpha: alphaByLayer[layer],
        swayAmp: 8 + layer * 7,
        swaySpeed: 0.5 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        warmTint: Math.random() < 0.24
      };
    }

    _buildSnowflakes() {
      const count = this.isMobile ? 34 : 58;
      this.snowflakes = [];
      for (let i = 0; i < count; i++) {
        this.snowflakes.push(this._createSnowflake(true));
      }
    }

    setCelebration(active) {
      const next = Boolean(active);
      if (next && !this.celebrating) {
        this.celebrating = true;
        const now = performance.now();
        const salvo = [
          { x: 0.18, y: 0.34, delay: 0 },
          { x: 0.34, y: 0.26, delay: 120 },
          { x: 0.5, y: 0.21, delay: 240 },
          { x: 0.66, y: 0.27, delay: 360 },
          { x: 0.82, y: 0.35, delay: 480 }
        ];
        for (let i = 0; i < salvo.length; i++) {
          const item = salvo[i];
          this.scheduledLaunches.push({
            at: now + item.delay,
            x: this.width * item.x,
            y: this.height * item.y + (Math.random() - 0.5) * 32
          });
        }
        this.nextAutoBurstAt = now + 720;
      } else if (!next) {
        this.celebrating = false;
        this.scheduledLaunches.length = 0;
      }
    }

    launchAt(targetX, targetY) {
      const clampedX = Math.max(36, Math.min(this.width - 36, targetX));
      const clampedY = Math.max(54, Math.min(this.height * 0.68, targetY));
      const startX = clampedX + (Math.random() - 0.5) * 68;
      const startY = this.height + 10;
      const color = LUXURY_PALETTE[Math.floor(Math.random() * LUXURY_PALETTE.length)];

      const dy = startY - clampedY;
      const gravity = 470;
      const flightTime = 0.52 + Math.random() * 0.22;
      const vx = (clampedX - startX) / flightTime;
      const vy = -(dy / flightTime + 0.5 * gravity * flightTime);

      this.rockets.push({
        x: startX,
        y: startY,
        vx: vx,
        vy: vy,
        gravity: gravity,
        targetY: clampedY,
        color: color
      });
    }

    _pushParticle(p) {
      const maxParticles = this.isMobile ? 420 : 850;
      if (this.particles.length >= maxParticles) {
        return;
      }
      this.particles.push(p);
    }

    _explode(x, y, baseColor) {
      const styles = ['double-chrysanthemum', 'golden-willow', 'glitter-bloom'];
      const style = styles[Math.floor(Math.random() * styles.length)];
      const secondaryColor = LUXURY_PALETTE[Math.floor(Math.random() * LUXURY_PALETTE.length)];
      const scale = this.isMobile ? 0.78 : 1.08;

      // 爆心柔光闪耀
      this.flashes.push({
        x: x,
        y: y,
        color: baseColor,
        radius: (this.isMobile ? 64 : 96),
        alpha: 0.85,
        decay: 3.8
      });

      if (style === 'double-chrysanthemum') {
        const outerCount = this.isMobile ? 54 : 92;
        for (let i = 0; i < outerCount; i++) {
          const angle = (Math.PI * 2 * i) / outerCount + (Math.random() - 0.5) * 0.1;
          const speed = (145 + Math.random() * 115) * scale;
          this._pushParticle({
            x: x,
            y: y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            drag: 0.962,
            gravity: 115,
            alpha: 1,
            decay: 0.44 + Math.random() * 0.26,
            size: 1.5 + Math.random() * 1.1,
            trailSec: 0.048,
            color: i % 5 === 0 ? '#FFFFFF' : baseColor,
            twinkle: Math.random() < 0.35
          });
        }
        const innerCount = this.isMobile ? 22 : 36;
        for (let j = 0; j < innerCount; j++) {
          const angle = (Math.PI * 2 * j) / innerCount + (Math.random() - 0.5) * 0.14;
          const speed = (68 + Math.random() * 52) * scale;
          this._pushParticle({
            x: x,
            y: y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            drag: 0.958,
            gravity: 95,
            alpha: 1,
            decay: 0.52 + Math.random() * 0.28,
            size: 1.4 + Math.random() * 0.9,
            trailSec: 0.04,
            color: secondaryColor,
            twinkle: true
          });
        }
        return;
      }

      if (style === 'golden-willow') {
        const willowCount = this.isMobile ? 60 : 104;
        for (let i = 0; i < willowCount; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = (65 + Math.random() * 185) * scale;
          this._pushParticle({
            x: x,
            y: y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            drag: 0.968,
            gravity: 145,
            alpha: 1,
            decay: 0.32 + Math.random() * 0.2,
            size: 1.6 + Math.random() * 1.2,
            trailSec: 0.068,
            color: Math.random() < 0.7 ? '#FFE5B4' : '#FFD166',
            twinkle: Math.random() < 0.65
          });
        }
        return;
      }

      // glitter-bloom
      const bloomCount = this.isMobile ? 58 : 98;
      for (let i = 0; i < bloomCount; i++) {
        const angle = (Math.PI * 2 * i) / bloomCount + (Math.random() - 0.5) * 0.22;
        const speed = (75 + Math.random() * 195) * scale;
        const useAlt = Math.random() < 0.38;
        this._pushParticle({
          x: x,
          y: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          drag: 0.96,
          gravity: 112,
          alpha: 1,
          decay: 0.42 + Math.random() * 0.32,
          size: 1.3 + Math.random() * 1.3,
          trailSec: 0.046,
          color: useAlt ? secondaryColor : baseColor,
          twinkle: Math.random() < 0.72
        });
      }
    }

    _drawStars(ctx, timeSec) {
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        const flicker = 0.65 + 0.35 * Math.sin(timeSec * s.speed + s.phase);
        ctx.fillStyle = `rgba(232, 237, 245, ${(s.alpha * flicker).toFixed(3)})`;
        ctx.fillRect(s.x, s.y, s.r * 1.6, s.r * 1.6);
      }
    }

    _updateAndDrawSnow(ctx, dt, timeSec) {
      for (let i = 0; i < this.snowflakes.length; i++) {
        const f = this.snowflakes[i];
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(timeSec * f.swaySpeed + f.phase) * f.swayAmp * 0.35) * dt;

        if (f.y > this.height + 16) {
          this.snowflakes[i] = this._createSnowflake(false);
          continue;
        }
        if (f.x < -16) f.x = this.width + 14;
        if (f.x > this.width + 16) f.x = -14;

        if (f.layer === 0) {
          ctx.globalAlpha = f.alpha;
          ctx.fillStyle = f.warmTint ? '#F3DFC1' : '#E8EEF8';
          const d = f.radius * 1.8;
          ctx.fillRect(f.x - d * 0.5, f.y - d * 0.5, d, d);
        } else {
          const sprite = f.warmTint ? this.snowSprites.warm : this.snowSprites.cool;
          const size = f.radius * 3.4;
          ctx.globalAlpha = f.alpha;
          ctx.drawImage(sprite, f.x - size * 0.5, f.y - size * 0.5, size, size);
        }
      }
      ctx.globalAlpha = 1;
    }

    _updateAndDrawFireworks(ctx, dt, now) {
      // 处理开场排期齐放
      for (let i = this.scheduledLaunches.length - 1; i >= 0; i--) {
        const item = this.scheduledLaunches[i];
        if (now >= item.at) {
          this.launchAt(item.x, item.y);
          swapRemove(this.scheduledLaunches, i);
        }
      }

      if (this.celebrating && now >= this.nextAutoBurstAt) {
        const rx = this.width * (0.12 + Math.random() * 0.76);
        const ry = this.height * (0.14 + Math.random() * 0.36);
        this.launchAt(rx, ry);
        // 桌面端高概率双发齐鸣，营造更灿烂的零点夜空
        if (!this.isMobile && Math.random() < 0.42) {
          const rx2 = this.width * (0.14 + Math.random() * 0.72);
          const ry2 = this.height * (0.16 + Math.random() * 0.34);
          this.launchAt(rx2, ry2);
        }
        const minGap = this.isMobile ? 480 : 320;
        const randGap = this.isMobile ? 280 : 240;
        this.nextAutoBurstAt = now + minGap + Math.random() * randGap;
      }

      const prevComposite = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';

      // 爆心辉光晕
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        const fl = this.flashes[i];
        fl.alpha -= fl.decay * dt;
        if (fl.alpha <= 0.02) {
          swapRemove(this.flashes, i);
          continue;
        }
        const sprite = this.flashSprites.get(fl.color);
        if (sprite) {
          const size = fl.radius * 2;
          ctx.globalAlpha = fl.alpha * 0.58;
          ctx.drawImage(sprite, fl.x - fl.radius, fl.y - fl.radius, size, size);
        }
      }

      // 更新火箭升空（基于速度矢量绘制尾迹，零数组分配）
      ctx.lineCap = 'round';
      for (let i = this.rockets.length - 1; i >= 0; i--) {
        const r = this.rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += r.gravity * dt;

        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2.0;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(r.x - r.vx * 0.045, r.y - r.vy * 0.045);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();

        if (r.vy >= -20 || r.y <= r.targetY) {
          this._explode(r.x, r.y, r.color);
          swapRemove(this.rockets, i);
        }
      }

      // 更新烟花粒子
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        const dragFactor = Math.pow(p.drag, dt * 60);
        p.vx *= dragFactor;
        p.vy *= dragFactor;
        p.vy += p.gravity * dt;

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.alpha -= p.decay * dt;

        if (p.alpha <= 0.02) {
          swapRemove(this.particles, i);
          continue;
        }

        const shimmer = p.twinkle && p.alpha < 0.62 ? (Math.random() < 0.32 ? 0.28 : 1) : 1;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.globalAlpha = Math.max(0, p.alpha * shimmer);
        ctx.beginPath();
        ctx.moveTo(p.x - p.vx * p.trailSec, p.y - p.vy * p.trailSec);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = prevComposite;
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;
      const timeSec = now * 0.001;

      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.width, this.height);

      this._drawStars(ctx, timeSec);
      this._updateAndDrawSnow(ctx, dt, timeSec);
      this._updateAndDrawFireworks(ctx, dt, now);

      this.rafId = global.requestAnimationFrame(this._loop);
    }
  }

  NY.SkyCanvas = SkyCanvas;
})(window);
