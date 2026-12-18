import { systemClock, type Clock } from './clock';

/**
 * 通用的间歇计时器（interval timer）。
 *
 * 只认识“一串有时长（或没有时长）的步骤”，不知道攀岩、DOM、声音是什么。
 * 所以它可以单独拿出来用，也可以和别的 hangboard 计时器合并。
 *
 * 设计要点：
 *  1. 不累加 setInterval 的次数，而是记录“当前步骤在什么时刻结束”（endsAt），
 *     每次 tick 都用 clock.now() 重新算剩余时间。浏览器节流、卡顿都不会让时间漂移。
 *  2. 手机锁屏后 JS 会被暂停；回来时第一次 tick 会一次性“追上”错过的步骤，
 *     中途经过的步骤会以 catchUp=true 发出，播放声音的一方可以忽略它们。
 *  3. 所有输出都是事件（event），调用方订阅即可，计时器本身没有副作用。
 */

export interface TimedStep {
  /** null = 手动步骤：计时器停下来等 complete() */
  durationSec: number | null;
}

export type TimerStatus = 'idle' | 'running' | 'paused' | 'waiting' | 'finished';

export type TimerEvent<S extends TimedStep> =
  | { type: 'step'; index: number; step: S; catchUp: boolean }
  | { type: 'countdown'; index: number; secondsLeft: number }
  | { type: 'status'; status: TimerStatus }
  | { type: 'finished' };

export interface TimerSnapshot<S extends TimedStep> {
  status: TimerStatus;
  index: number;
  step: S | undefined;
  /** 当前步骤剩余毫秒；手动步骤为 null */
  remainingMs: number | null;
  /** 整堂课已用掉的计时秒数（不含手动步骤），用于进度条 */
  elapsedTimedSec: number;
  totalTimedSec: number;
}

export interface TimerOptions {
  /** 最后几秒发 countdown 事件，默认 3 */
  countdownFrom: number;
}

type Listener<S extends TimedStep> = (e: TimerEvent<S>) => void;

export class IntervalTimer<S extends TimedStep> {
  private status: TimerStatus = 'idle';
  private index = 0;
  /** 运行中：当前步骤结束的时刻 */
  private endsAt = 0;
  /** 暂停中：当前步骤还剩多少毫秒 */
  private pausedRemaining = 0;
  /** 本步骤已经播报到的倒数秒（避免重复） */
  private lastCountdown = Infinity;
  private readonly listeners = new Set<Listener<S>>();
  private readonly opts: TimerOptions;
  private readonly prefixSec: number[];

  constructor(
    private readonly steps: readonly S[],
    private readonly clock: Clock = systemClock,
    opts: Partial<TimerOptions> = {},
  ) {
    this.opts = { countdownFrom: 3, ...opts };
    // prefixSec[i] = 第 i 步之前所有计时步骤的总秒数，O(1) 算进度
    this.prefixSec = [0];
    for (const s of steps) this.prefixSec.push(this.prefixSec[this.prefixSec.length - 1]! + (s.durationSec ?? 0));
  }

  subscribe(fn: Listener<S>): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start(): void {
    if (this.status !== 'idle') return;
    if (this.steps.length === 0) return this.finish();
    this.enter(0, this.clock.now());
    this.emitStep(false);
  }

  pause(): void {
    if (this.status !== 'running') return;
    this.tick(); // 先结算到此刻
    if (this.status !== 'running') return;
    this.pausedRemaining = Math.max(0, this.endsAt - this.clock.now());
    this.setStatus('paused');
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.endsAt = this.clock.now() + this.pausedRemaining;
    this.setStatus('running');
  }

  togglePause(): void {
    if (this.status === 'running') this.pause();
    else if (this.status === 'paused') this.resume();
  }

  /** 手动步骤做完了 */
  complete(): void {
    if (this.status === 'waiting') this.next();
  }

  /** 跳到下一步（暂停状态下跳过去仍保持暂停） */
  next(): void {
    if (this.status === 'idle' || this.status === 'finished') return;
    this.jump(this.index + 1);
  }

  /** 回到上一步的开头；如果当前步骤已经过了 3 秒，则先回到当前步骤开头 */
  prev(): void {
    if (this.status === 'idle' || this.status === 'finished') return;
    const step = this.steps[this.index]!;
    const elapsed = step.durationSec === null ? 0 : step.durationSec * 1000 - (this.remaining() ?? 0);
    this.jump(elapsed > 3000 ? this.index : Math.max(0, this.index - 1));
  }

