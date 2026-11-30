import React from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  Check,
  ChevronRight,
  ListChecks,
  ListTree,
  Loader2,
  Repeat,
  Trash2,
} from 'lucide-react';
import type { AlarmCheckpoint, StudyTask, Subject } from '../types/study';

interface TaskCardProps {
  task: StudyTask;
  subject: Subject | undefined;
  checkpoints: AlarmCheckpoint[];
  onToggleComplete: (taskId: string) => void;
  onSelectTask: (taskId: string) => void;
  onBreakdownAi: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  isBreakingDown: boolean;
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

const PRIORITY_LABEL: Record<StudyTask['priority'], { text: string; className: string }> = {
  high: { text: 'High priority', className: 'text-rose-700 font-medium' },
  medium: { text: 'Medium priority', className: 'text-amber-700 font-medium' },
  low: { text: 'Low priority', className: 'text-slate-500' },
};

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  subject,
  checkpoints,
  onToggleComplete,
  onSelectTask,
  onBreakdownAi,
  onDeleteTask,
  isBreakingDown,
}) => {
  const isCompleted = task.status === 'completed';
  const activeCheckpoints = checkpoints.filter(
    (cp) => cp.status === 'scheduled' || cp.status === 'snoozed' || cp.status === 'missed'
  );
  const completedSubtasks = task.subtasks.filter((s) => s.completed).length;
  const subtaskProgress =
    task.subtasks.length > 0 ? completedSubtasks / task.subtasks.length : 0;
  const priorityInfo = PRIORITY_LABEL[task.priority];

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: isCompleted ? 0.65 : 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      data-testid={`task-card-${task.id}`}
      className="group bg-white border border-slate-200/80 rounded-2xl p-4 sm:px-5 sm:py-4 transition-all duration-200 hover:border-slate-300/90 hover:shadow-[0_6px_20px_-8px_rgba(15,23,42,0.08)]"
    >
      <div className="flex items-start gap-3.5">
        <motion.button
          whileTap={{ scale: 0.9 }}
          type="button"
          onClick={() => onToggleComplete(task.id)}
          aria-label={isCompleted ? `Mark '${task.title}' incomplete` : `Complete '${task.title}'`}
          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
            isCompleted
              ? 'bg-emerald-600 border-emerald-600 text-white'
              : 'border-slate-300 bg-white hover:border-indigo-600'
          }`}
        >
          {isCompleted && (
            <motion.span
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.16 }}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            </motion.span>
          )}
        </motion.button>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectTask(task.id)}
              className="text-left focus:outline-none"
            >
              <h3
                className={`text-base font-semibold text-slate-900 group-hover:text-indigo-700 transition-colors ${
                  isCompleted ? 'line-through text-slate-400' : ''
                }`}
              >
                {task.title}
              </h3>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {!isCompleted && (
                <button
                  type="button"
                  onClick={() => onBreakdownAi(task.id)}
                  disabled={isBreakingDown}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50/80 rounded-lg hover:bg-indigo-100/80 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {isBreakingDown ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{isBreakingDown ? 'Breaking down...' : 'AI Breakdown'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onSelectTask(task.id)}
                aria-label={`Inspect and edit '${task.title}'`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100/80 rounded-lg hover:bg-slate-200/70 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                <span>Edit</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                aria-label={`Delete '${task.title}'`}
                className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <span
                className="w-2 h-2 rounded-sm shrink-0"
                style={{ backgroundColor: subject?.colorHex || '#475569' }}
                aria-hidden="true"
              />
              {subject?.name || 'General'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Finish by {formatShortDate(task.targetCompletionDate)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Due {formatShortDate(task.dueDate)}</span>
            <span aria-hidden="true">·</span>
            <span className={priorityInfo.className}>{priorityInfo.text}</span>
            {task.recurrence !== 'none' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                  <Repeat className="w-3 h-3" aria-hidden="true" />
                  {task.recurrence === 'weekly' ? 'Weekly' : 'Biweekly'}
                </span>
              </>
            )}
          </div>

          {(task.subtasks.length > 0 || activeCheckpoints.length > 0) && (
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                {task.subtasks.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <ListChecks className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    {completedSubtasks}/{task.subtasks.length} prep steps
                  </span>
                )}
                {activeCheckpoints.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-indigo-700/90">
                    <Bell className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                    {activeCheckpoints.length}{' '}
                    {activeCheckpoints.length === 1 ? 'alarm scheduled' : 'alarms scheduled'}
                  </span>
                )}
              </div>

              {task.subtasks.length > 0 && (
                <div
                  className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden"
                  aria-hidden="true"
                >
                  <motion.div
                    className="h-full bg-emerald-600 origin-left"
                    initial={false}
                    animate={{ scaleX: subtaskProgress }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
};
