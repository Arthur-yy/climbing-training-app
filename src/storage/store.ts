import type { Plan, SessionLog } from '../domain/types';
import { validatePlan } from '../domain/validate';

/**
 * 持久化层（persistence）。
 *
 * KeyValueStore 是最小接口：浏览器里用 localStorage，测试里用 MemoryStore。
 * 以后想换成 IndexedDB、文件、或者后端 API，只需要再写一个实现，
 * 上层的 Repository 和 UI 都不用改。
 */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  get(k: string) {
    return this.map.get(k) ?? null;
  }
  set(k: string, v: string) {
    this.map.set(k, v);
  }
  remove(k: string) {
    this.map.delete(k);
  }
}

/** localStorage 可能不存在或抛错（隐私模式、内嵌页面），失败就退回内存，页面照样能用 */
export function browserStore(): { store: KeyValueStore; persistent: boolean } {
  try {
    const ls = window.localStorage;
    const probe = '__cta_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return {
      persistent: true,
      store: {
        get: (k) => ls.getItem(k),
        set: (k, v) => ls.setItem(k, v),
        remove: (k) => ls.removeItem(k),
      },
    };
  } catch {
    return { store: new MemoryStore(), persistent: false };
  }
}

export interface Settings {
  activePlanId: string | null;
  prepSec: number;
  beep: boolean;
  voice: boolean;
}

export const DEFAULT_SETTINGS: Settings = { activePlanId: null, prepSec: 10, beep: true, voice: true };

/** key 带版本前缀：以后数据结构变了，可以读旧 key、迁移、写新 key */
const KEYS = {
  plans: 'cta.v1.plans',
  edits: 'cta.v1.edits',
  logs: 'cta.v1.logs',
  settings: 'cta.v1.settings',
} as const;

