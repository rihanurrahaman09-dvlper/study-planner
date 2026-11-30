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

const MONTHS: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const KNOWN_SUBJECTS: { name: string; keywords: string[] }[] = [
  {
    name: 'Biology',
    keywords: ['biology', 'bio', 'anatomy', 'genetics', 'ecology', 'microbiology', 'cellular'],
  },
  {
    name: 'Physics',
    keywords: ['physics', 'phys', 'mechanics', 'optics', 'thermodynamics', 'quantum', 'kinematics'],
  },
  {
    name: 'Mathematics',
    keywords: [
      'mathematics',
      'math',
      'calculus',
      'algebra',
      'linear algebra',
      'statistics',
      'geometry',
      'trigonometry',
    ],
  },
  {
    name: 'Computer Science',
    keywords: [
      'computer science',
      'cs',
      'coding',
      'programming',
      'algorithm',
      'algorithms',
      'software',
      'database',
      'systems',
      'operating systems',
      'data structures',
    ],
  },
  { name: 'Chemistry', keywords: ['chemistry', 'chem', 'organic chem', 'biochem', 'titration'] },
  {
    name: 'Literature',
    keywords: ['literature', 'english', 'essay', 'writing', 'rhetoric', 'history', 'humanities'],
  },
];

export function formatLocalDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalIsoFromDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  const tzOffsetMin = -dt.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(tzOffsetMin);
  const offH = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const offM = String(absOffset % 60).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${sign}${offH}:${offM}`;
}

export function buildLocalIsoDateTime(ymd: string, hour: number, minute: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d, hour, minute, 0, 0);
  return formatLocalIsoFromDate(dt);
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function resolveWeekday(
  referenceDate: Date,
  targetDow: number,
  isExplicitNext: boolean,
  allowToday = false
): Date {
  const refDow = referenceDate.getDay();
  let diff = (targetDow - refDow + 7) % 7;
  if (diff === 0) {
    diff = allowToday && !isExplicitNext ? 0 : 7;
  }
  return addDays(referenceDate, diff);
}

export function resolveWeekdayBeforeOrNear(
  referenceDate: Date,
  targetDow: number,
  anchorDueDate: Date | null
): Date {
  if (anchorDueDate) {
    const dueDow = anchorDueDate.getDay();
    const backDays = (dueDow - targetDow + 7) % 7;
    const candidate = addDays(anchorDueDate, -backDays);
    const refStart = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    );
    if (candidate >= refStart) {
      return candidate;
    }
  }
  return resolveWeekday(referenceDate, targetDow, false);
}

interface ParsedTime {
  hour: number;
  minute: number;
  display: string;
}

function formatTimeDisplay(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return minute === 0
    ? `${h12}:00 ${suffix}`
    : `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function extractTimesFromClause(text: string): ParsedTime[] {
  const results: ParsedTime[] = [];
  const pushTime = (hour: number, minute: number) => {
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      if (!results.some((r) => r.hour === hour && r.minute === minute)) {
        results.push({ hour, minute, display: formatTimeDisplay(hour, minute) });
      }
    }
  };

  // Match 12-hour times (10 AM, 6:30 pm, 10 a.m., 7 p.m.) and 24-hour HH:MM times
  const timeRegex =
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=$|[\s,;.)!?])|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = timeRegex.exec(text)) !== null) {
    if (match[1] !== undefined) {
      let hour = parseInt(match[1], 10);
      const minute = match[2] ? parseInt(match[2], 10) : 0;
      const meridiem = match[3].toLowerCase().replace(/\./g, '');
      if (hour >= 1 && hour <= 12) {
        if (meridiem === 'pm' && hour < 12) hour += 12;
        if (meridiem === 'am' && hour === 12) hour = 0;
        pushTime(hour, minute);
      }
    } else if (match[4] !== undefined) {
      const hour = parseInt(match[4], 10);
      const minute = parseInt(match[5], 10);
      pushTime(hour, minute);
    }
  }

  // Named time-of-day anchors
  const lower = text.toLowerCase();
  if (/\bnoon\b/.test(lower)) pushTime(12, 0);
  if (/\bmidnight\b/.test(lower)) pushTime(0, 0);

  if (results.length === 0) {
    if (/\bmorning\b/.test(lower)) pushTime(9, 0);
    if (/\bafternoon\b/.test(lower)) pushTime(14, 0);
    if (/\bevening\b/.test(lower)) pushTime(18, 0);
    if (/\b(night|tonight)\b/.test(lower)) pushTime(20, 0);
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
  if (
    /\b(weekly|every week|every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/.test(
      lower
    )
  ) {
    return 'weekly';
  }
  return 'none';
}

function extractRelativeOffsetMs(text: string): number | null {
  const match = text.match(
    /\b(?:in|after)\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/i
  );
  if (!match) return null;
  const amount = parseFloat(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2].toLowerCase();
  if (unit.startsWith('sec')) return Math.round(amount * 1000);
  if (unit.startsWith('min')) return Math.round(amount * 60_000);
  if (unit.startsWith('h')) return Math.round(amount * 3_600_000);
  if (unit.startsWith('d')) return Math.round(amount * 86_400_000);
  return null;
}

function extractDateMatches(
  text: string,
  referenceDate: Date,
  anchorDueDate: Date | null,
  allowTodayWeekday = false
): Date[] {
  const dates: Date[] = [];
  const pushDate = (dt: Date) => {
    const ymd = formatLocalDateYMD(dt);
    if (!dates.some((d) => formatLocalDateYMD(d) === ymd)) {
      dates.push(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()));
    }
  };

  const lower = text.toLowerCase();

  if (/\bday after tomorrow\b/.test(lower)) {
    pushDate(addDays(referenceDate, 2));
  }
  if (/\b(today|tonight)\b/.test(lower)) {
    pushDate(referenceDate);
  }
  if (/\btomorrow\b/.test(lower) && !/\bday after tomorrow\b/.test(lower)) {
    pushDate(addDays(referenceDate, 1));
  }

  // ISO dates YYYY-MM-DD
  const isoRegex = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = isoRegex.exec(text)) !== null) {
    pushDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }

  // Month Name + Day (e.g. "Dec 5", "December 5th", "Dec 5, 2026")
  const monthNamesPattern = Object.keys(MONTHS).join('|');
  const monthDayRegex = new RegExp(
    `\\b(${monthNamesPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b`,
    'gi'
  );
  while ((m = monthDayRegex.exec(text)) !== null) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = Number(m[2]);
    const explicitYear = m[3] ? Number(m[3]) : null;
    let year = explicitYear ?? referenceDate.getFullYear();
    let candidate = new Date(year, month, day);
    if (!explicitYear) {
      const refStart = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate()
      );
      if (candidate < refStart) {
        candidate = new Date(year + 1, month, day);
      }
    }
    if (!Number.isNaN(candidate.getTime())) {
      pushDate(candidate);
    }
  }

  // Day + Month Name (e.g. "5 Dec", "5th of December")
  const dayMonthRegex = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthNamesPattern})(?:,?\\s*(20\\d{2}))?\\b`,
    'gi'
  );
  while ((m = dayMonthRegex.exec(text)) !== null) {
    const day = Number(m[1]);
    const month = MONTHS[m[2].toLowerCase()];
    const explicitYear = m[3] ? Number(m[3]) : null;
    const year = explicitYear ?? referenceDate.getFullYear();
    let candidate = new Date(year, month, day);
    if (!explicitYear) {
      const refStart = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate()
      );
      if (candidate < refStart) {
        candidate = new Date(year + 1, month, day);
      }
    }
    if (!Number.isNaN(candidate.getTime())) {
      pushDate(candidate);
    }
  }

  // Numeric M/D or M/D/YYYY
  const slashRegex = /\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?\b/g;
  while ((m = slashRegex.exec(text)) !== null) {
    const month = Number(m[1]) - 1;
    const day = Number(m[2]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let year = referenceDate.getFullYear();
      if (m[3]) {
        year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      }
      let candidate = new Date(year, month, day);
      if (!m[3]) {
        const refStart = new Date(
          referenceDate.getFullYear(),
          referenceDate.getMonth(),
          referenceDate.getDate()
        );
        if (candidate < refStart) {
          candidate = new Date(year + 1, month, day);
        }
      }
      pushDate(candidate);
    }
  }

  // Weekday mentions in order
  const wdRegex =
    /\b(next|this)?\s*(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/gi;
  while ((m = wdRegex.exec(text)) !== null) {
    const qualifier = (m[1] || '').toLowerCase();
    const isNext = qualifier === 'next';
    const isThis = qualifier === 'this';
    const dow = WEEKDAYS[m[2].toLowerCase()];
    if (dow !== undefined) {
      const resolved = anchorDueDate
        ? resolveWeekdayBeforeOrNear(referenceDate, dow, anchorDueDate)
        : resolveWeekday(referenceDate, dow, isNext, allowTodayWeekday || isThis);
      pushDate(resolved);
    }
  }

  return dates;
}

function stripScheduleTokensForTitle(raw: string): string {
  const monthNamesPattern = Object.keys(MONTHS).join('|');
  const weekdayPattern =
    'sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat';

  let cleaned = raw.trim();
  // Remove leading filler
  cleaned = cleaned
    .replace(
      /^(?:i\s+have\s+(?:a|an)\s+|i\s+need\s+to\s+|schedule\s+(?:a|an)?\s*|add\s+(?:a|an)?\s*|my\s+|please\s+)/i,
      ''
    )
    .trim();

  // Remove "and need to finish it by ..."
  cleaned = cleaned
    .replace(/\s+and\s+(?:i\s+)?need\s+to\s+(?:finish|complete)\s+(?:it\s+)?by\s+[\s\S]*$/i, '')
    .trim();

  // Remove "finish/complete by <date>"
  cleaned = cleaned
    .replace(/,?\s*\b(?:finish|complete|done|ready)(?:\s+it)?\s+by\s+[^,.;]+/gi, '')
    .trim();

  // Remove relative durations like "in 5 minutes" or "after 2 hours"
  cleaned = cleaned
    .replace(
      /\b(?:in|after)\s+\d+(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/gi,
      ''
    )
    .trim();

  // Remove explicit clock times ("at 10 AM, 6 PM, and 10 PM" / "10:30 pm" / "18:00")
  cleaned = cleaned
    .replace(
      /\b(?:at|around|by)?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)(?=$|[\s,;.)!?])/gi,
      ''
    )
    .replace(/\b(?:at|around|by)?\s*(?:[01]?\d|2[0-3]):[0-5]\d\b/gi, '')
    .trim();

  // Remove date expressions (with optional prepositions)
  cleaned = cleaned
    .replace(
      new RegExp(
        `\\b(?:on|by|this|next|due|for|before|until)?\\s*(?:day after tomorrow|today|tonight|tomorrow|every\\s+day|daily|20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?|(?:${monthNamesPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*20\\d{2})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${monthNamesPattern})(?:,?\\s*20\\d{2})?|(?:${weekdayPattern}))\\b`,
        'gi'
      ),
      ''
    )
    .replace(/\b(?:at|on|by|due|and|or|to|for)\s*$/i, '')
    .replace(/^(?:to|for|about|that|on|at)\s+/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s.;:-]+|[,\s.;:-]+$/g, '')
    .trim();

  return cleaned;
}

function extractTitle(
  trimmedInput: string,
  taskClause: string,
  reminderClause: string,
  triggerStartedPrompt: boolean,
  subjectName: string
): string {
  let candidateSource = taskClause;

  if (triggerStartedPrompt) {
    // e.g. "Remind me on Friday at 5 PM to submit my Physics lab"
    const toMatch = reminderClause.match(/\b(?:to|about|for)\s+([^,.;]+(?:\s+[^,.;]+)*)$/i);
    if (toMatch) {
      candidateSource = toMatch[1];
    } else {
      candidateSource = reminderClause;
    }
  }

  let cleaned = stripScheduleTokensForTitle(candidateSource);

  if ((!cleaned || cleaned.length < 3) && triggerStartedPrompt) {
    cleaned = stripScheduleTokensForTitle(trimmedInput.replace(/^(?:please\s+)?(?:remind\s+me|set\s+(?:an?\s+)?alarms?|alert\s+me|notify\s+me)\s*/i, ''));
  }

  if (!cleaned || cleaned.length < 3) {
    return subjectName !== 'General' ? `${subjectName} Study Task` : 'Study Task';
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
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

  // Split around reminder triggers ("remind me", "set an alarm", "alert me", "notify me")
  const triggerMatch = trimmed.match(
    /\b(?:so\s+)?(?:remind\s+me|set\s+(?:an?\s+)?alarms?(?:\s+for)?|alert\s+me|notify\s+me)\b/i
  );

  let taskClause = trimmed;
  let reminderClause = '';
  let triggerStartedPrompt = false;

  if (triggerMatch && triggerMatch.index !== undefined) {
    const before = trimmed.slice(0, triggerMatch.index).replace(/[,;:\s]+$/, '').trim();
    const after = trimmed.slice(triggerMatch.index + triggerMatch[0].length).trim();
    if (before.length >= 3) {
      taskClause = before;
      reminderClause = after;
    } else {
      triggerStartedPrompt = true;
      taskClause = '';
      reminderClause = after;
    }
  }

  // Check for relative offset ("in 5 minutes", "in 2 hours", "after 10 mins")
  const relativeOffsetMs = extractRelativeOffsetMs(reminderClause || trimmed);

  // Look for explicit "due <date>" anywhere in the prompt first
  const explicitDueMatch = trimmed.match(
    /\b(?:due|deadline(?:\s+is)?)\s+(?:on\s+|by\s+)?([^,.;]+?)(?=\s+\b(?:and|so|finish|complete|remind|set|at)\b|[,.;]|$)/i
  );

  // Look for "finish ... by <date>" or "complete ... by <date>"
  const finishByMatch = (taskClause || trimmed).match(
    /\b(?:finish|complete|done|ready)(?:\s+it)?\s+by\s+([^,.;]+)/i
  );

  const mainPartBeforeFinish =
    finishByMatch && taskClause
      ? taskClause.slice(0, finishByMatch.index)
      : taskClause;

  // Resolve dueDateObj
  let dueDateObj: Date | null = null;
  if (explicitDueMatch) {
    const explicitDates = extractDateMatches(explicitDueMatch[1], referenceNow, null, true);
    if (explicitDates[0]) {
      dueDateObj = explicitDates[0];
    }
  }

  if (!dueDateObj && mainPartBeforeFinish) {
    const mainDates = extractDateMatches(mainPartBeforeFinish, referenceNow, null, false);
    if (mainDates[0]) {
      dueDateObj = mainDates[0];
    }
  }

  if (!dueDateObj && taskClause) {
    const taskDates = extractDateMatches(taskClause, referenceNow, null, false);
    if (taskDates[0]) {
      dueDateObj = taskDates[0];
    }
  }

  // Resolve targetDateObj
  let targetDateObj: Date | null = null;
  if (finishByMatch) {
    const targetDates = extractDateMatches(finishByMatch[1], referenceNow, dueDateObj, true);
    if (targetDates[0]) {
      targetDateObj = targetDates[0];
    }
  } else if (taskClause) {
    const byMatch = taskClause.match(
      /\bby\s+(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|20\d{2}-\d{2}-\d{2})\b/i
    );
    if (byMatch) {
      const byDates = extractDateMatches(byMatch[1], referenceNow, dueDateObj, true);
      if (byDates[0]) {
        targetDateObj = byDates[0];
      }
    }
  }

  const title = extractTitle(
    trimmed,
    taskClause,
    reminderClause,
    triggerStartedPrompt,
    subjectName
  );

  // Handle relative offset checkpoints (e.g. "Remind me in 5 minutes to review Biology")
  if (relativeOffsetMs !== null) {
    const targetTimestamp = new Date(referenceNow.getTime() + relativeOffsetMs);
    const effectiveDue = dueDateObj || targetTimestamp;
    const effectiveTarget =
      targetDateObj || (targetTimestamp <= effectiveDue ? targetTimestamp : effectiveDue);

    const timeDisplay = targetTimestamp.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    const dayLabel = targetTimestamp.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

    return {
      title,
      subjectName,
      dueDate: formatLocalDateYMD(effectiveDue),
      targetCompletionDate: formatLocalDateYMD(effectiveTarget),
      priority,
      recurrence,
      notes: `Parsed from: "${trimmed}"`,
      checkpoints: [
        {
          label: `${title} · ${dayLabel} ${timeDisplay}`,
          scheduledAt: formatLocalIsoFromDate(targetTimestamp),
        },
      ],
      parserSource: 'local',
    };
  }

  // Strip trailing "for/to/about ... due <date>" when reminder starts the prompt
  const cleanReminderScope = reminderClause
    ? reminderClause.replace(/\s+\b(?:for|about)\s+[^,.;]*\b(?:due|deadline)\b[\s\S]*$/i, '').trim()
    : '';

  // Extract reminder times first so implicit date resolution knows if today's time already passed
  const reminderTimes = extractTimesFromClause(cleanReminderScope || trimmed);
  const effectiveTimes =
    reminderTimes.length > 0
      ? reminderTimes
      : [{ hour: 18, minute: 0, display: '6:00 PM' }];

  const allSameDay = (h: number, min: number) => {
    const dt = new Date(
      referenceNow.getFullYear(),
      referenceNow.getMonth(),
      referenceNow.getDate(),
      h,
      min,
      0,
      0
    );
    return dt.getTime() > referenceNow.getTime();
  };

  const allowTodayDefault = effectiveTimes.some((t) => allSameDay(t.hour, t.minute));

  // Detect paired day-time segments (e.g. "Friday at 10 AM and Saturday at 6 PM")
  const rawSegments = cleanReminderScope
    ? cleanReminderScope
        .split(/\s*(?:,|;|\band\b)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const pairedSegments = rawSegments
    .map((seg) => ({
      dates: extractDateMatches(seg, referenceNow, dueDateObj, allowTodayDefault),
      times: extractTimesFromClause(seg),
    }))
    .filter((seg) => seg.dates.length > 0 && seg.times.length > 0);

  const usePairedSegments = pairedSegments.length >= 2;

  // Reminder dates from cleanReminderScope (or fallback)
  const reminderDates = cleanReminderScope
    ? extractDateMatches(cleanReminderScope, referenceNow, dueDateObj, allowTodayDefault)
    : [];

  // Support "every day" / "daily"
  const wantsDaily = /\b(every\s*day|each\s*day|daily)\b/i.test(cleanReminderScope || trimmed);
  if (wantsDaily && reminderDates.length === 0) {
    const horizon = targetDateObj || dueDateObj || addDays(referenceNow, 3);
    const startOffset = allowTodayDefault ? 0 : 1;
    const maxDays = 21;
    for (let i = startOffset; i <= maxDays; i++) {
      const d = addDays(referenceNow, i);
      if (formatLocalDateYMD(d) > formatLocalDateYMD(horizon)) break;
      reminderDates.push(d);
    }
  }

  // If no due date was extracted from taskClause, inherit from reminderDates or today/tomorrow
  if (!dueDateObj) {
    if (reminderDates.length > 0) {
      dueDateObj = reminderDates[reminderDates.length - 1];
    } else if (reminderTimes.length > 0) {
      dueDateObj = allowTodayDefault ? referenceNow : addDays(referenceNow, 1);
    } else {
      dueDateObj = addDays(referenceNow, 2);
    }
  }

  if (!targetDateObj) {
    targetDateObj = dueDateObj;
  }

  if (targetDateObj > dueDateObj) {
    targetDateObj = dueDateObj;
  }

  const checkpoints: { label: string; scheduledAt: string }[] = [];
  if (usePairedSegments) {
    for (const seg of pairedSegments) {
      for (const rDate of seg.dates) {
        const ymd = formatLocalDateYMD(rDate);
        for (const t of seg.times) {
          const scheduledAt = buildLocalIsoDateTime(ymd, t.hour, t.minute);
          const dayLabel = rDate.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          });
          checkpoints.push({
            label: `${title} · ${dayLabel} ${t.display}`,
            scheduledAt,
          });
        }
      }
    }
  } else {
    const effectiveReminderDates =
      reminderDates.length > 0 ? reminderDates : [targetDateObj];

    for (const rDate of effectiveReminderDates) {
      const ymd = formatLocalDateYMD(rDate);
      for (const t of effectiveTimes) {
        const scheduledAt = buildLocalIsoDateTime(ymd, t.hour, t.minute);
        const dayLabel = rDate.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        checkpoints.push({
          label: `${title} · ${dayLabel} ${t.display}`,
          scheduledAt,
        });
      }
    }
  }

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
  const today = new Date(
    referenceNow.getFullYear(),
    referenceNow.getMonth(),
    referenceNow.getDate(),
    12
  );
  const spanDays = Math.max(
    1,
    Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  );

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
