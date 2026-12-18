import { describe, expect, it } from 'vitest';
import { parsePlan, validatePlan } from '../src/domain/validate';
import sample from '../src/data/sample-plan.json';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('validatePlan', () => {
  it('示例计划是合法的', () => {
    const r = validatePlan(sample);
    expect(r.ok).toBe(true);
  });

  it('引用不存在的动作会报出路径', () => {
    const bad = clone(sample) as any;
    bad.sessions[0].blocks[0].items[0].exerciseId = 'nope';
    const r = validatePlan(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/^sessions\[0\]\.blocks\[0\]\.items\[0\]\.exerciseId/);
  });

  it('数字字段类型错误、重复 id、错误的 schedule 都会被发现', () => {
    const bad = clone(sample) as any;
    bad.sessions[0].blocks[1].items[0].sets = 0;
    bad.sessions[0].blocks[1].items[0].workSec = '10';
    bad.exercises[1].id = bad.exercises[0].id;
    bad.schedule = [{ weekday: 7, sessionId: 'x' }];
    const r = validatePlan(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const text = r.errors.join('\n');
      expect(text).toContain('.sets');
      expect(text).toContain('.workSec');
      expect(text).toContain('重复的 id');
      expect(text).toContain('schedule[0].weekday');
      expect(text).toContain('schedule[0].sessionId');
    }
  });

  it('JSON 语法错误给出可读信息', () => {
    const r = parsePlan('{ not json');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/^JSON 格式错误/);
  });

  it('schemaVersion 不对会被拒绝', () => {
    const bad = clone(sample) as any;
    bad.schemaVersion = 2;
    expect(validatePlan(bad).ok).toBe(false);
  });
});
