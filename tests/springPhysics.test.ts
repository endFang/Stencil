import { describe, expect, it, vi } from 'vitest';
import {
  createScrollSpring,
  createSpringDriver,
  projectMomentum,
  rubberband,
  VelocityTracker,
} from '../utils/springPhysics';

describe('springPhysics', () => {
  it('projects momentum exponentially in the direction of velocity', () => {
    expect(projectMomentum(0)).toBe(0);
    expect(projectMomentum(1000, 0.99)).toBeCloseTo(99, 5);
    expect(projectMomentum(-1000, 0.99)).toBeCloseTo(-99, 5);
    expect(Math.abs(projectMomentum(1000, 0.998))).toBeGreaterThan(
      Math.abs(projectMomentum(1000, 0.99)),
    );
  });

  it('applies progressive rubber-band resistance past a boundary', () => {
    const dim = 276;
    const small = rubberband(20, dim);
    const large = rubberband(200, dim);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(20);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThan(dim);
    expect(rubberband(-20, dim)).toBeCloseTo(-small, 5);
  });

  it('computes release velocity from recent pointer samples', () => {
    const tracker = new VelocityTracker(100);
    tracker.addSample(0, 100);
    tracker.addSample(50, 150);
    // 50px over 0.05s = 1000px/s
    expect(tracker.getVelocity(150)).toBeCloseTo(1000, 1);
  });

  it('settles immediately when prefers-reduced-motion is enabled', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi
      .fn()
      .mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      const updates: number[] = [];
      const onRest = vi.fn();
      const driver = createSpringDriver(
        0,
        (v) => updates.push(v),
        { dampingRatio: 1, response: 0.34 },
        onRest,
      );
      driver.setTarget(1);
      expect(updates).toEqual([1]);
      expect(driver.getValue()).toBe(1);
      expect(onRest).toHaveBeenCalledTimes(1);
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('glides scrollTop smoothly toward target and yields immediately on interrupt', () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientHeight', { value: 400 });
    Object.defineProperty(container, 'scrollHeight', { value: 2000 });
    container.scrollTop = 0;

    const synced: number[] = [];
    const scrollSpring = createScrollSpring(
      () => container,
      { dampingRatio: 0.88, response: 0.34 },
      (val) => synced.push(val),
    );

    scrollSpring.scrollTo(500);
    vi.advanceTimersByTime(64);
    expect(container.scrollTop).toBeGreaterThan(0);
    expect(container.scrollTop).toBeLessThan(500);
    expect(synced[synced.length - 1]).toBe(container.scrollTop);

    // Interrupt mid-flight -> must stop advancing
    scrollSpring.interrupt();
    const halted = container.scrollTop;
    vi.advanceTimersByTime(500);
    expect(container.scrollTop).toBe(halted);

    // Start again and let it settle cleanly
    scrollSpring.scrollTo(500);
    vi.advanceTimersByTime(1000);
    expect(container.scrollTop).toBeCloseTo(500, 0);

    scrollSpring.destroy();
  });
});
