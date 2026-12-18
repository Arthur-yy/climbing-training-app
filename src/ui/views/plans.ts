import type { Plan } from '../../domain/types';
import type { Settings } from '../../storage/store';
import { esc } from '../html';

export interface PlansViewState {
  importErrors: string[];
  importOk: string | null;
  exportJson: string | null;
}

export function plansView(
  plans: Plan[],
  active: Plan,
  isBuiltIn: (id: string) => boolean,
  settings: Settings,
  persistent: boolean,
  st: PlansViewState,
): string {
  return `
    <section class="hero"><h1>计划和设置</h1>
      ${persistent ? '' : '<p class="note">这个浏览器不允许本地存储，关掉页面后记录和导入的计划会丢失。</p>'}
    </section>

    <h2 class="section">计划</h2>
    <ul class="plans">
      ${plans
        .map(
          (p) => `
        <li>
          <label class="radio">
            <input type="radio" name="plan" value="${esc(p.id)}" data-action="select-plan" ${p.id === active.id ? 'checked' : ''}>
            <span><strong>${esc(p.name)}</strong><span class="meta">${p.sessions.length} 堂课 · ${p.exercises.length} 个动作${isBuiltIn(p.id) ? ' · 内置' : ''}</span></span>
          </label>
          <div class="row-actions">
            <button class="link" data-action="export-plan" data-id="${esc(p.id)}">导出 JSON</button>
            ${isBuiltIn(p.id) ? '' : `<button class="link danger" data-action="delete-plan" data-id="${esc(p.id)}">删除</button>`}
          </div>
        </li>`,
        )
        .join('')}
    </ul>
    ${
      st.exportJson !== null
        ? `<div class="export"><div class="row"><strong>导出的 JSON</strong><button class="link" data-action="copy-export">复制</button></div>
           <textarea id="export-text" readonly rows="8">${esc(st.exportJson)}</textarea></div>`
        : ''
    }

    <h2 class="section">导入计划</h2>
    <p class="muted">粘贴一份计划 JSON（格式见 README 或先导出示例计划照着改），或选择 .json 文件。同 id 的计划会被覆盖。</p>
    <textarea id="import-text" rows="6" placeholder='{"schemaVersion": 1, "id": "my-plan", ...}'></textarea>
    <div class="row">
      <label class="file">选择文件<input type="file" id="import-file" accept="application/json,.json"></label>
      <button class="primary" data-action="import">导入</button>
    </div>
    ${st.importOk ? `<p class="ok">${esc(st.importOk)}</p>` : ''}
    ${st.importErrors.length ? `<ul class="errors">${st.importErrors.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}

    <h2 class="section">计时和声音</h2>
    <div class="settings">
      <label>每个动作前的准备时间（秒）
        <input type="number" id="prep-sec" min="0" max="60" inputmode="numeric" value="${settings.prepSec}">
      </label>
      <label class="switch"><input type="checkbox" id="beep" ${settings.beep ? 'checked' : ''}> 提示音</label>
      <label class="switch"><input type="checkbox" id="voice" ${settings.voice ? 'checked' : ''}> 语音播报（中文）</label>
      <button data-action="test-audio">试听</button>
    </div>`;
}
