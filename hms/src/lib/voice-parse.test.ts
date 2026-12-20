import { describe, expect, it } from 'vitest';
import { parseVoicePatientTranscript } from '@/lib/voice-parse';

describe('parseVoicePatientTranscript', () => {
  it('parses name and numeric mobile number', () => {
    expect(parseVoicePatientTranscript('Rahul Sharma 9876543210')).toEqual({
      name: 'Rahul Sharma',
      phone: '9876543210',
    });
  });

  it('parses spaced numeric chunks and strips +91 country code', () => {
    expect(parseVoicePatientTranscript('Priya Nair +91 98765 43210')).toEqual({
      name: 'Priya Nair',
      phone: '9876543210',
    });
  });

  it('parses spoken English digits including double/triple', () => {
    expect(
      parseVoicePatientTranscript('Anita double nine eight seven six five four three two one')
    ).toEqual({
      name: 'Anita',
      phone: '9987654321',
    });
  });

  it('parses spoken Hindi digits and strips filler words', () => {
    expect(
      parseVoicePatientTranscript('patient Imran phone nau aath saat chhe paanch char teen do ek shunya')
    ).toEqual({
      name: 'Imran',
      phone: '9876543210',
    });
  });

  it('keeps name cleanly when fewer than 10 digits are spoken', () => {
    expect(parseVoicePatientTranscript('Ameen Khan 9876')).toEqual({
      name: 'Ameen Khan',
      phone: undefined,
    });
  });

  it('extracts age and gender alongside name and phone', () => {
    expect(
      parseVoicePatientTranscript('Meera Nair, 42 years female, 98450-12345')
    ).toEqual({
      name: 'Meera Nair',
      phone: '9845012345',
      age: 42,
      gender: 'Female',
    });
  });
});
