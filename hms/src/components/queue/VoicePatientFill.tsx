'use client';

import { useRef, useState } from 'react';
import { Loader2, Mic, MicOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { sanitizeDigits } from '@/lib/domain';

interface VoicePatientFillProps {
  onParsed: (data: { name?: string; phone?: string }) => void;
}

type VoiceState = 'idle' | 'listening' | 'processing' | 'error';

export function VoicePatientFill({ onParsed }: VoicePatientFillProps) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const toggleVoice = async () => {
    if (voiceState === 'listening' && recognitionRef.current) {
      recognitionRef.current.stop();
      setVoiceState('idle');
      setStatusMessage(null);
      return;
    }

    if (typeof window === 'undefined') return;

    // 1. Check HTTPS / secure context
    if (!window.isSecureContext) {
      const msg = 'Voice mode requires HTTPS or localhost.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    // 2. Check SpeechRecognition support
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (e: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (e: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      const msg = 'Speech recognition is not supported in this browser. Use Chrome, Edge, or Safari.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    // 3. Request microphone permission explicitly
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        const msg = 'Microphone permission denied. Please allow mic access in your browser.';
        setVoiceState('error');
        setStatusMessage(msg);
        toast.error(msg);
        return;
      }
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      setVoiceState('processing');
      const transcript = event.results[0]?.[0]?.transcript?.trim() ?? '';
      if (!transcript) {
        setVoiceState('idle');
        setStatusMessage(null);
        return;
      }

      const digits = sanitizeDigits(transcript).slice(-10);
      const phone = digits.length === 10 ? digits : undefined;
      const name = transcript
        .replace(/\d+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      onParsed({ name: name || undefined, phone });
      toast.success(`Heard: "${transcript}"`);
      setVoiceState('idle');
      setStatusMessage(null);
    };

    rec.onerror = (event) => {
      const code = event?.error || 'unknown';
      const msg =
        code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Microphone permission denied. Allow mic access and try again.'
          : code === 'no-speech'
            ? 'No speech detected. Please speak clearly and try again.'
            : 'Voice capture failed. Please try again.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
    };

    rec.onend = () => {
      setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
    };

    try {
      recognitionRef.current = rec;
      setStatusMessage(null);
      setVoiceState('listening');
      rec.start();
    } catch {
      const msg = 'Could not start voice recognition.';
      setVoiceState('error');
      setStatusMessage(msg);
      toast.error(msg);
    }
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant={voiceState === 'listening' ? 'danger' : 'outline'}
        onClick={toggleVoice}
        title="Speak patient name and 10-digit mobile number"
        className="cursor-pointer"
      >
        {voiceState === 'listening' ? (
          <>
            <MicOff className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            Listening… (Tap to stop)
          </>
        ) : voiceState === 'processing' ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Processing…
          </>
        ) : (
          <>
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            Voice Fill
          </>
        )}
      </Button>
      {voiceState === 'error' && statusMessage && (
        <span className="text-[11px] font-medium text-[#9F2F2D]">{statusMessage}</span>
      )}
    </div>
  );
}
