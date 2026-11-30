import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Bell, Check, Clock } from 'lucide-react';
import type { AlarmCheckpoint, StudyTask, Subject } from '../types/study';

interface MissedAlarmsBannerProps {
  missedCheckpoints: AlarmCheckpoint[];
  tasks: StudyTask[];
  subjects: Subject[];
  onTriggerNow: (checkpoint: AlarmCheckpoint) => void;
  onSnooze: (checkpointId: string, minutes: number) => void;
  onComplete: (checkpointId: string) => void;
}

export const MissedAlarmsBanner: React.FC<MissedAlarmsBannerProps> = ({
  missedCheckpoints,
  tasks,
  subjects,
  onTriggerNow,
  onSnooze,
  onComplete,
}) => {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  return (
    <AnimatePresence>
      {missedCheckpoints.length > 0 && (
        <motion.section
          key="missed-banner"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          aria-label="Missed alarms while away"
          className="bg-amber-50/75 border border-amber-200/80 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-amber-950">
                  Missed While Away ({missedCheckpoints.length}{' '}
                  {missedCheckpoints.length === 1 ? 'alarm' : 'alarms'})
                </h3>
                <span className="text-xs text-amber-800/90">
                  Scheduled reminders passed while the app was closed or offline.
                </span>
              </div>

              <div className="mt-3 divide-y divide-amber-200/70 border-t border-amber-200/70">
                <AnimatePresence initial={false}>
                  {missedCheckpoints.map((cp) => {
                    const task = taskMap.get(cp.taskId);
                    const subject = task ? subjectMap.get(task.subjectId) : undefined;
                    const dt = new Date(cp.scheduledAt);
                    const formattedTime = dt.toLocaleString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    });

                    return (
                      <motion.div
                        key={cp.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16 }}
                        className="py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{cp.label}</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mt-0.5">
                            {subject && <span>{subject.name}</span>}
                            {subject && <span aria-hidden="true">·</span>}
                            <span className="font-mono tabular-nums text-amber-900">
                              Missed {formattedTime}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <motion.button
                            whileTap={{ scale: 0.97 }}
                            type="button"
                            onClick={() => onTriggerNow(cp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-700 text-white rounded-lg hover:bg-amber-800 transition-colors whitespace-nowrap"
                          >
                            <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Trigger Now</span>
                          </motion.button>
                          <button
                            type="button"
                            onClick={() => onSnooze(cp.id, 15)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white/90 border border-amber-300/80 text-amber-950 rounded-lg hover:bg-amber-100/70 transition-colors whitespace-nowrap"
                          >
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Snooze 15m</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSnooze(cp.id, 60)}
                            className="px-2.5 py-1.5 text-xs font-medium bg-white/90 border border-amber-300/80 text-amber-950 rounded-lg hover:bg-amber-100/70 transition-colors whitespace-nowrap"
                          >
                            Snooze 1h
                          </button>
                          <button
                            type="button"
                            onClick={() => onComplete(cp.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white/90 border border-slate-300/80 text-slate-800 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Complete</span>
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
