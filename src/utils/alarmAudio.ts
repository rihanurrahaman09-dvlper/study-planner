import type { ChimeStyle } from '../types/study';

let activeAudioCtx: AudioContext | null = null;
let repeatIntervalId: number | null = null;
let activeOscillators: OscillatorNode[] = [];

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!activeAudioCtx) {
      activeAudioCtx = new AudioCtx();
    }
    return activeAudioCtx;
  } catch {
    return null;
  }
}

export async function playAlarmChime(style: ChimeStyle = 'bell'): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      activeOscillators.push(osc);
      osc.onended = () => {
        activeOscillators = activeOscillators.filter((node) => node !== osc);
      };
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
    };

    if (style === 'bell') {
      playTone(587.33, 0, 0.55, 'sine', 0.22); // D5
      playTone(880.0, 0.16, 0.7, 'sine', 0.2); // A5
      playTone(1174.66, 0.32, 0.85, 'triangle', 0.14); // D6
    } else if (style === 'marimba') {
      playTone(523.25, 0, 0.32, 'triangle', 0.24); // C5
      playTone(659.25, 0.14, 0.32, 'triangle', 0.24); // E5
      playTone(783.99, 0.28, 0.42, 'triangle', 0.24); // G5
      playTone(1046.5, 0.42, 0.65, 'sine', 0.2); // C6
    } else {
      playTone(660, 0, 0.2, 'sine', 0.22);
      playTone(660, 0.26, 0.2, 'sine', 0.22);
      playTone(880, 0.52, 0.42, 'sine', 0.24);
    }
    return true;
  } catch {
    return false;
  }
}

export function stopRepeatingAlarmLoop(): void {
  if (typeof window !== 'undefined' && repeatIntervalId !== null) {
    window.clearInterval(repeatIntervalId);
    repeatIntervalId = null;
  }
  for (const osc of activeOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // Oscillator may already be stopped
    }
  }
  activeOscillators = [];
}

export function startRepeatingAlarmLoop(
  style: ChimeStyle = 'bell',
  intervalMs = 4500,
  onAutoplayStatus?: (blocked: boolean) => void
): () => void {
  stopRepeatingAlarmLoop();

  const triggerOnce = () => {
    playAlarmChime(style)
      .then((played) => {
        if (onAutoplayStatus) onAutoplayStatus(!played);
      })
      .catch(() => {
        if (onAutoplayStatus) onAutoplayStatus(true);
      });
  };

  triggerOnce();

  if (typeof window !== 'undefined') {
    repeatIntervalId = window.setInterval(triggerOnce, intervalMs);
  }

  return stopRepeatingAlarmLoop;
}

export function notifyElectronAlarm(payload: { title: string; body: string }): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const win = window as unknown as {
      require?: (moduleName: string) => {
        ipcRenderer?: { send: (channel: string, data: unknown) => void };
      };
    };
    if (typeof win.require !== 'function') return false;
    const electron = win.require('electron');
    if (electron?.ipcRenderer && typeof electron.ipcRenderer.send === 'function') {
      electron.ipcRenderer.send('alarm-triggered', payload);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  return await Notification.requestPermission();
}

export function fireBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag: `studyalarm-${Date.now()}`,
    });
  } catch {
    // Ignore environments that restrict Notification constructor
  }
}
