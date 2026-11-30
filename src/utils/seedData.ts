import type { AppState, StudyTemplate, Subject } from '../types/study';
import { addDays, buildLocalIsoDateTime, formatLocalDateYMD } from './nlParser';

export const DEFAULT_SUBJECTS: Subject[] = [
  { id: 'subj-bio', name: 'Biology', colorHex: '#15803D' },
  { id: 'subj-phys', name: 'Physics', colorHex: '#1D4ED8' },
  { id: 'subj-math', name: 'Mathematics', colorHex: '#B45309' },
  { id: 'subj-cs', name: 'Computer Science', colorHex: '#4338CA' },
  { id: 'subj-chem', name: 'Chemistry', colorHex: '#0F766E' },
  { id: 'subj-gen', name: 'General', colorHex: '#475569' },
];

export const STUDY_TEMPLATES: StudyTemplate[] = [
  {
    id: 'tpl-lab-practical',
    name: 'Lab Practical & Report',
    category: 'practical',
    description: 'Structured 3-day prep cycle with apparatus check, dry-run practice, and multi-checkpoint alarms.',
    defaultSubjectName: 'Biology',
    defaultPriority: 'high',
    daysBeforeDueToFinish: 1,
    subtaskSteps: [
      { title: 'Review lab manual & safety protocol', daysBeforeDue: 3 },
      { title: 'Prepare observation tables & hypothesis', daysBeforeDue: 2 },
      { title: 'Run full procedure rehearsal & verify formulas', daysBeforeDue: 1 },
    ],
    checkpointOffsets: [
      { daysBeforeDue: 2, time24h: '10:00', label: 'Morning prep start' },
      { daysBeforeDue: 2, time24h: '18:00', label: 'Evening dry-run review' },
      { daysBeforeDue: 1, time24h: '10:00', label: 'Target finish morning push' },
      { daysBeforeDue: 1, time24h: '20:00', label: 'Final checklist lock-in' },
    ],
  },
  {
    id: 'tpl-exam-sprint',
    name: 'Exam Revision Sprint',
    category: 'exam',
    description: '4-day spaced repetition and timed past-paper schedule before exam day.',
    defaultSubjectName: 'Physics',
    defaultPriority: 'high',
    daysBeforeDueToFinish: 1,
    subtaskSteps: [
      { title: 'Map syllabus topics & identify high-weight chapters', daysBeforeDue: 4 },
      { title: 'Condense derivations & formulas onto 1-page sheet', daysBeforeDue: 3 },
      { title: 'Complete 2 timed practice exams', daysBeforeDue: 2 },
      { title: 'Light active recall & sleep-early lock', daysBeforeDue: 1 },
    ],
    checkpointOffsets: [
      { daysBeforeDue: 3, time24h: '09:30', label: 'Formula sheet session' },
      { daysBeforeDue: 2, time24h: '14:00', label: 'Timed mock paper' },
      { daysBeforeDue: 1, time24h: '18:00', label: 'Final weak-spot review' },
    ],
  },
  {
    id: 'tpl-weekly-pset',
    name: 'Weekly Problem Set',
    category: 'assignment',
    description: 'Recurring weekly problem set with mid-week check-in and submission buffer.',
    defaultSubjectName: 'Mathematics',
    defaultPriority: 'medium',
    daysBeforeDueToFinish: 1,
    subtaskSteps: [
      { title: 'Attempt first half of problem set independently', daysBeforeDue: 3 },
      { title: 'Bring tricky questions to office hours / study group', daysBeforeDue: 2 },
      { title: 'Write clean final solutions & scan PDF', daysBeforeDue: 1 },
    ],
    checkpointOffsets: [
      { daysBeforeDue: 2, time24h: '17:00', label: 'Mid-week progress check' },
      { daysBeforeDue: 1, time24h: '19:30', label: 'Finalize & format submission' },
    ],
  },
  {
    id: 'tpl-research-essay',
    name: 'Research Paper Draft',
    category: 'essay',
    description: 'Milestone-paced writing plan from annotated bibliography to proofread submission.',
    defaultSubjectName: 'General',
    defaultPriority: 'medium',
    daysBeforeDueToFinish: 1,
    subtaskSteps: [
      { title: 'Collect 5 peer-reviewed sources & thesis statement', daysBeforeDue: 5 },
      { title: 'Outline section arguments & topic sentences', daysBeforeDue: 3 },
      { title: 'Complete full rough draft', daysBeforeDue: 2 },
      { title: 'Verify citations & final proofread', daysBeforeDue: 1 },
    ],
    checkpointOffsets: [
      { daysBeforeDue: 3, time24h: '16:00', label: 'Outline checkpoint' },
      { daysBeforeDue: 1, time24h: '11:00', label: 'Final edit & citation check' },
    ],
  },
];

