import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacy · QueueForClinic' };

const sections: [string, string][] = [
  ['What we collect', 'Patient name, mobile number, token number, doctor, visit date and time, and fee details entered by the clinic. Clinic staff account details such as name and email. We do not ask patients to create an account or install an app.'],
  ['Why we collect it', 'Only to run the clinic queue: issue tokens, show live waiting status, let reception send the token link on WhatsApp, and keep clinic billing records. We do not sell patient data and we do not use it for advertising.'],
  ['WhatsApp messages', 'On Basic and Pro plans, reception sends the token message from the clinic number using a WhatsApp link. The message contains the hospital name, patient name, token number and tracking link. WhatsApp delivery is governed by WhatsApp\u2019s terms.'],
  ['Who can see it', 'Only the clinic that created the token, through its Doctor and Receptionist logins. The public tracking page shows token status without showing other patients\u2019 names or numbers.'],
  ['How long we keep it', 'Queue and billing records are kept while the clinic account is active, so the clinic can see its history. A clinic can ask us to delete its data when it stops using QueueForClinic.'],
  ['Your rights', 'Patients can ask the clinic to correct or delete their details. Clinics can ask us for a copy or deletion of their clinic data. We act on verified requests under India DPDP Act, 2023.'],
  ['Security', 'Passwords are stored hashed, password-reset codes are hashed and expire in 10 minutes, and access is limited by login role. No system is perfect; if we find a data incident affecting a clinic, we will inform that clinic.'],
  ['Changes', 'If this policy changes in a material way, the updated version will be posted on this page with a new date.'],
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10">
      <h1 className="text-3xl font-bold">Privacy Policy</h1>
      <p className="mt-2 text-sm text-neutral-500">QueueForClinic · Updated 20 December 2026</p>
      {sections.map(([title, body]) => (
        <section key={title} className="mt-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 leading-7 text-neutral-700">{body}</p>
        </section>
      ))}
      <p className="mt-10 text-sm text-neutral-500">
        <Link href="/terms" className="underline">Terms of Service</Link>
        {' · '}
        <Link href="/login" className="underline">Staff login</Link>
      </p>
    </main>
  );
}
