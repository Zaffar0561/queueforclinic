import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacy · QueueForClinic' };

const sections: [string, string][] = [
  [
    'Who we are',
    'QueueForClinic is an OPD queue product run by Tasweek Ind, Kalaburagi, Karnataka, India. For anything on this page you can reach us at hello@tasweekind.com or +91 99165 12356.',
  ],
  [
    'Who is responsible for patient data',
    'The clinic decides what patient details it collects, why it collects them and how long it keeps them: the clinic is the data fiduciary. Tasweek Ind runs QueueForClinic for the clinic and handles that data only on the clinic\u2019s instructions: we are the data processor. If you are a patient and want your details corrected or removed, ask the clinic first; we act on the clinic\u2019s instruction.',
  ],
  [
    'What the app holds',
    'Patient name, mobile number, token number, doctor, shift, visit date and time, and fee or payment status entered by clinic staff. Staff account details: name, email and a hashed password. Patients do not create an account or install an app.',
  ],
  [
    'Why we hold it',
    'Only to run the clinic queue: issue tokens, show live waiting status, send the token link on WhatsApp, and keep the clinic\u2019s billing records. We do not sell patient data, we do not use it for advertising, and we do not use it to train AI models.',
  ],
  [
    'WhatsApp messages',
    'On Basic and Pro plans, reception sends the token message from the clinic\u2019s own WhatsApp using a pre-filled WhatsApp link. On Ultra, the same message goes through Meta\u2019s WhatsApp Cloud API from the QueueForClinic number, with the clinic name in the text. The message contains the clinic name, patient name, token number and tracking link. WhatsApp delivery is governed by WhatsApp\u2019s own terms.',
  ],
  [
    'Who can see it',
    'Only the clinic that created the token, through its Doctor and Receptionist logins. The public tracking page shows token numbers and statuses; it never shows patient names or phone numbers.',
  ],
  [
    'Children',
    'Patients under 18 must be registered by a parent or guardian, who gives consent on the child\u2019s behalf. Clinic staff should not book a child\u2019s token without that consent. We do not knowingly hold a child\u2019s details without a guardian\u2019s consent.',
  ],
  [
    'Who else handles it',
    'We use a small set of service providers, and only for the job named: Vercel (application hosting, United States), Neon (PostgreSQL database, hosted on AWS in the United States), Resend (sending staff invite and password-reset emails) and Meta (WhatsApp Cloud API, Ultra plan only). We do not share clinic or patient data with anyone else except where the law requires it.',
  ],
  [
    'How long we keep it',
    'Queue and billing records are kept while the clinic account is active, so the clinic can see its own history. When a clinic closes its account we delete its clinic data within 90 days, except records the clinic or the law requires to be kept longer.',
  ],
  [
    'Your rights and how to complain',
    'Patients can ask their clinic to correct or delete their details. Clinics can ask us for a copy or deletion of clinic data, or for a correction. Write to the Grievance Officer, Tasweek Ind, at hello@tasweekind.com, or call +91 99165 12356. We reply within 30 days. This follows India\u2019s Digital Personal Data Protection Act, 2023. If you are not satisfied with our answer you can complain to the Data Protection Board of India.',
  ],
  [
    'Security',
    'Passwords are stored hashed, password-reset codes are hashed and expire in 10 minutes, access is limited by login role, and traffic is served over HTTPS. No system is perfect: if we find a data incident affecting a clinic, we tell that clinic without undue delay.',
  ],
  [
    'Changes',
    'If this policy changes in a material way, the updated version will be posted on this page with a new date.',
  ],
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10">
      <h1 className="text-3xl font-bold">Privacy Policy</h1>
      <p className="mt-2 text-sm text-neutral-500">QueueForClinic by Tasweek Ind · Updated 20 December 2026</p>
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
