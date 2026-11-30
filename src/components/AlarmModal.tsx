import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AlarmCheckpoint, StudyTask, Subject } from '../types/study';

interface AlarmModalProps {
  checkpoint: AlarmCheckpoint | null;
  task: StudyTask | undefined;
  subject: Subject | undefined;
  soundPlaying: boolean;
  autoplayBlocked: boolean;
  onStopSound: () => void;
  onResumeSound: () => void;
  onSnooze: (checkpointId: string, minutes: number) => void;
  onComplete: (checkpointId: string) => void;
  onReschedule: (checkpointId: string, newIsoDateTime: string) => void;
  onDismiss: (checkpointId: string) => void;
}

function toLocalDateTimeInputValue(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export const AlarmModal: React.FC<AlarmModalProps> = ({
  checkpoint,
  task,
  subject,
  soundPlaying,
  autoplayBlocked,
  onStopSound,
  onResumeSound,
  onSnooze,
  onComplete,
  onReschedule,
  onDismiss,
}) => {
  const [snoozeMode, setSnoozeMode] = useState<'10' | '30' | '60' | 'custom'>('10');
  const [customMinutes, setCustomMinutes] = useState('15');
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleValue, setRescheduleValue] = useState('');
  const [nowText, setNowText] = useState(() =>
    new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  );

  useEffect(() => {
    if (!checkpoint) return;
    setRescheduleOpen(false);
    setNowText(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
    const id = window.setInterval(() => {
      setNowText(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
    }, 10000);
    return () => window.clearInterval(id);
  }, [checkpoint]);

  const effectiveSnoozeMinutes =
    snoozeMode === 'custom'
      ? Math.max(1, Math.min(1440, parseInt(customMinutes, 10) || 15))
      : Number(snoozeMode);

  const snoozeUntilDate = new Date(Date.now() + effectiveSnoozeMinutes * 60_000);
  const snoozeUntilText = snoozeUntilDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  const openReschedule = () => {
    const defaultDt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    setRescheduleValue(toLocalDateTimeInputValue(defaultDt.toISOString()));
    setRescheduleOpen((prev) => !prev);
  };

  const submitReschedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkpoint || !rescheduleValue) return;
    const dt = new Date(rescheduleValue);
    if (Number.isNaN(dt.getTime())) return;
    onReschedule(checkpoint.id, dt.toISOString());
    setRescheduleOpen(false);
  };

  const scheduledDate = checkpoint ? new Date(checkpoint.scheduledAt) : new Date();
  const scheduledTimeText = scheduledDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const scheduledDateText = scheduledDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <AnimatePresence>
      {checkpoint && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="alarm-modal-title"
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg bg-white border-2 border-slate-900/15 rounded-2xl shadow-[0_25px_70px_-15px_rgba(15,23,42,0.45)] overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-slate-900 text-white">
              <div className="flex items-center gap-2.5">
                <motion.span
                  animate={
                    soundPlaying
                      ? { rotate: [0, -12, 12, -8, 8, 0] }
                      : { rotate: 0 }
                  }
                  transition={
                    soundPlaying
                      ? { duration: 0.9, repeat: Infinity, repeatDelay: 3.6, ease: 'easeInOut' }
                      : { duration: 0.15 }
                  }
                  className="inline-flex text-indigo-300"
                >
                  <BellRing className="w-5 h-5" aria-hidden="true" />
                </motion.span>
                <span className="text-sm font-semibold tracking-wide">
                  StudyAlarm Active Reminder
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={soundPlaying ? onStopSound : onResumeSound}
                  aria-pressed={!soundPlaying}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    soundPlaying
                      ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  {soundPlaying ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Stop Sound</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Play Sound</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onDismiss(checkpoint.id)}
                  aria-label="Dismiss alarm"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/15 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {autoplayBlocked && soundPlaying && (
                <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                  <span>Browser autoplay muted the chime until interaction.</span>
                  <button
                    type="button"
                    onClick={onResumeSound}
                    className="font-semibold underline whitespace-nowrap"
                  >
                    Tap to Play Sound
                  </button>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mb-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: subject?.colorHex || '#4338CA' }}
                      aria-hidden="true"
                    />
                    {subject?.name || 'General'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    Check-in {nowText}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    Scheduled {scheduledDateText} {scheduledTimeText}
                  </span>
                </div>

                <h3 id="alarm-modal-title" className="text-xl font-bold text-slate-950">
                  {task ? task.title : checkpoint.label}
                </h3>
                <p className="text-sm text-slate-600 mt-1">{checkpoint.label}</p>

                {task && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                    <span>Target finish: {formatShortDate(task.targetCompletionDate)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-900">
                      Deadline: {formatShortDate(task.dueDate)}
                    </span>
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="snooze-duration-select"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Snooze for / Snooze until
                  </label>
                  <span className="font-mono text-xs font-medium text-indigo-700 tabular-nums">
                    Snooze until {snoozeUntilText}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: '10', label: '10 min' },
                      { id: '30', label: '30 min' },
                      { id: '60', label: '1 hour' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSnoozeMode(opt.id)}
                      className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        snoozeMode === opt.id
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {snoozeMode === 'custom' && (
                  <div className="flex items-center gap-2 pt-1">
                    <label
                      htmlFor="snooze-duration-select"
                      className="text-xs text-slate-600 whitespace-nowrap"
                    >
                      Custom minutes:
                    </label>
                    <input
                      id="snooze-duration-select"
                      type="number"
                      min={1}
                      max={1440}
                      value={customMinutes}
                      onChange={(e) => setCustomMinutes(e.target.value)}
                      className="w-24 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                    <span className="text-xs text-slate-500">min</span>
                  </div>
                )}
              </div>

              <AnimatePresence>
                {rescheduleOpen && (
                  <motion.form
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    onSubmit={submitReschedule}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                  >
                    <label
                      htmlFor="alarm-reschedule-dt"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Pick exact date & time
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="alarm-reschedule-dt"
                        type="datetime-local"
                        value={rescheduleValue}
                        onChange={(e) => setRescheduleValue(e.target.value)}
                        className="flex-1 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl font-mono tabular-nums"
                        required
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 text-sm font-medium text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 whitespace-nowrap"
                      >
                        Save Time
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={openReschedule}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <CalendarClock className="w-4 h-4" aria-hidden="true" />
                  <span>Exact Time</span>
                </button>

                <div className="flex items-center gap-2.5 ml-auto">
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => onSnooze(checkpoint.id, effectiveSnoozeMinutes)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 transition-colors shadow-xs whitespace-nowrap"
                  >
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    <span>Snooze</span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => onComplete(checkpoint.id)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-xl hover:bg-emerald-800 transition-colors shadow-xs whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Mark as Done</span>
                  </motion.button>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
