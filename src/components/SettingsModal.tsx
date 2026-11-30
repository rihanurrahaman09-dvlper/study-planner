import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Download, Info, Upload, Volume2, X } from 'lucide-react';
import type { AlarmSettings, ChimeStyle } from '../types/study';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AlarmSettings;
  onUpdateSettings: (next: AlarmSettings) => void;
  onPreviewChime: (style: ChimeStyle) => void;
  onRequestNotifications: () => Promise<void>;
  notificationStatus: NotificationPermission | 'unsupported';
  onExportIcs: () => void;
  onExportJson: () => void;
  onImportJson: (fileText: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onPreviewChime,
  onRequestNotifications,
  notificationStatus,
  onExportIcs,
  onExportJson,
  onImportJson,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportJson(String(reader.result || ''));
        setImportMessage('Backup restored successfully.');
      } catch (err: unknown) {
        setImportMessage(err instanceof Error ? err.message : 'Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg bg-white border border-slate-200/80 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
              <h2 id="settings-modal-title" className="text-base font-semibold text-slate-900">
                Alarm Settings, Backup & Export
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-500">Audio & Browser Alerts</h3>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">In-App Alarm Chime</p>
                    <p className="text-xs text-slate-500">Play sound when an alarm modal triggers.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.soundEnabled}
                    onClick={() =>
                      onUpdateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
                    }
                    className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap ${
                      settings.soundEnabled
                        ? 'bg-indigo-700 border-indigo-700 text-white'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {settings.soundEnabled ? 'Sound On' : 'Muted'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <label htmlFor="chime-style-select" className="text-sm font-medium text-slate-900">
                    Chime Tone
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      id="chime-style-select"
                      value={settings.chimeStyle}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, chimeStyle: e.target.value as ChimeStyle })
                      }
                      className="px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                    >
                      <option value="bell">Soft Bell</option>
                      <option value="marimba">Marimba</option>
                      <option value="pulse">Classic Pulse</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onPreviewChime(settings.chimeStyle)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-xl hover:bg-slate-200 transition-colors whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Preview</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Browser Notifications</p>
                    <p className="text-xs text-slate-500">
                      Permission status: <span className="font-mono">{notificationStatus}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRequestNotifications}
                    disabled={notificationStatus === 'unsupported'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-xl hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {notificationStatus === 'granted' ? 'Enabled' : 'Enable Notifications'}
                    </span>
                  </button>
                </div>
              </section>

              <section className="pt-4 border-t border-slate-200/80 space-y-3">
                <h3 className="text-xs font-semibold text-slate-500">Calendar Export & JSON Backup</h3>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={onExportIcs}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export .ics Calendar</span>
                  </button>
                  <button
                    type="button"
                    onClick={onExportJson}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download JSON Backup</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Restore JSON</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                    aria-label="Upload JSON backup file"
                  />
                </div>
                {importMessage && (
                  <p className="text-xs font-medium text-indigo-700" role="status">
                    {importMessage}
                  </p>
                )}
              </section>

              <section className="p-3.5 bg-slate-50/90 border border-slate-200/80 rounded-xl flex items-start gap-2.5">
                <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p className="font-semibold text-slate-800 mb-0.5">
                    Browser vs. Desktop Background Alarms
                  </p>
                  Standard browser tabs can trigger visual modals, chimes, and web notifications only
                  while open. For guaranteed OS startup or sleep-wake alarms when your browser is
                  closed, export your schedule to <span className="font-mono">.ics</span> for Apple/Google/Outlook
                  Calendar or pair with a native desktop wrapper.
                </div>
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
