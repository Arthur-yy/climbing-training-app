import { expandSession, formatDuration, summarize } from '../../domain/expand';
import type { Plan, SessionTemplate } from '../../domain/types';
import { esc, WEEKDAYS } from '../html';

function sessionCard(plan: Plan, s: SessionTemplate, prepSec: number, today: boolean): string {
  const sum = summarize(expandSession(plan, s, { prepSec }));
  const manual = sum.manualSteps ? ` + ${sum.manualSteps} 组按次数` : '';
  return `
    <button class="card${today ? ' today' : ''}" data-action="open-session" data-id="${esc(s.id)}">
      ${today ? '<span class="tag">今天</span>' : ''}
      <strong>${esc(s.name)}</strong>
      ${s.focus ? `<span class="muted">${esc(s.focus)}</span>` : ''}
      <span class="meta">${s.blocks.length} 个部分 · 计时约 ${formatDuration(sum.timedSec)}${manual}</span>
    </button>`;
}

export function homeView(plan: Plan, prepSec: number, now = new Date()): string {
  const todayIds = new Set((plan.schedule ?? []).filter((e) => e.weekday === now.getDay()).map((e) => e.sessionId));
  const ordered = [...plan.sessions].sort((a, b) => Number(todayIds.has(b.id)) - Number(todayIds.has(a.id)));
  const restDay = plan.schedule?.length && todayIds.size === 0;

  return `
    <section class="hero">
      <p class="muted">${WEEKDAYS[now.getDay()]} · 当前计划</p>
      <h1>${esc(plan.name)}</h1>
      ${plan.description ? `<p>${esc(plan.description)}</p>` : ''}
      ${restDay ? '<p class="note">按计划今天没有安排训练。</p>' : ''}
    </section>
    <section class="list">
      ${ordered.map((s) => sessionCard(plan, s, prepSec, todayIds.has(s.id))).join('')}
    </section>`;
}
