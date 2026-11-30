import type { ChimeStyle } from '../types/study';

let activeAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!activeAudioCtx) {
    activeAudioCtx = new AudioCtx();
  }
  if (activeAudioCtx.state === 'suspended') {
    activeAudioCtx.resume().catch(() => undefined);
  }
  return activeAudioCtx;
}

export function playAlarmChime(style: ChimeStyle = 'bell'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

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
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.05);
  };

  if (style === 'bell') {
    playTone(587.33, 0, 0.7, 'sine', 0.2); // D5
    playTone(880.0, 0.18, 0.85, 'sine', 0.18); // A5
    playTone(1174.66, 0.36, 1.0, 'triangle', 0.12); // D6
  } else if (style === 'marimba') {
    playTone(523.25, 0, 0.35, 'triangle', 0.22); // C5
    playTone(659.25, 0.14, 0.35, 'triangle', 0.22); // E5
    playTone(783.99, 0.28, 0.45, 'triangle', 0.22); // G5
    playTone(1046.5, 0.42, 0.7, 'sine', 0.18); // C6
  } else {
    playTone(660, 0, 0.22, 'sine', 0.2);
    playTone(660, 0.3, 0.22, 'sine', 0.2);
    playTone(880, 0.6, 0.45, 'sine', 0.22);
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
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
