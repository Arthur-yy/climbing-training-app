import { Beeper, CueMixer, Speaker } from '../audio/cues';
import type { Plan, SessionLog } from '../domain/types';
import { parsePlan, validatePlan } from '../domain/validate';
import { editKey, type Repository } from '../storage/store';
import { SessionRunner } from './session-runner';
import { homeView } from './views/home';
import { logView } from './views/log';
import { plansView, type PlansViewState } from './views/plans';
import { previewView } from './views/preview';
import { doneView, endDialog, runnerShell } from './views/runner';

type View =
  | { name: 'home' }
  | { name: 'preview'; sessionId: string }
  | { name: 'run' }
  | { name: 'done'; log: SessionLog }
  | { name: 'log' }
  | { name: 'plans' };

/** 底部导航对应的页面可以放进 URL hash，刷新后回到同一页 */
const TAB_VIEWS = ['home', 'log', 'plans'] as const;

/**
 * App 是一个很薄的控制层：持有当前页面状态，渲染对应的 view，
 * 用事件委托（data-action）处理所有点击。没有用 React 等框架，
 * 因为页面少、状态简单，核心逻辑都在 domain/timer/audio/storage 里。
 */
export class App {
  private view: View = { name: 'home' };
  private runner: SessionRunner | null = null;
  private editing = false;
  private plansState: PlansViewState = { importErrors: [], importOk: null, exportJson: null };
  private readonly cues: CueMixer;

  constructor(
    private readonly root: HTMLElement,
    private readonly repo: Repository,
    private readonly persistent: boolean,
  ) {
    this.cues = new CueMixer([
      { player: new Beeper(), enabled: () => this.repo.settings().beep },
      { player: new Speaker('zh-CN'), enabled: () => this.repo.settings().voice },
    ]);
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('change', (e) => this.onChange(e));
    root.addEventListener('submit', (e) => this.onSubmit(e));
    window.addEventListener('hashchange', () => this.fromHash());
    document.addEventListener('keydown', (e) => this.onKey(e));
  }

  mount(): void {
    this.fromHash();
  }

  private fromHash(): void {
    if (this.view.name === 'run') return; // 训练中不因 hash 变化离开
    const h = location.hash.slice(1);
    const name = (TAB_VIEWS as readonly string[]).includes(h) ? (h as (typeof TAB_VIEWS)[number]) : 'home';
    this.go({ name });
  }

  private go(view: View): void {
    this.view = view;
    if (TAB_VIEWS.includes(view.name as (typeof TAB_VIEWS)[number]) && location.hash.slice(1) !== view.name) {
      try {
        history.replaceState(null, '', `#${view.name}`);
      } catch {
        /* 某些内嵌环境不允许改地址 */
      }
    }
    this.render();
    window.scrollTo(0, 0);
  }

  private render(): void {
    const settings = this.repo.settings();
    const plan = this.repo.activePlan();
    let body = '';
    switch (this.view.name) {
      case 'home':
        body = homeView(plan, settings.prepSec);
        break;
      case 'preview': {
        const s = plan.sessions.find((x) => x.id === (this.view as { sessionId: string }).sessionId);
        body = s
          ? previewView(plan, s, settings.prepSec, this.editing, this.repo.overridesBuiltIn(plan.id))
          : homeView(plan, settings.prepSec);
        break;
      }
      case 'run':
        body = runnerShell(this.runner?.session.name ?? '');
        break;
      case 'done': {
        const l = this.view.log;
        body = doneView(l.sessionName, (l.finishedAt - l.startedAt) / 1000, l.completedWorkSteps, l.totalWorkSteps, l.id);
        break;
      }
      case 'log':
        body = logView(this.repo.logs());
        break;
      case 'plans':
        body = plansView(this.repo.allPlans(), plan, (id) => this.repo.isBuiltIn(id), settings, this.persistent, this.plansState);
        break;
    }
    const showNav = this.view.name !== 'run';
    this.root.innerHTML = `<main class="view view-${this.view.name}">${body}</main>${showNav ? this.nav() : ''}`;
    if (this.view.name === 'run') this.runner?.refresh();
  }

  private nav(): string {
    const item = (name: string, label: string) =>
      `<button data-action="go" data-view="${name}" ${this.view.name === name || (name === 'home' && this.view.name === 'preview') ? 'aria-current="page"' : ''}>${label}</button>`;
    return `<nav class="tabs">${item('home', '训练')}${item('log', '记录')}${item('plans', '计划')}</nav>`;
  }

  // ---- events ----

