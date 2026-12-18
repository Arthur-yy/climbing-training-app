import { formatDuration } from '../../domain/expand';
import type { SessionLog } from '../../domain/types';
import { esc, formatDate } from '../html';

export function logView(logs: SessionLog[]): string {
  if (logs.length === 0) {
    return `<section class="hero"><h1>训练记录</h1><p class="muted">练完一堂课会自动记在这里。</p></section>`;
  }
  const total = logs.reduce((acc, l) => acc + (l.finishedAt - l.startedAt) / 1000, 0);
  return `
    <section class="hero">
      <h1>训练记录</h1>
      <div class="figures">
        <div><b>${logs.length}</b><span>次训练</span></div>
        <div><b>${formatDuration(total)}</b><span>总时长</span></div>
      </div>
    </section>
    <ul class="logs">
      ${logs
        .map(
          (l) => `
        <li>
          <div class="row">
            <strong>${esc(l.sessionName)}</strong>
            <button class="link danger" data-action="delete-log" data-id="${esc(l.id)}">删除</button>
          </div>
          <span class="meta">${esc(formatDate(l.startedAt))} · ${formatDuration((l.finishedAt - l.startedAt) / 1000)} · 完成 ${l.completedWorkSteps}/${l.totalWorkSteps}${l.rpe ? ` · RPE ${l.rpe}` : ''}</span>
          ${l.note ? `<p>${esc(l.note)}</p>` : ''}
        </li>`,
        )
        .join('')}
    </ul>`;
}
