/**
 * Fluid spring physics and gesture utilities inspired by Apple's
 * "Designing Fluid Interfaces" (WWDC 2018).
 *
 * Uses Apple's designer-friendly (dampingRatio, response) parameterization:
 * - dampingRatio = 1.0 → critically damped, no overshoot (default UI)
 * - dampingRatio ≈ 0.8 → gentle physical bounce (momentum-driven gestures)
 * - response (seconds) → how quickly the spring reaches its target
 */

export interface SpringConfig {
  /** 1.0 = critically damped (default), < 1.0 = slight overshoot for flicks */
  dampingRatio?: number;
  /** Approximate response time in seconds (default 0.36) */
  response?: number;
  /** Rest position threshold */
  restDelta?: number;
  /** Rest velocity threshold (units/sec) */
  restSpeed?: number;
}

export interface SpringHandle {
  /** Retarget the spring mid-flight while preserving live position and velocity. */
  setTarget: (target: number, velocityOverride?: number) => void;
  /** Jump directly to a value (e.g., during 1:1 pointer drag) and pause spring stepping. */
  jump: (value: number, velocity?: number) => void;
  /** Current live presentation value. */
  getValue: () => number;
  /** Current velocity in units/sec. */
  getVelocity: () => number;
  /** Cancel any active animation frame. */
  stop: () => void;
}

/**
 * Checks whether the user prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Apple's exponential-decay momentum projection (Designing Fluid Interfaces).
 * Projects where a gesture will come to rest based on its release velocity.
 *
 * @param initialVelocity Velocity in px/s
 * @param decelerationRate 0.998 for standard scroll feel, 0.99 for snappier drawers
 */
export function projectMomentum(initialVelocity: number, decelerationRate = 0.994): number {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Apple's progressive rubber-band resistance past a soft boundary.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * Creates an interruptible, velocity-preserving 1D spring driver synced to rAF.
 * Can be grabbed, reversed, or retargeted at any frame with zero velocity discontinuity.
 */
export function createSpringDriver(
  initialValue: number,
  onUpdate: (value: number) => void,
  config: SpringConfig = {},
  onRest?: () => void,
): SpringHandle {
  const dampingRatio = config.dampingRatio ?? 1.0;
  const response = Math.max(0.05, config.response ?? 0.36);
  const restDelta = config.restDelta ?? 0.25;
  const restSpeed = config.restSpeed ?? 0.5;

  // Convert Apple's (dampingRatio, response) to angular frequency & stiffness/damping
  const omega = (2 * Math.PI) / response;
  const stiffness = omega * omega;
  const damping = 2 * dampingRatio * omega;

  let value = initialValue;
  let target = initialValue;
  let velocity = 0;
  let rafId: number | null = null;
  let lastTime: number | null = null;

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTime = null;
  };

  const step = (now: number) => {
    const prevTime = lastTime ?? now;
    // Clamp dt to avoid instability after tab switches while stepping immediately on frame 1
    const dt = Math.min(0.032, Math.max(0.004, (now - prevTime) / 1000));
    lastTime = now;

    // Semi-implicit Euler sub-stepping for high accuracy even on 60Hz/120Hz displays
    const subSteps = 2;
    const subDt = dt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const displacement = value - target;
      const acceleration = -stiffness * displacement - damping * velocity;
      velocity += acceleration * subDt;
      value += velocity * subDt;
    }

    const isAtRest = Math.abs(value - target) <= restDelta && Math.abs(velocity) <= restSpeed;
    if (isAtRest) {
      value = target;
      velocity = 0;
      onUpdate(value);
      stop();
      onRest?.();
      return;
    }

    onUpdate(value);
    rafId = requestAnimationFrame(step);
  };

  const setTarget = (nextTarget: number, velocityOverride?: number) => {
    target = nextTarget;
    if (typeof velocityOverride === 'number' && Number.isFinite(velocityOverride)) {
      velocity = velocityOverride;
    }

    if (prefersReducedMotion()) {
      stop();
      value = nextTarget;
      velocity = 0;
      onUpdate(value);
      onRest?.();
      return;
    }

    if (Math.abs(value - target) <= restDelta && Math.abs(velocity) <= restSpeed) {
      stop();
      value = target;
      velocity = 0;
      onUpdate(value);
      onRest?.();
      return;
    }

    if (rafId === null) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(step);
    }
  };

  const jump = (nextValue: number, nextVelocity = 0) => {
    stop();
    value = nextValue;
    target = nextValue;
    velocity = nextVelocity;
    onUpdate(value);
  };

  return {
    setTarget,
    jump,
    getValue: () => value,
    getVelocity: () => velocity,
    stop,
  };
}

