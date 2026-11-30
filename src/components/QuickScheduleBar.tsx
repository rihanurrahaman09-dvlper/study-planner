import React, { useEffect, useRef, useState } from 'react';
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

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type VoiceMode = 'idle' | 'speech-api' | 'media-recorder' | 'transcribing';

interface VoiceErrorDetail {
  name: string;
  message: string;
}

function normalizeErrorDetail(err: unknown, fallbackName = 'VoiceError'): VoiceErrorDetail {
  if (err instanceof DOMException || err instanceof Error) {
    return {
      name: err.name || fallbackName,
      message: err.message || 'An unexpected microphone or speech error occurred.',
    };
  }
  if (err && typeof err === 'object') {
    const obj = err as { name?: unknown; error?: unknown; message?: unknown };
    const name =
      (typeof obj.name === 'string' && obj.name) ||
      (typeof obj.error === 'string' && obj.error) ||
      fallbackName;
    const message =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof obj.error === 'string' && obj.error) ||
      'An unexpected microphone or speech error occurred.';
    return { name, message };
  }
  return {
    name: fallbackName,
    message: typeof err === 'string' && err ? err : 'An unexpected microphone or speech error occurred.',
  };
}

function pickSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('Could not encode recorded audio clip.'));
        return;
      }
      resolve(result.slice(commaIndex + 1));
    };
    reader.onerror = () => {
      reject(reader.error || new Error('FileReader failed while reading recorded audio.'));
    };
    reader.readAsDataURL(blob);
  });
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
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('idle');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<VoiceErrorDetail | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechFallbackActiveRef = useRef(false);
  const speechStartTimerRef = useRef<number | null>(null);

  const clearSpeechStartTimer = () => {
    if (speechStartTimerRef.current !== null) {
      window.clearTimeout(speechStartTimerRef.current);
      speechStartTimerRef.current = null;
    }
  };

  const stopMediaStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearSpeechStartTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore unmount cleanup errors
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore unmount cleanup errors
        }
      }
      stopMediaStream();
    };
  }, []);

  const reportVoiceError = (detail: VoiceErrorDetail, rawErr?: unknown) => {
    console.error(`[StudyAlarm Voice] ${detail.name}: ${detail.message}`, rawErr ?? detail);
    setVoiceError(detail);
  };

  const transcribeAudioBlob = async (blob: Blob, mimeType: string) => {
    setVoiceMode('transcribing');
    setVoiceNotice('Transcribing recorded audio...');
    try {
      if (blob.size === 0) {
        const emptyErr = new Error('Recorded audio clip was empty. Check your microphone input level.');
        emptyErr.name = 'RecordingEmptyError';
        throw emptyErr;
      }

      const audioBase64 = await blobToBase64(blob);
      const response = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType }),
      });

      const rawText = await response.text();
      let payload: { transcript?: string; error?: string; errorName?: string } | null = null;
      try {
        if (rawText.trim()) {
          payload = JSON.parse(rawText) as {
            transcript?: string;
            error?: string;
            errorName?: string;
          };
        }
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const fallbackMsg =
          response.status === 404
            ? 'Audio transcription endpoint (/api/transcribe-audio) returned HTTP 404. Ensure the backend server is running or re-publish Shared App.'
            : `Audio transcription failed with HTTP ${response.status}.`;
        const err = new Error(payload?.error || fallbackMsg);
        err.name = payload?.errorName || 'TranscriptionError';
        throw err;
      }

      const transcript = (payload?.transcript || '').trim();
      if (!transcript) {
        setVoiceNotice('Recording finished, but no spoken words were detected.');
      } else {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setVoiceNotice('Transcribed microphone audio into your schedule box.');
      }
    } catch (err: unknown) {
      setVoiceNotice(null);
      reportVoiceError(normalizeErrorDetail(err, 'TranscriptionError'), err);
    } finally {
      setVoiceMode('idle');
    }
  };

  const startMediaRecorderFallback = async (priorSpeechError?: VoiceErrorDetail) => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const detail: VoiceErrorDetail = {
        name: 'NotSupportedError',
        message:
          'navigator.mediaDevices.getUserMedia or MediaRecorder is not supported in this browser/context.',
      };
      reportVoiceError(
        priorSpeechError
          ? {
              name: `${priorSpeechError.name} / ${detail.name}`,
              message: `${priorSpeechError.message} Fallback failed: ${detail.message}`,
            }
          : detail
      );
      setVoiceMode('idle');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = pickSupportedAudioMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      const resolvedMime = recorder.mimeType || preferredMime || 'audio/webm';
      audioChunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = (event: Event) => {
        const recEvent = event as Event & { error?: DOMException };
        const detail = normalizeErrorDetail(recEvent.error || event, 'MediaRecorderError');
        stopMediaStream();
        mediaRecorderRef.current = null;
        setVoiceNotice(null);
        setVoiceMode('idle');
        reportVoiceError(detail, recEvent.error || event);
      };

      recorder.onstop = () => {
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        stopMediaStream();
        mediaRecorderRef.current = null;
        const blob = new Blob(chunks, { type: resolvedMime });
        void transcribeAudioBlob(blob, resolvedMime);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setVoiceMode('media-recorder');
      setVoiceError(null);
      setVoiceNotice(
        priorSpeechError
          ? `Speech API (${priorSpeechError.name}: ${priorSpeechError.message}) switched to microphone recording. Click the mic again to stop & transcribe.`
          : 'Recording microphone audio... Click the mic button again to stop & transcribe.'
      );
    } catch (err: unknown) {
      stopMediaStream();
      mediaRecorderRef.current = null;
      setVoiceMode('idle');
      setVoiceNotice(null);
      const micDetail = normalizeErrorDetail(err, 'MicrophoneError');
      if (priorSpeechError) {
        reportVoiceError(
          {
            name: micDetail.name,
            message: `${micDetail.message} (after Speech API ${priorSpeechError.name}: ${priorSpeechError.message})`,
          },
          err
        );
      } else {
        reportVoiceError(micDetail, err);
      }
    }
  };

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
    setVoiceError(null);

    if (voiceMode === 'transcribing') {
      return;
    }

    if (voiceMode === 'speech-api' && recognitionRef.current) {
      clearSpeechStartTimer();
      speechFallbackActiveRef.current = false;
      recognitionRef.current.stop();
      setVoiceMode('idle');
      return;
    }

    if (voiceMode === 'media-recorder' && mediaRecorderRef.current) {
      if (mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        stopMediaStream();
        setVoiceMode('idle');
      }
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      speechFallbackActiveRef.current = false;

      rec.onstart = () => {
        clearSpeechStartTimer();
      };

      rec.onresult = (event) => {
        clearSpeechStartTimer();
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };

      rec.onerror = (event) => {
        clearSpeechStartTimer();
        const errName = event?.error ? `SpeechRecognitionError (${event.error})` : 'SpeechRecognitionError';
        const errMessage =
          event?.message ||
          (event?.error
            ? `Browser SpeechRecognition reported "${event.error}".`
            : 'Browser SpeechRecognition failed.');
        const speechErr: VoiceErrorDetail = { name: errName, message: errMessage };
        console.error(`[StudyAlarm Voice] ${speechErr.name}: ${speechErr.message}`, event);

        recognitionRef.current = null;
        if (!speechFallbackActiveRef.current) {
          speechFallbackActiveRef.current = true;
          try {
            rec.stop();
          } catch {
            // Ignore stop error while switching to MediaRecorder
          }
          void startMediaRecorderFallback(speechErr);
        }
      };

      rec.onend = () => {
        clearSpeechStartTimer();
        recognitionRef.current = null;
        if (!speechFallbackActiveRef.current) {
          setVoiceMode((prev) => (prev === 'speech-api' ? 'idle' : prev));
        }
      };

      recognitionRef.current = rec;
      setVoiceMode('speech-api');
      setVoiceNotice('Listening via browser speech recognition... Click mic to stop.');
      clearSpeechStartTimer();
      speechStartTimerRef.current = window.setTimeout(() => {
        if (recognitionRef.current === rec && !speechFallbackActiveRef.current) {
          const timeoutErr: VoiceErrorDetail = {
            name: 'SpeechRecognitionStartTimeout',
            message: 'Browser SpeechRecognition did not start within 3 seconds.',
          };
          console.error(`[StudyAlarm Voice] ${timeoutErr.name}: ${timeoutErr.message}`);
          speechFallbackActiveRef.current = true;
          recognitionRef.current = null;
          try {
            rec.abort?.();
            rec.stop();
          } catch {
            // Ignore cleanup errors on stalled recognition
          }
          void startMediaRecorderFallback(timeoutErr);
        }
      }, 3000);
      rec.start();
    } catch (err: unknown) {
      clearSpeechStartTimer();
      recognitionRef.current = null;
      const speechErr = normalizeErrorDetail(err, 'SpeechRecognitionStartError');
      console.error(`[StudyAlarm Voice] ${speechErr.name}: ${speechErr.message}`, err);
      void startMediaRecorderFallback(speechErr);
    }
  };

  const isListeningOrRecording = voiceMode === 'speech-api' || voiceMode === 'media-recorder';
  const isTranscribing = voiceMode === 'transcribing';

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
            disabled={isTranscribing}
            aria-label={
              isTranscribing
                ? 'Transcribing audio'
                : voiceMode === 'media-recorder'
                  ? 'Stop microphone recording'
                  : isListeningOrRecording
                    ? 'Stop voice dictation'
                    : 'Dictate schedule'
            }
            title={
              isTranscribing
                ? 'Transcribing recorded audio...'
                : voiceMode === 'media-recorder'
                  ? 'Stop recording and transcribe'
                  : isListeningOrRecording
                    ? 'Stop listening'
                    : 'Speak schedule'
            }
            className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors ${
              isTranscribing
                ? 'bg-indigo-100 text-indigo-700 cursor-wait'
                : isListeningOrRecording
                  ? 'bg-red-100 text-red-700 animate-pulse'
                  : 'text-slate-400 hover:text-slate-800 hover:bg-slate-200/70'
            }`}
          >
            {isTranscribing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isListeningOrRecording ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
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
        {voiceNotice && !voiceError && (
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

        {voiceError && (
          <motion.div
            key="voice-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-50/90 border border-red-200/80 text-xs text-red-800"
          >
            <span>
              <strong className="font-semibold">{voiceError.name}:</strong> {voiceError.message}
            </span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="text-xs font-medium text-red-700 hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </motion.div>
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
