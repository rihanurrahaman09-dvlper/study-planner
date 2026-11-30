import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarCheck2, Loader2, Mic, MicOff, Send } from 'lucide-react';

interface QuickScheduleBarProps {
  onScheduleAi: (instruction: string) => Promise<boolean>;
  onScheduleLocal: (instruction: string) => void;
  isParsing: boolean;
  parseError: string | null;
  onDismissError: () => void;
  lastCreatedNotice: string | null;
}

const EXAMPLE_PROMPT =
  'I have a Biology practical next Sunday and need to finish it by Saturday, so remind me on Friday and Saturday at 10 AM, 6 PM, and 10 PM.';

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const QuickScheduleBar: React.FC<QuickScheduleBarProps> = ({
  onScheduleAi,
  onScheduleLocal,
  isParsing,
  parseError,
  onDismissError,
  lastCreatedNotice,
}) => {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isParsing) return;
    const ok = await onScheduleAi(input.trim());
    if (ok) {
      setInput('');
    }
  };

  const handleLocalSchedule = () => {
    if (!input.trim() || isParsing) return;
    onScheduleLocal(input.trim());
    setInput('');
  };

  const toggleVoice = () => {
    setVoiceNotice(null);
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice(
        'Voice dictation is not supported in this browser. Type your instruction directly.'
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        setVoiceNotice('Microphone input could not be captured. Please check browser permissions.');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setVoiceNotice('Could not start voice dictation.');
    }
  };

  return (
    <section
      aria-label="Natural-language scheduler"
      className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Schedule with Natural Language
          </h2>
          <p className="text-sm text-slate-500">
            Describe your deadline, target finish day, and exact multi-day reminder times.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setInput(EXAMPLE_PROMPT)}
          className="text-xs font-medium text-indigo-700 hover:text-indigo-900 hover:underline whitespace-nowrap shrink-0 transition-colors"
        >
          Load Biology practical example
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <label htmlFor="nl-schedule-input" className="sr-only">
            Natural-language task and alarm instruction
          </label>
          <input
            id="nl-schedule-input"
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (parseError) onDismissError();
            }}
            placeholder='e.g., "I have a Biology practical next Sunday and need to finish it by Saturday, so remind me on Friday and Saturday at 10 AM, 6 PM, and 10 PM."'
            className="w-full pl-4 pr-11 py-2.5 text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl transition-all focus:outline-none focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500"
          />
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={isListening ? 'Stop voice dictation' : 'Dictate schedule'}
            title={isListening ? 'Stop listening' : 'Speak schedule'}
            className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors ${
              isListening
                ? 'bg-red-100 text-red-700'
                : 'text-slate-400 hover:text-slate-800 hover:bg-slate-200/70'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={isParsing || !input.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-700 rounded-xl hover:bg-indigo-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            {isParsing ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isParsing ? 'Parsing...' : 'Schedule (AI)'}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={handleLocalSchedule}
            disabled={isParsing || !input.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100/80 border border-slate-200/80 rounded-xl hover:bg-slate-200/70 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Quick Parse</span>
          </motion.button>
        </div>
      </form>

      <AnimatePresence>
        {voiceNotice && (
          <motion.p
            key="voice-notice"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            className="mt-2.5 text-xs text-amber-700"
            role="status"
          >
            {voiceNotice}
          </motion.p>
        )}

        {parseError && (
          <motion.div
            key="parse-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-red-50/90 border border-red-200/80 text-sm text-red-800"
          >
            <span>{parseError}</span>
            <div className="flex items-center gap-2 shrink-0">
              {input.trim() && (
                <button
                  type="button"
                  onClick={handleLocalSchedule}
                  className="px-3 py-1 text-xs font-medium bg-white border border-red-300 text-red-800 rounded-lg hover:bg-red-100 whitespace-nowrap"
                >
                  Run Quick Parse
                </button>
              )}
              <button
                type="button"
                onClick={onDismissError}
                className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}

        {lastCreatedNotice && !parseError && (
          <motion.p
            key={lastCreatedNotice}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="mt-2.5 text-xs font-medium text-emerald-700"
            role="status"
          >
            {lastCreatedNotice}
          </motion.p>
        )}
      </AnimatePresence>
    </section>
  );
};
