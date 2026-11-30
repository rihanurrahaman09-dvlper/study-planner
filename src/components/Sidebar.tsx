import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CalendarDays,
  CheckSquare,
  Clock,
  Download,
  Layers,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import type { Subject } from '../types/study';

export type NavView = 'overview' | 'checkpoints' | 'tasks' | 'templates';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  subjects: Subject[];
  selectedSubjectId: string | 'all';
  onSelectSubject: (subjectId: string | 'all') => void;
  onAddSubject: (name: string, colorHex: string) => void;
  taskCountBySubject: Record<string, number>;
  counts: {
    todayAlarms: number;
    upcomingCheckpoints: number;
    activeTasks: number;
  };
  onExportIcs: () => void;
  onOpenSettings: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SWATCH_COLORS = ['#15803D', '#1D4ED8', '#B45309', '#4338CA', '#0F766E', '#BE123C'];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  subjects,
  selectedSubjectId,
  onSelectSubject,
  onAddSubject,
  taskCountBySubject,
  counts,
  onExportIcs,
  onOpenSettings,
  mobileOpen,
  onCloseMobile,
}) => {
  const [addingSubject, setAddingSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectColor, setNewSubjectColor] = useState(SWATCH_COLORS[0]);

  const handleCreateSubject = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSubjectName.trim();
    if (!trimmed) return;
    onAddSubject(trimmed, newSubjectColor);
    setNewSubjectName('');
    setAddingSubject(false);
  };

  const navItems: { id: NavView; label: string; count?: number; icon: React.ReactNode }[] = [
    {
      id: 'overview',
      label: 'Today & Due Soon',
      count: counts.todayAlarms,
      icon: <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'checkpoints',
      label: 'Upcoming Checkpoints',
      count: counts.upcomingCheckpoints,
      icon: <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'tasks',
      label: 'All Tasks',
      count: counts.activeTasks,
      icon: <CheckSquare className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'templates',
      label: 'Templates & Recurring',
      icon: <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  const totalActive = Object.values(taskCountBySubject).reduce((a, b) => a + b, 0);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white/95 backdrop-blur-sm border-r border-slate-200/80 w-64 select-none">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/70">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-700 to-indigo-600 text-white flex items-center justify-center shadow-xs">
            <CalendarDays className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-semibold text-base tracking-tight text-slate-900 whitespace-nowrap">
            StudyAlarm AI
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Workspace Views" className="px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={`relative w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'text-indigo-900'
                  : 'text-slate-600 hover:bg-slate-100/70 hover:text-slate-900'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="sidebar-active-bg"
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0 bg-indigo-50/90 rounded-xl -z-0"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5 truncate">
                <span className={active ? 'text-indigo-700' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`relative z-10 font-mono text-xs tabular-nums ${
                    active ? 'text-indigo-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-3 py-3 border-t border-slate-200/70 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between px-2 mb-2">
          <span className="text-xs font-semibold text-slate-500 tracking-wide">Subjects</span>
          <button
            type="button"
            onClick={() => setAddingSubject((v) => !v)}
            aria-label="Add subject"
            className="p-1 rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <AnimatePresence initial={false}>
          {addingSubject && (
            <motion.form
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleCreateSubject}
              className="mb-3 px-2 space-y-2"
            >
              <label htmlFor="new-subject-input" className="sr-only">
                New subject name
              </label>
              <input
                id="new-subject-input"
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="Course name..."
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-500"
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {SWATCH_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => setNewSubjectColor(hex)}
                      className={`w-4 h-4 rounded-sm transition-transform ${
                        newSubjectColor === hex
                          ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="px-2.5 py-1 text-xs font-medium bg-indigo-700 text-white rounded-md hover:bg-indigo-800 whitespace-nowrap"
                >
                  Add
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onSelectSubject('all');
              onCloseMobile();
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-colors ${
              selectedSubjectId === 'all'
                ? 'bg-slate-100/90 text-slate-900 font-medium'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="truncate">All Subjects</span>
            <span className="font-mono text-xs text-slate-400 tabular-nums">{totalActive}</span>
          </button>

          {subjects.map((subject) => {
            const isSelected = selectedSubjectId === subject.id;
            const count = taskCountBySubject[subject.id] || 0;
            return (
              <button
                key={subject.id}
                type="button"
                onClick={() => {
                  onSelectSubject(subject.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition-colors ${
                  isSelected
                    ? 'bg-slate-100/90 text-slate-900 font-medium'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: subject.colorHex }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{subject.name}</span>
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 border-t border-slate-200/70 space-y-1">
        <button
          type="button"
          onClick={onExportIcs}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 transition-colors whitespace-nowrap"
        >
          <Download className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span>Export .ics Calendar</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 transition-colors whitespace-nowrap"
        >
          <Settings className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span>Settings & Backup</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-50 h-full"
            >
              {sidebarContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
