import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, Check, Clock, Mic, MicOff, RefreshCw, Trash2, X } from 'lucide-react';
import { parseNaturalLanguageSchedule } from '../utils/nlParser';
import type { ParsedScheduleResult } from '../types/study';

interface VoiceDictationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmSchedule: (parsed: ParsedScheduleResult) => void;
}

interface SpeechRecognitionEventLike {
  results: Array<
    Array<{
      transcript: string;
    }> & {
      isFinal?: boolean;
    }
  >;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
}

export const VoiceDictationModal: React.FC<VoiceDictationModalProps> = ({
  isOpen,
  onClose,
  onConfirmSchedule,
}) => {
  const [transcript, setTranscript] = useState('');
  const [appendMode, setAppendMode] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isRecordingMedia, setIsRecordingMedia] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<ParsedScheduleResult | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const processedResultIndexRef = useRef(0);

  const stopMediaStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopListeningOrRecording();
      setTranscript('');
      setParsedPreview(null);
      setErrorMessage(null);
      setStatusNotice(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (transcript.trim()) {
      try {
        const preview = parseNaturalLanguageSchedule(transcript.trim(), new Date());
        setParsedPreview(preview);
      } catch {
        setParsedPreview(null);
      }
    } else {
      setParsedPreview(null);
    }
  }, [transcript]);

  const stopListeningOrRecording = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    stopMediaStream();
    setIsListening(false);
    setIsRecordingMedia(false);
  };

  const startSpeechRecognition = () => {
    setErrorMessage(null);
    setStatusNotice(null);

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      void startMediaRecorderFallback('Browser SpeechRecognition not supported. Switched to microphone recording.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      processedResultIndexRef.current = 0;
      let committedFinalBase = appendMode ? transcript : '';
      if (appendMode && committedFinalBase && !committedFinalBase.endsWith(' ')) {
        committedFinalBase += ' ';
      }

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let interimText = '';
        let newFinalText = '';

        for (let i = processedResultIndexRef.current; i < event.results.length; ++i) {
          const res = event.results[i];
          const chunk = res[0]?.transcript || '';
          if (res.isFinal) {
            newFinalText += chunk + ' ';
            processedResultIndexRef.current = i + 1;
          } else {
            interimText += chunk;
          }
        }

        if (newFinalText) {
          committedFinalBase += newFinalText;
        }

        const combined = (committedFinalBase + interimText).trim();
        setTranscript(combined);
      };

      rec.onerror = (event) => {
        const errType = event?.error || 'speech-error';
        console.error(`[StudyAlarm Voice] SpeechRecognition error: ${errType}`, event);
        stopListeningOrRecording();
        void startMediaRecorderFallback(`SpeechRecognition reported "${errType}". Switched to audio recording.`);
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      setIsListening(true);
      setStatusNotice('Listening... Speak naturally (e.g. "Physics practical due Friday, remind me tomorrow at 10 AM").');
      rec.start();
    } catch (err: unknown) {
      console.error('[StudyAlarm Voice] SpeechRecognition start failed:', err);
      void startMediaRecorderFallback('Could not start browser SpeechRecognition. Switched to audio recording.');
    }
  };

  const startMediaRecorderFallback = async (noticeText: string) => {
    setVoiceNoticeText(noticeText);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const msg = 'Microphone recording is not supported in this browser environment.';
      setErrorMessage(msg);
      console.error(`[StudyAlarm Voice] ${msg}`);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'audio/webm';
      audioChunksRef.current = [];

      const recorder = new MediaRecorder(stream, { mimeType: mime });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: mime });
        audioChunksRef.current = [];
        stopMediaStream();
        setIsRecordingMedia(false);
        await transcribeAudioBlob(blob, mime);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingMedia(true);
    } catch (err: unknown) {
      stopMediaStream();
      setIsRecordingMedia(false);
      const detail = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Microphone access error: ${detail}`);
      console.error('[StudyAlarm Voice] getUserMedia error:', err);
    }
  };

  const setVoiceNoticeText = (txt: string) => {
    setStatusNotice(txt);
  };

  const transcribeAudioBlob = async (blob: Blob, mimeType: string) => {
    setStatusNotice('Transcribing audio recording...');
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => {
          const res = typeof reader.result === 'string' ? reader.result : '';
          const idx = res.indexOf(',');
          resolve(idx !== -1 ? res.slice(idx + 1) : res);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      const response = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType }),
      });

      const rawText = await response.text();
      let data: { transcript?: string; error?: string } | null = null;
      try {
        if (rawText.trim()) data = JSON.parse(rawText);
      } catch {
        data = null;
      }
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error('AI transcription route is not available on this host (HTTP 404).');
        }
        throw new Error(data?.error || `Transcription failed with HTTP ${response.status}`);
      }

      const text = (data?.transcript || '').trim();
      if (text) {
        setInputTranscript(text);
        setStatusNotice('Audio transcribed successfully.');
      } else {
        setStatusNotice('Recording finished, but no speech was detected.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Transcription Error: ${msg}`);
      console.error('[StudyAlarm Voice] Transcription error:', err);
    }
  };

  const setInputTranscript = (text: string) => {
    setTranscript((prev) => {
      if (appendMode && prev.trim()) {
        return `${prev.trim()} ${text}`.trim();
      }
      return text;
    });
  };

  const toggleCapture = () => {
    if (isListening || isRecordingMedia) {
      stopListeningOrRecording();
      setStatusNotice('Voice capture stopped.');
    } else {
      startSpeechRecognition();
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.18 }}
          className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  isListening || isRecordingMedia
                    ? 'bg-red-100 text-red-600 animate-pulse'
                    : 'bg-indigo-100 text-indigo-700'
                }`}
              >
                {isListening || isRecordingMedia ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">Voice Dictation & Task Preview</h3>
                <p className="text-xs text-slate-500">
                  Speak naturally to extract tasks, due dates, and reminder checkpoints.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            {/* Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleCapture}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm text-white shadow-xs transition-all ${
                    isListening || isRecordingMedia
                      ? 'bg-red-600 hover:bg-red-700 animate-pulse'
                      : 'bg-indigo-700 hover:bg-indigo-800'
                  }`}
                >
                  {isListening || isRecordingMedia ? (
                    <>
                      <MicOff className="w-4 h-4" />
                      <span>Stop Listening</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>Start Speaking</span>
                    </>
                  )}
                </button>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={appendMode}
                    onChange={(e) => setAppendMode(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                  />
                  <span>Append to existing text</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  setTranscript('');
                  setParsedPreview(null);
                  setErrorMessage(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Clear Transcript</span>
              </button>
            </div>

            {/* Status & Error Notices */}
            {statusNotice && !errorMessage && (
              <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl text-xs text-indigo-800 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0 text-indigo-600" />
                <span>{statusNotice}</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-start gap-2"
              >
                <span className="font-semibold shrink-0">Error:</span>
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Editable Transcript Textarea */}
            <div>
              <label htmlFor="voice-transcript-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5">
                Spoken Transcript (Editable)
              </label>
              <textarea
                id="voice-transcript-input"
                rows={3}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder='e.g., "I have a Physics practical due next Friday, remind me tomorrow at 10 AM and Saturday at 6 PM."'
                className="w-full p-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            {/* Parsed Task Preview Card */}
            {parsedPreview ? (
              <div className="bg-indigo-900 text-white rounded-2xl p-5 shadow-lg space-y-4">
                <div className="flex items-center justify-between border-b border-indigo-800/80 pb-3">
                  <div>
                    <span className="text-xs uppercase tracking-wider text-indigo-300 font-semibold">
                      Extracted Preview
                    </span>
                    <h4 className="text-lg font-bold text-white mt-0.5">{parsedPreview.title}</h4>
                  </div>
                  <span className="px-3 py-1 bg-indigo-800/80 text-indigo-200 text-xs font-medium rounded-full">
                    {parsedPreview.subjectName}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-indigo-100">
                  <div className="flex items-center gap-2 bg-indigo-800/50 p-2.5 rounded-xl">
                    <Calendar className="w-4 h-4 text-indigo-300 shrink-0" />
                    <div>
                      <span className="text-indigo-300 block text-[10px] uppercase">Due Date</span>
                      <span className="font-medium text-white">{parsedPreview.dueDate}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-indigo-800/50 p-2.5 rounded-xl">
                    <Clock className="w-4 h-4 text-indigo-300 shrink-0" />
                    <div>
                      <span className="text-indigo-300 block text-[10px] uppercase">Reminders</span>
                      <span className="font-medium text-white">
                        {parsedPreview.checkpoints.length}{' '}
                        {parsedPreview.checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'}
                      </span>
                    </div>
                  </div>
                </div>

                {parsedPreview.checkpoints.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold block">
                      Reminder Checkpoints:
                    </span>
                    <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                      {parsedPreview.checkpoints.map((cp: { label: string; scheduledAt: string }, idx: number) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between bg-indigo-800/60 px-3 py-1.5 rounded-lg text-xs text-indigo-100"
                        >
                          <span className="font-medium">{cp.label}</span>
                          <span className="font-mono text-[11px] text-indigo-300">{cp.scheduledAt}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="border border-dashed border-slate-200 rounded-2xl p-6 text-center text-slate-400 text-xs">
                Speak or type a schedule instruction above to see the structured task preview.
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/70">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!parsedPreview}
              onClick={() => {
                if (parsedPreview) {
                  onConfirmSchedule(parsedPreview);
                  onClose();
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Confirm & Create Schedule</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
