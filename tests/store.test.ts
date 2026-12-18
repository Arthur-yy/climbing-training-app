import { describe, expect, it } from 'vitest';
import { MemoryStore, Repository } from '../src/storage/store';
import type { Plan, SessionLog } from '../src/domain/types';
import sample from '../src/data/sample-plan.json';

const builtIn = sample as unknown as Plan;
const mine: Plan = { ...builtIn, id: 'mine', name: '我的计划' };

const log = (id: string, startedAt: number): SessionLog => ({
  id,
  planId: 'sample',
  sessionId: 'quick-test',
  sessionName: 'q',
  startedAt,
  finishedAt: startedAt + 60_000,
  completedWorkSteps: 1,
  totalWorkSteps: 2,
});

describe('Repository', () => {
  it('没有设置时默认用第一个计划；导入后可以切换', () => {
    const repo = new Repository(new MemoryStore(), [builtIn]);
    expect(repo.activePlan().id).toBe('sample');
    repo.savePlan(mine);
    repo.updateSettings({ activePlanId: 'mine' });
    expect(repo.activePlan().name).toBe('我的计划');
    expect(repo.allPlans().map((p) => p.id)).toEqual(['mine', 'sample']);
    expect(repo.isBuiltIn('sample')).toBe(true);
    expect(repo.isBuiltIn('mine')).toBe(false);
  });

  it('删除当前计划后退回到别的计划', () => {
    const repo = new Repository(new MemoryStore(), [builtIn]);
    repo.savePlan(mine);
    repo.updateSettings({ activePlanId: 'mine' });
    repo.deletePlan('mine');
    expect(repo.activePlan().id).toBe('sample');
  });

  it('存储里的坏数据会被跳过而不是让应用崩溃', () => {
    const store = new MemoryStore();
    store.set('cta.v1.plans', JSON.stringify([{ broken: true }, mine]));
    store.set('cta.v1.settings', '{not json');
    const repo = new Repository(store, [builtIn]);
    expect(repo.userPlans().map((p) => p.id)).toEqual(['mine']);
    expect(repo.settings().prepSec).toBe(10);
  });

  it('记录按时间倒序，可以补 RPE 和备注、可以删除', () => {
    const repo = new Repository(new MemoryStore(), [builtIn]);
    repo.addLog(log('a', 1000));
    repo.addLog(log('b', 5000));
    expect(repo.logs().map((l) => l.id)).toEqual(['b', 'a']);
    repo.updateLog('a', { rpe: 8, note: '手指有点累' });
    expect(repo.logs()[1]).toMatchObject({ rpe: 8, note: '手指有点累' });
    repo.deleteLog('b');
    expect(repo.logs().map((l) => l.id)).toEqual(['a']);
  });
});

describe('改内置计划', () => {
  const first = builtIn.sessions[0]!;
  const block = first.blocks[0]!;

  it('只存改过的数字，内置内容照常显示，恢复默认清掉', () => {
    const repo = new Repository(new MemoryStore(), [builtIn]);
    repo.setEdit('sample', `${first.id}|${block.id}|0|setRestSec`, 999);
    const p = repo.activePlan();
    expect(p.sessions[0]!.blocks[0]!.items[0]!.setRestSec).toBe(999);
    expect(p.sessions[0]!.blocks.length).toBe(first.blocks.length);
    expect(repo.overridesBuiltIn('sample')).toBe(true);
    repo.clearEdits('sample');
    expect(repo.activePlan().sessions[0]!.blocks[0]!.items[0]!.setRestSec).toBe(block.items[0]!.setRestSec);
  });

  it('旧版本存的整份副本会转成修改，不再挡住新内容', () => {
    const store = new MemoryStore();
    const oldCopy = JSON.parse(JSON.stringify(builtIn)) as Plan;
    oldCopy.sessions[0]!.blocks[0]!.items[0]!.sets = 7;
    oldCopy.sessions[0]!.blocks.pop(); // 旧副本没有最后一段
    store.set('cta.v1.plans', JSON.stringify([oldCopy]));
    const repo = new Repository(store, [builtIn]);
    const p = repo.activePlan();
    expect(p.sessions[0]!.blocks.length).toBe(first.blocks.length);
    expect(p.sessions[0]!.blocks[0]!.items[0]!.sets).toBe(7);
    expect(repo.userPlans()).toEqual([]);
  });
});
