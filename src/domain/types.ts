/**
 * 领域模型（domain model）。
 *
 * 所有训练内容都是纯 JSON 数据：Plan 包含 Exercise 库和 SessionTemplate 列表。
 * UI、计时器、存储都只依赖这些类型，不依赖彼此。
 */

/** 当前数据格式的版本号。改了结构就加 1，并在 storage/migrate 里写迁移。 */
export const SCHEMA_VERSION = 1 as const;

export type ExerciseCategory =
  | 'fingers'
  | 'pull'
  | 'push'
  | 'shoulder'
  | 'core'
  | 'mobility'
  | 'rehab'
  | 'other';

/** 训练动作库里的一个动作，只描述“是什么”，不描述“练多少”。 */
export interface Exercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  /** 器械，比如 "hangboard 20mm edge"、"弹力带" */
  equipment?: string;
  /** 动作要点，Runner 里会显示 */
  notes?: string;
}

/** 一堂课分成几个阶段，用来分组和配色。 */
export type Phase = 'warmup' | 'main' | 'accessory' | 'cooldown';

/**
 * 一个动作“怎么练”（prescription）。
 * 用同一个结构表达所有常见协议：
 *  - Repeaters 7/3 x6, 6 组, 组间 3 分钟: workSec=7, repRestSec=3, reps=6, sets=6, setRestSec=180
 *  - Max hangs 10s x5:                    workSec=10, reps=1, sets=5, setRestSec=180
 *  - 引体 5 个 x4 组:                     workSec=null（手动完成）, reps=5, sets=4
 *  - 平板支撑 30s x3:                     workSec=30, reps=1, sets=3
 */
export interface Prescription {
  exerciseId: string;
  sets: number;
  reps: number;
  /** 每次工作的秒数；null 表示按次数做，做完自己点“完成” */
  workSec: number | null;
  /** 同一组里两次之间的休息（只在 workSec 不为 null 且 reps>1 时生效） */
  repRestSec: number;
  /** 组间休息 */
  setRestSec: number;
  /** 负重或强度，比如 "+5kg"、"BW-10kg"、"红色弹力带" */
  load?: string;
  /** 这一项的特别提示，会显示在 Runner 上 */
  cue?: string;
  /** 组间休息时顺便做的事，按顺序轮流显示（比如每次休息做一个康复动作） */
  restTasks?: string[];
}

export interface Block {
  id: string;
  title: string;
  phase: Phase;
  items: Prescription[];
  /** 这个 block 做完后的休息（换区域、喝水） */
  restAfterSec: number;
  /** block 之后那次休息里要做的事 */
  restAfterTask?: string;
}

/** 一堂完整的训练课 */
export interface SessionTemplate {
  id: string;
  name: string;
  /** 一句话说明这堂课的重点 */
  focus?: string;
  blocks: Block[];
}

/** 一周里哪天练哪堂课。weekday: 0=周日 … 6=周六（和 JS Date.getDay() 一致） */
export interface ScheduleEntry {
  weekday: number;
  sessionId: string;
}

/** 一份训练计划，也是导入/导出的最小单位 */
export interface Plan {
  schemaVersion: typeof SCHEMA_VERSION;
  id: string;
  name: string;
  description?: string;
  exercises: Exercise[];
  sessions: SessionTemplate[];
  schedule?: ScheduleEntry[];
}

/** 训练结束后存下的一条记录 */
export interface SessionLog {
  id: string;
  planId: string;
  sessionId: string;
  sessionName: string;
  /** 毫秒时间戳 */
  startedAt: number;
  finishedAt: number;
  completedWorkSteps: number;
  totalWorkSteps: number;
  /** 主观用力程度 1–10，可选 */
  rpe?: number;
  note?: string;
}