  private onClick(e: Event): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!el || el.tagName === 'INPUT') return;
    const id = el.dataset.id ?? '';
    switch (el.dataset.action) {
      case 'go':
        return this.go({ name: el.dataset.view as 'home' | 'log' | 'plans' });
      case 'open-session':
        this.editing = false;
        return this.go({ name: 'preview', sessionId: id });
      case 'toggle-edit':
        this.editing = !this.editing;
        return this.render();
      case 'reset-plan':
        this.repo.clearEdits(this.repo.activePlan().id);
        return this.render();
      case 'adjust':
        this.runner?.timer.adjust(Number(el.dataset.delta) || 0);
        return this.runner?.refresh();
      case 'start':
        return this.startSession(id);
      case 'toggle':
        this.runner?.timer.togglePause();
        return this.runner?.refresh();
      case 'complete':
        this.runner?.timer.complete();
        return this.runner?.refresh();
      case 'next':
        this.runner?.timer.next();
        return this.runner?.refresh();
      case 'prev':
        this.runner?.timer.prev();
        return this.runner?.refresh();
      case 'ask-end':
        return this.showEndDialog(true);
      case 'end-cancel':
        return this.showEndDialog(false);
      case 'end-save':
      case 'end-discard': {
        const r = this.runner;
        if (!r) return;
        const log = r.endEarly();
        this.runner = null;
        if (el.dataset.action === 'end-save') {
          this.repo.addLog(log);
          return this.go({ name: 'done', log });
        }
        return this.go({ name: 'home' });
      }
      case 'delete-log':
        this.repo.deleteLog(id);
        return this.render();
      case 'delete-plan':
        this.repo.deletePlan(id);
        this.plansState.exportJson = null;
        return this.render();
      case 'export-plan': {
        const p = this.repo.allPlans().find((x) => x.id === id);
        this.plansState.exportJson = p ? JSON.stringify(p, null, 2) : null;
        return this.render();
      }
      case 'copy-export': {
        const text = this.plansState.exportJson ?? '';
        navigator.clipboard?.writeText(text).then(
          () => (el.textContent = '已复制'),
          () => (document.getElementById('export-text') as HTMLTextAreaElement | null)?.select(),
        );
        return;
      }
      case 'import':
        return this.importFromText((document.getElementById('import-text') as HTMLTextAreaElement | null)?.value ?? '');
      case 'test-audio':
        this.cues.unlock();
        this.cues.go();
        this.cues.say('开始');
        return;
    }
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (t.dataset.action === 'select-plan') {
      this.repo.updateSettings({ activePlanId: t.value });
      return this.render();
    }
    if (t.dataset.edit) return this.applyEdit(t);
    if (t.id === 'prep-sec') {
      const v = Math.max(0, Math.min(60, Math.round(Number(t.value) || 0)));
      this.repo.updateSettings({ prepSec: v });
    }
    if (t.id === 'beep') this.repo.updateSettings({ beep: t.checked });
    if (t.id === 'voice') this.repo.updateSettings({ voice: t.checked });
    if (t.id === 'import-file' && t.files?.[0]) {
      t.files[0].text().then((text) => this.importFromText(text), () => this.setImport(['读取文件失败'], null));
    }
  }

  private onSubmit(e: Event): void {
    const form = e.target as HTMLFormElement;
    if (!form.classList.contains('rate')) return;
    e.preventDefault();
    const data = new FormData(form);
    const rpe = Number(data.get('rpe')) || undefined;
    const note = String(data.get('note') ?? '').trim() || undefined;
    this.repo.updateLog(form.dataset.log ?? '', { rpe, note });
    this.go({ name: 'log' });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.view.name !== 'run' || !this.runner) return;
    if (e.key === ' ') {
      e.preventDefault();
      const t = this.runner.timer;
      if (t.snapshot().status === 'waiting') t.complete();
      else t.togglePause();
    } else if (e.key === 'ArrowRight') this.runner.timer.next();
    else if (e.key === 'ArrowLeft') this.runner.timer.prev();
    else return;
    this.runner.refresh();
  }

  // ---- actions ----

  private startSession(sessionId: string): void {
    const plan = this.repo.activePlan();
    const session = plan.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    // 必须在点击事件里解锁声音（手机浏览器的规定）
    this.cues.unlock();
    this.runner?.dispose();
    this.runner = new SessionRunner(plan, session, this.repo.settings().prepSec, this.cues, (log) => {
      this.repo.addLog(log);
      this.runner = null;
      this.go({ name: 'done', log });
    });
    this.view = { name: 'run' };
    this.render();
    this.runner.start();
  }

  /** 预览页里改组数 / 休息时间：存成当前计划的一份用户副本（同 id 覆盖内置版本） */
  private applyEdit(input: HTMLInputElement): void {
    if (this.view.name !== 'preview') return;
    const sessionId = this.view.sessionId;
    const plan = JSON.parse(JSON.stringify(this.repo.activePlan())) as Plan;
    const session = plan.sessions.find((s) => s.id === sessionId);
    const block = session?.blocks[Number(input.dataset.b)];
    if (!block) return;
    const field = input.dataset.edit as string;
    const positive = field === 'sets' || field === 'reps' || field === 'workSec';
    const value = Math.max(positive ? 1 : 0, Math.min(3600, Math.round(Number(input.value) || 0)));
    const itemIndex = field === 'restAfterSec' ? null : Number(input.dataset.i);
    if (this.repo.isBuiltIn(plan.id)) {
      // 内置计划：只记下改了的数字，内置内容更新后仍然生效
      this.repo.setEdit(plan.id, editKey(sessionId, block.id, itemIndex, field), value);
      return this.render();
    }
    if (itemIndex === null) block.restAfterSec = value;
    else {
      const rx = block.items[itemIndex];
      if (!rx) return;
      (rx as unknown as Record<string, number>)[field] = value;
    }
    const r = validatePlan(plan);
    if (r.ok) this.repo.savePlan(r.plan);
    this.render();
  }

  private showEndDialog(open: boolean): void {
    const d = document.getElementById('run-dialog');
    if (!d) return;
    if (open) {
      if (this.runner?.timer.snapshot().status === 'running') this.runner.timer.pause();
      d.innerHTML = endDialog();
      d.hidden = false;
    } else {
      d.hidden = true;
      d.innerHTML = '';
    }
    this.runner?.refresh();
  }

  private importFromText(text: string): void {
    if (!text.trim()) return this.setImport(['先粘贴 JSON 或选择文件'], null);
    const r = parsePlan(text);
    if (!r.ok) return this.setImport(r.errors, null);
    this.repo.savePlan(r.plan);
    this.repo.updateSettings({ activePlanId: r.plan.id });
    this.setImport([], `已导入「${r.plan.name}」，并设为当前计划`);
  }

  private setImport(errors: string[], ok: string | null): void {
    this.plansState = { ...this.plansState, importErrors: errors, importOk: ok };
    this.render();
  }
}
