'use client';

import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { sanitizeDigits } from '@/lib/domain';

interface VoicePatientFillProps {
  onParsed: (data: { name?: string; phone?: string }) => void;
}

export function VoicePatientFill({ onParsed }: VoicePatientFillProps) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error('Voice input is supported in Chrome, Edge, and Safari.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim() ?? '';
      if (!transcript) return;

      const digits = sanitizeDigits(transcript).slice(-10);
      const phone = digits.length === 10 ? digits : undefined;
      const name = transcript
        .replace(/\d+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      onParsed({ name: name || undefined, phone });
      toast.success(`Heard: "${transcript}"`);
    };

    rec.onerror = () => {
      setListening(false);
      toast.error('Could not capture voice. Please try again.');
    };

    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <Button
      type="button"
      size="sm"
      variant={listening ? 'primary' : 'outline'}
      onClick={toggleVoice}
      title="Speak patient name and 10-digit phone"
      className="h-9 gap-1.5"
    >
      {listening ? <MicOff className="h-3.5 w-3.5 animate-pulse" /> : <Mic className="h-3.5 w-3.5" />}
      {listening ? 'Listening…' : 'Voice Fill'}
    </Button>
  );
}
