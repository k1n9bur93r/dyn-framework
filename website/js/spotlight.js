export class Spotlight {
  static RADIUS  = 95;
  static FADE_MS = 650;
  static HOLD_MS = 400;
  static easeCubic(t) { return t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2; }

  constructor(surface, target, isEnabled) {
    this.surface   = surface;
    this.target    = target;
    this.isEnabled = isEnabled;
    this.x = 0; this.y = 0;
    this.radius = 0; this.alpha = 1;
    this.state = 'hidden';
    this.holdTimer = null;
    this.rafId = null;
    this.fadeFromAlpha = 0;
    this.fadeFromRadius = 0;
    this.fadeStart = 0;

    surface.addEventListener('mousemove', (e) => this.onMove(e));
    surface.addEventListener('mouseleave', () => this.beginFade());
  }

  onMove(e) {
    if (!this.isEnabled()) return;
    const rect = this.surface.getBoundingClientRect();
    this.x = e.clientX - rect.left;
    this.y = e.clientY - rect.top;
    this.state = 'showing';
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => this.beginFade(), Spotlight.HOLD_MS);
    this.ensureRunning();
  }

  beginFade() {
    if (this.state !== 'showing') return;
    this.fadeFromAlpha  = this.alpha;
    this.fadeFromRadius = this.radius;
    this.fadeStart      = performance.now();
    this.state          = 'fading';
  }

  reset() {
    clearTimeout(this.holdTimer);
    this.state = 'hidden';
    this.alpha = 1;
    this.radius = 0;
    this.applyMask();
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
  }

  ensureRunning() {
    if (this.rafId !== null) return;
    const tick = (ts) => {
      this.step(ts);
      this.applyMask();
      if (this.state === 'hidden') { this.rafId = null; return; }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  step(ts) {
    if (this.state === 'showing') {
      this.radius += (Spotlight.RADIUS - this.radius) * 0.15;
      this.alpha  += (0 - this.alpha) * 0.2;
    } else if (this.state === 'fading') {
      const t = Math.min(1, (ts - this.fadeStart) / Spotlight.FADE_MS);
      const e = Spotlight.easeCubic(t);
      this.alpha  = this.fadeFromAlpha + (1 - this.fadeFromAlpha) * e;
      this.radius = this.fadeFromRadius * (1 - e * 0.3);
      if (t >= 1) { this.state = 'hidden'; this.alpha = 1; this.radius = 0; }
    }
  }

  applyMask() {
    if (!this.isEnabled() || this.state === 'hidden') {
      this.target.style.webkitMaskImage = '';
      this.target.style.maskImage = '';
      return;
    }
    const inner = this.radius * 0.45;
    const grad  = `radial-gradient(circle at ${this.x}px ${this.y}px, rgba(0,0,0,${this.alpha}) ${inner}px, black ${this.radius}px)`;
    this.target.style.webkitMaskImage = grad;
    this.target.style.maskImage = grad;
  }
}
