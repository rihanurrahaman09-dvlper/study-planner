import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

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
            'GEMINI_API_KEY is not configured in Settings > Secrets. You can add it or use the Local Rule Parser.',
        });
        return;
      }

      const refDate = referenceIso || new Date().toISOString();
      const tzMinutes = typeof timezoneOffsetMinutes === 'number' ? timezoneOffsetMinutes : 0;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Current reference UTC timestamp: ${refDate} (user local timezone offset minutes from UTC: ${tzMinutes}).\nStudent instruction: "${instruction.trim()}"`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are a precise academic schedule parser. Extract one main student task (title, subjectName, dueDate YYYY-MM-DD, targetCompletionDate YYYY-MM-DD, priority high|medium|low, recurrence none|weekly|biweekly, notes) and an array of specific reminder alarm checkpoints. When the student mentions multiple days and multiple times (e.g. "Friday and Saturday at 10 AM, 6 PM, and 10 PM"), generate every day×time combination as separate checkpoints with exact ISO-8601 timestamps preserving the user local offset. Ensure targetCompletionDate is on or before dueDate.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Concise task or assignment title' },
              subjectName: {
                type: Type.STRING,
                description: 'Academic subject such as Biology, Physics, Mathematics, Computer Science, Chemistry, or General',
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
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ...parsed, parserSource: 'ai' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to parse schedule with AI.';
      res.status(500).json({ error: message });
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

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Break down this student assignment into 4–5 concrete prep milestones between ${todayYmd || 'today'} and ${targetCompletionDate} (due date: ${dueDate || targetCompletionDate}).\nSubject: ${subjectName || 'General'}\nTitle: ${title}\nNotes: ${notes || 'None'}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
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
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty breakdown.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to generate breakdown.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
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
