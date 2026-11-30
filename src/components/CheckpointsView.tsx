import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Check, Clock, Trash2 } from 'lucide-react';
import type { AlarmCheckpoint, StudyTask, Subject } from '../types/study';

interface CheckpointsViewProps {
  title: string;
  emptyText: string;
  checkpoints: AlarmCheckpoint[];
  tasks: StudyTask[];
  subjects: Subject[];
  onTriggerNow: (cp: AlarmCheckpoint) => void;
  onSnooze: (checkpointId: string, minutes: number) => void;
  onComplete: (checkpointId: string) => void;
  onDelete: (checkpointId: string) => void;
  onSelectTask: (taskId: string) => void;
}

const STATUS_TEXT: Record<AlarmCheckpoint['status'], { label: string; className: string }> = {
  scheduled: { label: 'Scheduled', className: 'text-indigo-700' },
  snoozed: { label: 'Snoozed', className: 'text-amber-700' },
  missed: { label: 'Missed', className: 'text-rose-700 font-semibold' },
  triggered: { label: 'Ringing', className: 'text-rose-700 font-semibold' },
  completed: { label: 'Done', className: 'text-emerald-700' },
  dismissed: { label: 'Dismissed', className: 'text-slate-500' },
};

export const CheckpointsView: React.FC<CheckpointsViewProps> = ({
  title,
  emptyText,
  checkpoints,
  tasks,
  subjects,
  onTriggerNow,
  onSnooze,
  onComplete,
  onDelete,
  onSelectTask,
}) => {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {checkpoints.length} {checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'}
        </span>
      </div>

      {checkpoints.length === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 text-sm text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <AnimatePresence initial={false}>
            {checkpoints.map((cp) => {
              const task = taskMap.get(cp.taskId);
              const subject = task ? subjectMap.get(task.subjectId) : undefined;
              const dt = new Date(cp.scheduledAt);
              const datePart = dt.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              });
              const timePart = dt.toLocaleTimeString('en-US', {
                hour: 'numeric',
                minute: '2-digit',
              });
              const statusInfo = STATUS_TEXT[cp.status];

              return (
                <motion.div
                  key={cp.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {datePart} · {timePart}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        /
                      </span>
                      <span className={`text-xs ${statusInfo.className}`}>{statusInfo.label}</span>
                    </div>

                    <p className="text-sm font-medium text-slate-900 truncate mt-0.5">{cp.label}</p>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                      {subject && (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-sm"
                            style={{ backgroundColor: subject.colorHex }}
                            aria-hidden="true"
                          />
                          {subject.name}
                        </span>
                      )}
                      {task && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => onSelectTask(task.id)}
                            className="hover:text-indigo-700 hover:underline truncate transition-colors"
                          >
                            {task.title}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => onTriggerNow(cp)}
                      aria-label={`Test alarm '${cp.label}'`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50/80 rounded-lg hover:bg-indigo-100/80 transition-colors whitespace-nowrap"
                    >
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ring</span>
                    </motion.button>
                    <button
                      type="button"
                      onClick={() => onSnooze(cp.id, 15)}
                      aria-label={`Snooze '${cp.label}' 15 minutes`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100/80 rounded-lg hover:bg-slate-200/70 hover:text-slate-900 transition-colors whitespace-nowrap"
                    >
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>+15m</span>
                    </button>
                    {cp.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => onComplete(cp.id)}
                        aria-label={`Mark checkpoint '${cp.label}' done`}
                        className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(cp.id)}
                      aria-label={`Delete checkpoint '${cp.label}'`}
                      className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
};
