import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distDir = path.resolve(__dirname, 'dist');
const isProd =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distDir, 'index.html')));

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatOffsetLabel(tzOffsetMinutes: number): string {
  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(tzOffsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

function buildLocalCalendarContext(refIso: string, tzOffsetMinutes: number): string {
  const utcMs = Date.parse(refIso);
  const baseMs = Number.isNaN(utcMs) ? Date.now() : utcMs;
  const localWall = new Date(baseMs + tzOffsetMinutes * 60_000);
  const offsetStr = formatOffsetLabel(tzOffsetMinutes);

  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const ymdOf = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;

  const localTime = `${String(localWall.getUTCHours()).padStart(2, '0')}:${String(
    localWall.getUTCMinutes()
  ).padStart(2, '0')}:${String(localWall.getUTCSeconds()).padStart(2, '0')}`;

  const upcomingDays: string[] = [];
  for (let i = 0; i <= 14; i++) {
    const d = new Date(localWall.getTime() + i * 86_400_000);
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `+${i}d`;
    upcomingDays.push(`${label}: ${weekdayNames[d.getUTCDay()]} ${ymdOf(d)}`);
  }

  return [
    `User local date: ${weekdayNames[localWall.getUTCDay()]} ${ymdOf(localWall)}`,
    `User local time: ${localTime} (offset ${offsetStr})`,
    `Current UTC timestamp: ${new Date(baseMs).toISOString()}`,
    `Upcoming local calendar: ${upcomingDays.join(' | ')}`,
  ].join('\n');
}

function extractReadableError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown AI error');
  let status = 500;
  let message = raw;

  try {
    const parsed = JSON.parse(raw) as {
      error?: { code?: number; message?: string; status?: string };
    };
    if (parsed?.error?.message) {
      message = parsed.error.message;
      if (typeof parsed.error.code === 'number') {
        status = parsed.error.code;
      }
    }
  } catch {
    const codeMatch = raw.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    if (codeMatch) status = Number(codeMatch[1]);
  }

  if (status === 503 || /high demand|unavailable/i.test(message)) {
    return {
      status: 503,
      message: 'AI scheduling is temporarily busy (high demand). Please retry or click Quick Parse.',
    };
  }
  if (status === 429 || /resource_exhausted|quota/i.test(message)) {
    return {
      status: 429,
      message: 'AI quota limit reached temporarily. Use Quick Parse or check Settings > Secrets.',
    };
  }
  if (status === 400 || status === 403 || /api_key_invalid|permission_denied/i.test(message)) {
    return {
      status,
      message: 'Gemini API key issue detected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  return { status, message };
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /\b(429|500|502|503|504)\b|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|timeout|ECONNRESET/i.test(
    raw
  );
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithFallback(
  ai: GoogleGenAI,
  paramsBuilder: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const attempts = [
    { model: PRIMARY_MODEL, delayMs: 0 },
    { model: PRIMARY_MODEL, delayMs: 500 },
    { model: FALLBACK_MODEL, delayMs: 250 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      return await ai.models.generateContent(paramsBuilder(attempt.model));
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function sanitizeParsedSchedule(raw: Record<string, unknown>, fallbackInstruction: string) {
  const priority =
    raw.priority === 'high' || raw.priority === 'medium' || raw.priority === 'low'
      ? raw.priority
      : 'medium';
  const recurrence =
    raw.recurrence === 'weekly' || raw.recurrence === 'biweekly' || raw.recurrence === 'none'
      ? raw.recurrence
      : 'none';

  const dueDate =
    typeof raw.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)
      ? raw.dueDate
      : new Date().toISOString().slice(0, 10);

  let targetCompletionDate =
    typeof raw.targetCompletionDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.targetCompletionDate)
      ? raw.targetCompletionDate
      : dueDate;

  if (targetCompletionDate > dueDate) {
    targetCompletionDate = dueDate;
  }

  const rawCheckpoints = Array.isArray(raw.checkpoints) ? raw.checkpoints : [];
  const checkpoints = rawCheckpoints
    .filter(
      (cp): cp is { label: string; scheduledAt: string } =>
        Boolean(cp) &&
        typeof cp === 'object' &&
        typeof (cp as { label?: unknown }).label === 'string' &&
        typeof (cp as { scheduledAt?: unknown }).scheduledAt === 'string' &&
        !Number.isNaN(Date.parse((cp as { scheduledAt: string }).scheduledAt))
    )
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));

  return {
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : fallbackInstruction.slice(0, 60),
    subjectName:
      typeof raw.subjectName === 'string' && raw.subjectName.trim()
        ? raw.subjectName.trim()
        : 'General',
    dueDate,
    targetCompletionDate,
    priority,
    recurrence,
    notes: typeof raw.notes === 'string' ? raw.notes : `Scheduled from: "${fallbackInstruction}"`,
    checkpoints,
    parserSource: 'ai' as const,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/parse-schedule', async (req, res) => {
    try {
      const { instruction, referenceIso, timezoneOffsetMinutes } = req.body as {
        instruction?: string;
        referenceIso?: string;
        timezoneOffsetMinutes?: number;
      };

      if (!instruction || typeof instruction !== 'string' || !instruction.trim()) {
        res.status(400).json({ error: 'Please provide a natural-language instruction.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets. You can add it or use Quick Parse.',
        });
        return;
      }

      const refDate = referenceIso || new Date().toISOString();
      const tzMinutes = typeof timezoneOffsetMinutes === 'number' ? timezoneOffsetMinutes : 0;
      const calendarContext = buildLocalCalendarContext(refDate, tzMinutes);

      const response = await generateWithFallback(ai, (model) => ({
        model,
        contents: `${calendarContext}\n\nStudent instruction: "${instruction.trim()}"`,
        config: {
          thinkingConfig: {
            thinkingLevel: model === PRIMARY_MODEL ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
          },
          systemInstruction:
            'You are a precise academic schedule parser. Using the provided local calendar table and exact local time, extract one main student task (title, subjectName, dueDate YYYY-MM-DD, targetCompletionDate YYYY-MM-DD, priority high|medium|low, recurrence none|weekly|biweekly, notes) and an array of specific reminder alarm checkpoints. Rules: (1) If the student mentions multiple days and multiple times (e.g. "Friday and Saturday at 10 AM, 6 PM, and 10 PM"), generate EVERY day x time combination as separate checkpoints. (2) If the student mentions a relative offset (e.g. "in 5 minutes", "in 2 hours"), compute exact scheduledAt by adding that duration to the current timestamp. (3) Preserve the user local timezone offset in every ISO-8601 scheduledAt string (e.g. 2026-12-04T10:00:00-08:00). (4) Ensure targetCompletionDate <= dueDate. (5) Never leave checkpoints empty; create at least one checkpoint matching the requested reminder time or target evening.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Concise task or assignment title' },
              subjectName: {
                type: Type.STRING,
                description:
                  'Academic subject such as Biology, Physics, Mathematics, Computer Science, Chemistry, Literature, or General',
              },
              dueDate: { type: Type.STRING, description: 'Final due date in YYYY-MM-DD' },
              targetCompletionDate: {
                type: Type.STRING,
                description: 'Target completion date in YYYY-MM-DD on or before dueDate',
              },
              priority: { type: Type.STRING, description: 'One of: high, medium, low' },
              recurrence: { type: Type.STRING, description: 'One of: none, weekly, biweekly' },
              notes: { type: Type.STRING, description: 'Brief context note' },
              checkpoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING, description: 'Short checkpoint alarm label' },
                    scheduledAt: {
                      type: Type.STRING,
                      description: 'ISO-8601 datetime string with timezone offset or Z',
                    },
                  },
                  required: ['label', 'scheduledAt'],
                },
              },
            },
            required: [
              'title',
              'subjectName',
              'dueDate',
              'targetCompletionDate',
              'priority',
              'recurrence',
              'notes',
              'checkpoints',
            ],
          },
        },
      }));

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const rawParsed = JSON.parse(rawText) as Record<string, unknown>;
      res.json(sanitizeParsedSchedule(rawParsed, instruction.trim()));
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/breakdown-task', async (req, res) => {
    try {
      const { title, subjectName, dueDate, targetCompletionDate, notes, todayYmd } = req.body as {
        title?: string;
        subjectName?: string;
        dueDate?: string;
        targetCompletionDate?: string;
        notes?: string;
        todayYmd?: string;
      };

      if (!title || !targetCompletionDate) {
        res.status(400).json({ error: 'Task title and targetCompletionDate are required.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets. Use Local Breakdown or configure your key.',
        });
        return;
      }

      const response = await generateWithFallback(ai, (model) => ({
        model,
        contents: `Break down this student assignment into 4–5 concrete prep milestones between ${todayYmd || 'today'} and ${targetCompletionDate} (due date: ${dueDate || targetCompletionDate}).\nSubject: ${subjectName || 'General'}\nTitle: ${title}\nNotes: ${notes || 'None'}`,
        config: {
          thinkingConfig: {
            thinkingLevel: model === PRIMARY_MODEL ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
          },
          systemInstruction:
            'Return 4 to 5 actionable student prep milestones in chronological order. Each milestone must have a clear action title and a targetDate (YYYY-MM-DD) on or before the task targetCompletionDate.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subtasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    targetDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
                  },
                  required: ['title', 'targetDate'],
                },
              },
            },
            required: ['subtasks'],
          },
        },
      }));

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty breakdown.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  // Ensure unknown /api/* routes always return JSON rather than HTML fallback
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyAlarm AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
