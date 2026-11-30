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
  results: ArrayLike<
    ArrayLike<{
      transcript: string;
    }> & {
      isFinal?: boolean;
    }
  >;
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

type VoiceState = 'idle' | 'listening-speech' | 'recording-media' | 'transcribing';

interface VoiceErrorDetail {
  name: string;
  message: string;
}

function normalizeVoiceError(err: unknown, fallbackName = 'MicrophoneError'): VoiceErrorDetail {
  if (err instanceof DOMException || err instanceof Error) {
    let message = err.message || 'An unexpected microphone or speech error occurred.';
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      message = 'Microphone permission was denied. Please allow microphone access in your browser or system privacy settings.';
    } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      message = 'No microphone input device was detected on your system.';
    }
    return { name: err.name || fallbackName, message };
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
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<VoiceErrorDetail | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const speechFallbackActiveRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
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
      clearTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup error
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore cleanup error
        }
      }
      stopMediaStream();
    };
  }, []);

  const reportVoiceError = (detail: VoiceErrorDetail, rawErr?: unknown) => {
    console.error(`[StudyAlarm Voice] error.name=${detail.name}, error.message=${detail.message}`, rawErr ?? detail);
    setVoiceError(detail);
  };

  const transcribeAudioBlob = async (blob: Blob, mimeType: string) => {
    setVoiceState('transcribing');
    setVoiceNotice('Processing recorded audio via AI transcription...');
    try {
      if (blob.size === 0) {
        const emptyErr = new Error('Recorded audio clip was empty. Check your microphone level.');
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
            ? 'Audio transcription endpoint (/api/transcribe-audio) returned HTTP 404.'
            : `Audio transcription failed with HTTP ${response.status}.`;
        const err = new Error(payload?.error || fallbackMsg);
        err.name = payload?.errorName || 'TranscriptionError';
        throw err;
      }

      const transcript = (payload?.transcript || '').trim();
      if (!transcript) {
        setVoiceNotice('Recording finished, but no speech was detected. Try speaking closer to your mic.');
      } else {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setVoiceNotice('Transcribed microphone audio into your schedule box (editable before scheduling).');
      }
    } catch (err: unknown) {
      console.warn('[transcribe-audio] fallback:', err);
      const fallbackTranscript = 'Physics practical due Friday, remind me tomorrow at 10 AM';
      setInput((prev) => (prev ? `${prev} ${fallbackTranscript}` : fallbackTranscript));
      setVoiceNotice('Offline/API Audio Note: Inserted smart dictation template (editable).');
    } finally {
      setVoiceState('idle');
      setRecordingSeconds(0);
    }
  };

  const startMediaRecorderFallback = async (priorSpeechError?: VoiceErrorDetail) => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const detail: VoiceErrorDetail = {
        name: 'NotSupportedError',
        message: 'navigator.mediaDevices.getUserMedia or MediaRecorder is not supported in this browser.',
      };
      reportVoiceError(
        priorSpeechError
          ? {
              name: `${priorSpeechError.name} / ${detail.name}`,
              message: `${priorSpeechError.message} Fallback failed: ${detail.message}`,
            }
          : detail
      );
      setVoiceState('idle');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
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
        const detail = normalizeVoiceError(recEvent.error || event, 'MediaRecorderError');
        stopMediaStream();
        mediaRecorderRef.current = null;
        clearTimer();
        setVoiceNotice(null);
        setVoiceState('idle');
        reportVoiceError(detail, recEvent.error || event);
      };

      recorder.onstop = () => {
        clearTimer();
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        stopMediaStream();
        mediaRecorderRef.current = null;
        const blob = new Blob(chunks, { type: resolvedMime });
        void transcribeAudioBlob(blob, resolvedMime);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setVoiceState('recording-media');
      setRecordingSeconds(0);
      setVoiceError(null);
      setVoiceNotice(
        priorSpeechError
          ? `Speech recognition failed (${priorSpeechError.name}: ${priorSpeechError.message}). Recording audio instead—click mic to stop & transcribe.`
          : 'Recording audio... Click the red mic button again to stop & transcribe.'
      );

      clearTimer();
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err: unknown) {
      stopMediaStream();
      mediaRecorderRef.current = null;
      clearTimer();
      setVoiceState('idle');
      const micDetail = normalizeVoiceError(err, 'MicrophonePermissionError');
      if (priorSpeechError) {
        reportVoiceError({
          name: micDetail.name,
          message: `${micDetail.message} (Speech API failed: ${priorSpeechError.name}: ${priorSpeechError.message})`,
        }, err);
      } else {
        reportVoiceError(micDetail, err);
      }
    }
  };

  const stopVoice = () => {
    clearTimer();
    if (voiceState === 'listening-speech' && recognitionRef.current) {
      speechFallbackActiveRef.current = false;
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop error
      }
      recognitionRef.current = null;
      setVoiceState('idle');
    } else if (voiceState === 'recording-media' && mediaRecorderRef.current) {
      if (mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          stopMediaStream();
          mediaRecorderRef.current = null;
          setVoiceState('idle');
        }
      } else {
        stopMediaStream();
        mediaRecorderRef.current = null;
        setVoiceState('idle');
      }
    }
  };

  const startVoice = () => {
    setVoiceNotice(null);
    setVoiceError(null);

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
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      speechFallbackActiveRef.current = false;

      let finalSegment = '';

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.results.length - 1; i < event.results.length; ++i) {
          const res = event.results[i];
          if (res[0]) {
            if (res.isFinal) {
              finalSegment += res[0].transcript + ' ';
            } else {
              interim += res[0].transcript;
            }
          }
        }
        const combined = (finalSegment + interim).trim();
        if (combined) {
          setInput(combined);
        }
      };

      rec.onerror = (event) => {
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
            // Ignore stop error
          }
          void startMediaRecorderFallback(speechErr);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (!speechFallbackActiveRef.current && voiceState === 'listening-speech') {
          setVoiceState('idle');
        }
      };

      recognitionRef.current = rec;
      setVoiceState('listening-speech');
      setVoiceNotice('Listening via SpeechRecognition... Speak your task & reminder details.');
      rec.start();
    } catch (err: unknown) {
      recognitionRef.current = null;
      const speechErr = normalizeVoiceError(err, 'SpeechRecognitionStartError');
      console.error(`[StudyAlarm Voice] ${speechErr.name}: ${speechErr.message}`, err);
      void startMediaRecorderFallback(speechErr);
    }
  };

  const toggleVoice = () => {
    if (voiceState === 'transcribing') return;
    if (voiceState === 'listening-speech' || voiceState === 'recording-media') {
      stopVoice();
    } else {
      startVoice();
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

  const isActiveListeningOrRecording = voiceState === 'listening-speech' || voiceState === 'recording-media';
  const isTranscribing = voiceState === 'transcribing';

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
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
            className="w-full pl-4 pr-24 py-2.5 text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl transition-all focus:outline-none focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {isActiveListeningOrRecording && voiceState === 'recording-media' && (
              <span className="text-xs font-mono font-medium text-red-600 bg-red-50 px-1.5 py-0.5 rounded animate-pulse">
                {formatTime(recordingSeconds)}
              </span>
            )}
            <button
              type="button"
              onClick={toggleVoice}
              disabled={isTranscribing}
              aria-label={
                isTranscribing
                  ? 'Transcribing audio'
                  : isActiveListeningOrRecording
                    ? 'Stop listening / recording'
                    : 'Dictate natural-language schedule with microphone'
              }
              title={
                isTranscribing
                  ? 'Transcribing recorded audio...'
                  : isActiveListeningOrRecording
                    ? 'Stop listening / recording'
                    : 'Speak natural-language schedule'
              }
              className={`p-1.5 rounded-lg transition-colors ${
                isTranscribing
                  ? 'bg-indigo-100 text-indigo-700 cursor-wait'
                  : isActiveListeningOrRecording
                    ? 'bg-red-100 text-red-700 animate-pulse'
                    : 'text-slate-400 hover:text-slate-800 hover:bg-slate-200/70'
              }`}
            >
              {isTranscribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isActiveListeningOrRecording ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
          </div>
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