export function createInitialSeedState(now: Date = new Date()): AppState {
  const todayYmd = formatLocalDateYMD(now);
  const tomorrowYmd = formatLocalDateYMD(addDays(now, 1));
  const plus3Ymd = formatLocalDateYMD(addDays(now, 3));
  const plus4Ymd = formatLocalDateYMD(addDays(now, 4));
  const plus5Ymd = formatLocalDateYMD(addDays(now, 5));

  // Create one realistic missed checkpoint 2 hours ago so Missed-While-Away banner is demonstrable
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  // Create one checkpoint later today (+3 hours from now)
  const laterToday = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const laterTodayIso = laterToday.toISOString();

  return {
    version: 1,
    subjects: DEFAULT_SUBJECTS,
    tasks: [
      {
        id: 'seed-task-bio',
        title: 'Cellular Respiration Lab Report',
        subjectId: 'subj-bio',
        dueDate: plus3Ymd,
        targetCompletionDate: formatLocalDateYMD(addDays(now, 2)),
        priority: 'high',
        status: 'in_progress',
        recurrence: 'none',
        notes: 'Include oxygen consumption graph and error-bar discussion.',
        createdAt: now.toISOString(),
        subtasks: [
          {
            id: 'seed-sub-1',
            title: 'Clean raw respirometer dataset in spreadsheet',
            targetDate: todayYmd,
            completed: true,
          },
          {
            id: 'seed-sub-2',
            title: 'Plot rate vs temperature curve & statistical variance',
            targetDate: tomorrowYmd,
            completed: false,
          },
          {
            id: 'seed-sub-3',
            title: 'Write conclusion & verify APA citations',
            targetDate: formatLocalDateYMD(addDays(now, 2)),
            completed: false,
          },
        ],
      },
      {
        id: 'seed-task-math',
        title: 'Linear Algebra Problem Set 6',
        subjectId: 'subj-math',
        dueDate: plus4Ymd,
        targetCompletionDate: plus3Ymd,
        priority: 'medium',
        status: 'pending',
        recurrence: 'weekly',
        notes: 'Eigenvalues, diagonalization, and spectral theorem exercises.',
        createdAt: now.toISOString(),
        subtasks: [
          {
            id: 'seed-sub-4',
            title: 'Solve Q1–Q4 characteristic polynomial problems',
            targetDate: tomorrowYmd,
            completed: false,
          },
          {
            id: 'seed-sub-5',
            title: 'Verify matrix proofs and scan final PDF',
            targetDate: plus3Ymd,
            completed: false,
          },
        ],
      },
      {
        id: 'seed-task-cs',
        title: 'Graph Traversal & Shortest-Path Quiz Prep',
        subjectId: 'subj-cs',
        dueDate: plus5Ymd,
        targetCompletionDate: plus4Ymd,
        priority: 'high',
        status: 'pending',
        recurrence: 'none',
        notes: 'Focus on Dijkstra invariants, BFS/DFS complexity, and topological sort.',
        createdAt: now.toISOString(),
        subtasks: [],
      },
    ],
    checkpoints: [
      {
        id: 'seed-cp-missed',
        taskId: 'seed-task-bio',
        label: 'Cellular Respiration Lab · Data table review',
        scheduledAt: twoHoursAgo,
        status: 'missed',
        snoozeCount: 0,
      },
      {
        id: 'seed-cp-today',
        taskId: 'seed-task-bio',
        label: 'Cellular Respiration Lab · Evening graph draft',
        scheduledAt: laterTodayIso,
        status: 'scheduled',
        snoozeCount: 0,
      },
      {
        id: 'seed-cp-tomorrow-1',
        taskId: 'seed-task-math',
        label: 'Linear Algebra PS6 · Start Q1–Q4',
        scheduledAt: buildLocalIsoDateTime(tomorrowYmd, 17, 0),
        status: 'scheduled',
        snoozeCount: 0,
      },
      {
        id: 'seed-cp-plus3',
        taskId: 'seed-task-cs',
        label: 'Graph Traversal Quiz · Timed practice set',
        scheduledAt: buildLocalIsoDateTime(plus3Ymd, 19, 30),
        status: 'scheduled',
        snoozeCount: 0,
      },
    ],
    settings: {
      soundEnabled: true,
      chimeStyle: 'bell',
      browserNotificationsEnabled: false,
      defaultSnoozeMinutes: 10,
    },
    lastActiveAt: now.toISOString(),
  };
}
