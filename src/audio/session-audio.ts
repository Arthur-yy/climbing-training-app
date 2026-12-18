import type { Step } from '../domain/expand';
import type { IntervalTimer, TimerEvent } from '../timer/interval-timer';
import type { CuePlayer } from './cues';

/**
 * 把计时器事件翻译成声音。这是唯一同时认识 Step（攀岩领域）和 CuePlayer（声音）的地方，
 * 计时器和声音模块彼此不知道对方存在。
 */
/** 返回 null 表示只响提示音、不朗读（比如 repeaters 里 3 秒的间歇来不及念完） */
export function spokenText(step: Step): string | null {
  switch (step.kind) {
    case 'work':
      if (step.rep && step.rep > 1) return null;
      return step.totalSets && step.totalSets > 1 ? `第 ${step.set} 组，开始` : '开始';
    case 'manual':
      return `${step.label}，第 ${step.set} 组`;
    case 'rest':
      if (!step.durationSec || step.durationSec < 10) return null;
      if (step.label.startsWith('休息：')) return step.label.replace('休息：', '休息，做');
      return `${step.label} ${formatSpokenDuration(step.durationSec)}`;
    case 'prep':
      return step.label.replace('：', '，');
  }
}

export function connectAudio(timer: IntervalTimer<Step>, cues: CuePlayer): () => void {
  return timer.subscribe((e: TimerEvent<Step>) => {
    switch (e.type) {
      case 'step':
        if (e.catchUp) return; // 锁屏回来追赶时不补播
        if (e.step.kind === 'work' || e.step.kind === 'manual') cues.go();
        else cues.rest();
        {
          const text = spokenText(e.step);
          if (text) cues.say(text);
        }
        return;
      case 'countdown':
        cues.countdown(e.secondsLeft);
        return;
      case 'finished':
        cues.done();
        return;
    }
  });
}

function formatSpokenDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s} 秒`;
  return s === 0 ? `${m} 分钟` : `${m} 分 ${s} 秒`;
}
