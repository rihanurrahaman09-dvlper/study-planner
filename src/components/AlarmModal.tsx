import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BellRing, CalendarClock, CheckCircle2, Clock, Volume2, X } from 'lucide-react';
import type { AlarmCheckpoint, StudyTask, Subject } from '../types/study';

interface AlarmModalProps {
  checkpoint: AlarmCheckpoint | null;
  task: StudyTask | undefined;
  subject: Subject | undefined;
  soundEnabled: boolean;
  onReplayChime: () => void;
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

export const AlarmModal: React.FC<AlarmModalProps> = ({
  checkpoint,
  task,
  subject,
  soundEnabled,
  onReplayChime,
  onSnooze,
  onComplete,
  onReschedule,
  onDismiss,
}) => {
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleValue, setRescheduleValue] = useState('');

  const openReschedule = () => {
    const defaultDt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    setRescheduleValue(toLocalDateTimeInputValue(defaultDt.toISOString()));
    setRescheduleOpen(true);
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
  const timeText = scheduledDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const dateText = scheduledDate.toLocaleDateString('en-US', {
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[3px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-indigo-700 to-indigo-600 text-white">
              <div className="flex items-center gap-2.5">
                <motion.span
                  animate={{ rotate: [0, -10, 10, -6, 6, 0] }}
                  transition={{ duration: 0.8, repeat: 1, ease: 'easeInOut' }}
                  className="inline-flex"
                >
                  <BellRing className="w-5 h-5" aria-hidden="true" />
                </motion.span>
                <span className="text-sm font-semibold tracking-wide">StudyAlarm Reminder</span>
              </div>
              <div className="flex items-center gap-2">
                {soundEnabled && (
                  <button
                    type="button"
                    onClick={onReplayChime}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-white/15 hover:bg-white/25 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Replay Chime</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(checkpoint.id)}
                  aria-label="Dismiss alarm"
                  className="p-1 rounded-lg hover:bg-white/15 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
                  {subject && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span
                        className="w-2 h-2 rounded-sm"
                        style={{ backgroundColor: subject.colorHex }}
                        aria-hidden="true"
                      />
                      {subject.name}
                    </span>
                  )}
                  {subject && <span aria-hidden="true">·</span>}
                  <span className="font-mono tabular-nums">
                    {dateText} at {timeText}
                  </span>
                  {task && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Due {task.dueDate}</span>
                    </>
                  )}
                </div>
                <h3 id="alarm-modal-title" className="text-xl font-bold text-slate-900">
                  {task ? task.title : checkpoint.label}
                </h3>
                <p className="text-sm text-slate-600 mt-1">{checkpoint.label}</p>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-slate-500">Snooze Alarm</span>
                <div className="grid grid-cols-3 gap-2.5">
                  {[10, 30, 60].map((mins) => (
                    <motion.button
                      key={mins}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => onSnooze(checkpoint.id, mins)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-800 bg-slate-100/80 border border-slate-200/80 rounded-xl hover:bg-slate-200/70 transition-colors whitespace-nowrap"
                    >
                      <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      <span>{mins === 60 ? '1h' : `${mins}m`}</span>
                    </motion.button>
                  ))}
                </div>
              </div>

              <AnimatePresence>
                {rescheduleOpen && (
                  <motion.form
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    onSubmit={submitReschedule}
                    className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-3"
                  >
                    <label
                      htmlFor="alarm-reschedule-dt"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Pick new alarm date & time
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

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/70">
                <button
                  type="button"
                  onClick={openReschedule}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <CalendarClock className="w-4 h-4" aria-hidden="true" />
                  <span>Reschedule</span>
                </button>

                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => onComplete(checkpoint.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors shadow-xs whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Mark Done</span>
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
