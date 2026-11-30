import type {
  AlarmCheckpoint,
  StudyTask,
  StudyTemplate,
  Subtask,
} from '../types/study';
import { addDays, buildLocalIsoDateTime, formatLocalDateYMD } from './nlParser';

/**
 * On app open/hydration, transitions any scheduled/snoozed checkpoints whose
 * scheduledAt is already in the past (by > 30s) to 'missed' so the user gets
 * the Missed-While-Away catch-up banner.
 */
export function reconcileMissedCheckpoints(
  checkpoints: AlarmCheckpoint[],
  now: Date = new Date()
): AlarmCheckpoint[] {
  const cutoffMs = now.getTime() - 30_000;
  return checkpoints.map((cp) => {
    if (cp.status === 'scheduled' || cp.status === 'snoozed') {
      const ts = new Date(cp.scheduledAt).getTime();
      if (!Number.isNaN(ts) && ts < cutoffMs) {
        return { ...cp, status: 'missed' };
      }
    }
    return cp;
  });
}

/**
 * Finds the next checkpoint that should trigger right now during live polling.
 */
export function findDueCheckpoint(
  checkpoints: AlarmCheckpoint[],
  now: Date = new Date()
): AlarmCheckpoint | null {
  const nowMs = now.getTime();
  const due = checkpoints
    .filter((cp) => {
      if (cp.status !== 'scheduled' && cp.status !== 'snoozed') return false;
      const ts = new Date(cp.scheduledAt).getTime();
      return !Number.isNaN(ts) && ts <= nowMs;
    })
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  return due[0] || null;
}

export function applySnooze(
  checkpoint: AlarmCheckpoint,
  minutes: number,
  now: Date = new Date()
): AlarmCheckpoint {
  const nextTime = new Date(now.getTime() + minutes * 60_000);
  return {
    ...checkpoint,
    scheduledAt: nextTime.toISOString(),
    status: 'snoozed',
    snoozeCount: checkpoint.snoozeCount + 1,
  };
}

export function applyReschedule(
  checkpoint: AlarmCheckpoint,
  newIsoDateTime: string
): AlarmCheckpoint {
  const parsed = new Date(newIsoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Invalid reschedule date/time.');
  }
  return {
    ...checkpoint,
    scheduledAt: parsed.toISOString(),
    status: 'scheduled',
  };
}

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return formatLocalDateYMD(addDays(new Date(y, m - 1, d), days));
}

function shiftIso(iso: string, days: number): string {
  const dt = new Date(iso);
  dt.setDate(dt.getDate() + days);
  return dt.toISOString();
}

export function completeTaskAndGenerateRecurrence(
  task: StudyTask,
  allCheckpoints: AlarmCheckpoint[],
  now: Date = new Date()
): {
  updatedTask: StudyTask;
  updatedCheckpoints: AlarmCheckpoint[];
  nextTask: StudyTask | null;
  nextCheckpoints: AlarmCheckpoint[];
} {
  const updatedTask: StudyTask = {
    ...task,
    status: 'completed',
    completedAt: now.toISOString(),
    subtasks: task.subtasks.map((s) => ({ ...s, completed: true })),
  };

  const updatedCheckpoints = allCheckpoints.map((cp) =>
    cp.taskId === task.id &&
    (cp.status === 'scheduled' || cp.status === 'snoozed' || cp.status === 'missed' || cp.status === 'triggered')
      ? { ...cp, status: 'completed' as const }
      : cp
  );

  if (task.recurrence === 'none') {
    return { updatedTask, updatedCheckpoints, nextTask: null, nextCheckpoints: [] };
  }

  const cycleDays = task.recurrence === 'biweekly' ? 14 : 7;
  const nextTaskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nextTask: StudyTask = {
    ...task,
    id: nextTaskId,
    dueDate: shiftYmd(task.dueDate, cycleDays),
    targetCompletionDate: shiftYmd(task.targetCompletionDate, cycleDays),
    status: 'pending',
    createdAt: now.toISOString(),
    completedAt: undefined,
    subtasks: task.subtasks.map((s, idx) => ({
      ...s,
      id: `sub-${Date.now()}-${idx}`,
      targetDate: shiftYmd(s.targetDate, cycleDays),
      completed: false,
    })),
  };

  const taskCheckpoints = allCheckpoints.filter((cp) => cp.taskId === task.id);
  const nextCheckpoints: AlarmCheckpoint[] = taskCheckpoints.map((cp, idx) => ({
    ...cp,
    id: `cp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    taskId: nextTaskId,
    scheduledAt: shiftIso(cp.scheduledAt, cycleDays),
    status: 'scheduled',
    snoozeCount: 0,
  }));

  return { updatedTask, updatedCheckpoints, nextTask, nextCheckpoints };
}

export function instantiateTemplate(
  template: StudyTemplate,
  subjectId: string,
  dueDateYmd: string,
  customTitle?: string,
  now: Date = new Date()
): { task: StudyTask; checkpoints: AlarmCheckpoint[] } {
  const [y, m, d] = dueDateYmd.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const targetFinish = addDays(due, -template.daysBeforeDueToFinish);
  const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const title = customTitle?.trim() || template.name;

  const subtasks: Subtask[] = template.subtaskSteps.map((step, idx) => ({
    id: `sub-${Date.now()}-${idx}`,
    title: step.title,
    targetDate: formatLocalDateYMD(addDays(due, -step.daysBeforeDue)),
    completed: false,
  }));

  const task: StudyTask = {
    id: taskId,
    title,
    subjectId,
    dueDate: dueDateYmd,
    targetCompletionDate: formatLocalDateYMD(targetFinish),
    priority: template.defaultPriority,
    status: 'pending',
    recurrence: template.category === 'assignment' ? 'weekly' : 'none',
    notes: template.description,
    subtasks,
    createdAt: now.toISOString(),
  };

  const checkpoints: AlarmCheckpoint[] = template.checkpointOffsets.map((offset, idx) => {
    const cpDate = addDays(due, -offset.daysBeforeDue);
    const [hh, mm] = offset.time24h.split(':').map(Number);
    const scheduledAt = buildLocalIsoDateTime(formatLocalDateYMD(cpDate), hh, mm);
    const ts = new Date(scheduledAt).getTime();
    return {
      id: `cp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      taskId,
      label: `${title} · ${offset.label}`,
      scheduledAt,
      status: ts < now.getTime() - 30_000 ? 'missed' : 'scheduled',
      snoozeCount: 0,
    };
  });

  return { task, checkpoints };
}
