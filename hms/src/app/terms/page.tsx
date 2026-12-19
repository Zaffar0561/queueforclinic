import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Terms · QueueForClinic' };

const sections: [string, string][] = [
  [
    'Who you are dealing with',
    'QueueForClinic is provided by Tasweek Ind, Kalaburagi, Karnataka, India. You can reach us at hello@tasweekind.com or +91 99165 12356. These terms are between the clinic that signs up and Tasweek Ind.',
  ],
  [
    'The service',
    'QueueForClinic is an OPD token queue system for clinics and small hospitals: reception token desk, doctor queue screen, patient live tracking page, and WhatsApp token messages. It is not a medical record system and does not give medical advice.',
  ],
  [
    'Plans and price',
    'Basic \u20b92,499/month, Pro \u20b94,999/month, Ultra \u20b98,999/month. On Basic and Pro, patients pay the consultation fee at the clinic desk; there is no online payment. Online payment and automatic WhatsApp sending are Ultra features, enabled per clinic when available.',
  ],
  [
    'Clinic responsibilities',
    'The clinic is responsible for correct patient details, its staff logins and passwords, the WhatsApp number it sends from, and fees it charges patients. Staff must change the first password given to them and keep it private.',
  ],
  [
    'Patient data',
    'The clinic decides what patient details go into QueueForClinic and is the data fiduciary for them. Tasweek Ind processes that data only on the clinic\u2019s instructions, as described in the Privacy Policy. The clinic is responsible for taking each patient\u2019s consent, and a parent or guardian\u2019s consent before a patient under 18 is registered, and for answering its patients\u2019 data requests.',
  ],
  [
    'Patient use',
    'The patient tracking page is read-only. Token order is decided by the clinic; emergency patients may be seen out of turn at the doctor\u2019s discretion. QueueForClinic does not guarantee a fixed waiting time.',
  ],
  [
    'Fair use',
    'Do not misuse the service: no fake bookings, no trying to access another clinic\u2019s data, no spam messages. We may suspend an account that breaks these rules or does not pay after notice.',
  ],
  [
    'Availability',
    'We work to keep the service fast and available, but internet, hosting or WhatsApp outages can interrupt it. Clinics should keep a paper token backup for emergencies.',
  ],
  [
    'Liability',
    'To the extent allowed by law, our liability is limited to the fees paid for the month in which the problem occurred. We are not liable for clinic decisions, patient outcomes, or losses from wrong details entered by clinic staff.',
  ],
  [
    'Ending the service',
    'A clinic can stop at the end of a paid month. We can end an account for misuse or non-payment after notice. On request, clinic data is deleted after account closure, except records we must keep by law.',
  ],
  [
    'Questions and complaints',
    'Write to hello@tasweekind.com, addressed to the Grievance Officer, Tasweek Ind, or call +91 99165 12356. We reply within 30 days.',
  ],
  [
    'Governing law',
    'These terms are governed by the laws of India, and the courts at Kalaburagi, Karnataka have jurisdiction.',
  ],
  [
    'Changes',
    'If these terms change in a material way, the updated version will be posted on this page with a new date. Continued use after that means acceptance.',
  ],
];

export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10">
      <h1 className="text-3xl font-bold">Terms of Service</h1>
      <p className="mt-2 text-sm text-neutral-500">QueueForClinic by Tasweek Ind · Updated 20 December 2026</p>
      {sections.map(([title, body]) => (
        <section key={title} className="mt-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 leading-7 text-neutral-700">{body}</p>
        </section>
      ))}
      <p className="mt-10 text-sm text-neutral-500">
        <Link href="/privacy" className="underline">Privacy Policy</Link>
        {' · '}
        <Link href="/login" className="underline">Staff login</Link>
      </p>
    </main>
  );
}
