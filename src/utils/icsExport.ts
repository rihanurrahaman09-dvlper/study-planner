import type { AlarmCheckpoint, AppState, StudyTask, Subject } from '../types/study';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIcsUtcTimestamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}` +
    `${pad2(date.getUTCMonth() + 1)}` +
    `${pad2(date.getUTCDate())}T` +
    `${pad2(date.getUTCHours())}` +
    `${pad2(date.getUTCMinutes())}` +
    `${pad2(date.getUTCSeconds())}Z`
  );
}

function toIcsDateValue(ymd: string): string {
  return ymd.replace(/-/g, '');
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function generateIcsCalendar(
  tasks: StudyTask[],
  checkpoints: AlarmCheckpoint[],
  subjects: Subject[]
): string {
  const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const nowStamp = toIcsUtcTimestamp(new Date());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StudyAlarm AI//Student Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:StudyAlarm AI Schedule',
  ];

  for (const task of tasks) {
    if (task.status === 'completed') continue;
    const subjectName = subjectMap.get(task.subjectId) || 'General';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:task-${task.id}@studyalarm.ai`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${toIcsDateValue(task.dueDate)}`);
    lines.push(`SUMMARY:${escapeIcsText(`[Due] ${subjectName}: ${task.title}`)}`);
    lines.push(
      `DESCRIPTION:${escapeIcsText(
        `Target finish date: ${task.targetCompletionDate}\nPriority: ${task.priority}\n${task.notes || ''}`
      )}`
    );
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(`Due today: ${task.title}`)}`);
    lines.push('TRIGGER:PT9H');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  for (const cp of checkpoints) {
    if (cp.status === 'completed' || cp.status === 'dismissed') continue;
    const task = taskMap.get(cp.taskId);
    const subjectName = task ? subjectMap.get(task.subjectId) || 'General' : 'Study';
    const start = new Date(cp.scheduledAt);
    if (Number.isNaN(start.getTime())) continue;
    const end = new Date(start.getTime() + 15 * 60 * 1000);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:alarm-${cp.id}@studyalarm.ai`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART:${toIcsUtcTimestamp(start)}`);
    lines.push(`DTEND:${toIcsUtcTimestamp(end)}`);
    lines.push(
      `SUMMARY:${escapeIcsText(`Alarm: ${task ? task.title : cp.label} (${subjectName})`)}`
    );
    lines.push(
      `DESCRIPTION:${escapeIcsText(
        `Checkpoint: ${cp.label}\nTask Due: ${task?.dueDate || 'N/A'}\nTarget Finish: ${task?.targetCompletionDate || 'N/A'}`
      )}`
    );
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(`StudyAlarm: ${cp.label}`)}`);
    lines.push('TRIGGER:-PT0M');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function serializeBackupJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export function parseBackupJson(raw: string): AppState {
  const parsed = JSON.parse(raw) as Partial<AppState>;
  if (
    !parsed ||
    !Array.isArray(parsed.subjects) ||
    !Array.isArray(parsed.tasks) ||
    !Array.isArray(parsed.checkpoints) ||
    !parsed.settings
  ) {
    throw new Error('Invalid StudyAlarm backup file structure.');
  }
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    subjects: parsed.subjects,
    tasks: parsed.tasks,
    checkpoints: parsed.checkpoints,
    settings: {
      soundEnabled: Boolean(parsed.settings.soundEnabled),
      chimeStyle: parsed.settings.chimeStyle || 'bell',
      browserNotificationsEnabled: Boolean(parsed.settings.browserNotificationsEnabled),
      defaultSnoozeMinutes: Number(parsed.settings.defaultSnoozeMinutes) || 10,
    },
    lastActiveAt: parsed.lastActiveAt || new Date().toISOString(),
  };
}
