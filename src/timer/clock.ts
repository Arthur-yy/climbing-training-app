/**
 * 把“现在几点”抽象出来，计时器只问 Clock 要时间。
 * 真实运行用 performance.now()，测试里用 FakeClock 手动拨时间，
 * 这样计时逻辑可以在毫秒级被确定性地测试。
 */
export interface Clock {
  now(): number;
}

export const systemClock: Clock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
};

export class FakeClock implements Clock {
  constructor(private t = 0) {}
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}
