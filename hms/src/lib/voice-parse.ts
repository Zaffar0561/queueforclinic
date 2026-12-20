import { sanitizeDigits } from '@/lib/domain';

export interface ParsedVoicePatient {
  name?: string;
  phone?: string;
}

const WORD_TO_DIGIT: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  to: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  shunya: '0',
  ek: '1',
  do: '2',
  teen: '3',
  char: '4',
  paanch: '5',
  panch: '5',
  chhe: '6',
  che: '6',
  saat: '7',
  sat: '7',
  aath: '8',
  ath: '8',
  nau: '9',
};

const MULTIPLIERS: Record<string, number> = {
  double: 2,
  triple: 3,
};

const FILLER_WORDS = new Set([
  'name',
  'patient',
  'phone',
  'number',
  'mobile',
  'mob',
  'contact',
  'call',
  'naam',
  'hai',
  'plus',
]);

/**
 * Parses a receptionist voice transcript such as:
 * - "Rahul Sharma 9876543210"
 * - "Rahul Sharma nine eight seven six five four three two one zero"
 * - "Patient Anita double nine eight zero one two three four five six"
 * into clean { name, phone } fields.
 */
export function parseVoicePatientTranscript(raw: string): ParsedVoicePatient {
  const cleaned = String(raw || '')
    .replace(/[,.;:!?()\-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return {};

  const tokens = cleaned.split(' ');
  const digitChars: string[] = [];
  const nameTokens: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const lower = token.toLowerCase();

    // Direct numeric chunk (e.g., "98765", "43210", "+919876543210")
    const numeric = token.replace(/[^\d]/g, '');
    if (numeric.length > 0 && /^\+?\d+$/.test(token)) {
      digitChars.push(numeric);
      continue;
    }

    // Spoken multiplier: "double nine" / "triple zero"
    const mult = MULTIPLIERS[lower];
    if (mult && i + 1 < tokens.length) {
      const next = tokens[i + 1];
      const nextLower = next.toLowerCase();
      const mapped = WORD_TO_DIGIT[nextLower] ?? (/^\d$/.test(next) ? next : undefined);
      if (mapped !== undefined) {
        digitChars.push(mapped.repeat(mult));
        i += 1;
        continue;
      }
    }

    // Spoken single digit word (only treat "o" / "to" / "do" as digit when already reading digits or near digits)
    const mappedDigit = WORD_TO_DIGIT[lower];
    const isAmbiguousWord = lower === 'o' || lower === 'to' || lower === 'do';
    if (mappedDigit !== undefined && (!isAmbiguousWord || digitChars.join('').length > 0)) {
      digitChars.push(mappedDigit);
      continue;
    }

    if (FILLER_WORDS.has(lower)) continue;

    // Strip any embedded digits and keep readable name word
    const alpha = token.replace(/\d+/g, '').trim();
    if (alpha) nameTokens.push(alpha);
  }

  const combinedDigits = digitChars.join('');
  // Strip +91 / leading 0 if more than 10 digits spoken
  const normalizedPhone = combinedDigits.length >= 10 ? sanitizeDigits(combinedDigits, 10) : '';
  const phone = normalizedPhone.length === 10 ? normalizedPhone : undefined;

  const name = nameTokens.join(' ').trim() || undefined;
  return { name, phone };
}
