import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Terms · QueueForClinic' };

const sections: [string, string][] = [
  ['The service', 'QueueForClinic is an OPD token queue system for clinics and small hospitals: reception token desk, doctor queue screen, patient live tracking page, and WhatsApp token messages. It is not a medical record system and does not give medical advice.'],
  ['Plans and price', 'Basic ₹2,499/month, Pro ₹4,999/month, Ultra ₹8,999/month. On Basic and Pro, patients pay the consultation fee at the clinic desk; there is no online payment. Online payment and automatic WhatsApp sending are Ultra features, enabled per clinic when available.'],
  ['Clinic responsibilities', 'The clinic is responsible for correct patient details, its staff logins and passwords, the WhatsApp number it sends from, and fees it charges patients. Staff must change the first password given to them and keep it private.'],
  ['Patient use', 'The patient tracking page is read-only. Token order is decided by the clinic; emergency patients may be seen out of turn at the doctor\u2019s discretion. QueueForClinic does not guarantee a fixed waiting time.'],
  ['Fair use', 'Do not misuse the service: no fake bookings, no trying to access another clinic\u2019s data, no spam messages. We may suspend an account that breaks these rules or does not pay after notice.'],
  ['Availability', 'We work to keep the service fast and available, but internet, hosting or WhatsApp outages can interrupt it. Clinics should keep a paper token backup for emergencies.'],
  ['Liability', 'To the extent allowed by law, our liability is limited to the fees paid for the month in which the problem occurred. We are not liable for clinic decisions, patient outcomes, or losses from wrong details entered by clinic staff.'],
  ['Ending the service', 'A clinic can stop at the end of a paid month. We can end an account for misuse or non-payment after notice. On request, clinic data is deleted after account closure, except records we must keep by law.'],
  ['Changes', 'If these terms change in a material way, the updated version will be posted on this page with a new date. Continued use after that means acceptance.'],
];

export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10">
      <h1 className="text-3xl font-bold">Terms of Service</h1>
      <p className="mt-2 text-sm text-neutral-500">QueueForClinic · Updated 20 December 2026</p>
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