/**
 * Tracks a short rolling window of pointer samples for accurate release velocity (px/s).
 */
export class VelocityTracker {
  private samples: Array<{ pos: number; time: number }> = [];
  private readonly maxAgeMs: number;

  constructor(maxAgeMs = 100) {
    this.maxAgeMs = maxAgeMs;
  }

  addSample(pos: number, time = performance.now()): void {
    this.samples.push({ pos, time });
    const cutoff = time - this.maxAgeMs;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
  }

  getVelocity(now = performance.now()): number {
    const cutoff = now - this.maxAgeMs;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length < 2) return 0;
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = (last.time - first.time) / 1000;
    if (dt <= 0.001) return 0;
    return (last.pos - first.pos) / dt;
  }

  reset(): void {
    this.samples = [];
  }
}

export interface ScrollSpringHandle {
  /** Smoothly glide container.scrollTop toward target using interruptible spring physics. */
  scrollTo: (targetScrollTop: number, options?: { immediate?: boolean }) => void;
  /** Immediately halt the spring (e.g., when user scrolls manually with wheel or touch). */
  interrupt: () => void;
  /** Cancel any pending animation frames on unmount. */
  destroy: () => void;
}

/**
 * Interruptible spring scroll controller for Typewriter Mode carriage centering.
 * Retargets smoothly mid-flight preserving velocity, and yields immediately to user wheel/touch scroll.
 */
export function createScrollSpring(
  getContainer: () => HTMLElement | null,
  config: SpringConfig = {},
  onFrameSync?: (scrollTop: number) => void,
): ScrollSpringHandle {
  let active = false;

  const driver = createSpringDriver(
    0,
    (nextScrollTop) => {
      const container = getContainer();
      if (!container) {
        active = false;
        driver.stop();
        return;
      }
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const clamped = Math.max(0, Math.min(nextScrollTop, maxScroll));
      container.scrollTop = clamped;
      onFrameSync?.(clamped);
    },
    {
      dampingRatio: config.dampingRatio ?? 0.88,
      response: config.response ?? 0.34,
      restDelta: config.restDelta ?? 0.4,
      restSpeed: config.restSpeed ?? 1.5,
    },
    () => {
      active = false;
    },
  );

  const scrollTo = (targetScrollTop: number, options?: { immediate?: boolean }) => {
    const container = getContainer();
    if (!container) return;

    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const clampedTarget = Math.max(0, Math.min(targetScrollTop, maxScroll));

    if (options?.immediate || prefersReducedMotion()) {
      active = false;
      driver.jump(clampedTarget);
      return;
    }

    if (Math.abs(container.scrollTop - clampedTarget) <= 0.5 && !active) {
      return;
    }

    // If starting from rest, sync with the container's live scroll position first
    if (!active) {
      driver.jump(container.scrollTop);
    }

    active = true;
    driver.setTarget(clampedTarget);
  };

  const interrupt = () => {
    if (!active) return;
    active = false;
    driver.stop();
  };

  const destroy = () => {
    active = false;
    driver.stop();
  };

  return { scrollTo, interrupt, destroy };
}
