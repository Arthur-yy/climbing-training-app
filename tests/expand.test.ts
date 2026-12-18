import { describe, expect, it } from 'vitest';
import { expandSession, formatDuration, summarize } from '../src/domain/expand';
import type { Plan, SessionTemplate } from '../src/domain/types';
import sample from '../src/data/sample-plan.json';

const plan: Pick<Plan, 'exercises'> = {
  exercises: [
    { id: 'rep', name: 'Repeaters', category: 'fingers' },
    { id: 'pu', name: '引体', category: 'pull' },
  ],
};

const session = (items: SessionTemplate['blocks'][number]['items'], restAfterSec = 0): SessionTemplate => ({
  id: 's',
  name: 's',
  blocks: [{ id: 'b', title: 'B', phase: 'main', restAfterSec, items }],
});

describe('expandSession', () => {
  it('把 repeaters 展开成 挂/歇 交替，组间插入组间休息', () => {
    const steps = expandSession(plan, session([{ exerciseId: 'rep', sets: 2, reps: 3, workSec: 7, repRestSec: 3, setRestSec: 180 }]), { prepSec: 10 });
    expect(steps.map((s) => `${s.kind}:${s.durationSec}`)).toEqual([
      'prep:10',
      'work:7', 'rest:3', 'work:7', 'rest:3', 'work:7',
      'rest:180',
      'work:7', 'rest:3', 'work:7', 'rest:3', 'work:7',
    ]);
    expect(steps[1]).toMatchObject({ set: 1, rep: 1, totalReps: 3, label: 'Repeaters' });
  });

  it('workSec 为 null 时每组是一个手动步骤', () => {
    const steps = expandSession(plan, session([{ exerciseId: 'pu', sets: 3, reps: 5, workSec: null, repRestSec: 0, setRestSec: 120 }]), { prepSec: 0 });
    expect(steps.map((s) => s.kind)).toEqual(['manual', 'rest', 'manual', 'rest', 'manual']);
    expect(steps[0]!.durationSec).toBeNull();
    expect(steps[0]!.detail).toContain('5 次');
  });

  it('block 之间插入休息，最后一个 block 之后不插', () => {
    const s: SessionTemplate = {
      id: 's',
      name: 's',
      blocks: [
        { id: 'a', title: 'A', phase: 'warmup', restAfterSec: 60, items: [{ exerciseId: 'rep', sets: 1, reps: 1, workSec: 10, repRestSec: 0, setRestSec: 0 }] },
        { id: 'b', title: 'B', phase: 'main', restAfterSec: 90, items: [{ exerciseId: 'rep', sets: 1, reps: 1, workSec: 10, repRestSec: 0, setRestSec: 0 }] },
      ],
    };
    const steps = expandSession(plan, s, { prepSec: 0 });
    expect(steps.map((x) => `${x.kind}:${x.durationSec}`)).toEqual(['work:10', 'rest:60', 'work:10']);
    expect(steps[1]!.detail).toBe('下一部分：B');
  });

  it('同一个 block 里换动作时用前一个动作的 setRestSec 作为过渡', () => {
    const steps = expandSession(
      plan,
      session([
        { exerciseId: 'rep', sets: 1, reps: 1, workSec: 10, repRestSec: 0, setRestSec: 120 },
        { exerciseId: 'pu', sets: 1, reps: 5, workSec: null, repRestSec: 0, setRestSec: 0 },
      ]),
      { prepSec: 0 },
    );
    expect(steps.map((x) => `${x.kind}:${x.durationSec}`)).toEqual(['work:10', 'rest:120', 'manual:null']);
  });

  it('找不到动作时用 id 当名字，不崩溃', () => {
    const steps = expandSession(plan, session([{ exerciseId: 'missing', sets: 1, reps: 1, workSec: 5, repRestSec: 0, setRestSec: 0 }]), { prepSec: 0 });
    expect(steps[0]!.label).toBe('missing');
  });

  it('示例计划能完整展开，summary 合理', () => {
    const p = sample as unknown as Plan;
    for (const s of p.sessions) {
      const steps = expandSession(p, s);
      const sum = summarize(steps);
      expect(steps.length).toBeGreaterThan(0);
      expect(sum.workSteps).toBeGreaterThan(0);
      // 不应该出现两个连续的休息
      steps.forEach((st, i) => {
        if (i > 0) expect(st.kind === 'rest' && steps[i - 1]!.kind === 'rest').toBe(false);
      });
    }
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [7, '0:07'],
    [90, '1:30'],
    [3605, '60:05'],
  ])('%i 秒 → %s', (sec, out) => expect(formatDuration(sec)).toBe(out));
});

describe('restTasks', () => {
  it('组间休息按顺序轮流显示要做的事，block 休息显示 restAfterTask', () => {
    const s: SessionTemplate = {
      id: 's',
      name: 's',
      blocks: [
        { id: 'a', title: 'A', phase: 'main', restAfterSec: 300, restAfterTask: '单车', items: [{ exerciseId: 'pu', sets: 4, reps: 10, workSec: null, repRestSec: 0, setRestSec: 90, restTasks: ['x', 'y'] }] },
        { id: 'b', title: 'B', phase: 'main', restAfterSec: 0, items: [{ exerciseId: 'pu', sets: 1, reps: 10, workSec: null, repRestSec: 0, setRestSec: 90 }] },
      ],
    };
    const rests = expandSession(plan, s, { prepSec: 0 }).filter((x) => x.kind === 'rest').map((x) => x.label);
    expect(rests).toEqual(['休息：x', '休息：y', '休息：x', '休息：单车']);
  });
});
