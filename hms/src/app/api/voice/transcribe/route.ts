import { NextRequest, NextResponse } from 'next/server';
import { isValidPhone10, sanitizeDigits } from '@/lib/domain';
import { requireTenantSession } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { checkSharedRateLimit } from '@/lib/rate-limit';
import { parseVoicePatientTranscript, type ParsedVoicePatient } from '@/lib/voice-parse';

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_AUDIO_PREFIXES = [
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
];

interface VoiceProviderConfig {
  provider: 'groq' | 'openai' | 'custom';
  endpoint: string;
  apiKey: string;
  model: string;
}

function resolveVoiceProvider(): VoiceProviderConfig | null {
  const customUrl = process.env.WHISPER_API_URL?.trim();
  if (customUrl) {
    return {
      provider: 'custom',
      endpoint: customUrl,
      apiKey: process.env.WHISPER_API_KEY?.trim() || '',
      model: process.env.WHISPER_MODEL?.trim() || 'whisper-1',
    };
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return {
      provider: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: groqKey,
      // whisper-large-v3 has significantly better accuracy on Indian names & numbers than turbo
      model: process.env.GROQ_WHISPER_MODEL?.trim() || 'whisper-large-v3',
    };
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    return {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: openaiKey,
      model: process.env.OPENAI_WHISPER_MODEL?.trim() || 'whisper-1',
    };
  }

  return null;
}

/**
 * Uses Groq's fast Llama JSON extraction to accurately pull { name, phone, age, gender }
 * from noisy/mixed Hinglish/Indian-English clinic speech, including self-corrections.
 * Falls back cleanly to deterministic parsing if unavailable or slow.
 */
async function extractPatientWithGroq(transcript: string): Promise<ParsedVoicePatient | null> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey || !transcript.trim()) return null;

  const model = process.env.GROQ_EXTRACT_MODEL?.trim() || 'qwen/qwen3.8-27b';
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You extract Indian clinic patient intake fields from a speech transcript. ' +
              'Return ONLY a JSON object with keys: name (string|null), phone (string|null, exactly 10 digits starting with 6-9, strip +91 and convert spoken words/double/triple/Hindi digits), age (integer 0-120|null), gender ("Male"|"Female"|"Other"|null). ' +
              'Convert Devanagari/Hindi names to clean English/Latin spelling. Remove filler words like "patient", "name", "mobile", "number", "token", "ji", "um". If the speaker corrects themselves, keep the latest value. Never invent missing digits.',
          },
          {
            role: 'user',
            content: transcript,
          },
        ],
      }),
    });

    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;

    const raw = JSON.parse(content) as Record<string, unknown>;
    const name = typeof raw.name === 'string' && raw.name.trim().length >= 2
      ? raw.name.trim().slice(0, 80)
      : undefined;
    const rawPhone = typeof raw.phone === 'string' ? sanitizeDigits(raw.phone, 10) : '';
    const phone = isValidPhone10(rawPhone) ? rawPhone : undefined;
    const ageNum = typeof raw.age === 'number' && Number.isInteger(raw.age) && raw.age >= 0 && raw.age <= 120
      ? raw.age
      : undefined;
    const genderRaw = typeof raw.gender === 'string' ? raw.gender.trim().toLowerCase() : '';
    const gender = genderRaw === 'male'
      ? 'Male'
      : genderRaw === 'female'
      ? 'Female'
      : genderRaw === 'other'
      ? 'Other'
      : undefined;

    if (!name && !phone && ageNum === undefined && !gender) return null;
    return { name, phone, age: ageNum, gender };
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    await requireTenantSession('OPD_QUEUE', 'canCreate');
    const cfg = resolveVoiceProvider();
    return NextResponse.json({
      configured: Boolean(cfg),
      provider: cfg?.provider ?? null,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, clinicId } = await requireTenantSession('OPD_QUEUE', 'canCreate');
    const rl = await checkSharedRateLimit(`voice:${clinicId}:${user.id}`, 20, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Too many voice requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const cfg = resolveVoiceProvider();
    if (!cfg) {
      return NextResponse.json(
        {
          error:
            'Voice transcription server is not configured. Add GROQ_API_KEY (free tier), OPENAI_API_KEY, or WHISPER_API_URL in .env to enable voice mode in Brave/Firefox.',
          configured: false,
        },
        { status: 503 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: 'Expected multipart form-data with audio.' }, { status: 400 });
    }

    const file = formData.get('audio');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Audio recording is required.' }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: 'Recorded audio is empty. Please speak clearly.' }, { status: 400 });
    }
    if (file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ error: 'Audio recording too large (max 5 MB).' }, { status: 413 });
    }

    const mime = (file.type || '').toLowerCase().split(';')[0].trim();
    if (mime && !ALLOWED_AUDIO_PREFIXES.some((p) => mime === p)) {
      return NextResponse.json({ error: `Unsupported audio format (${mime}).` }, { status: 400 });
    }

    const langRaw = String(formData.get('lang') || 'en-IN').toLowerCase();
    const isHindi = langRaw.startsWith('hi');

    const upstream = new FormData();
    const ext = mime.includes('mp4') || mime.includes('m4a')
      ? 'm4a'
      : mime.includes('ogg')
        ? 'ogg'
        : mime.includes('wav')
          ? 'wav'
          : mime.includes('mpeg') || mime.includes('mp3')
            ? 'mp3'
            : 'webm';
    upstream.append('file', file, `recording.${ext}`);
    upstream.append('model', cfg.model);
    upstream.append('temperature', '0');
    upstream.append('response_format', 'json');
    if (isHindi) {
      upstream.append('language', 'hi');
    } else {
      upstream.append('language', 'en');
    }
    // Example-style prompt biases Whisper far more accurately than instructions
    upstream.append(
      'prompt',
      isHindi
        ? 'राहुल शर्मा, 9876543210, 35 साल मेल। प्रिया नायर, 9845012345, फीमेल। मोहम्मद ज़फ़र, 8899001122।'
        : 'Rahul Sharma, 98765 43210, 35 years male. Priya Nair, 98450 12345, female. Mohammed Zaffar, 88990 01122.'
    );

    const res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : undefined,
      body: upstream,
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const errText = await res.json().catch(() => null);
      const detail =
        typeof errText?.error?.message === 'string'
          ? errText.error.message
          : typeof errText?.error === 'string'
            ? errText.error
            : `Transcription service returned ${res.status}`;
      console.error('[voice-transcribe-error]', cfg.provider, res.status, detail);
      return NextResponse.json({ error: detail }, { status: 502 });
    }

    const body = (await res.json().catch(() => ({}))) as { text?: string };
    const transcript = String(body.text || '').trim();

    const deterministic = parseVoicePatientTranscript(transcript);
    const aiParsed = await extractPatientWithGroq(transcript);
    const parsed: ParsedVoicePatient = aiParsed
      ? {
        name: aiParsed.name ?? deterministic.name,
        phone: aiParsed.phone ?? deterministic.phone,
        age: aiParsed.age ?? deterministic.age,
        gender: aiParsed.gender ?? deterministic.gender,
      }
      : deterministic;

    return NextResponse.json({
      transcript,
      parsed,
      provider: cfg.provider,
      extractor: aiParsed ? 'groq-llm' : 'rules',
    });
  } catch (err) {
    return apiError(err);
  }
}
