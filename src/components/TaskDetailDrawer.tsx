import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellPlus,
  Check,
  ListTree,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlarmCheckpoint,
  PriorityLevel,
  RecurrencePattern,
  StudyTask,
  Subject,
} from '../types/study';

interface TaskDetailDrawerProps {
  task: StudyTask | null;
  subjects: Subject[];
  checkpoints: AlarmCheckpoint[];
  onClose: () => void;
  onUpdateTask: (updated: StudyTask) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onAddSubtask: (taskId: string, title: string, targetDate: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onBreakdownAi: (taskId: string) => Promise<void>;
  onBreakdownLocal: (taskId: string) => void;
  isBreakingDown: boolean;
  breakdownError: string | null;
  onAddCheckpoint: (taskId: string, label: string, scheduledAtIso: string) => void;
  onDeleteCheckpoint: (checkpointId: string) => void;
  onTriggerCheckpoint: (checkpoint: AlarmCheckpoint) => void;
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  subjects,
  checkpoints,
  onClose,
  onUpdateTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onBreakdownAi,
  onBreakdownLocal,
  isBreakingDown,
  breakdownError,
  onAddCheckpoint,
  onDeleteCheckpoint,
  onTriggerCheckpoint,
}) => {
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newSubtaskDate, setNewSubtaskDate] = useState('');
  const [newCpLabel, setNewCpLabel] = useState('');
  const [newCpDateTime, setNewCpDateTime] = useState('');

  const taskCheckpoints = task
    ? [...checkpoints]
        .filter((cp) => cp.taskId === task.id)
        .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
    : [];

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newSubtaskTitle.trim()) return;
    onAddSubtask(task.id, newSubtaskTitle.trim(), newSubtaskDate || task.targetCompletionDate);
    setNewSubtaskTitle('');
  };

  const handleAddCheckpoint = (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newCpDateTime) return;
    const dt = new Date(newCpDateTime);
    if (Number.isNaN(dt.getTime())) return;
    const label = newCpLabel.trim() || `${task.title} · Checkpoint`;
    onAddCheckpoint(task.id, label, dt.toISOString());
    setNewCpLabel('');
    setNewCpDateTime('');
  };

  return (
    <AnimatePresence>
      {task && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drawer-task-title"
          className="fixed inset-0 z-40 flex justify-end"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-50 w-full max-w-xl bg-white h-full border-l border-slate-200/80 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
              <h2 id="drawer-task-title" className="text-base font-semibold text-slate-900 truncate">
                Task Details & Alarm Checkpoints
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close task details"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="space-y-4">
                <div>
                  <label htmlFor="edit-task-title" className="block text-xs font-semibold text-slate-600 mb-1">
                    Task Title
                  </label>
                  <input
                    id="edit-task-title"
                    type="text"
                    value={task.title}
                    onChange={(e) => onUpdateTask({ ...task, title: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-task-subject" className="block text-xs font-semibold text-slate-600 mb-1">
                      Subject
                    </label>
                    <select
                      id="edit-task-subject"
                      value={task.subjectId}
                      onChange={(e) => onUpdateTask({ ...task, subjectId: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-task-priority" className="block text-xs font-semibold text-slate-600 mb-1">
                      Priority
                    </label>
                    <select
                      id="edit-task-priority"
                      value={task.priority}
                      onChange={(e) =>
                        onUpdateTask({ ...task, priority: e.target.value as PriorityLevel })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                    >
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-task-target" className="block text-xs font-semibold text-slate-600 mb-1">
                      Target Completion Date
                    </label>
                    <input
                      id="edit-task-target"
                      type="date"
                      value={task.targetCompletionDate}
                      onChange={(e) =>
                        onUpdateTask({ ...task, targetCompletionDate: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl font-mono tabular-nums"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-task-due" className="block text-xs font-semibold text-slate-600 mb-1">
                      Official Due Date
                    </label>
                    <input
                      id="edit-task-due"
                      type="date"
                      value={task.dueDate}
                      onChange={(e) => onUpdateTask({ ...task, dueDate: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-task-recurrence" className="block text-xs font-semibold text-slate-600 mb-1">
                      Recurrence
                    </label>
                    <select
                      id="edit-task-recurrence"
                      value={task.recurrence}
                      onChange={(e) =>
                        onUpdateTask({ ...task, recurrence: e.target.value as RecurrencePattern })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                    >
                      <option value="none">One-time</option>
                      <option value="weekly">Weekly</option>
                      <option value="biweekly">Biweekly</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-task-notes" className="block text-xs font-semibold text-slate-600 mb-1">
                      Notes
                    </label>
                    <input
                      id="edit-task-notes"
                      type="text"
                      value={task.notes}
                      onChange={(e) => onUpdateTask({ ...task, notes: e.target.value })}
                      placeholder="Materials, grading rubric, room..."
                      className="w-full px-3 py-2 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                    />
                  </div>
                </div>
              </div>

              <section aria-label="Prep milestones" className="pt-5 border-t border-slate-200/80 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Smart Prep Milestones ({task.subtasks.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onBreakdownAi(task.id)}
                      disabled={isBreakingDown}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-lg hover:bg-indigo-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {isBreakingDown ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ListTree className="w-3.5 h-3.5" />
                      )}
                      <span>AI Breakdown</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onBreakdownLocal(task.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                    >
                      Local Breakdown
                    </button>
                  </div>
                </div>

                {breakdownError && (
                  <div role="alert" className="p-3 text-xs bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center justify-between gap-2">
                    <span>{breakdownError}</span>
                    <button
                      type="button"
                      onClick={() => onBreakdownLocal(task.id)}
                      className="px-2.5 py-1 bg-white border border-rose-300 rounded-lg font-medium whitespace-nowrap"
                    >
                      Use Local
                    </button>
                  </div>
                )}

                {task.subtasks.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No milestones yet. Use AI Breakdown or add steps below.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                    {task.subtasks.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white hover:bg-slate-50/60 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleSubtask(task.id, sub.id)}
                          className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              sub.completed
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {sub.completed && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={`text-sm truncate ${
                              sub.completed ? 'line-through text-slate-400' : 'text-slate-800'
                            }`}
                          >
                            {sub.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            {sub.targetDate}
                          </span>
                          <button
                            type="button"
                            aria-label={`Delete step '${sub.title}'`}
                            onClick={() => onDeleteSubtask(task.id, sub.id)}
                            className="p-1 text-slate-400 hover:text-rose-700 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={handleAddSubtask} className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="new-subtask-title" className="sr-only">
                    New milestone title
                  </label>
                  <input
                    id="new-subtask-title"
                    type="text"
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    placeholder="Add prep step..."
                    className="flex-1 px-3 py-1.5 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                  />
                  <input
                    type="date"
                    aria-label="Milestone target date"
                    value={newSubtaskDate || task.targetCompletionDate}
                    onChange={(e) => setNewSubtaskDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50/80 border border-slate-200 rounded-xl font-mono tabular-nums"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Step</span>
                  </button>
                </form>
              </section>

              <section aria-label="Task alarm checkpoints" className="pt-5 border-t border-slate-200/80 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Alarm Checkpoints ({taskCheckpoints.length})
                </h3>

                {taskCheckpoints.length === 0 ? (
                  <p className="text-xs text-slate-500">No alarm checkpoints set for this task.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                    {taskCheckpoints.map((cp) => {
                      const dt = new Date(cp.scheduledAt);
                      const dtLabel = dt.toLocaleString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      });
                      return (
                        <li
                          key={cp.id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white hover:bg-slate-50/60 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-800 truncate">{cp.label}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                              {dtLabel} · {cp.status}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTriggerCheckpoint(cp)}
                              title="Ring alarm now"
                              aria-label={`Test ring '${cp.label}'`}
                              className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"
                            >
                              <Bell className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCheckpoint(cp.id)}
                              aria-label={`Delete checkpoint '${cp.label}'`}
                              className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <form onSubmit={handleAddCheckpoint} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    aria-label="Checkpoint label"
                    value={newCpLabel}
                    onChange={(e) => setNewCpLabel(e.target.value)}
                    placeholder="Reminder note..."
                    className="flex-1 px-3 py-1.5 text-sm bg-slate-50/80 border border-slate-200 rounded-xl"
                  />
                  <input
                    type="datetime-local"
                    aria-label="Checkpoint date and time"
                    value={newCpDateTime}
                    onChange={(e) => setNewCpDateTime(e.target.value)}
                    required
                    className="px-2.5 py-1.5 text-xs bg-slate-50/80 border border-slate-200 rounded-xl font-mono tabular-nums"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-indigo-700 text-white rounded-xl hover:bg-indigo-800 transition-colors whitespace-nowrap"
                  >
                    <BellPlus className="w-3.5 h-3.5" />
                    <span>Add Alarm</span>
                  </button>
                </form>
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
