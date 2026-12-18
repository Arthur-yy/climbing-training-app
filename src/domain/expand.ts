import type { Block, Exercise, Phase, Plan, Prescription, SessionTemplate } from './types';

/**
 * Step 是计时器真正执行的最小单位。
 * expandSession() 把“人写的”嵌套结构（block → item → set → rep）
 * 展开成一条扁平的时间线，计时器只需要按顺序走这条线。
 */
export type StepKind = 'prep' | 'work' | 'manual' | 'rest';

export interface Step {
  kind: StepKind;
  /** 大字显示的标题，也是语音播报的内容 */
  label: string;
  /** 小字说明：组数、负重、要点 */
  detail: string;
  /** null = 手动步骤，等用户点“完成” */
  durationSec: number | null;
  phase: Phase;
  blockId: string;
  blockTitle: string;
  exerciseId?: string;
  set?: number;
  totalSets?: number;
  rep?: number;
  totalReps?: number;
}

export interface ExpandOptions {
  /** 每个动作开始前的准备时间（秒），0 表示不要 */
  prepSec: number;
}

export const DEFAULT_EXPAND_OPTIONS: ExpandOptions = { prepSec: 10 };

const PHASE_NAMES: Record<Phase, string> = {
  warmup: '热身',
  main: '主训练',
  accessory: '辅助',
  cooldown: '放松',
};

export function phaseName(p: Phase): string {
  return PHASE_NAMES[p];
}

function describe(rx: Prescription, ex: Exercise | undefined, set: number): string {
  const parts = [`第 ${set}/${rx.sets} 组`];
  if (rx.workSec === null) parts.push(`${rx.reps} 次`);
  else if (rx.reps > 1) parts.push(`${rx.workSec}s × ${rx.reps}，间歇 ${rx.repRestSec}s`);
  if (rx.load) parts.push(rx.load);
  if (rx.cue) parts.push(rx.cue);
  else if (ex?.notes) parts.push(ex.notes);
  return parts.join(' · ');
}

function expandItem(
  rx: Prescription,
  ex: Exercise | undefined,
  block: Block,
  opts: ExpandOptions,
  isLastItem: boolean,
): Step[] {
  const name = ex?.name ?? rx.exerciseId;
  const base = { phase: block.phase, blockId: block.id, blockTitle: block.title, exerciseId: rx.exerciseId };
  const steps: Step[] = [];

  if (opts.prepSec > 0) {
    steps.push({ ...base, kind: 'prep', label: `准备：${name}`, detail: describe(rx, ex, 1), durationSec: opts.prepSec });
  }

  for (let set = 1; set <= rx.sets; set++) {
    const detail = describe(rx, ex, set);
    const setInfo = { set, totalSets: rx.sets };

    if (rx.workSec === null) {
      steps.push({ ...base, ...setInfo, kind: 'manual', label: name, detail, durationSec: null });
    } else {
      for (let rep = 1; rep <= rx.reps; rep++) {
        steps.push({ ...base, ...setInfo, rep, totalReps: rx.reps, kind: 'work', label: name, detail, durationSec: rx.workSec });
        if (rep < rx.reps && rx.repRestSec > 0) {
          steps.push({ ...base, ...setInfo, rep, totalReps: rx.reps, kind: 'rest', label: '间歇', detail, durationSec: rx.repRestSec });
        }
      }
    }

    // 最后一组之后不放组间休息：后面接的是下一个动作的准备或 block 休息
    if (set < rx.sets && rx.setRestSec > 0) {
      const task = rx.restTasks?.length ? rx.restTasks[(set - 1) % rx.restTasks.length] : undefined;
      steps.push({
        ...base,
        ...setInfo,
        kind: 'rest',
        label: task ? `休息：${task}` : '组间休息',
        detail: `下一组：${describe(rx, ex, set + 1)}`,
        durationSec: rx.setRestSec,
      });
    } else if (set === rx.sets && !isLastItem && rx.setRestSec > 0) {
      steps.push({ ...base, kind: 'rest', label: '换动作', detail: '', durationSec: rx.setRestSec });
    }
  }
  return steps;
}

/** 纯函数：同样的输入永远得到同样的时间线，方便测试 */
export function expandSession(
  plan: Pick<Plan, 'exercises'>,
  session: SessionTemplate,
  opts: ExpandOptions = DEFAULT_EXPAND_OPTIONS,
): Step[] {
  const byId = new Map(plan.exercises.map((e) => [e.id, e]));
  const steps: Step[] = [];

  session.blocks.forEach((block, bi) => {
    block.items.forEach((rx, ii) => {
      steps.push(...expandItem(rx, byId.get(rx.exerciseId), block, opts, ii === block.items.length - 1));
    });
    const isLastBlock = bi === session.blocks.length - 1;
    if (!isLastBlock && block.restAfterSec > 0) {
      const next = session.blocks[bi + 1]!;
      steps.push({
        kind: 'rest',
        label: block.restAfterTask ? `休息：${block.restAfterTask}` : '休息',
        detail: `下一部分：${next.title}`,
        durationSec: block.restAfterSec,
        phase: block.phase,
        blockId: block.id,
        blockTitle: block.title,
      });
    }
  });

  // 相邻的两个休息合并成一个（比如“换动作”紧接着 block 休息），取较长的那个
  return mergeAdjacentRests(steps);
}

function mergeAdjacentRests(steps: Step[]): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === 'rest' && s.kind === 'rest' && prev.durationSec !== null && s.durationSec !== null) {
      out[out.length - 1] = s.durationSec >= prev.durationSec ? s : prev;
    } else {
      out.push(s);
    }
  }
  return out;
}

export interface SessionSummary {
  /** 只算有固定时长的步骤，手动步骤不计 */
  timedSec: number;
  manualSteps: number;
  workSteps: number;
}

export function summarize(steps: Step[]): SessionSummary {
  let timedSec = 0;
  let manualSteps = 0;
  let workSteps = 0;
  for (const s of steps) {
    if (s.durationSec !== null) timedSec += s.durationSec;
    if (s.kind === 'manual') manualSteps++;
    if (s.kind === 'work' || s.kind === 'manual') workSteps++;
  }
  return { timedSec, manualSteps, workSteps };
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
