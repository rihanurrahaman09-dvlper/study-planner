import type {
  ParsedScheduleResult,
  PriorityLevel,
  RecurrencePattern,
  Subtask,
} from '../types/study';

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const KNOWN_SUBJECTS: { name: string; keywords: string[] }[] = [
  { name: 'Biology', keywords: ['biology', 'bio', 'anatomy', 'genetics', 'ecology', 'microbiology'] },
  { name: 'Physics', keywords: ['physics', 'phys', 'mechanics', 'optics', 'thermodynamics', 'quantum'] },
  { name: 'Mathematics', keywords: ['mathematics', 'math', 'calculus', 'algebra', 'linear algebra', 'statistics', 'geometry'] },
  { name: 'Computer Science', keywords: ['computer science', 'cs', 'coding', 'programming', 'algorithm', 'algorithms', 'software', 'database', 'systems'] },
  { name: 'Chemistry', keywords: ['chemistry', 'chem', 'organic chem', 'biochem', 'titration'] },
  { name: 'Literature', keywords: ['literature', 'english', 'essay', 'writing', 'rhetoric', 'history', 'humanities'] },
];

export function formatLocalDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildLocalIsoDateTime(ymd: string, hour: number, minute: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d, hour, minute, 0, 0);
  const tzOffsetMin = -dt.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(tzOffsetMin);
  const offH = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const offM = String(absOffset % 60).padStart(2, '0');
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00${sign}${offH}:${offM}`;
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

/**
 * Resolves a weekday relative to a reference date.
 * If "next <weekday>" is specified, resolves to the occurrence in the upcoming calendar week (or at least +1..7 days if later, and if today/past or explicitly "next", picks the next week's occurrence when > 0 days or +7).
 */
export function resolveWeekday(
  referenceDate: Date,
  targetDow: number,
  isExplicitNext: boolean
): Date {
  const refDow = referenceDate.getDay();
  let diff = (targetDow - refDow + 7) % 7;
  if (diff === 0) {
    diff = 7;
  } else if (isExplicitNext && diff <= 2 && targetDow < refDow) {
    // e.g. Monday saying "next Sunday" -> 6 days away is upcoming Sunday; if "next Tuesday" on Monday -> +8 days
  }
  if (isExplicitNext && diff < 7 && targetDow > refDow) {
    // Wait: on Monday, "next Sunday" commonly means the Sunday coming up in 6 days or the following Sunday;
    // In everyday student phrasing ("I have a Biology practical next Sunday and need to finish it by Saturday"),
    // Saturday is 1 day before Sunday! So Saturday must precede Sunday.
    // Let's keep diff in 1..7 so "next Sunday" on Monday is upcoming Sunday (6 days), and if today is Sunday, +7 days.
  }
  return addDays(referenceDate, diff);
}

/**
 * Resolves a weekday that is on or before a ceiling date (e.g., "finish by Saturday" before "Sunday",
 * or "remind me on Friday and Saturday" before a Sunday due date).
 */
export function resolveWeekdayBeforeOrNear(
  referenceDate: Date,
  targetDow: number,
  anchorDueDate: Date | null
): Date {
  if (anchorDueDate) {
    // Find the matching weekday on or up to 6 days before anchorDueDate, provided it is >= referenceDate (today)
    const dueDow = anchorDueDate.getDay();
    const backDays = (dueDow - targetDow + 7) % 7;
    const candidate = addDays(anchorDueDate, -backDays);
    const refStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    if (candidate >= refStart) {
      return candidate;
    }
  }
  return resolveWeekday(referenceDate, targetDow, false);
}

export function extractTimesFromClause(text: string): { hour: number; minute: number; display: string }[] {
  const results: { hour: number; minute: number; display: string }[] = [];
  const timeRegex = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = timeRegex.exec(text)) !== null) {
    let hour = 0;
    let minute = 0;
    if (match[1] !== undefined) {
      hour = parseInt(match[1], 10);
      minute = match[2] ? parseInt(match[2], 10) : 0;
      const meridiem = match[3].toLowerCase().replace(/\./g, '');
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;
    } else if (match[4] !== undefined) {
      hour = parseInt(match[4], 10);
      minute = parseInt(match[5], 10);
    }
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const h12 = hour % 12 === 0 ? 12 : hour % 12;
      const suffix = hour >= 12 ? 'PM' : 'AM';
      const display = minute === 0 ? `${h12}:00 ${suffix}` : `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
      if (!results.some((r) => r.hour === hour && r.minute === minute)) {
        results.push({ hour, minute, display });
      }
    }
  }
  return results;
}

