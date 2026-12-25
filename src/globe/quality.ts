/** Keeps the globe smooth on any machine by trading sharpness for frame rate, and only when needed. */

/** Phones, tablets and low-memory machines get smaller textures and tighter limits. */
export function isLiteDevice() {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const handheld = window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 900;
  return handheld || (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4 || !!nav.connection?.saveData;
}

/** Fraction of the best resolution used at each step down. */
const STEPS = [1, 0.85, 0.72, 0.6, 0.5];

export class Governor {
  private level = 0;
  /** Sharpest level still worth trying; rises when a step up turns out too slow. */
  private best = 0;
  private samples = 0;
  private slow = 0;
  private quick = 0;
  private raised = false;
  /** How often the browser offers frames when nothing is being drawn. */
  private refresh = 16.7;

  get scale() {
    return STEPS[this.level];
  }

  /** True on the lowest steps, where optional layers are dropped too. */
  get struggling() {
    return this.level >= 3;
  }

  /**
   * Feed the gap after a frame that drew nothing. Battery savers and some screens cap frames at 30 a second;
   * that is not the graphics card struggling, and lowering the resolution would not help.
   */
  idle(ms: number) {
    if (ms < 100) this.refresh += (ms - this.refresh) * 0.1;
  }

  /** Feed the time between two consecutive drawn frames. Returns true when the resolution should change. */
  sample(ms: number) {
    // Very long gaps are tab switches, not the cost of drawing.
    if (ms > 250) return false;
    this.samples++;
    if (ms > Math.max(23, this.refresh * 1.35)) this.slow++;
    if (ms < Math.max(18, this.refresh * 1.1)) this.quick++;
    if (this.samples < 24) return false;

    // Most frames have to be slow: a single hitch says nothing about the graphics card.
    if (this.slow > this.samples / 2 && this.level < STEPS.length - 1) {
      if (this.raised) this.best = this.level + 1;
      this.level++;
      this.raised = false;
      this.reset();
      return true;
    }
    if (this.samples < 240) return false;
    const comfortable = this.quick > this.samples * 0.9;
    this.reset();
    // A step up that lasted this long has proved itself.
    this.raised = false;
    if (comfortable && this.level > this.best) {
      this.level--;
      this.raised = true;
      return true;
    }
    return false;
  }

  private reset() {
    this.samples = 0;
    this.slow = 0;
    this.quick = 0;
  }
}
