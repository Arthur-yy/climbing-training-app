import { expandSession, formatDuration, phaseName, summarize } from '../../domain/expand';
import type { Plan, SessionTemplate } from '../../domain/types';
import { esc } from '../html';

type Rx = SessionTemplate['blocks'][number]['items'][number];

function num(label: string, field: string, value: number, b: number, i?: number): string {
  const at = i === undefined ? `data-b="${b}"` : `data-b="${b}" data-i="${i}"`;
  return `<label>${label}<input type="number" inputmode="numeric" min="0" data-edit="${field}" ${at} value="${value}"></label>`;
}

function rxEditor(rx: Rx, b: number, i: number): string {
  const fields = [num('组数', 'sets', rx.sets, b, i), num('每组次数', 'reps', rx.reps, b, i)];
  if (rx.workSec !== null) fields.push(num('用力（秒）', 'workSec', rx.workSec, b, i));
  if (rx.workSec !== null && rx.reps > 1) fields.push(num('次间休息（秒）', 'repRestSec', rx.repRestSec, b, i));
  fields.push(num('组间休息（秒）', 'setRestSec', rx.setRestSec, b, i));
  return `<div class="edit-grid">${fields.join('')}</div>`;
}

function rxLine(plan: Plan, exerciseId: string, rx: Rx, editor = ''): string {
  const ex = plan.exercises.find((e) => e.id === exerciseId);
  const dose =
    rx.workSec === null
      ? `${rx.sets} × ${rx.reps} 次`
      : rx.reps > 1
        ? `${rx.sets} 组 × ${rx.reps} 次（${rx.workSec}s 挂 / ${rx.repRestSec}s 歇）`
        : `${rx.sets} × ${rx.workSec >= 60 ? formatDuration(rx.workSec) : `${rx.workSec}s`}`;
  const rest = rx.sets > 1 && rx.setRestSec ? ` · 组间 ${formatDuration(rx.setRestSec)}` : '';
  return `
    <li>
      <span class="ex">${esc(ex?.name ?? exerciseId)}</span>
      <span class="dose">${esc(dose)}${esc(rest)}${rx.load ? ` · ${esc(rx.load)}` : ''}</span>
      ${rx.restTasks?.length && rx.sets > 1 ? `<span class="rest-tasks">组间休息时轮流做：${rx.restTasks.map(esc).join(' → ')}</span>` : ''}
      ${editor}
    </li>`;
}

export function previewView(plan: Plan, s: SessionTemplate, prepSec: number, editing = false, canReset = false): string {
  const sum = summarize(expandSession(plan, s, { prepSec }));
  return `
    <button class="back" data-action="go" data-view="home">返回</button>
    <section class="hero">
      <h1>${esc(s.name)}</h1>
      ${s.focus ? `<p>${esc(s.focus)}</p>` : ''}
      <div class="figures">
        <div><b>${formatDuration(sum.timedSec)}</b><span>计时部分</span></div>
        <div><b>${sum.workSteps}</b><span>组 / 次</span></div>
        <div><b>${sum.manualSteps}</b><span>按次数（手动）</span></div>
      </div>
    </section>
    <div class="edit-bar">
      <button data-action="toggle-edit">${editing ? '改好了' : '调整组数和休息'}</button>
      ${canReset ? '<button class="link" data-action="reset-plan">恢复默认</button>' : ''}
      ${editing ? '<span class="muted">改完自动保存，下次打开还在</span>' : ''}
    </div>
    <ol class="blocks">
      ${s.blocks
        .map(
          (b, bi) => `
        <li class="block phase-${esc(b.phase)}">
          <header><span>${esc(phaseName(b.phase))}</span><h2>${esc(b.title)}</h2></header>
          <ul>${b.items.map((rx, ii) => rxLine(plan, rx.exerciseId, rx, editing ? rxEditor(rx, bi, ii) : '')).join('')}</ul>
          ${
            editing
              ? `<div class="edit-grid">${num('这部分之后休息（秒）', 'restAfterSec', b.restAfterSec, bi)}</div>`
              : b.restAfterSec
                ? `<p class="muted">之后休息 ${formatDuration(b.restAfterSec)}${b.restAfterTask ? `：${esc(b.restAfterTask)}` : ''}</p>`
                : ''
          }
        </li>`,
        )
        .join('')}
    </ol>
    <div class="sticky-cta">
      <button class="primary big" data-action="start" data-id="${esc(s.id)}">开始训练</button>
    </div>`;
}
