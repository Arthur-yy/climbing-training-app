import { SCHEMA_VERSION, type Plan } from './types';

/**
 * 导入的 JSON 来自外部（你自己手写、别的工具导出），不能直接信任。
 * 这里手写一个小校验器，而不是引入 zod 之类的库：
 * 结构不大，规则也简单，零依赖更容易读懂和维护。
 */
export type ValidationResult =
  | { ok: true; plan: Plan }
  | { ok: false; errors: string[] };

const CATEGORIES = ['fingers', 'pull', 'push', 'shoulder', 'core', 'mobility', 'rehab', 'other'];
const PHASES = ['warmup', 'main', 'accessory', 'cooldown'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNonNegInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isPosInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

export function validatePlan(input: unknown): ValidationResult {
  const errors: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);

  if (!isObj(input)) return { ok: false, errors: ['根节点必须是一个 JSON object'] };
  const p = input;

  if (p.schemaVersion !== SCHEMA_VERSION) err('schemaVersion', `必须是 ${SCHEMA_VERSION}`);
  if (!isStr(p.id)) err('id', '必须是非空字符串');
  if (!isStr(p.name)) err('name', '必须是非空字符串');
  if (p.description !== undefined && typeof p.description !== 'string') err('description', '必须是字符串');

  const exIds = new Set<string>();
  if (!Array.isArray(p.exercises)) {
    err('exercises', '必须是数组');
  } else {
    p.exercises.forEach((e, i) => {
      const at = `exercises[${i}]`;
      if (!isObj(e)) return err(at, '必须是 object');
      if (!isStr(e.id)) err(`${at}.id`, '必须是非空字符串');
      else if (exIds.has(e.id)) err(`${at}.id`, `重复的 id "${e.id}"`);
      else exIds.add(e.id);
      if (!isStr(e.name)) err(`${at}.name`, '必须是非空字符串');
      if (!CATEGORIES.includes(e.category as string)) err(`${at}.category`, `必须是 ${CATEGORIES.join(' / ')} 之一`);
    });
  }

  const sessionIds = new Set<string>();
  if (!Array.isArray(p.sessions) || p.sessions.length === 0) {
    err('sessions', '必须是非空数组');
  } else {
    p.sessions.forEach((s, si) => {
      const at = `sessions[${si}]`;
      if (!isObj(s)) return err(at, '必须是 object');
      if (!isStr(s.id)) err(`${at}.id`, '必须是非空字符串');
      else if (sessionIds.has(s.id)) err(`${at}.id`, `重复的 id "${s.id}"`);
      else sessionIds.add(s.id);
      if (!isStr(s.name)) err(`${at}.name`, '必须是非空字符串');
      if (!Array.isArray(s.blocks) || s.blocks.length === 0) return err(`${at}.blocks`, '必须是非空数组');

      s.blocks.forEach((b, bi) => {
        const bat = `${at}.blocks[${bi}]`;
        if (!isObj(b)) return err(bat, '必须是 object');
        if (!isStr(b.id)) err(`${bat}.id`, '必须是非空字符串');
        if (!isStr(b.title)) err(`${bat}.title`, '必须是非空字符串');
        if (!PHASES.includes(b.phase as string)) err(`${bat}.phase`, `必须是 ${PHASES.join(' / ')} 之一`);
        if (!isNonNegInt(b.restAfterSec)) err(`${bat}.restAfterSec`, '必须是 ≥0 的整数');
        if (b.restAfterTask !== undefined && !isStr(b.restAfterTask)) err(`${bat}.restAfterTask`, '必须是非空字符串');
        if (!Array.isArray(b.items) || b.items.length === 0) return err(`${bat}.items`, '必须是非空数组');

        b.items.forEach((rx, ri) => {
          const rat = `${bat}.items[${ri}]`;
          if (!isObj(rx)) return err(rat, '必须是 object');
          if (!isStr(rx.exerciseId)) err(`${rat}.exerciseId`, '必须是非空字符串');
          else if (Array.isArray(p.exercises) && !exIds.has(rx.exerciseId)) err(`${rat}.exerciseId`, `找不到动作 "${rx.exerciseId}"`);
          if (!isPosInt(rx.sets)) err(`${rat}.sets`, '必须是 ≥1 的整数');
          if (!isPosInt(rx.reps)) err(`${rat}.reps`, '必须是 ≥1 的整数');
          if (rx.workSec !== null && !isPosInt(rx.workSec)) err(`${rat}.workSec`, '必须是 ≥1 的整数，或 null（按次数手动完成）');
          if (!isNonNegInt(rx.repRestSec)) err(`${rat}.repRestSec`, '必须是 ≥0 的整数');
          if (!isNonNegInt(rx.setRestSec)) err(`${rat}.setRestSec`, '必须是 ≥0 的整数');
          if (rx.restTasks !== undefined && (!Array.isArray(rx.restTasks) || !rx.restTasks.every(isStr)))
            err(`${rat}.restTasks`, '必须是字符串数组');
        });
      });
    });
  }

  if (p.schedule !== undefined) {
    if (!Array.isArray(p.schedule)) err('schedule', '必须是数组');
    else
      p.schedule.forEach((e, i) => {
        const at = `schedule[${i}]`;
        if (!isObj(e)) return err(at, '必须是 object');
        if (!Number.isInteger(e.weekday) || (e.weekday as number) < 0 || (e.weekday as number) > 6) err(`${at}.weekday`, '必须是 0–6（0=周日）');
        if (!isStr(e.sessionId) || !sessionIds.has(e.sessionId)) err(`${at}.sessionId`, '找不到对应的 session');
      });
  }

  return errors.length ? { ok: false, errors } : { ok: true, plan: input as unknown as Plan };
}

/** 从文本解析，JSON 语法错误也变成可读的错误信息 */
export function parsePlan(text: string): ValidationResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`JSON 格式错误：${(e as Error).message}`] };
  }
  return validatePlan(data);
}
