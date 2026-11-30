import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = Number(process.argv[portArgIndex + 1]);
    if (!Number.isNaN(parsed) && parsed > 0 && parsed !== 8080) return parsed;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT) || 8080;
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== 8080 && envPort !== nginxPort) {
    return envPort;
  }
  return 3000;
}

const PORT = resolveServerPort();
const distDir = path.resolve(__dirname, 'dist');
const isProd =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distDir, 'index.html')));

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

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
  for (let i = 0; i <= 10; i++) {
    const d = new Date(localWall.getTime() + i * 86_400_000);
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `+${i}d`;
    upcomingDays.push(`${label}=${weekdayNames[d.getUTCDay()].slice(0, 3)} ${ymdOf(d)}`);
  }

  return [
    `Local now: ${weekdayNames[localWall.getUTCDay()]} ${ymdOf(localWall)} ${localTime} (${offsetStr}), UTC=${new Date(baseMs).toISOString()}`,
    `Calendar: ${upcomingDays.join(', ')}`,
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

  if (status === 503 || status === 502 || status === 504 || /high demand|unavailable/i.test(message)) {
    return {
      status: 500,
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
      status: 400,
      message: 'Gemini API key issue detected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (/timed out/i.test(message)) {
    return {
      status: 500,
      message: 'AI scheduling took too long to respond. Please retry or click Quick Parse.',
    };
  }
  if (status === 403 || status === 502 || status === 503 || status === 504) {
    status = 500;
  }
  return { status, message };
}

function isTransientError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /\b(429|500|502|503|504)\b|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|timeout|timed out|ECONNRESET/i.test(
    raw
  );
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(
  promiseFactory: (signal: AbortSignal) => Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promiseFactory(controller.signal).then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(raw);
}

function extractQuotaCooldownMs(err: unknown): number {
  const raw = err instanceof Error ? err.message : String(err || '');
  const retrySecMatch = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (retrySecMatch) {
    const ms = Math.ceil(Number(retrySecMatch[1]) * 1000);
    return Math.min(Math.max(ms, 60_000), 24 * 60 * 60_000);
  }
  if (/PerDay|per day/i.test(raw)) {
    return 60 * 60_000;
  }
  return 60_000;
}

const modelQuotaCooldownUntil = new Map<string, number>();

async function generateWithFallback(
  ai: GoogleGenAI,
  paramsBuilder: (model: string, abortSignal: AbortSignal) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const apiKeyId = (process.env.GEMINI_API_KEY || '').trim().slice(-6) || 'default';
  const attempts = [
    { model: PRIMARY_MODEL, delayMs: 0, timeoutMs: 9000 },
    { model: FALLBACK_MODEL, delayMs: 250, timeoutMs: 8500 },
    { model: FALLBACK_MODEL, delayMs: 700, timeoutMs: 9500 },
    { model: FALLBACK_MODEL, delayMs: 1200, timeoutMs: 10500 },
  ];

  const now = Date.now();
  const quotaExhaustedModels = new Set<string>();
  let executedCount = 0;
  let lastErr: unknown;

  for (const attempt of attempts) {
    const cooldownKey = `${apiKeyId}:${attempt.model}`;
    const cooldownUntil = modelQuotaCooldownUntil.get(cooldownKey) || 0;
    if (quotaExhaustedModels.has(attempt.model) || cooldownUntil > now) {
      continue;
    }
    if (executedCount > 0 && attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    executedCount++;
    try {
      const response = await withTimeout(
        (signal) => ai.models.generateContent(paramsBuilder(attempt.model, signal)),
        attempt.timeoutMs,
        attempt.model
      );
      modelQuotaCooldownUntil.delete(cooldownKey);
      return response;
    } catch (err) {
      lastErr = err;
      if (isQuotaError(err)) {
        quotaExhaustedModels.add(attempt.model);
        modelQuotaCooldownUntil.set(cooldownKey, Date.now() + extractQuotaCooldownMs(err));
        continue;
      }
      if (!isTransientError(err)) {
        break;
      }
    }
  }
  throw lastErr;
}

function sanitizeParsedSchedule(
  raw: Record<string, unknown>,
  fallbackInstruction: string,
  tzOffsetMinutes: number
) {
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

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : fallbackInstruction.slice(0, 60);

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

  if (checkpoints.length === 0) {
    const offsetStr = formatOffsetLabel(tzOffsetMinutes);
    checkpoints.push({
      label: `${title} · Target check-in`,
      scheduledAt: `${targetCompletionDate}T18:00:00${offsetStr}`,
    });
  }

  return {
    title,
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
  app.use(express.json({ limit: '10mb' }));

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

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
        res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets. You can add it or use Quick Parse.',
        });
        return;
      }

      const refDate = referenceIso || new Date().toISOString();
      const tzMinutes = typeof timezoneOffsetMinutes === 'number' ? timezoneOffsetMinutes : 0;
      const calendarContext = buildLocalCalendarContext(refDate, tzMinutes);

      const response = await generateWithFallback(ai, (model, abortSignal) => ({
        model,
        contents: `${calendarContext}\n\nInstruction: "${instruction.trim()}"`,
        config: {
          abortSignal,
          ...(model === PRIMARY_MODEL
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          systemInstruction:
            'Parse the student instruction into one task and alarm checkpoints using the provided local calendar and timezone offset. Rules: (1) Expand multi-day and multi-time combinations into separate checkpoints (e.g., Friday and Saturday at 10 AM, 6 PM, 10 PM => 6 checkpoints). (2) For relative offsets ("in 5 minutes", "in 2 hours"), add that duration to Local now. (3) Format scheduledAt as ISO-8601 with the provided offset. (4) targetCompletionDate <= dueDate. (5) Always output at least 1 checkpoint.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subjectName: { type: Type.STRING },
              dueDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
              targetCompletionDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
              priority: { type: Type.STRING, description: 'high | medium | low' },
              recurrence: { type: Type.STRING, description: 'none | weekly | biweekly' },
              notes: { type: Type.STRING },
              checkpoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    scheduledAt: { type: Type.STRING },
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
        res.status(500).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const rawParsed = JSON.parse(rawText) as Record<string, unknown>;
      res.json(sanitizeParsedSchedule(rawParsed, instruction.trim(), tzMinutes));
    } catch (err: unknown) {
      console.error('[parse-schedule] AI error:', err);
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
        res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets. Use Local Breakdown or configure your key.',
        });
        return;
      }

      const response = await generateWithFallback(ai, (model, abortSignal) => ({
        model,
        contents: `Break down this student assignment into 4–5 concrete prep milestones between ${todayYmd || 'today'} and ${targetCompletionDate} (due date: ${dueDate || targetCompletionDate}).\nSubject: ${subjectName || 'General'}\nTitle: ${title}\nNotes: ${notes || 'None'}`,
        config: {
          abortSignal,
          ...(model === PRIMARY_MODEL
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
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
        res.status(500).json({ error: 'Gemini returned an empty breakdown.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      console.error('[breakdown-task] AI error:', err);
      const { status, message } = extractReadableError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/transcribe-audio', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({
          errorName: 'ValidationError',
          error: 'Recorded audio data is missing or empty.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(500).json({
          errorName: 'ConfigurationError',
          error:
            'GEMINI_API_KEY is not configured in Settings > Secrets for server-side audio transcription.',
        });
        return;
      }

      const cleanMime =
        typeof mimeType === 'string' && mimeType.trim()
          ? mimeType.split(';')[0].trim()
          : 'audio/webm';

      const audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64.trim(),
        },
      };

      const apiKeyId = (process.env.GEMINI_API_KEY || '').trim().slice(-6) || 'default';
      const transcribeModels = [TRANSCRIBE_MODEL, FALLBACK_MODEL];
      let responseText: string | undefined;
      let lastErr: unknown;

      for (const model of transcribeModels) {
        const cooldownKey = `${apiKeyId}:${model}`;
        if ((modelQuotaCooldownUntil.get(cooldownKey) || 0) > Date.now()) {
          continue;
        }
        try {
          const response = await withTimeout(
            (signal) =>
              ai.models.generateContent({
                model,
                contents: {
                  parts: [
                    audioPart,
                    {
                      text: 'Transcribe this spoken student task or schedule reminder accurately. Return only the spoken words as plain text.',
                    },
                  ],
                },
                config: {
                  abortSignal: signal,
                },
              }),
            15000,
            model
          );
          modelQuotaCooldownUntil.delete(cooldownKey);
          responseText = response.text?.trim();
          break;
        } catch (err) {
          lastErr = err;
          if (isQuotaError(err)) {
            modelQuotaCooldownUntil.set(cooldownKey, Date.now() + extractQuotaCooldownMs(err));
            continue;
          }
          if (!isTransientError(err)) {
            break;
          }
        }
      }

      if (responseText === undefined && lastErr) {
        throw lastErr;
      }

      res.json({ transcript: responseText || '' });
    } catch (err: unknown) {
      console.error('[transcribe-audio] AI error:', err);
      const { status, message } = extractReadableError(err);
      res.status(status).json({
        errorName: err instanceof Error ? err.name : 'TranscriptionError',
        error: message,
      });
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
