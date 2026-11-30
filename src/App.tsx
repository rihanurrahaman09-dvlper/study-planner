import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { BellRing, Info, Menu, Search } from 'lucide-react';
import type {
  AlarmCheckpoint,
  AlarmSettings,
  AppState,
  ParsedScheduleResult,
  StudyTask,
  StudyTemplate,
  Subject,
} from './types/study';
import {
  formatLocalDateYMD,
  generateLocalSubtaskBreakdown,
  parseNaturalLanguageSchedule,
} from './utils/nlParser';
import {
  applyReschedule,
  applySnooze,
  completeTaskAndGenerateRecurrence,
  findDueCheckpoint,
  instantiateTemplate,
  reconcileMissedCheckpoints,
} from './utils/scheduleEngine';
import {
  generateIcsCalendar,
  parseBackupJson,
  serializeBackupJson,
} from './utils/icsExport';
import { createInitialSeedState, STUDY_TEMPLATES } from './utils/seedData';
import {
  fireBrowserNotification,
  notifyElectronAlarm,
  playAlarmChime,
  requestBrowserNotificationPermission,
  startRepeatingAlarmLoop,
  stopRepeatingAlarmLoop,
} from './utils/alarmAudio';
import { Sidebar, type NavView } from './components/Sidebar';
import { QuickScheduleBar } from './components/QuickScheduleBar';
import { MissedAlarmsBanner } from './components/MissedAlarmsBanner';
import { TaskCard } from './components/TaskCard';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { CheckpointsView } from './components/CheckpointsView';
import { TemplatesView } from './components/TemplatesView';
import { AlarmModal } from './components/AlarmModal';
import { SettingsModal } from './components/SettingsModal';
import { VoiceDictationModal } from './components/VoiceDictationModal';

const STORAGE_KEY = 'studyalarm_ai_state_v1';

