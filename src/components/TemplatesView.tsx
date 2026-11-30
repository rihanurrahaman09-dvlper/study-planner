import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarPlus, Repeat } from 'lucide-react';
import type { StudyTemplate, Subject } from '../types/study';
import { addDays, formatLocalDateYMD } from '../utils/nlParser';

interface TemplatesViewProps {
  templates: StudyTemplate[];
  subjects: Subject[];
  onApplyTemplate: (template: StudyTemplate, subjectId: string, dueDate: string, customTitle: string) => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  subjects,
  onApplyTemplate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || '');
  const [dueDate, setDueDate] = useState(formatLocalDateYMD(addDays(new Date(), 4)));

  const openTemplateSetup = (tpl: StudyTemplate) => {
    const matchedSubject =
      subjects.find((s) => s.name.toLowerCase() === tpl.defaultSubjectName.toLowerCase()) ||
      subjects[0];
    setSelectedTemplateId(tpl.id);
    setCustomTitle(tpl.name);
    setSubjectId(matchedSubject?.id || '');
    setDueDate(formatLocalDateYMD(addDays(new Date(), 4)));
  };

  const handleSubmit = (e: React.FormEvent, tpl: StudyTemplate) => {
    e.preventDefault();
    if (!dueDate || !subjectId) return;
    onApplyTemplate(tpl, subjectId, dueDate, customTitle.trim() || tpl.name);
    setSelectedTemplateId(null);
  };

  return (
    <section aria-label="Reusable study templates" className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">
          Exam, Lab & Recurring Templates
        </h2>
        <p className="text-sm text-slate-500">
          Start with structured prep milestones and multi-day alarm checkpoints in one click.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {templates.map((tpl, idx) => {
          const isOpen = selectedTemplateId === tpl.id;
          return (
            <motion.div
              key={tpl.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              whileHover={{ y: -2 }}
              className="bg-white border border-slate-200/80 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_8px_24px_-10px_rgba(15,23,42,0.1)] transition-shadow"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                  <span>{tpl.defaultSubjectName}</span>
                  <span className="font-mono tabular-nums">
                    {tpl.subtaskSteps.length} steps · {tpl.checkpointOffsets.length} alarms
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <span>{tpl.name}</span>
                  {tpl.category === 'assignment' && (
                    <Repeat className="w-3.5 h-3.5 text-indigo-700" aria-label="Recurring weekly" />
                  )}
                </h3>
                <p className="text-sm text-slate-600 mt-1">{tpl.description}</p>

                <ul className="mt-3 space-y-1 text-xs text-slate-500">
                  {tpl.subtaskSteps.map((step, i) => (
                    <li key={i} className="truncate">
                      {i + 1}. {step.title}
                    </li>
                  ))}
                </ul>
              </div>

              <AnimatePresence mode="wait">
                {isOpen ? (
                  <motion.form
                    key="open-form"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    onSubmit={(e) => handleSubmit(e, tpl)}
                    className="pt-3 border-t border-slate-200/80 space-y-3"
                  >
                    <div>
                      <label
                        htmlFor={`tpl-title-${tpl.id}`}
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Assignment / Exam Title
                      </label>
                      <input
                        id={`tpl-title-${tpl.id}`}
                        type="text"
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        required
                        className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`tpl-subj-${tpl.id}`}
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Subject
                        </label>
                        <select
                          id={`tpl-subj-${tpl.id}`}
                          value={subjectId}
                          onChange={(e) => setSubjectId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                        >
                          {subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor={`tpl-due-${tpl.id}`}
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Due Date
                        </label>
                        <input
                          id={`tpl-due-${tpl.id}`}
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          required
                          className="w-full px-2.5 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedTemplateId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 whitespace-nowrap"
                      >
                        Create Schedule
                      </button>
                    </div>
                  </motion.form>
                ) : (
                  <motion.div key="closed-btn" className="pt-2">
                    <button
                      type="button"
                      onClick={() => openTemplateSetup(tpl)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-indigo-700 bg-indigo-50/80 rounded-xl hover:bg-indigo-100/80 transition-colors whitespace-nowrap"
                    >
                      <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                      <span>Use Template</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};
