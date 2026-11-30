import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNaturalLanguageSchedule,
  generateLocalSubtaskBreakdown,
  extractTimesFromClause,
} from './nlParser';
import {
  reconcileMissedCheckpoints,
  findDueCheckpoint,
  applySnooze,
  applyReschedule,
  completeTaskAndGenerateRecurrence,
  instantiateTemplate,
} from './scheduleEngine';
import { generateIcsCalendar, parseBackupJson, serializeBackupJson } from './icsExport';
import { createInitialSeedState, STUDY_TEMPLATES } from './seedData';
import { notifyElectronAlarm, stopRepeatingAlarmLoop } from './alarmAudio';
import type { AlarmCheckpoint, StudyTask } from '../types/study';

test('extractTimesFromClause parses multiple 12h and 24h times', () => {
  const times = extractTimesFromClause('at 10 AM, 6 PM, and 10 PM');
  assert.equal(times.length, 3);
  assert.deepEqual(
    times.map((t) => [t.hour, t.minute]),
    [
      [10, 0],
      [18, 0],
      [22, 0],
    ]
  );
});

test('parseNaturalLanguageSchedule handles multi-day multi-time Biology practical prompt', () => {
  // Monday Nov 30, 2026
  const ref = new Date(2026, 10, 30, 9, 0, 0);
  const input =
    'I have a Biology practical next Sunday and need to finish it by Saturday, so remind me on Friday and Saturday at 10 AM, 6 PM, and 10 PM.';
  const parsed = parseNaturalLanguageSchedule(input, ref);

  assert.equal(parsed.subjectName, 'Biology');
  assert.equal(parsed.dueDate, '2026-12-06'); // Sunday Dec 6
  assert.equal(parsed.targetCompletionDate, '2026-12-05'); // Saturday Dec 5
  assert.equal(parsed.priority, 'high');
  assert.equal(parsed.checkpoints.length, 6);

  const hours = parsed.checkpoints.map((cp) => {
    const dt = new Date(cp.scheduledAt);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}@${dt.getHours()}`;
  });
  assert.deepEqual(hours, [
    '2026-12-04@10',
    '2026-12-04@18',
    '2026-12-04@22',
    '2026-12-05@10',
    '2026-12-05@18',
    '2026-12-05@22',
  ]);
});

test('generateLocalSubtaskBreakdown produces dated prep steps on or before target completion date', () => {
  const ref = new Date(2026, 10, 30, 9, 0, 0);
  const steps = generateLocalSubtaskBreakdown('Biology practical', '2026-12-05', ref);
  assert.equal(steps.length, 4);
  for (const s of steps) {
    assert.ok(s.targetDate <= '2026-12-05');
    assert.equal(s.completed, false);
  }
});

test('reconcileMissedCheckpoints flags past scheduled/snoozed alarms as missed', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');
  const cps: AlarmCheckpoint[] = [
    {
      id: '1',
      taskId: 't1',
      label: 'Past alarm',
      scheduledAt: '2026-11-30T10:00:00.000Z',
      status: 'scheduled',
      snoozeCount: 0,
    },
    {
      id: '2',
      taskId: 't1',
      label: 'Future alarm',
      scheduledAt: '2026-11-30T15:00:00.000Z',
      status: 'scheduled',
      snoozeCount: 0,
    },
  ];
  const reconciled = reconcileMissedCheckpoints(cps, now);
  assert.equal(reconciled[0].status, 'missed');
  assert.equal(reconciled[1].status, 'scheduled');
});

test('findDueCheckpoint, applySnooze, and applyReschedule update alarm states accurately', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');
  const cp: AlarmCheckpoint = {
    id: 'cp-1',
    taskId: 't1',
    label: 'Check lab notes',
    scheduledAt: '2026-11-30T11:59:50.000Z',
    status: 'scheduled',
    snoozeCount: 0,
  };
  const due = findDueCheckpoint([cp], now);
  assert.equal(due?.id, 'cp-1');

  const snoozed = applySnooze(cp, 30, now);
  assert.equal(snoozed.status, 'snoozed');
  assert.equal(snoozed.snoozeCount, 1);
  assert.equal(snoozed.scheduledAt, '2026-11-30T12:30:00.000Z');

  const rescheduled = applyReschedule(snoozed, '2026-12-01T10:00:00.000Z');
  assert.equal(rescheduled.status, 'scheduled');
  assert.equal(rescheduled.scheduledAt, '2026-12-01T10:00:00.000Z');
});

test('completeTaskAndGenerateRecurrence creates next weekly cycle when completed', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');
  const task: StudyTask = {
    id: 't-rec',
    title: 'Weekly Problem Set',
    subjectId: 'subj-math',
    dueDate: '2026-12-04',
    targetCompletionDate: '2026-12-03',
    priority: 'medium',
    status: 'pending',
    recurrence: 'weekly',
    notes: '',
    subtasks: [{ id: 's1', title: 'Draft', targetDate: '2026-12-02', completed: false }],
    createdAt: now.toISOString(),
  };
  const cp: AlarmCheckpoint = {
    id: 'cp-rec',
    taskId: 't-rec',
    label: 'PS Reminder',
    scheduledAt: '2026-12-03T18:00:00.000Z',
    status: 'scheduled',
    snoozeCount: 0,
  };

  const res = completeTaskAndGenerateRecurrence(task, [cp], now);
  assert.equal(res.updatedTask.status, 'completed');
  assert.equal(res.updatedCheckpoints[0].status, 'completed');
  assert.ok(res.nextTask);
  assert.equal(res.nextTask.dueDate, '2026-12-11');
  assert.equal(res.nextTask.targetCompletionDate, '2026-12-10');
  assert.equal(res.nextTask.subtasks[0].completed, false);
  assert.equal(res.nextCheckpoints.length, 1);
});

test('instantiateTemplate creates subtasks and checkpoints from template', () => {
  const tpl = STUDY_TEMPLATES[0];
  const now = new Date('2026-11-30T09:00:00.000Z');
  const { task, checkpoints } = instantiateTemplate(tpl, 'subj-bio', '2026-12-06', 'Enzyme Practical', now);
  assert.equal(task.title, 'Enzyme Practical');
  assert.equal(task.targetCompletionDate, '2026-12-05');
  assert.equal(task.subtasks.length, tpl.subtaskSteps.length);
  assert.equal(checkpoints.length, tpl.checkpointOffsets.length);
});

test('ICS export and JSON backup round-trip cleanly', () => {
  const state = createInitialSeedState(new Date('2026-11-30T12:00:00.000Z'));
  const ics = generateIcsCalendar(state.tasks, state.checkpoints, state.subjects);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VALARM'));
  assert.ok(ics.includes('END:VCALENDAR'));

  const json = serializeBackupJson(state);
  const restored = parseBackupJson(json);
  assert.equal(restored.tasks.length, state.tasks.length);
  assert.equal(restored.checkpoints.length, state.checkpoints.length);
});

test('notifyElectronAlarm handles missing window safely and forwards IPC when window.require exists', () => {
  assert.equal(notifyElectronAlarm({ title: 'StudyAlarm: Bio', body: 'Check-in' }), false);
  assert.doesNotThrow(() => stopRepeatingAlarmLoop());

  const sent: Array<{ channel: string; data: unknown }> = [];
  const originalWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    require: (mod: string) => {
      assert.equal(mod, 'electron');
      return {
        ipcRenderer: {
          send: (channel: string, data: unknown) => {
            sent.push({ channel, data });
          },
        },
      };
    },
  };

  try {
    const ok = notifyElectronAlarm({ title: 'StudyAlarm: Biology Practical', body: 'Review slides' });
    assert.equal(ok, true);
    assert.deepEqual(sent, [
      {
        channel: 'alarm-triggered',
        data: { title: 'StudyAlarm: Biology Practical', body: 'Review slides' },
      },
    ]);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});

test('parseNaturalLanguageSchedule handles relative offsets, reminder-first phrasing, Month/Day, a.m./p.m., rollover, and daily', () => {
  // Monday Nov 30, 2026 at 13:55
  const ref = new Date(2026, 10, 30, 13, 55, 0);

  // 1. Relative offset
  const rel = parseNaturalLanguageSchedule('Remind me in 5 minutes to check Biology culture', ref);
  assert.equal(rel.subjectName, 'Biology');
  assert.equal(rel.title, 'Check Biology culture');
  assert.equal(rel.dueDate, '2026-11-30');
  assert.equal(rel.checkpoints.length, 1);
  assert.equal(new Date(rel.checkpoints[0].scheduledAt).getTime(), ref.getTime() + 5 * 60_000);

  // 2. Reminder-first phrasing
  const rf = parseNaturalLanguageSchedule('Remind me on Friday at 5 PM to submit my Physics lab', ref);
  assert.equal(rf.subjectName, 'Physics');
  assert.equal(rf.title, 'Submit my Physics lab');
  assert.equal(rf.dueDate, '2026-12-04');
  assert.equal(rf.checkpoints.length, 1);
  assert.equal(new Date(rf.checkpoints[0].scheduledAt).getHours(), 17);

  // 3. Month Day + a.m./p.m.
  const md = parseNaturalLanguageSchedule(
    'Chemistry report due Dec 5, remind me on Dec 3 and Dec 4 at 10 a.m. and 6 p.m.',
    ref
  );
  assert.equal(md.subjectName, 'Chemistry');
  assert.equal(md.dueDate, '2026-12-05');
  assert.equal(md.checkpoints.length, 4);

  // 4. Past-time rollover when no date given (9 AM has passed at 13:55 -> tomorrow 9 AM)
  const rollover = parseNaturalLanguageSchedule('Remind me at 9 AM to revise math', ref);
  assert.equal(rollover.subjectName, 'Mathematics');
  assert.equal(rollover.dueDate, '2026-12-01');
  assert.equal(new Date(rollover.checkpoints[0].scheduledAt).getDate(), 1);
  assert.equal(new Date(rollover.checkpoints[0].scheduledAt).getHours(), 9);

  // 5. Daily until Friday
  const daily = parseNaturalLanguageSchedule('Calculus exam due Friday, remind me every day at 8 PM', ref);
  assert.equal(daily.subjectName, 'Mathematics');
  assert.equal(daily.dueDate, '2026-12-04');
  assert.equal(daily.checkpoints.length, 5); // Mon Nov 30 through Fri Dec 4

  // 6. Paired day-time segments
  const paired = parseNaturalLanguageSchedule(
    'Biology lab due next Sunday, remind me on Friday at 10 AM and Saturday at 6 PM',
    ref
  );
  assert.equal(paired.dueDate, '2026-12-06');
  assert.equal(paired.checkpoints.length, 2);
  assert.equal(new Date(paired.checkpoints[0].scheduledAt).getHours(), 10);
  assert.equal(new Date(paired.checkpoints[1].scheduledAt).getHours(), 18);

  // 7. Reminder-first with trailing due date does not add due date to reminder checkpoints
  const rfDue = parseNaturalLanguageSchedule(
    'Remind me on Friday and Saturday at 10 AM for my Biology lab due Sunday',
    ref
  );
  assert.equal(rfDue.dueDate, '2026-12-06');
  assert.equal(rfDue.checkpoints.length, 2);
});