  /**
   * 给当前步骤加减时间（秒），比如休息时 +15 / -15。
   * 运行中和暂停中都可以用；减到 0 以下会在下一次 tick 进入下一步。
   */
  adjust(deltaSec: number): void {
    const step = this.steps[this.index];
    if (!step || step.durationSec === null) return;
    const delta = deltaSec * 1000;
    if (this.status === 'running') {
      this.endsAt = Math.max(this.clock.now(), this.endsAt + delta);
      // 加了时间后，倒数提示可以重新响
      if (delta > 0) this.lastCountdown = Infinity;
      this.tick();
    } else if (this.status === 'paused') {
      this.pausedRemaining = Math.max(0, this.pausedRemaining + delta);
    }
  }

  stop(): void {
    if (this.status === 'finished') return;
    this.finish();
  }

  /**
   * 推进时间。UI 用 setInterval / requestAnimationFrame 调它，频率无所谓，
   * 因为所有计算都基于 clock.now()。
   */
  tick(): void {
    if (this.status !== 'running') return;
    const now = this.clock.now();

    // 追赶：当前步骤已经结束了，就进入下一步，新步骤的开始时刻 = 上一步的 endsAt。
    // 中间被跳过的步骤以 catchUp=true 发出，最终停下的那一步 catchUp=false。
    while (this.status === 'running' && now >= this.endsAt) {
      const nextIndex = this.index + 1;
      if (nextIndex >= this.steps.length) return this.finish();
      this.enter(nextIndex, this.endsAt);
      const keepsGoing = this.status === 'running' && now >= this.endsAt;
      this.emitStep(keepsGoing);
    }

    if (this.status === 'running') this.maybeCountdown(now);
  }

  snapshot(): TimerSnapshot<S> {
    const step = this.steps[this.index];
    const remainingMs = this.remaining();
    // adjust() 加过时间后剩余可能比步骤原长还多，进度不能倒退
    const doneInStep = step?.durationSec != null && remainingMs !== null ? Math.max(0, step.durationSec - remainingMs / 1000) : 0;
    const total = this.prefixSec[this.prefixSec.length - 1]!;
    return {
      status: this.status,
      index: this.index,
      step,
      remainingMs,
      elapsedTimedSec: this.status === 'finished' ? total : (this.prefixSec[this.index] ?? total) + doneInStep,
      totalTimedSec: total,
    };
  }

  // ---- internals ----

  private remaining(): number | null {
    const step = this.steps[this.index];
    if (!step || step.durationSec === null) return null;
    if (this.status === 'running') return Math.max(0, this.endsAt - this.clock.now());
    if (this.status === 'paused') return this.pausedRemaining;
    if (this.status === 'finished') return 0;
    return step.durationSec * 1000;
  }

  private jump(target: number): void {
    if (target >= this.steps.length) return this.finish();
    const wasPaused = this.status === 'paused';
    this.enter(target, this.clock.now());
    if (wasPaused && this.status === 'running') {
      this.pausedRemaining = this.endsAt - this.clock.now();
      this.setStatus('paused');
    }
    this.emitStep(false);
  }

  /** 进入第 i 步（不发 step 事件，由调用方决定）。startedAt 是这一步“理论上”开始的时刻 */
  private enter(i: number, startedAt: number): void {
    this.index = i;
    this.lastCountdown = Infinity;
    const step = this.steps[i]!;
    if (step.durationSec === null) {
      this.setStatus('waiting');
    } else {
      this.endsAt = startedAt + step.durationSec * 1000;
      this.setStatus('running');
    }
  }

  private emitStep(catchUp: boolean): void {
    this.emit({ type: 'step', index: this.index, step: this.steps[this.index]!, catchUp });
  }

  private maybeCountdown(now: number): void {
    const step = this.steps[this.index]!;
    if (step.durationSec === null) return;
    const secondsLeft = Math.ceil((this.endsAt - now) / 1000);
    // 只在 1..countdownFrom 之间，且严格小于步骤总长（3 秒的步骤不会在开头就喊 3）
    if (secondsLeft >= 1 && secondsLeft <= this.opts.countdownFrom && secondsLeft < step.durationSec && secondsLeft < this.lastCountdown) {
      this.lastCountdown = secondsLeft;
      this.emit({ type: 'countdown', index: this.index, secondsLeft });
    }
  }

  private finish(): void {
    this.index = Math.min(this.index, Math.max(0, this.steps.length - 1));
    this.setStatus('finished');
    this.emit({ type: 'finished' });
  }

  private setStatus(s: TimerStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.emit({ type: 'status', status: s });
  }

  private emit(e: TimerEvent<S>): void {
    for (const fn of this.listeners) fn(e);
  }
}
