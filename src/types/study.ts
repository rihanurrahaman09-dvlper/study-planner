export type PriorityLevel = 'high' | 'medium' | 'low';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type RecurrencePattern = 'none' | 'weekly' | 'biweekly';
export type CheckpointStatus =
  | 'scheduled'
  | 'snoozed'
  | 'triggered'
  | 'missed'
  | 'completed'
  | 'dismissed';

export type ChimeStyle = 'bell' | 'marimba' | 'pulse';

export interface Subject {
  id: string;
  name: string;
  colorHex: string;
}

export interface Subtask {
  id: string;
  title: string;
  targetDate: string; // YYYY-MM-DD
  completed: boolean;
}

export interface StudyTask {
  id: string;
  title: string;
  subjectId: string;
  dueDate: string; // YYYY-MM-DD
  targetCompletionDate: string; // YYYY-MM-DD
  priority: PriorityLevel;
  status: TaskStatus;
  recurrence: RecurrencePattern;
  notes: string;
  subtasks: Subtask[];
  createdAt: string; // ISO datetime
  completedAt?: string; // ISO datetime
}

export interface AlarmCheckpoint {
  id: string;
  taskId: string;
  label: string;
  scheduledAt: string; // ISO datetime
  status: CheckpointStatus;
  snoozeCount: number;
  notes?: string;
}

export interface CheckpointTemplateOffset {
  daysBeforeDue: number;
  time24h: string; // HH:mm
  label: string;
}

export interface StudyTemplate {
  id: string;
  name: string;
  category: 'practical' | 'exam' | 'assignment' | 'essay';
  description: string;
  defaultSubjectName: string;
  defaultPriority: PriorityLevel;
  daysBeforeDueToFinish: number;
  subtaskSteps: { title: string; daysBeforeDue: number }[];
  checkpointOffsets: CheckpointTemplateOffset[];
}

export interface AlarmSettings {
  soundEnabled: boolean;
  chimeStyle: ChimeStyle;
  browserNotificationsEnabled: boolean;
  defaultSnoozeMinutes: number;
}

export interface AppState {
  version: number;
  subjects: Subject[];
  tasks: StudyTask[];
  checkpoints: AlarmCheckpoint[];
  settings: AlarmSettings;
  lastActiveAt: string; // ISO datetime
}

export interface ParsedScheduleResult {
  title: string;
  subjectName: string;
  dueDate: string; // YYYY-MM-DD
  targetCompletionDate: string; // YYYY-MM-DD
  priority: PriorityLevel;
  recurrence: RecurrencePattern;
  notes: string;
  checkpoints: {
    label: string;
    scheduledAt: string; // ISO datetime (local offset or Z)
  }[];
  parserSource: 'ai' | 'local';
}
