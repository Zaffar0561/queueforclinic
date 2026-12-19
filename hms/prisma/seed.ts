import bcrypt from 'bcryptjs';
import { PrismaClient, type ModuleKey, type PlanTier } from '@prisma/client';
import { buildDefaultRolePermissions, MODULE_CATALOG, PLAN_ENTITLEMENTS } from '../src/lib/domain';

const prisma = new PrismaClient();

async function seedClinic(opts: {
  slug: string;
  name: string;
  tagline: string;
  address: string;
  brandColor: string;
  plan: PlanTier;
  phone: string;
  upiId: string;
  adminEmail: string;
  doctors: Array<{ name: string; specialty: string; email: string; fee: number }>;
  receptionists: Array<{
    name: string;
    email: string;
    permissions?: Array<{
      moduleKey: ModuleKey;
      canRead: boolean;
      canCreate: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }>;
  }>;
}) {
  const ent = PLAN_ENTITLEMENTS[opts.plan];
  const renewsAt = new Date(Date.now() + 30 * 86_400_000);

  const clinic = await prisma.clinic.upsert({
    where: { slug: opts.slug },
    update: {},
    create: {
      slug: opts.slug,
      name: opts.name,
      tagline: opts.tagline,
      address: opts.address,
      brandColor: opts.brandColor,
      plan: opts.plan,
      phone: opts.phone,
      upiId: opts.upiId,
      renewsAt,
      maxDoctors: ent.maxDoctors,
      dailyTokenCap: ent.dailyTokenCap,
      status: 'ACTIVE',
    },
  });

  for (const mod of MODULE_CATALOG) {
    await prisma.clinicModule.upsert({
      where: { clinicId_moduleKey: { clinicId: clinic.id, moduleKey: mod.key } },
      update: {},
      create: {
        clinicId: clinic.id,
        moduleKey: mod.key,
        enabled: ent.defaultModules.includes(mod.key),
      },
    });
  }

  for (const rp of buildDefaultRolePermissions(clinic.id)) {
    await prisma.rolePermission.upsert({
      where: {
        clinicId_role_moduleKey: {
          clinicId: rp.clinicId,
          role: rp.role,
          moduleKey: rp.moduleKey,
        },
      },
      update: {},
      create: rp,
    });
  }

  if (!process.env.SEED_PASSWORD) throw new Error('SEED_PASSWORD is required; no default seed password');
  const pwHash = await bcrypt.hash(process.env.SEED_PASSWORD, 10);

  await prisma.user.upsert({
    where: { email: opts.adminEmail },
    update: { passwordHash: pwHash },
    create: {
      email: opts.adminEmail,
      name: `${opts.name} Admin`,
      passwordHash: pwHash,
      role: 'CLINIC_ADMIN',
      clinicId: clinic.id,
    },
  });

  for (const rec of opts.receptionists) {
    const recUser = await prisma.user.upsert({
      where: { email: rec.email },
      update: { passwordHash: pwHash },
      create: {
        email: rec.email,
        name: rec.name,
        passwordHash: pwHash,
        role: 'RECEPTIONIST',
        clinicId: clinic.id,
      },
    });

    if (rec.permissions?.length) {
      for (const perm of rec.permissions) {
        await prisma.userPermission.upsert({
          where: { userId_moduleKey: { userId: recUser.id, moduleKey: perm.moduleKey } },
          update: perm,
          create: { userId: recUser.id, ...perm },
        });
      }
    }
  }

  for (const d of opts.doctors) {
    const docUser = await prisma.user.upsert({
      where: { email: d.email },
      update: { passwordHash: pwHash },
      create: {
        email: d.email,
        name: d.name,
        passwordHash: pwHash,
        role: 'DOCTOR',
        clinicId: clinic.id,
      },
    });
    const existingDoc = await prisma.doctor.findUnique({ where: { userId: docUser.id } });
    if (!existingDoc) {
      await prisma.doctor.create({
        data: {
          clinicId: clinic.id,
          userId: docUser.id,
          name: d.name,
          specialty: d.specialty,
          consultationFee: d.fee,
          defaultMins: 10,
          shifts: ['Morning', 'Evening'],
        },
      });
    }
  }

  return clinic;
}

async function main() {
  if (!process.env.SEED_PASSWORD) { console.warn('SEED_PASSWORD not set; skipping seed (no default password).'); return; }
  const superHash = await bcrypt.hash(process.env.SEED_PASSWORD, 10);
  await prisma.user.upsert({
    where: { email: 'superadmin@queueflow.hms' },
    update: { passwordHash: superHash },
    create: {
      email: 'superadmin@queueflow.hms',
      name: 'Platform Super Admin',
      passwordHash: superHash,
      role: 'SUPER_ADMIN',
      clinicId: null,
    },
  });

  await seedClinic({
    slug: 'sharma-clinic',
    name: 'Sharma Clinic',
    tagline: 'Compassionate Family & OPD Care',
    address: '14 MG Road, Indiranagar, Bengaluru 560038',
    brandColor: '#0075de',
    plan: 'BASIC',
    phone: '+91 98450 22110',
    upiId: 'sharmaclinic@upi',
    adminEmail: 'admin@sharma.hms',
    doctors: [
      { name: 'Dr. Rakesh Sharma', specialty: 'General Physician', email: 'dr.sharma@sharma.hms', fee: 400 },
    ],
    receptionists: [
      { name: 'Priya Front Desk', email: 'desk@sharma.hms' },
    ],
  });

  await seedClinic({
    slug: 'sanjeevani-hospital',
    name: 'Sanjeevani Hospital',
    tagline: '24x7 Multispeciality OPD & Diagnostics',
    address: '88 Residency Road, Bengaluru 560025',
    brandColor: '#0f766e',
    plan: 'PRO',
    phone: '+91 98450 77880',
    upiId: 'sanjeevani@upi',
    adminEmail: 'admin@sanjeevani.hms',
    doctors: [
      { name: 'Dr. Meera Iyer', specialty: 'General Medicine', email: 'dr.meera@sanjeevani.hms', fee: 600 },
    ],
    receptionists: [
      {
        name: 'Ananya (Senior Reception)',
        email: 'desk@sanjeevani.hms',
        permissions: [
          { moduleKey: 'OPD_QUEUE', canRead: true, canCreate: true, canUpdate: true, canDelete: true },
          { moduleKey: 'PATIENT_MASTER', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
          { moduleKey: 'OPD_BILLING', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
          { moduleKey: 'WHATSAPP_QR', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
          { moduleKey: 'SETTINGS', canRead: true, canCreate: false, canUpdate: true, canDelete: false },
        ],
      },
      {
        name: 'Rohan (Queue Counter 2)',
        email: 'desk2@sanjeevani.hms',
        permissions: [
          { moduleKey: 'OPD_QUEUE', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
          { moduleKey: 'PATIENT_MASTER', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
          { moduleKey: 'OPD_BILLING', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
          { moduleKey: 'WHATSAPP_QR', canRead: true, canCreate: true, canUpdate: false, canDelete: false },
          { moduleKey: 'SETTINGS', canRead: false, canCreate: false, canUpdate: false, canDelete: false },
        ],
      },
    ],
  });

  console.log('Seeded QueueFlow OPD SaaS successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