function loadInitialState(): AppState {
  const now = new Date();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && Array.isArray(parsed.tasks) && Array.isArray(parsed.checkpoints)) {
        return {
          ...parsed,
          checkpoints: reconcileMissedCheckpoints(parsed.checkpoints, now),
          lastActiveAt: now.toISOString(),
        };
      }
    }
  } catch {
    // Fallback to initial seed data if localStorage is corrupted
  }
  return createInitialSeedState(now);
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [ringingCheckpoint, setRingingCheckpoint] = useState<AlarmCheckpoint | null>(null);
  const [alarmSoundPlaying, setAlarmSoundPlaying] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [lastCreatedNotice, setLastCreatedNotice] = useState<string | null>(null);
  const [breakingDownTaskId, setBreakingDownTaskId] = useState<string | null>(null);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  );
  const [notificationStatus, setNotificationStatus] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  // Persist to localStorage on every state update
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state, lastActiveAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Manage repeating alarm chime loop whenever modal is active and unmuted
  useEffect(() => {
    if (!ringingCheckpoint || !alarmSoundPlaying) {
      stopRepeatingAlarmLoop();
      return;
    }
    const stopLoop = startRepeatingAlarmLoop(state.settings.chimeStyle, 4500, (blocked) => {
      setAutoplayBlocked(blocked);
    });
    return () => {
      stopLoop();
    };
  }, [ringingCheckpoint?.id, alarmSoundPlaying, state.settings.chimeStyle]);

  // Live clock & alarm polling every 5 seconds
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClockText(now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));

      if (!ringingCheckpoint) {
        const due = findDueCheckpoint(state.checkpoints, now);
        if (due) {
          setState((prev) => ({
            ...prev,
            checkpoints: prev.checkpoints.map((c) =>
              c.id === due.id ? { ...c, status: 'triggered' } : c
            ),
          }));
          const triggeredCp = { ...due, status: 'triggered' as const };
          setRingingCheckpoint(triggeredCp);
          setAutoplayBlocked(false);
          setAlarmSoundPlaying(state.settings.soundEnabled);

          const taskTitle = state.tasks.find((t) => t.id === due.taskId)?.title || 'StudyAlarm Reminder';
          const ipcTitle = `StudyAlarm: ${taskTitle}`;
          const ipcBody = due.label;
          notifyElectronAlarm({ title: ipcTitle, body: ipcBody });

          if (state.settings.browserNotificationsEnabled) {
            fireBrowserNotification(ipcTitle, ipcBody);
          }
        }
      }
    };

    const interval = window.setInterval(tick, 5000);
    return () => window.clearInterval(interval);
  }, [state.checkpoints, state.tasks, state.settings, ringingCheckpoint]);

  const subjectMap = useMemo(
    () => new Map(state.subjects.map((s) => [s.id, s])),
    [state.subjects]
  );

  const commitParsedSchedule = (parsed: ParsedScheduleResult) => {
    setState((prev) => {
      let subject = prev.subjects.find(
        (s) => s.name.toLowerCase() === parsed.subjectName.toLowerCase()
      );
      let nextSubjects = prev.subjects;
      if (!subject) {
        subject = {
          id: `subj-${Date.now()}`,
          name: parsed.subjectName || 'General',
          colorHex: '#0F766E',
        };
        nextSubjects = [...prev.subjects, subject];
      }

      const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTask: StudyTask = {
        id: taskId,
        title: parsed.title,
        subjectId: subject.id,
        dueDate: parsed.dueDate,
        targetCompletionDate: parsed.targetCompletionDate,
        priority: parsed.priority,
        status: 'pending',
        recurrence: parsed.recurrence,
        notes: parsed.notes,
        subtasks: [],
        createdAt: new Date().toISOString(),
      };

      const nowMs = Date.now();
      const newCheckpoints: AlarmCheckpoint[] = parsed.checkpoints.map((cp, idx) => {
        const ts = new Date(cp.scheduledAt).getTime();
        return {
          id: `cp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          taskId,
          label: cp.label,
          scheduledAt: cp.scheduledAt,
          status: !Number.isNaN(ts) && ts < nowMs - 30_000 ? 'missed' : 'scheduled',
          snoozeCount: 0,
        };
      });

      return {
        ...prev,
        subjects: nextSubjects,
        tasks: [newTask, ...prev.tasks],
        checkpoints: [...prev.checkpoints, ...newCheckpoints],
      };
    });

    setLastCreatedNotice(
      `Scheduled "${parsed.title}" (${parsed.subjectName}) with ${parsed.checkpoints.length} alarm ${
        parsed.checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'
      }.`
    );
  };

  const parseApiResponse = async <T,>(response: Response, fallbackError: string): Promise<T> => {
    const rawText = await response.text();
    let parsed: (T & { error?: string }) | null = null;
    try {
      if (rawText.trim()) {
        parsed = JSON.parse(rawText) as T & { error?: string };
      }
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      if (parsed?.error) {
        throw new Error(parsed.error);
      }
      if (response.status === 404) {
        throw new Error(
          'AI backend route was not found on this host (HTTP 404). Make sure the server is running or use Quick Parse.'
        );
      }
      throw new Error(
        `AI server unavailable (HTTP ${response.status}). Please try again or use Quick Parse.`
      );
    }

    if (!parsed) {
      throw new Error(fallbackError);
    }

    return parsed;
  };

  const handleScheduleAi = async (instruction: string): Promise<boolean> => {
    setIsParsing(true);
    setParseError(null);
    setLastCreatedNotice(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 38000);
    try {
      const response = await fetch('/api/parse-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          instruction,
          referenceIso: new Date().toISOString(),
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
        }),
      });
      const data = await parseApiResponse<ParsedScheduleResult>(
        response,
        'AI response was not valid JSON. Please try Quick Parse.'
      );
      commitParsedSchedule(data);
      return true;
    } catch (err: unknown) {
      if (err instanceof Error && /404|not found/i.test(err.message)) {
        try {
          const parsed = parseNaturalLanguageSchedule(instruction, new Date());
          commitParsedSchedule(parsed);
          setLastCreatedNotice(
            `Scheduled "${parsed.title}" (${parsed.subjectName}) with ${parsed.checkpoints.length} alarm ${
              parsed.checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'
            } (Quick Parse mode).`
          );
          return true;
        } catch (localErr) {
          console.warn('Local parser fallback error:', localErr);
        }
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setParseError('AI request timed out. Please retry or click Run Quick Parse.');
      } else {
        setParseError(err instanceof Error ? err.message : 'AI scheduling failed.');
      }
      return false;
    } finally {
      window.clearTimeout(timeoutId);
      setIsParsing(false);
    }
  };

  const handleScheduleLocal = (instruction: string) => {
    setParseError(null);
    setLastCreatedNotice(null);
    try {
      const parsed = parseNaturalLanguageSchedule(instruction, new Date());
      commitParsedSchedule(parsed);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Could not parse instruction.');
    }
  };

  const handleBreakdownAi = async (taskId: string) => {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const subjectName = subjectMap.get(task.subjectId)?.name || 'General';
    setBreakingDownTaskId(taskId);
    setBreakdownError(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 38000);
    try {
      const response = await fetch('/api/breakdown-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          title: task.title,
          subjectName,
          dueDate: task.dueDate,
          targetCompletionDate: task.targetCompletionDate,
          notes: task.notes,
          todayYmd: formatLocalDateYMD(new Date()),
        }),
      });
      const data = await parseApiResponse<{
        subtasks?: Array<{ title: string; targetDate: string }>;
      }>(response, 'AI breakdown response was invalid. Try Local Breakdown.');
      const steps = Array.isArray(data.subtasks) ? data.subtasks : [];
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                subtasks: steps.map((s, idx) => ({
                  id: `sub-${Date.now()}-${idx}`,
                  title: s.title,
                  targetDate: s.targetDate || t.targetCompletionDate,
                  completed: false,
                })),
              }
            : t
        ),
      }));
      setSelectedTaskId(taskId);
    } catch (err: unknown) {
      if (err instanceof Error && /404|not found/i.test(err.message)) {
        const steps = generateLocalSubtaskBreakdown(task.title, task.targetCompletionDate, new Date());
        setState((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: steps } : t)),
        }));
        setBreakdownError(null);
        setSelectedTaskId(taskId);
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setBreakdownError('AI breakdown timed out. Please retry or use Local Breakdown.');
      } else {
        setBreakdownError(err instanceof Error ? err.message : 'AI breakdown unavailable.');
      }
      setSelectedTaskId(taskId);
    } finally {
      window.clearTimeout(timeoutId);
      setBreakingDownTaskId(null);
    }
  };

  const handleBreakdownLocal = (taskId: string) => {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    setBreakdownError(null);
    const steps = generateLocalSubtaskBreakdown(task.title, task.targetCompletionDate, new Date());
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: steps } : t)),
    }));
  };

  const handleToggleTaskComplete = (taskId: string) => {
    setState((prev) => {
      const target = prev.tasks.find((t) => t.id === taskId);
      if (!target) return prev;

      if (target.status === 'completed') {
        return {
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId ? { ...t, status: 'pending', completedAt: undefined } : t
          ),
        };
      }

      const { updatedTask, updatedCheckpoints, nextTask, nextCheckpoints } =
        completeTaskAndGenerateRecurrence(target, prev.checkpoints, new Date());

      const nextTasks = prev.tasks.map((t) => (t.id === taskId ? updatedTask : t));
      if (nextTask) nextTasks.unshift(nextTask);

      return {
        ...prev,
        tasks: nextTasks,
        checkpoints: [...updatedCheckpoints, ...nextCheckpoints],
      };
    });
  };

  const handleDeleteTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
      checkpoints: prev.checkpoints.filter((cp) => cp.taskId !== taskId),
    }));
    if (selectedTaskId === taskId) setSelectedTaskId(null);
  };

  const handleTriggerAlarm = (cp: AlarmCheckpoint) => {
    setRingingCheckpoint({ ...cp, status: 'triggered' });
    setAutoplayBlocked(false);
    setAlarmSoundPlaying(state.settings.soundEnabled);

    const taskTitle = state.tasks.find((t) => t.id === cp.taskId)?.title || 'StudyAlarm Reminder';
    const ipcTitle = `StudyAlarm: ${taskTitle}`;
    const ipcBody = cp.label;
    notifyElectronAlarm({ title: ipcTitle, body: ipcBody });

    if (state.settings.browserNotificationsEnabled) {
      fireBrowserNotification(ipcTitle, ipcBody);
    }
  };

  const handleTestAlarm = () => {
    const candidate =
      upcomingCheckpoints[0] ||
      missedCheckpoints[0] || {
        id: 'test-alarm-preview',
        taskId: state.tasks[0]?.id || '',
        label: state.tasks[0]
          ? `${state.tasks[0].title} · Preview alarm check`
          : 'Study session focus checkpoint',
        scheduledAt: new Date().toISOString(),
        status: 'triggered' as const,
        snoozeCount: 0,
      };
    handleTriggerAlarm(candidate);
  };

  const handleStopAlarmSound = () => {
    stopRepeatingAlarmLoop();
    setAlarmSoundPlaying(false);
  };

  const handleResumeAlarmSound = () => {
    setAutoplayBlocked(false);
    setAlarmSoundPlaying(true);
  };

  const handleSnoozeCheckpoint = (checkpointId: string, minutes: number) => {
    stopRepeatingAlarmLoop();
    setAlarmSoundPlaying(false);
    if (checkpointId === 'test-alarm-preview') {
      setRingingCheckpoint(null);
      return;
    }
    setState((prev) => ({
      ...prev,
      checkpoints: prev.checkpoints.map((cp) =>
        cp.id === checkpointId ? applySnooze(cp, minutes, new Date()) : cp
      ),
    }));
    if (ringingCheckpoint?.id === checkpointId) {
      setRingingCheckpoint(null);
    }
  };

  const handleCompleteCheckpoint = (checkpointId: string) => {
    stopRepeatingAlarmLoop();
    setAlarmSoundPlaying(false);
    if (checkpointId === 'test-alarm-preview') {
      setRingingCheckpoint(null);
      return;
    }
    setState((prev) => ({
      ...prev,
      checkpoints: prev.checkpoints.map((cp) =>
        cp.id === checkpointId ? { ...cp, status: 'completed' } : cp
      ),
    }));
    if (ringingCheckpoint?.id === checkpointId) {
      setRingingCheckpoint(null);
    }
  };

  const handleRescheduleCheckpoint = (checkpointId: string, newIsoDateTime: string) => {
    stopRepeatingAlarmLoop();
    setAlarmSoundPlaying(false);
    if (checkpointId === 'test-alarm-preview') {
      setRingingCheckpoint(null);
      return;
    }
    setState((prev) => ({
      ...prev,
      checkpoints: prev.checkpoints.map((cp) =>
        cp.id === checkpointId ? applyReschedule(cp, newIsoDateTime) : cp
      ),
    }));
    if (ringingCheckpoint?.id === checkpointId) {
      setRingingCheckpoint(null);
    }
  };

  const handleDismissAlarm = (checkpointId: string) => {
    stopRepeatingAlarmLoop();
    setAlarmSoundPlaying(false);
    if (checkpointId !== 'test-alarm-preview') {
      setState((prev) => ({
        ...prev,
        checkpoints: prev.checkpoints.map((cp) =>
          cp.id === checkpointId ? { ...cp, status: 'dismissed' } : cp
        ),
      }));
    }
    setRingingCheckpoint(null);
  };

  const handleExportIcs = () => {
    const ics = generateIcsCalendar(state.tasks, state.checkpoints, state.subjects);
    downloadFile('studyalarm-schedule.ics', ics, 'text/calendar;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = serializeBackupJson(state);
    downloadFile('studyalarm-backup.json', json, 'application/json;charset=utf-8');
  };

  const handleImportJson = (rawText: string) => {
    const restored = parseBackupJson(rawText);
    setState({
      ...restored,
      checkpoints: reconcileMissedCheckpoints(restored.checkpoints, new Date()),
    });
  };

  const handleRequestNotifications = async () => {
    const result = await requestBrowserNotificationPermission();
    setNotificationStatus(result);
    if (result === 'granted') {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, browserNotificationsEnabled: true },
      }));
    }
  };

  const handleApplyTemplate = (
    template: StudyTemplate,
    subjectId: string,
    dueDate: string,
    customTitle: string
  ) => {
    const { task, checkpoints } = instantiateTemplate(
      template,
      subjectId,
      dueDate,
      customTitle,
      new Date()
    );
    setState((prev) => ({
      ...prev,
      tasks: [task, ...prev.tasks],
      checkpoints: [...prev.checkpoints, ...checkpoints],
    }));
    setLastCreatedNotice(
      `Created "${task.title}" from template with ${task.subtasks.length} milestones and ${checkpoints.length} alarms.`
    );
    setActiveView('overview');
  };

  const handleAddSubject = (name: string, colorHex: string) => {
    const exists = state.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase());
    if (exists) return;
    const newSubj: Subject = {
      id: `subj-${Date.now()}`,
      name,
      colorHex,
    };
    setState((prev) => ({ ...prev, subjects: [...prev.subjects, newSubj] }));
  };

  // Filtered datasets
  const todayYmd = formatLocalDateYMD(new Date());

  const taskCountBySubject = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of state.tasks) {
      if (t.status !== 'completed') {
        counts[t.subjectId] = (counts[t.subjectId] || 0) + 1;
      }
    }
    return counts;
  }, [state.tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.tasks
      .filter((t) => {
        if (selectedSubjectId !== 'all' && t.subjectId !== selectedSubjectId) return false;
        if (statusFilter === 'active' && t.status === 'completed') return false;
        if (statusFilter === 'completed' && t.status !== 'completed') return false;
        if (q) {
          const subjName = subjectMap.get(t.subjectId)?.name.toLowerCase() || '';
          return (
            t.title.toLowerCase().includes(q) ||
            t.notes.toLowerCase().includes(q) ||
            subjName.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.targetCompletionDate.localeCompare(b.targetCompletionDate));
  }, [state.tasks, selectedSubjectId, statusFilter, searchQuery, subjectMap]);

  const dueSoonTasks = useMemo(() => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);
    const cutoff = formatLocalDateYMD(sevenDaysOut);
    return filteredTasks.filter(
      (t) => t.status !== 'completed' && t.targetCompletionDate <= cutoff
    );
  }, [filteredTasks]);

  const missedCheckpoints = useMemo(
    () =>
      state.checkpoints
        .filter((cp) => cp.status === 'missed')
        .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()),
    [state.checkpoints]
  );

  const upcomingCheckpoints = useMemo(() => {
    return state.checkpoints
      .filter((cp) => {
        if (cp.status !== 'scheduled' && cp.status !== 'snoozed') return false;
        if (selectedSubjectId !== 'all') {
          const task = state.tasks.find((t) => t.id === cp.taskId);
          if (!task || task.subjectId !== selectedSubjectId) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  }, [state.checkpoints, state.tasks, selectedSubjectId]);

  const todaysCheckpoints = useMemo(
    () =>
      upcomingCheckpoints.filter(
        (cp) => formatLocalDateYMD(new Date(cp.scheduledAt)) === todayYmd
      ),
    [upcomingCheckpoints, todayYmd]
  );

  const futureDaysCheckpoints = useMemo(
    () =>
      upcomingCheckpoints.filter(
        (cp) => formatLocalDateYMD(new Date(cp.scheduledAt)) > todayYmd
      ),
    [upcomingCheckpoints, todayYmd]
  );

  const selectedTask = useMemo(
    () => state.tasks.find((t) => t.id === selectedTaskId) || null,
    [state.tasks, selectedTaskId]
  );

  const viewTitleMap: Record<NavView, string> = {
    overview: 'Today & Due Soon',
    checkpoints: 'Upcoming Checkpoints',
    tasks: 'All Tasks',
    templates: 'Templates & Recurring',
  };

  const activeSubjectName =
    selectedSubjectId === 'all'
      ? 'All Subjects'
      : subjectMap.get(selectedSubjectId)?.name || 'Subject';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex text-slate-900">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          subjects={state.subjects}
          selectedSubjectId={selectedSubjectId}
          onSelectSubject={setSelectedSubjectId}
          onAddSubject={handleAddSubject}
          taskCountBySubject={taskCountBySubject}
          counts={{
            todayAlarms: todaysCheckpoints.length + missedCheckpoints.length,
            upcomingCheckpoints: upcomingCheckpoints.length,
            activeTasks: state.tasks.filter((t) => t.status !== 'completed').length,
          }}
          onExportIcs={handleExportIcs}
          onOpenSettings={() => setSettingsOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 hidden sm:inline">StudyAlarm AI</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">
                {viewTitleMap[activeView]}
              </h1>
              {selectedSubjectId !== 'all' && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    /
                  </span>
                  <span className="text-slate-600 truncate">{activeSubjectName}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono text-xs text-slate-500 tabular-nums">
              {clockText}
            </span>
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={handleTestAlarm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 transition-colors shadow-xs whitespace-nowrap shrink-0"
            >
              <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Alarm</span>
            </motion.button>
          </div>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          <QuickScheduleBar
            onScheduleAi={handleScheduleAi}
            onScheduleLocal={handleScheduleLocal}
            isParsing={isParsing}
            parseError={parseError}
            onDismissError={() => setParseError(null)}
            lastCreatedNotice={lastCreatedNotice}
            onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
          />

          <MissedAlarmsBanner
            missedCheckpoints={missedCheckpoints}
            tasks={state.tasks}
            subjects={state.subjects}
            onTriggerNow={handleTriggerAlarm}
            onSnooze={handleSnoozeCheckpoint}
            onComplete={handleCompleteCheckpoint}
          />

          <AnimatePresence mode="wait">
            {activeView === 'overview' && (
              <motion.div
                key="view-overview"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                <CheckpointsView
                  title="Today's Alarms"
                  emptyText="No remaining alarms scheduled for today."
                  checkpoints={todaysCheckpoints}
                  tasks={state.tasks}
                  subjects={state.subjects}
                  onTriggerNow={handleTriggerAlarm}
                  onSnooze={handleSnoozeCheckpoint}
                  onComplete={handleCompleteCheckpoint}
                  onDelete={(id) =>
                    setState((prev) => ({
                      ...prev,
                      checkpoints: prev.checkpoints.filter((c) => c.id !== id),
                    }))
                  }
                  onSelectTask={(id) => setSelectedTaskId(id)}
                />

                <section aria-label="Due soon tasks" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      Due This Week (Next 7 Days)
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveView('tasks')}
                      className="text-xs font-medium text-indigo-700 hover:underline whitespace-nowrap"
                    >
                      View all tasks ({state.tasks.filter((t) => t.status !== 'completed').length})
                    </button>
                  </div>

                  {dueSoonTasks.length === 0 ? (
                    <div className="bg-white border border-slate-200/80 rounded-2xl p-6 text-sm text-slate-500">
                      No tasks due in the next 7 days for {activeSubjectName}. Type a natural-language
                      schedule above to add one.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <AnimatePresence initial={false}>
                        {dueSoonTasks.map((task) => (
                          <TaskCard
                            key={task.id}
                            task={task}
                            subject={subjectMap.get(task.subjectId)}
                            checkpoints={state.checkpoints.filter((c) => c.taskId === task.id)}
                            onToggleComplete={handleToggleTaskComplete}
                            onSelectTask={(id) => setSelectedTaskId(id)}
                            onBreakdownAi={handleBreakdownAi}
                            onDeleteTask={handleDeleteTask}
                            isBreakingDown={breakingDownTaskId === task.id}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  )}
                </section>

                <CheckpointsView
                  title="Upcoming Checkpoints"
                  emptyText="No upcoming alarm checkpoints scheduled beyond today."
                  checkpoints={futureDaysCheckpoints.slice(0, 12)}
                  tasks={state.tasks}
                  subjects={state.subjects}
                  onTriggerNow={handleTriggerAlarm}
                  onSnooze={handleSnoozeCheckpoint}
                  onComplete={handleCompleteCheckpoint}
                  onDelete={(id) =>
                    setState((prev) => ({
                      ...prev,
                      checkpoints: prev.checkpoints.filter((c) => c.id !== id),
                    }))
                  }
                  onSelectTask={(id) => setSelectedTaskId(id)}
                />
              </motion.div>
            )}

            {activeView === 'checkpoints' && (
              <motion.div
                key="view-checkpoints"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <CheckpointsView
                  title="All Upcoming Checkpoints"
                  emptyText="No scheduled or snoozed alarm checkpoints found."
                  checkpoints={upcomingCheckpoints}
                  tasks={state.tasks}
                  subjects={state.subjects}
                  onTriggerNow={handleTriggerAlarm}
                  onSnooze={handleSnoozeCheckpoint}
                  onComplete={handleCompleteCheckpoint}
                  onDelete={(id) =>
                    setState((prev) => ({
                      ...prev,
                      checkpoints: prev.checkpoints.filter((c) => c.id !== id),
                    }))
                  }
                  onSelectTask={(id) => setSelectedTaskId(id)}
                />
              </motion.div>
            )}

            {activeView === 'tasks' && (
              <motion.section
                key="view-tasks"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                aria-label="All tasks"
                className="space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <label htmlFor="task-search-input" className="sr-only">
                      Search tasks
                    </label>
                    <input
                      id="task-search-input"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by title, subject, or note..."
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200/80 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500"
                    />
                  </div>

                  <div
                    role="group"
                    aria-label="Task status filter"
                    className="inline-flex items-center gap-1 p-1 bg-slate-200/60 rounded-xl self-start"
                  >
                    {(['active', 'completed', 'all'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setStatusFilter(tab)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap ${
                          statusFilter === tab
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTasks.length === 0 ? (
                  <div className="bg-white border border-slate-200/80 rounded-2xl p-8 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-800">No matching tasks found</p>
                    <p className="text-xs text-slate-500">
                      Try clearing your search or schedule a new assignment above.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <AnimatePresence initial={false}>
                      {filteredTasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          subject={subjectMap.get(task.subjectId)}
                          checkpoints={state.checkpoints.filter((c) => c.taskId === task.id)}
                          onToggleComplete={handleToggleTaskComplete}
                          onSelectTask={(id) => setSelectedTaskId(id)}
                          onBreakdownAi={handleBreakdownAi}
                          onDeleteTask={handleDeleteTask}
                          isBreakingDown={breakingDownTaskId === task.id}
                        />
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </motion.section>
            )}

            {activeView === 'templates' && (
              <motion.div
                key="view-templates"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <TemplatesView
                  templates={STUDY_TEMPLATES}
                  subjects={state.subjects}
                  onApplyTemplate={handleApplyTemplate}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <footer className="pt-4 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>
                Browser tabs trigger alarms while open; export{' '}
                <button
                  type="button"
                  onClick={handleExportIcs}
                  className="font-mono text-indigo-700 hover:underline"
                >
                  .ics
                </button>{' '}
                for OS/calendar wake-up alerts when offline.
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="text-slate-600 hover:text-slate-900 hover:underline self-start sm:self-auto whitespace-nowrap"
            >
              Backup & Alarm Preferences
            </button>
          </footer>
        </main>
      </div>

      <TaskDetailDrawer
        task={selectedTask}
        subjects={state.subjects}
        checkpoints={state.checkpoints}
        onClose={() => {
          setSelectedTaskId(null);
          setBreakdownError(null);
        }}
        onUpdateTask={(updated) =>
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === updated.id ? updated : t)),
          }))
        }
        onToggleSubtask={(taskId, subtaskId) =>
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    subtasks: t.subtasks.map((s) =>
                      s.id === subtaskId ? { ...s, completed: !s.completed } : s
                    ),
                  }
                : t
            ),
          }))
        }
        onAddSubtask={(taskId, title, targetDate) =>
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    subtasks: [
                      ...t.subtasks,
                      {
                        id: `sub-${Date.now()}`,
                        title,
                        targetDate,
                        completed: false,
                      },
                    ],
                  }
                : t
            ),
          }))
        }
        onDeleteSubtask={(taskId, subtaskId) =>
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    subtasks: t.subtasks.filter((s) => s.id !== subtaskId),
                  }
                : t
            ),
          }))
        }
        onBreakdownAi={handleBreakdownAi}
        onBreakdownLocal={handleBreakdownLocal}
        isBreakingDown={breakingDownTaskId === selectedTask?.id}
        breakdownError={breakdownError}
        onAddCheckpoint={(taskId, label, scheduledAtIso) =>
          setState((prev) => ({
            ...prev,
            checkpoints: [
              ...prev.checkpoints,
              {
                id: `cp-${Date.now()}`,
                taskId,
                label,
                scheduledAt: scheduledAtIso,
                status: 'scheduled',
                snoozeCount: 0,
              },
            ],
          }))
        }
        onDeleteCheckpoint={(cpId) =>
          setState((prev) => ({
            ...prev,
            checkpoints: prev.checkpoints.filter((c) => c.id !== cpId),
          }))
        }
        onTriggerCheckpoint={handleTriggerAlarm}
      />

      <AlarmModal
        checkpoint={ringingCheckpoint}
        task={state.tasks.find((t) => t.id === ringingCheckpoint?.taskId)}
        subject={
          ringingCheckpoint
            ? subjectMap.get(
                state.tasks.find((t) => t.id === ringingCheckpoint.taskId)?.subjectId || ''
              )
            : undefined
        }
        soundPlaying={alarmSoundPlaying}
        autoplayBlocked={autoplayBlocked}
        onStopSound={handleStopAlarmSound}
        onResumeSound={handleResumeAlarmSound}
        onSnooze={handleSnoozeCheckpoint}
        onComplete={handleCompleteCheckpoint}
        onReschedule={handleRescheduleCheckpoint}
        onDismiss={handleDismissAlarm}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={state.settings}
        onUpdateSettings={(nextSettings: AlarmSettings) =>
          setState((prev) => ({ ...prev, settings: nextSettings }))
        }
        onPreviewChime={(style) => playAlarmChime(style)}
        onRequestNotifications={handleRequestNotifications}
        notificationStatus={notificationStatus}
        onExportIcs={handleExportIcs}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
      />

      <VoiceDictationModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        onConfirmSchedule={(parsed) => commitParsedSchedule(parsed)}
      />
    </div>
    </MotionConfig>
  );
}
