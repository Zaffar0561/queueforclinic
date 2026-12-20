import { sanitizeDigits } from '@/lib/domain';

export interface ParsedVoicePatient {
  name?: string;
  phone?: string;
  age?: number;
  gender?: 'Male' | 'Female' | 'Other';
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
  'no',
  'mobile',
  'mob',
  'contact',
  'call',
  'naam',
  'hai',
  'is',
  'for',
  'his',
  'her',
  'my',
  'the',
  'a',
  'an',
  'book',
  'token',
  'add',
  'register',
  'please',
  'ji',
  'sir',
  'madam',
  'maam',
  'um',
  'uh',
  'plus',
  'country',
  'code',
  'years',
  'year',
  'old',
  'yrs',
  'yr',
  'age',
  'saal',
]);

/**
 * Deterministic parser for receptionist voice transcripts such as:
 * - "Rahul Sharma 9876543210"
 * - "Rahul Sharma, 98765-43210"
 * - "Patient name is Anita double nine eight zero one two three four five six"
 * - "Meera Nair, 42 years female, 98450 12345"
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
  let age: number | undefined;
  let gender: 'Male' | 'Female' | 'Other' | undefined;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const lower = token.toLowerCase();

    if (lower === 'male' || lower === 'man' || lower === 'gentleman') {
      gender = 'Male';
      continue;
    }
    if (lower === 'female' || lower === 'woman' || lower === 'lady') {
      gender = 'Female';
      continue;
    }

    // Age pattern: "42 years" / "age 42" / "42 yr" / "42 saal"
    const nextLower = tokens[i + 1]?.toLowerCase() ?? '';
    const prevLower = tokens[i - 1]?.toLowerCase() ?? '';
    if (/^\d{1,3}$/.test(token)) {
      const n = Number(token);
      if (
        n >= 0 &&
        n <= 120 &&
        (prevLower === 'age' ||
          nextLower === 'year' ||
          nextLower === 'years' ||
          nextLower === 'yr' ||
          nextLower === 'yrs' ||
          nextLower === 'saal')
      ) {
        age = n;
        continue;
      }
    }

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
      const nextDigit = WORD_TO_DIGIT[next.toLowerCase()] ?? (/^\d$/.test(next) ? next : undefined);
      if (nextDigit !== undefined) {
        digitChars.push(nextDigit.repeat(mult));
        i += 1;
        continue;
      }
    }

    // Spoken single digit word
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
  const normalizedPhone = combinedDigits.length >= 10 ? sanitizeDigits(combinedDigits, 10) : '';
  const phone = normalizedPhone.length === 10 ? normalizedPhone : undefined;

  const name = nameTokens.join(' ').trim() || undefined;
  return {
    ...(name ? { name } : {}),
    ...(phone ? { phone } : {}),
    ...(age !== undefined ? { age } : {}),
    ...(gender ? { gender } : {}),
  };
}
