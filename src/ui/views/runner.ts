import { formatDuration, phaseName, type Step } from '../../domain/expand';
import type { TimerSnapshot } from '../../timer/interval-timer';
import { esc } from '../html';

/**
 * Runner 页面分两部分：
 *  - runnerShell(): 只渲染一次的骨架
 *  - updateRunner(): 每次 tick 只改文字和样式，不重建 DOM（手机上更省电、按钮不会闪）
 */
export function runnerShell(sessionName: string): string {
  return `
    <div class="runner" id="runner" data-kind="prep">
      <header class="run-top">
        <button class="ghost" data-action="ask-end">结束</button>
        <span id="run-block"></span>
        <span id="run-count" class="meta"></span>
      </header>
      <div class="run-main">
        <p class="run-session">${esc(sessionName)}</p>
        <h1 id="run-label"></h1>
        <p id="run-detail"></p>
        <div id="run-time" class="run-time" aria-live="off"></div>
        <div class="run-adjust" id="run-adjust">
          <button data-action="adjust" data-delta="-15">−15 秒</button>
          <button data-action="adjust" data-delta="15">+15 秒</button>
          <button data-action="adjust" data-delta="60">+1 分</button>
        </div>
        <p id="run-next" class="run-next"></p>
      </div>
      <div class="run-progress"><div id="run-bar"></div></div>
      <p id="run-left" class="meta run-left"></p>
      <nav class="run-controls">
        <button data-action="prev">上一步</button>
        <button class="primary" id="run-main-btn" data-action="toggle">暂停</button>
        <button data-action="next">下一步</button>
      </nav>
      <div id="run-dialog" class="dialog" hidden></div>
    </div>`;
}

const $ = (id: string) => document.getElementById(id);

export function updateRunner(snap: TimerSnapshot<Step>, next: Step | undefined, total: number): void {
  const step = snap.step;
  const root = $('runner');
  if (!root || !step) return;
  root.dataset.kind = step.kind;
  root.dataset.status = snap.status;

  setText('run-block', `${phaseName(step.phase)} · ${step.blockTitle}`);
  setText('run-count', `${snap.index + 1}/${total}`);
  setText('run-label', step.label);
  setText('run-detail', step.detail);

  let timeText: string;
  if (snap.remainingMs === null) timeText = '做完点“完成”';
  else timeText = formatDuration(Math.ceil(snap.remainingMs / 1000));
  if (snap.status === 'paused') timeText += ' · 已暂停';
  setText('run-time', timeText);
  $('run-time')?.classList.toggle('manual', snap.remainingMs === null);
  // 只有休息和准备时显示调时间的按钮，用力时不让误触
  const adj = $('run-adjust');
  if (adj) adj.hidden = !(step.kind === 'rest' || step.kind === 'prep');

  setText('run-next', next ? `下一个：${next.label}${next.durationSec ? ` ${formatDuration(next.durationSec)}` : ''}` : '最后一步');

  const pct = snap.totalTimedSec ? (snap.elapsedTimedSec / snap.totalTimedSec) * 100 : 0;
  const bar = $('run-bar');
  if (bar) bar.style.width = `${Math.min(100, pct).toFixed(1)}%`;
  setText('run-left', `计时部分还剩 ${formatDuration(snap.totalTimedSec - snap.elapsedTimedSec)}`);

  const btn = $('run-main-btn');
  if (btn) {
    if (snap.status === 'waiting') {
      btn.textContent = '完成';
      btn.dataset.action = 'complete';
    } else {
      btn.textContent = snap.status === 'paused' ? '继续' : '暂停';
      btn.dataset.action = 'toggle';
    }
  }
}

function setText(id: string, text: string): void {
  const el = $(id);
  if (el && el.textContent !== text) el.textContent = text;
}

export function endDialog(): string {
  return `
    <div class="dialog-card">
      <h2>提前结束这堂课？</h2>
      <p class="muted">已经完成的部分可以保存成一条记录。</p>
      <button class="primary" data-action="end-save">结束并保存</button>
      <button data-action="end-discard">结束，不保存</button>
      <button class="ghost" data-action="end-cancel">继续训练</button>
    </div>`;
}

export function doneView(sessionName: string, durationSec: number, completed: number, total: number, logId: string): string {
  return `
    <section class="hero done">
      <p class="muted">训练完成</p>
      <h1>${esc(sessionName)}</h1>
      <div class="figures">
        <div><b>${formatDuration(durationSec)}</b><span>用时</span></div>
        <div><b>${completed}/${total}</b><span>完成的组 / 次</span></div>
      </div>
    </section>
    <form class="rate" data-log="${esc(logId)}">
      <p>这堂课的主观用力程度（RPE 1–10）</p>
      <div class="rpe">${Array.from({ length: 10 }, (_, i) => `<label><input type="radio" name="rpe" value="${i + 1}"><span>${i + 1}</span></label>`).join('')}</div>
      <label>备注<textarea name="note" rows="3" placeholder="比如：左手 half crimp 有点疼、引体最后一组只做了 3 个"></textarea></label>
      <button class="primary big" type="submit">保存</button>
    </form>`;
}