function readJson<T>(store: KeyValueStore, key: string, fallback: T): T {
  const raw = store.get(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * 对内置计划的修改不存整份副本，只存“改了哪个数字”（overlay）。
 * 这样内置计划更新（比如加了康复动作）后，你改过的组数和休息时间仍然保留，
 * 新内容也能看到。key 形如 "sessionId|blockId|itemIndex|field"，block 级字段 itemIndex 为 "-"。
 */
export type PlanEdits = Record<string, number>;
const ITEM_FIELDS = ['sets', 'reps', 'workSec', 'repRestSec', 'setRestSec'] as const;

export function editKey(sessionId: string, blockId: string, itemIndex: number | null, field: string): string {
  return [sessionId, blockId, itemIndex === null ? '-' : String(itemIndex), field].join('|');
}

export function applyEdits(plan: Plan, edits: PlanEdits): Plan {
  const out = JSON.parse(JSON.stringify(plan)) as Plan;
  for (const [key, value] of Object.entries(edits)) {
    const [sid, bid, idx, field] = key.split('|');
    const block = out.sessions.find((s) => s.id === sid)?.blocks.find((b) => b.id === bid);
    if (!block || typeof value !== 'number') continue; // 内置计划改了结构，旧的修改找不到位置就忽略
    if (idx === '-') {
      if (field === 'restAfterSec') block.restAfterSec = value;
      continue;
    }
    const rx = block.items[Number(idx)];
    if (!rx || !(ITEM_FIELDS as readonly string[]).includes(field ?? '')) continue;
    if (field === 'workSec' && rx.workSec === null) continue;
    (rx as unknown as Record<string, number>)[field!] = value;
  }
  return out;
}

/** 旧版本会把改过的内置计划存成整份副本；从副本里算出改过的数字 */
function diffEdits(base: Plan, copy: Plan): PlanEdits {
  const edits: PlanEdits = {};
  for (const s of copy.sessions) {
    for (const b of s.blocks) {
      const baseBlock = base.sessions.find((x) => x.id === s.id)?.blocks.find((x) => x.id === b.id);
      if (!baseBlock) continue;
      if (b.restAfterSec !== baseBlock.restAfterSec) edits[editKey(s.id, b.id, null, 'restAfterSec')] = b.restAfterSec;
      b.items.forEach((rx, i) => {
        const brx = baseBlock.items[i];
        if (!brx || brx.exerciseId !== rx.exerciseId) return;
        for (const f of ITEM_FIELDS) {
          const v = rx[f];
          if (typeof v === 'number' && v !== brx[f]) edits[editKey(s.id, b.id, i, f)] = v;
        }
      });
    }
  }
  return edits;
}

export class Repository {
  constructor(
    private readonly store: KeyValueStore,
    /** 内置的示例计划，永远可用，不会被删除 */
    private readonly builtIn: Plan[],
  ) {
    this.migrateBuiltInCopies();
  }

  private migrateBuiltInCopies(): void {
    const user = this.userPlans();
    for (const base of this.builtIn) {
      const copy = user.find((p) => p.id === base.id);
      if (!copy) continue;
      const edits = { ...diffEdits(base, copy), ...this.edits(base.id) };
      this.writeEdits(base.id, edits);
      this.deletePlan(base.id);
    }
  }

  // ---- edits on built-in plans ----

  private allEdits(): Record<string, PlanEdits> {
    const raw = readJson<Record<string, PlanEdits>>(this.store, KEYS.edits, {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  edits(planId: string): PlanEdits {
    return this.allEdits()[planId] ?? {};
  }

  private writeEdits(planId: string, edits: PlanEdits): void {
    const all = this.allEdits();
    if (Object.keys(edits).length) all[planId] = edits;
    else delete all[planId];
    this.store.set(KEYS.edits, JSON.stringify(all));
  }

  setEdit(planId: string, key: string, value: number): void {
    this.writeEdits(planId, { ...this.edits(planId), [key]: value });
  }

  clearEdits(planId: string): void {
    this.writeEdits(planId, {});
  }

  // ---- plans ----

  /** 用户导入的计划。读出来时再校验一次，坏数据直接跳过，不让整个应用崩掉 */
  userPlans(): Plan[] {
    const raw = readJson<unknown[]>(this.store, KEYS.plans, []);
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((p) => {
      const r = validatePlan(p);
      return r.ok ? [r.plan] : [];
    });
  }

  allPlans(): Plan[] {
    const user = this.userPlans();
    const userIds = new Set(user.map((p) => p.id));
    // 同 id 时用户导入的版本覆盖内置版本；内置版本叠加你改过的数字
    const builtIn = this.builtIn
      .filter((p) => !userIds.has(p.id))
      .map((p) => {
        const edited = applyEdits(p, this.edits(p.id));
        const r = validatePlan(edited);
        return r.ok ? r.plan : p;
      });
    return [...user, ...builtIn];
  }

  isBuiltIn(planId: string): boolean {
    return this.builtIn.some((p) => p.id === planId) && !this.userPlans().some((p) => p.id === planId);
  }

  /** 用户改过内置计划的数字，可以“恢复默认” */
  overridesBuiltIn(planId: string): boolean {
    return this.isBuiltIn(planId) && Object.keys(this.edits(planId)).length > 0;
  }

  savePlan(plan: Plan): void {
    const others = this.userPlans().filter((p) => p.id !== plan.id);
    this.store.set(KEYS.plans, JSON.stringify([plan, ...others]));
  }

  deletePlan(planId: string): void {
    this.store.set(KEYS.plans, JSON.stringify(this.userPlans().filter((p) => p.id !== planId)));
  }

  activePlan(): Plan {
    const plans = this.allPlans();
    const id = this.settings().activePlanId;
    return plans.find((p) => p.id === id) ?? plans[0]!;
  }

  // ---- logs ----

  logs(): SessionLog[] {
    const raw = readJson<SessionLog[]>(this.store, KEYS.logs, []);
    return Array.isArray(raw) ? raw.slice().sort((a, b) => b.startedAt - a.startedAt) : [];
  }

  addLog(log: SessionLog): void {
    this.store.set(KEYS.logs, JSON.stringify([log, ...this.logs()]));
  }

  updateLog(id: string, patch: Partial<Pick<SessionLog, 'rpe' | 'note'>>): void {
    this.store.set(KEYS.logs, JSON.stringify(this.logs().map((l) => (l.id === id ? { ...l, ...patch } : l))));
  }

  deleteLog(id: string): void {
    this.store.set(KEYS.logs, JSON.stringify(this.logs().filter((l) => l.id !== id)));
  }

  // ---- settings ----

  settings(): Settings {
    return { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>(this.store, KEYS.settings, {}) };
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const next = { ...this.settings(), ...patch };
    this.store.set(KEYS.settings, JSON.stringify(next));
    return next;
  }
}

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}
