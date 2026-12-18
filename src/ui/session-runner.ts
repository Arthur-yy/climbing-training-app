import { expandSession, type Step } from '../domain/expand';
import type { Plan, SessionLog, SessionTemplate } from '../domain/types';
import { IntervalTimer } from '../timer/interval-timer';
import { connectAudio } from '../audio/session-audio';
import type { CuePlayer } from '../audio/cues';
import { newId } from '../storage/store';
import { updateRunner } from './views/runner';

/**
 * 把一堂课“跑起来”：展开步骤 → 建计时器 → 接上声音 → 驱动刷新 → 产出记录。
 * 这个类负责浏览器相关的副作用（setInterval、屏幕常亮、切后台），
 * 计时逻辑本身在 IntervalTimer 里。
 */
export class SessionRunner {
  readonly steps: Step[];
  readonly timer: IntervalTimer<Step>;
  private readonly startedAt = Date.now();
  private readonly done = new Set<number>();
  private handle: number | undefined;
  private wakeLock: { release(): Promise<void> } | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    readonly plan: Plan,
    readonly session: SessionTemplate,
    prepSec: number,
    cues: CuePlayer,
    private readonly onFinish: (log: SessionLog) => void,
  ) {
    this.steps = expandSession(plan, session, { prepSec });
    this.timer = new IntervalTimer(this.steps);
    this.cleanups.push(connectAudio(this.timer, cues));
    this.cleanups.push(
      this.timer.subscribe((e) => {
        // 离开一个 work/manual 步骤时算它“完成”（跳过的也算，用户主动按了下一步）
        if (e.type === 'step' && e.index > 0) {
          for (let i = 0; i < e.index; i++) if (this.isWork(i)) this.done.add(i);
        }
        if (e.type === 'finished') {
          this.steps.forEach((_, i) => this.isWork(i) && this.done.add(i));
          this.dispose();
          this.onFinish(this.buildLog());
        }
      }),
    );
  }

  start(): void {
    this.timer.start();
    // 100ms 刷新足够看清秒数；真正的时间计算不依赖刷新频率
    this.handle = window.setInterval(() => this.refresh(), 100);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        this.refresh();
        this.wakeLock = null; // 切到后台时系统会自动释放，回来要重新申请
        void this.requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisible));
    void this.requestWakeLock();
    this.refresh();
  }

  refresh(): void {
    this.timer.tick();
    const snap = this.timer.snapshot();
    if (snap.status !== 'finished') updateRunner(snap, this.steps[snap.index + 1], this.steps.length);
  }

  /** 提前结束：返回已完成部分的记录 */
  endEarly(): SessionLog {
    const snap = this.timer.snapshot();
    for (let i = 0; i < snap.index; i++) if (this.isWork(i)) this.done.add(i);
    this.dispose();
    return this.buildLog();
  }

  dispose(): void {
    if (this.handle !== undefined) window.clearInterval(this.handle);
    this.handle = undefined;
    while (this.cleanups.length) this.cleanups.pop()!();
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
  }

  private isWork(i: number): boolean {
    const k = this.steps[i]?.kind;
    return k === 'work' || k === 'manual';
  }

  private buildLog(): SessionLog {
    return {
      id: newId('log'),
      planId: this.plan.id,
      sessionId: this.session.id,
      sessionName: this.session.name,
      startedAt: this.startedAt,
      finishedAt: Date.now(),
      completedWorkSteps: this.done.size,
      totalWorkSteps: this.steps.filter((_, i) => this.isWork(i)).length,
    };
  }

  /** 训练时保持屏幕常亮（Screen Wake Lock API）。不支持或被拒绝就算了 */
  private async requestWakeLock(): Promise<void> {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
      if (!nav.wakeLock || this.wakeLock || this.handle === undefined) return;
      this.wakeLock = await nav.wakeLock.request('screen');
    } catch {
      this.wakeLock = null;
    }
  }
}