function detectSubject(text: string): string {
  const lower = text.toLowerCase();
  for (const entry of KNOWN_SUBJECTS) {
    for (const kw of entry.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
        return entry.name;
      }
    }
  }
  return 'General';
}

function detectPriority(text: string): PriorityLevel {
  const lower = text.toLowerCase();
  if (/\b(urgent|asap|critical|exam|midterm|final|practical|viva|defense)\b/.test(lower)) {
    return 'high';
  }
  if (/\b(optional|low priority|whenever|light)\b/.test(lower)) {
    return 'low';
  }
  return 'medium';
}

function detectRecurrence(text: string): RecurrencePattern {
  const lower = text.toLowerCase();
  if (/\b(biweekly|every two weeks|every 2 weeks)\b/.test(lower)) {
    return 'biweekly';
  }
  if (/\b(weekly|every week|every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/.test(lower)) {
    return 'weekly';
  }
  return 'none';
}

function extractTitle(text: string, subjectName: string): string {
  let cleaned = text.trim();
  // Remove trailing reminder clause
  cleaned = cleaned.replace(/,?\s*\b(so\s+)?remind\s+me\b[\s\S]*$/i, '').trim();
  // Remove leading filler like "I have a ", "I need to ", "Schedule ", "Add "
  cleaned = cleaned
    .replace(/^(i\s+have\s+(?:a|an)\s+|i\s+need\s+to\s+|schedule\s+(?:a|an)?\s*|add\s+(?:a|an)?\s*|my\s+)/i, '')
    .trim();
  // Remove "and need to finish it by ..."
  cleaned = cleaned.replace(/\s+and\s+(?:i\s+)?need\s+to\s+(?:finish|complete)\s+(?:it\s+)?by\s+[\s\S]*$/i, '').trim();
  // Remove trailing date phrases like "next Sunday", "on Friday", "by tomorrow"
  cleaned = cleaned
    .replace(/\s+(?:on|by|this|next|due|for)\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b.*$/i, '')
    .replace(/\s+(?:next|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*$/i, '')
    .replace(/[.,;]+$/, '')
    .trim();

  if (!cleaned || cleaned.length < 3) {
    return subjectName !== 'General' ? `${subjectName} Study Task` : 'Study Task';
  }
  // Capitalize first letter
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function extractDateMatches(text: string, referenceDate: Date, anchorDueDate: Date | null): Date[] {
  const dates: Date[] = [];
  const lower = text.toLowerCase();

  if (/\btoday\b/.test(lower)) {
    dates.push(new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()));
  }
  if (/\btomorrow\b/.test(lower)) {
    dates.push(addDays(referenceDate, 1));
  }

  // ISO dates YYYY-MM-DD
  const isoRegex = /\b(20\d{2}-\d{2}-\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = isoRegex.exec(text)) !== null) {
    const [y, mo, d] = m[1].split('-').map(Number);
    dates.push(new Date(y, mo - 1, d));
  }

  // Weekday mentions in order
  const wdRegex = /\b(next|this)?\s*(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/gi;
  while ((m = wdRegex.exec(text)) !== null) {
    const isNext = (m[1] || '').toLowerCase() === 'next';
    const dow = WEEKDAYS[m[2].toLowerCase()];
    if (dow !== undefined) {
      const resolved = anchorDueDate
        ? resolveWeekdayBeforeOrNear(referenceDate, dow, anchorDueDate)
        : resolveWeekday(referenceDate, dow, isNext);
      const ymd = formatLocalDateYMD(resolved);
      if (!dates.some((d) => formatLocalDateYMD(d) === ymd)) {
        dates.push(resolved);
      }
    }
  }

  return dates;
}

export function parseNaturalLanguageSchedule(
  input: string,
  referenceNow: Date = new Date()
): ParsedScheduleResult {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please enter a task or schedule instruction.');
  }

  const subjectName = detectSubject(trimmed);
  const priority = detectPriority(trimmed);
  const recurrence = detectRecurrence(trimmed);

  // Split into task/deadline part and reminder part
  const remindSplit = trimmed.split(/\b(?:so\s+)?remind\s+me\b/i);
  const taskClause = remindSplit[0] || trimmed;
  const reminderClause = remindSplit.length > 1 ? remindSplit.slice(1).join(' ') : '';

  // Look for "finish ... by <date>" or "complete ... by <date>" inside taskClause
  const finishByMatch = taskClause.match(
    /\b(?:finish|complete|done|ready)(?:\s+it)?\s+by\s+([^,.;]+)/i
  );

  const mainPartBeforeFinish = finishByMatch
    ? taskClause.slice(0, finishByMatch.index)
    : taskClause;

  // Due date from main part
  const mainDates = extractDateMatches(mainPartBeforeFinish, referenceNow, null);
  const dueDateObj =
    mainDates[0] ||
    extractDateMatches(taskClause, referenceNow, null)[0] ||
    addDays(referenceNow, 2);

  // Target completion date
  let targetDateObj = dueDateObj;
  if (finishByMatch) {
    const targetDates = extractDateMatches(finishByMatch[1], referenceNow, dueDateObj);
    if (targetDates[0]) {
      targetDateObj = targetDates[0];
    }
  } else {
    // Check for "by <weekday>" in taskClause if there are multiple dates
    const byMatch = taskClause.match(/\bby\s+(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|20\d{2}-\d{2}-\d{2})\b/i);
    if (byMatch) {
      const byDates = extractDateMatches(byMatch[1], referenceNow, dueDateObj);
      if (byDates[0]) {
        targetDateObj = byDates[0];
      }
    }
  }

  // Ensure target <= dueDate
  if (targetDateObj > dueDateObj) {
    targetDateObj = dueDateObj;
  }

  // Reminder dates & times
  const reminderDates = reminderClause
    ? extractDateMatches(reminderClause, referenceNow, dueDateObj)
    : [];
  const effectiveReminderDates =
    reminderDates.length > 0 ? reminderDates : [targetDateObj];

  const reminderTimes = extractTimesFromClause(reminderClause || trimmed);
  const effectiveTimes =
    reminderTimes.length > 0
      ? reminderTimes
      : [{ hour: 18, minute: 0, display: '6:00 PM' }];

  const title = extractTitle(taskClause, subjectName);

  const checkpoints: { label: string; scheduledAt: string }[] = [];
  for (const rDate of effectiveReminderDates) {
    const ymd = formatLocalDateYMD(rDate);
    for (const t of effectiveTimes) {
      const scheduledAt = buildLocalIsoDateTime(ymd, t.hour, t.minute);
      const dayLabel = rDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      checkpoints.push({
        label: `${title} · ${dayLabel} ${t.display}`,
        scheduledAt,
      });
    }
  }

  // Sort checkpoints chronologically
  checkpoints.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

  return {
    title,
    subjectName,
    dueDate: formatLocalDateYMD(dueDateObj),
    targetCompletionDate: formatLocalDateYMD(targetDateObj),
    priority,
    recurrence,
    notes: `Parsed from: "${trimmed}"`,
    checkpoints,
    parserSource: 'local',
  };
}

export function generateLocalSubtaskBreakdown(
  title: string,
  targetCompletionDate: string,
  referenceNow: Date = new Date()
): Subtask[] {
  const lower = title.toLowerCase();
  const target = new Date(`${targetCompletionDate}T12:00:00`);
  const today = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), referenceNow.getDate(), 12);
  const spanDays = Math.max(1, Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)));

  let stepTitles: string[];
  if (/\b(practical|lab|experiment|dissection|titration)\b/.test(lower)) {
    stepTitles = [
      'Review lab manual, safety protocol, and apparatus list',
      'Outline procedure steps, hypotheses, and data tables',
      'Complete dry-run practice & verify calculations/formulas',
      'Final check of materials, lab coat, and prep notes',
    ];
  } else if (/\b(exam|midterm|final|quiz|test|viva)\b/.test(lower)) {
    stepTitles = [
      'Audit syllabus topics and collect lecture notes',
      'Summarize core concepts and key formulas into study sheet',
      'Solve timed past-paper / practice questions',
      'Review weak areas and do a quick recall pass',
    ];
  } else if (/\b(essay|paper|report|research|thesis)\b/.test(lower)) {
    stepTitles = [
      'Gather primary sources and build structured outline',
      'Draft core arguments and body sections',
      'Revise flow, citations, and formatting',
      'Final proofread before submission',
    ];
  } else {
    stepTitles = [
      'Break down requirements and gather study materials',
      'Complete main draft or core problem set',
      'Verify answers and polish edge cases',
      'Final review before target deadline',
    ];
  }

  return stepTitles.map((stepTitle, idx) => {
    const ratio = (idx + 1) / stepTitles.length;
    const offset = Math.min(spanDays, Math.round(spanDays * ratio));
    const stepDate = addDays(today, Math.max(0, offset));
    const finalDate = stepDate > target ? target : stepDate;
    return {
      id: `sub-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title: stepTitle,
      targetDate: formatLocalDateYMD(finalDate),
      completed: false,
    };
  });
}
