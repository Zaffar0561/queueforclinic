'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { parseVoicePatientTranscript, type ParsedVoicePatient } from '@/lib/voice-parse';

interface VoicePatientFillProps {
  onParsed: (data: ParsedVoicePatient) => void;
}

type VoiceState = 'idle' | 'listening' | 'processing' | 'error';

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const MAX_RECORD_MS = 12_000;

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

function describeSpeechError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mic blocked. Allow microphone permission in browser settings and retry.';
    case 'audio-capture':
      return 'No working microphone found. Check your mic connection.';
    case 'network':
      return 'Brave/offline browsers block Web Speech. Add GROQ_API_KEY (free) in .env to enable Voice Mode everywhere, or use Chrome/Edge.';
    case 'no-speech':
      return 'No speech heard. Tap Voice Fill and speak clearly.';
    case 'aborted':
      return 'Voice input stopped.';
    default:
      return `Voice capture failed (${code || 'unknown'}). Please try again.`;
  }
}

export function VoicePatientFill({ onParsed }: VoicePatientFillProps) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [lang, setLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [liveText, setLiveText] = useState<string>('');
  const [lastHeard, setLastHeard] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [serverVoiceConfigured, setServerVoiceConfigured] = useState<boolean | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const finalTranscriptRef = useRef<string>('');
  const latestTextRef = useRef<string>('');
  const hadErrorRef = useRef<boolean>(false);

  // Probe server-side Whisper availability once on mount (works in Brave, Firefox, Chrome, Safari)
  useEffect(() => {
    let active = true;
    fetch('/api/voice/transcribe', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { configured: false }))
      .then((d: { configured?: boolean }) => {
        if (active) setServerVoiceConfigured(Boolean(d.configured));
      })
      .catch(() => {
        if (active) setServerVoiceConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  };

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
      stopStream();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const applyTranscript = (transcript: string, parsedOverride?: ParsedVoicePatient) => {
    const trimmed = transcript.trim();
    if (!trimmed) return;
    const parsed = parsedOverride ?? parseVoicePatientTranscript(trimmed);
    setLastHeard(trimmed);
    onParsed(parsed);
    const parts: string[] = [];
    if (parsed.name) parts.push(parsed.name);
    if (parsed.phone) parts.push(parsed.phone);
    if (parsed.age !== undefined) parts.push(`${parsed.age}y`);
    if (parsed.gender) parts.push(parsed.gender);
    toast.success(parts.length > 0 ? `Filled: ${parts.join(' · ')}` : `Heard: "${trimmed}"`, {
      description: `Heard: "${trimmed}"`,
    });
  };

  const startServerRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const msg = 'Audio recording is not supported in this browser.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      const msg = 'Mic blocked. Allow microphone permission in browser settings.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    const mimeType = pickAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      const msg = 'Could not initialize audio recorder.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];
    setStatusMessage(null);
    setLiveText('');
    setElapsedSec(0);
    setVoiceState('listening');

    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    maxTimerRef.current = window.setTimeout(() => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    }, MAX_RECORD_MS);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      clearTimers();
      stopStream();
      recorderRef.current = null;
      const actualMime = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: actualMime });
      chunksRef.current = [];

      if (blob.size < 400) {
        setVoiceState('error');
        const msg = 'Recording too short. Speak the patient name and mobile number.';
        setStatusMessage(msg);
        toast.error(msg);
        return;
      }

      setVoiceState('processing');
      try {
        const fd = new FormData();
        fd.append('audio', blob, actualMime.includes('mp4') ? 'recording.m4a' : 'recording.webm');
        fd.append('lang', lang);

        const res = await fetch('/api/voice/transcribe', {
          method: 'POST',
          body: fd,
        });
        const body = (await res.json().catch(() => ({}))) as {
          transcript?: string;
          parsed?: ParsedVoicePatient;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(body.error || 'Voice transcription failed');
        }
        if (!body.transcript?.trim()) {
          setVoiceState('error');
          const msg = 'No speech heard. Please try again.';
          setStatusMessage(msg);
          toast.error(msg);
          return;
        }
        applyTranscript(body.transcript, body.parsed);
        setStatusMessage(null);
        setVoiceState('idle');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Voice transcription failed';
        setVoiceState('error');
        setStatusMessage(msg);
        toast.error(msg);
      }
    };

    recorder.start();
  };

  const startBrowserSpeech = () => {
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      const msg = 'Add GROQ_API_KEY (free) in .env to enable Voice Mode in this browser, or use Chrome/Edge.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    // Start synchronously inside the click gesture so Safari preserves user activation
    const rec = new SpeechRec();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    finalTranscriptRef.current = '';
    latestTextRef.current = '';
    hadErrorRef.current = false;

    rec.onresult = (event) => {
      let interim = '';
      let finalText = finalTranscriptRef.current;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? '';
        if (res.isFinal) {
          finalText += `${finalText ? ' ' : ''}${piece.trim()}`;
        } else {
          interim += piece;
        }
      }
      finalTranscriptRef.current = finalText;
      const combined = [finalText, interim.trim()].filter(Boolean).join(' ');
      latestTextRef.current = combined;
      setLiveText(combined);
    };

    rec.onerror = (event) => {
      hadErrorRef.current = true;
      const code = event?.error || 'unknown';
      if (code === 'aborted') {
        setVoiceState('idle');
        setStatusMessage(null);
        return;
      }
      const msg = describeSpeechError(code);
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
    };

    rec.onend = () => {
      recognitionRef.current = null;
      const heard = (finalTranscriptRef.current || latestTextRef.current).trim();
      latestTextRef.current = '';
      setLiveText('');
      if (hadErrorRef.current) return;
      if (heard) {
        setVoiceState('processing');
        applyTranscript(heard);
        setStatusMessage(null);
      }
      setVoiceState('idle');
    };

    try {
      recognitionRef.current = rec;
      setStatusMessage(null);
      setLiveText('');
      setVoiceState('listening');
      rec.start();
    } catch (err) {
      recognitionRef.current = null;
      const msg = err instanceof Error && err.message
        ? `Could not start voice recognition: ${err.message}`
        : 'Could not start voice recognition.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
    }
  };

  const toggleVoice = () => {
    if (voiceState === 'listening') {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
        return;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          setVoiceState('idle');
        }
        return;
      }
      setVoiceState('idle');
      return;
    }

    if (typeof window === 'undefined') return;
    if (!window.isSecureContext) {
      const msg = 'Voice mode requires HTTPS or localhost.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    // Prefer universal server-side Whisper (works in Brave, Firefox, Chrome, Edge, Safari) when configured
    if (serverVoiceConfigured) {
      void startServerRecording();
    } else {
      startBrowserSpeech();
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setLang((prev) => (prev === 'en-IN' ? 'hi-IN' : 'en-IN'))}
          disabled={voiceState === 'listening' || voiceState === 'processing'}
          title="Switch voice language between English (India) and Hindi"
          aria-label={`Voice language: ${lang === 'en-IN' ? 'English' : 'Hindi'}. Click to switch.`}
          className="min-h-[44px] rounded-[8px] border border-black/15 bg-[var(--color-pure-white)] px-2.5 text-[12px] font-semibold text-[var(--color-graphite)] transition-colors hover:text-[var(--color-charcoal)] disabled:opacity-50"
        >
          {lang === 'en-IN' ? 'EN' : 'HI'}
        </button>
        <Button
          type="button"
          size="sm"
          variant={voiceState === 'listening' ? 'danger' : 'outline'}
          onClick={toggleVoice}
          disabled={voiceState === 'processing'}
          title={
            serverVoiceConfigured
              ? 'Voice Mode active — speak patient name and 10-digit mobile number'
              : 'Speak patient name and 10-digit mobile number'
          }
        >
          {voiceState === 'listening' ? (
            <>
              <span className="h-2 w-2 rounded-full bg-[#e32d14] animate-pulse" aria-hidden="true" />
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              {serverVoiceConfigured ? `Listening ${elapsedSec}s` : 'Stop Listening'}
            </>
          ) : voiceState === 'processing' ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Transcribing…
            </>
          ) : (
            <>
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              Voice Fill
            </>
          )}
        </Button>
      </div>
      {voiceState === 'listening' && (
        <span className="max-w-[260px] truncate text-[12px] font-medium text-[var(--color-notion-blue)]" role="status">
          {serverVoiceConfigured
            ? 'Speak name & 10-digit mobile… tap to finish'
            : liveText || 'Listening… say name and 10-digit number'}
        </span>
      )}
      {voiceState === 'idle' && lastHeard && (
        <span className="max-w-[300px] truncate text-right text-[11px] text-[var(--color-stone)]" title={lastHeard}>
          Heard: &ldquo;{lastHeard}&rdquo;
        </span>
      )}
      {voiceState === 'error' && statusMessage && (
        <span className="max-w-[300px] text-right text-[12px] font-medium text-[#b42318]" role="alert">
          {statusMessage}
        </span>
      )}
    </div>
  );
}
