/**
 * 声音提示（audio cues）。
 *
 * CuePlayer 是一个接口，计时器事件 → 声音 的映射写在 session-audio.ts 里。
 * 这里提供两种实现，可以组合：
 *  - Beeper：Web Audio API 合成的哔声，不需要任何音频文件，延迟低
 *  - Speaker：浏览器自带的 speechSynthesis 朗读中文
 *
 * 手机浏览器规定：声音必须在用户点击之后才能“解锁”。所以 UI 在用户点
 * “开始”时调用 unlock()。
 */
export interface CuePlayer {
  unlock(): void;
  /** 倒数提示音，n = 3, 2, 1 */
  countdown(n: number): void;
  /** 开始用力（悬挂、做动作） */
  go(): void;
  /** 开始休息 */
  rest(): void;
  /** 整堂课结束 */
  done(): void;
  /** 朗读一句话；不支持朗读的实现可以什么都不做 */
  say(text: string): void;
}

type Tone = { freq: number; ms: number; at?: number };

export class Beeper implements CuePlayer {
  private ctx: AudioContext | null = null;
  constructor(private volume = 0.25) {}

  unlock(): void {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx ??= new Ctor();
      void this.ctx.resume();
      // iOS 需要在手势里真正播放一次声音才算解锁：播放一个静音短音
      this.play([{ freq: 440, ms: 1 }], 0);
    } catch {
      this.ctx = null;
    }
  }

  countdown(): void {
    this.play([{ freq: 880, ms: 90 }]);
  }
  go(): void {
    this.play([{ freq: 1320, ms: 320 }]);
  }
  rest(): void {
    this.play([{ freq: 660, ms: 160 }, { freq: 440, ms: 220, at: 190 }]);
  }
  done(): void {
    this.play([{ freq: 660, ms: 150 }, { freq: 880, ms: 150, at: 180 }, { freq: 1320, ms: 400, at: 360 }]);
  }
  say(): void {}

  private play(tones: Tone[], volume = this.volume): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = t0 + (t.at ?? 0) / 1000;
      const end = start + t.ms / 1000;
      osc.type = 'sine';
      osc.frequency.value = t.freq;
      // 短暂淡入淡出，避免“咔哒”声
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.01);
      gain.gain.setValueAtTime(volume, Math.max(start + 0.01, end - 0.02));
      gain.gain.linearRampToValueAtTime(0, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  }
}

export class Speaker implements CuePlayer {
  private voice: SpeechSynthesisVoice | null = null;
  constructor(private lang = 'zh-CN') {}

  private get synth(): SpeechSynthesis | null {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  }

  unlock(): void {
    const synth = this.synth;
    if (!synth) return;
    const pick = () => {
      const voices = synth.getVoices();
      this.voice = voices.find((v) => v.lang === this.lang) ?? voices.find((v) => v.lang.startsWith(this.lang.slice(0, 2))) ?? null;
    };
    pick();
    synth.addEventListener?.('voiceschanged', pick);
    // 和 Beeper 一样，iOS 要求第一次朗读发生在点击里
    this.speak(' ');
  }

  countdown(n: number): void {
    this.speak(String(n), true);
  }
  go(): void {}
  rest(): void {}
  done(): void {
    this.speak('训练完成');
  }
  say(text: string): void {
    this.speak(text, true);
  }

  private speak(text: string, interrupt = false): void {
    const synth = this.synth;
    if (!synth) return;
    try {
      if (interrupt) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = this.lang;
      u.rate = 1.1;
      if (this.voice) u.voice = this.voice;
      synth.speak(u);
    } catch {
      /* 某些内嵌浏览器会拒绝朗读，静默忽略 */
    }
  }
}

/** 把多个 CuePlayer 合在一起，并能分别开关 */
export class CueMixer implements CuePlayer {
  constructor(private readonly players: { player: CuePlayer; enabled: () => boolean }[]) {}
  private each(fn: (p: CuePlayer) => void) {
    for (const { player, enabled } of this.players) if (enabled()) fn(player);
  }
  unlock(): void {
    for (const { player } of this.players) player.unlock();
  }
  countdown(n: number): void {
    this.each((p) => p.countdown(n));
  }
  go(): void {
    this.each((p) => p.go());
  }
  rest(): void {
    this.each((p) => p.rest());
  }
  done(): void {
    this.each((p) => p.done());
  }
  say(text: string): void {
    this.each((p) => p.say(text));
  }
}
