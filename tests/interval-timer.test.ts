import { describe, expect, it } from 'vitest';
import { FakeClock } from '../src/timer/clock';
import { IntervalTimer, type TimedStep, type TimerEvent } from '../src/timer/interval-timer';

type S = TimedStep & { name: string };
const steps: S[] = [
  { name: 'hang', durationSec: 7 },
  { name: 'rest', durationSec: 3 },
  { name: 'pullups', durationSec: null },
  { name: 'hold', durationSec: 5 },
];

function setup(list: S[] = steps) {
  const clock = new FakeClock();
  const timer = new IntervalTimer(list, clock);
  const events: TimerEvent<S>[] = [];
  timer.subscribe((e) => events.push(e));
  const stepNames = (onlyLive = true) =>
    events.flatMap((e) => (e.type === 'step' && (!onlyLive || !e.catchUp) ? [e.step.name] : []));
  const run = (ms: number, every = 100) => {
    for (let t = 0; t < ms; t += every) {
      clock.advance(every);
      timer.tick();
    }
  };
  return { clock, timer, events, stepNames, run };
}

describe('IntervalTimer', () => {
  it('按时间顺序进入每一步，手动步骤停下等待', () => {
    const { timer, run, stepNames } = setup();
    timer.start();
    run(7000);
    expect(timer.snapshot().step?.name).toBe('rest');
    run(3000);
    expect(timer.snapshot().status).toBe('waiting');
    run(60_000); // 等再久也不会自己走
    expect(timer.snapshot().step?.name).toBe('pullups');
    timer.complete();
    expect(timer.snapshot()).toMatchObject({ status: 'running', remainingMs: 5000 });
    run(5000);
    expect(timer.snapshot().status).toBe('finished');
    expect(stepNames()).toEqual(['hang', 'rest', 'pullups', 'hold']);
  });

  it('最后 3 秒各发一次 countdown，且不会在 3 秒步骤开头喊 3', () => {
    const { timer, run, events } = setup();
    timer.start();
    run(10_000);
    const cds = events.flatMap((e) => (e.type === 'countdown' ? [`${e.index}:${e.secondsLeft}`] : []));
    expect(cds).toEqual(['0:3', '0:2', '0:1', '1:2', '1:1']);
  });

  it('暂停期间时间不走，恢复后接着走', () => {
    const { timer, clock, run } = setup();
    timer.start();
    run(2000);
    timer.pause();
    clock.advance(30_000);
    timer.tick();
    expect(timer.snapshot()).toMatchObject({ status: 'paused', remainingMs: 5000 });
    timer.resume();
    run(5000);
    expect(timer.snapshot().step?.name).toBe('rest');
  });

  it('长时间不 tick（锁屏）后一次追上，中间步骤标记为 catchUp', () => {
    const { timer, clock, events } = setup([
      { name: 'a', durationSec: 5 },
      { name: 'b', durationSec: 5 },
      { name: 'c', durationSec: 5 },
      { name: 'd', durationSec: 5 },
    ]);
    timer.start();
    clock.advance(12_000); // 应该在 c 里，还剩 3 秒
    timer.tick();
    const snap = timer.snapshot();
    expect(snap.step?.name).toBe('c');
    expect(snap.remainingMs).toBe(3000);
    const stepEvents = events.filter((e) => e.type === 'step') as Extract<TimerEvent<S>, { type: 'step' }>[];
    expect(stepEvents.map((e) => `${e.step.name}:${e.catchUp}`)).toEqual(['a:false', 'b:true', 'c:false']);
  });

  it('追赶遇到手动步骤会停在那里', () => {
    const { timer, clock } = setup();
    timer.start();
    clock.advance(60_000);
    timer.tick();
    expect(timer.snapshot()).toMatchObject({ status: 'waiting', index: 2 });
  });

  it('next / prev 跳转；暂停中跳到计时步骤仍保持暂停', () => {
    const { timer, run } = setup();
    timer.start();
    timer.next();
    expect(timer.snapshot().step?.name).toBe('rest');
    timer.pause();
    timer.prev();
    expect(timer.snapshot()).toMatchObject({ status: 'paused', index: 0, remainingMs: 7000 });
    timer.next();
    expect(timer.snapshot()).toMatchObject({ status: 'paused', index: 1 });
    timer.next();
    expect(timer.snapshot()).toMatchObject({ status: 'waiting', index: 2 });
    // 手动步骤本身就在“等你”，所以从这里往回跳会正常开始计时
    timer.prev();
    expect(timer.snapshot()).toMatchObject({ status: 'running', index: 1, remainingMs: 3000 });
    run(1000);
    timer.prev(); // 只过了 1 秒 → 回上一步
    expect(timer.snapshot().index).toBe(0);
    run(4000);
    timer.prev(); // 过了 4 秒 → 回本步开头
    expect(timer.snapshot()).toMatchObject({ index: 0, remainingMs: 7000 });
  });

  it('进度只算计时步骤', () => {
    const { timer, run } = setup();
    timer.start();
    expect(timer.snapshot().totalTimedSec).toBe(15);
    run(8000);
    expect(timer.snapshot().elapsedTimedSec).toBeCloseTo(8, 5);
  });

  it('stop 和空列表都会发 finished', () => {
    const a = setup();
    a.timer.start();
    a.timer.stop();
    expect(a.events.at(-1)).toEqual({ type: 'finished' });
    const b = setup([]);
    b.timer.start();
    expect(b.timer.snapshot().status).toBe('finished');
  });
});

describe('IntervalTimer.adjust', () => {
  it('休息中加减时间，暂停时也能调', () => {
    const { timer, run } = setup();
    timer.start();
    run(7000); // 进入 3 秒的 rest
    timer.adjust(30);
    expect(timer.snapshot().remainingMs).toBe(33_000);
    run(10_000);
    timer.pause();
    timer.adjust(-15);
    expect(timer.snapshot().remainingMs).toBe(8000);
    timer.adjust(-60);
    expect(timer.snapshot().remainingMs).toBe(0);
    timer.resume();
    timer.tick();
    expect(timer.snapshot().step?.name).toBe('pullups');
  });

  it('手动步骤不受影响', () => {
    const { timer } = setup();
    timer.start();
    timer.next();
    timer.next();
    timer.adjust(30);
    expect(timer.snapshot()).toMatchObject({ status: 'waiting', remainingMs: null });
  });
});
