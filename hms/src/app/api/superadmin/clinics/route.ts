import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ModuleKey, PlanTier, Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import {
  buildDefaultRolePermissions,
  DEFAULT_SHIFT_TIMINGS,
  formatOpdHoursFromShifts,
  isSafeLogoUrl,
  isValidPhone10,
  isValidUpiId,
  normalizePhone10,
  MAX_LOGO_DATA_URI_LEN,
  MODULE_CATALOG,
  PLAN_ENTITLEMENTS,
} from '@/lib/domain';
import { requireSuperAdmin } from '@/lib/guard';
import { apiError } from '@/lib/http';
import { verifyEmailDeliverable } from '@/lib/email-server';
import { resolvePublicBaseUrl } from '@/lib/whatsapp';

async function sendWelcomeEmail(params: Parameters<typeof import('@/lib/email').sendWelcomeEmail>[0]) {
  try { const m = await import('@/lib/email'); return await m.sendWelcomeEmail(params); } catch { return { sent: false }; }
}

const permissionItemSchema = z.object({
  moduleKey: z.nativeEnum(ModuleKey),
  canRead: z.boolean(),
  canCreate: z.boolean(),
  canUpdate: z.boolean(),
  canDelete: z.boolean(),
});

const receptionistInputSchema = z.object({
  name: z.string().trim().min(2, 'Receptionist name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid receptionist email'),
  password: z.string().min(8).max(100).optional(),
  permissions: z.array(permissionItemSchema).optional(),
});

const createClinicSchema = z.object({
  name: z.string().trim().min(2, 'Hospital name must be at least 2 characters').max(80),
  slug: z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/, 'Invalid URL slug').optional(),
  city: z.string().trim().max(80).optional(),
  timings: z.string().trim().max(120).optional(),
  whatsappNumber: z.string().optional(),
  paymentGatewayEnabled: z.boolean().optional(),
  whatsappCloudApiEnabled: z.boolean().optional(),
  receptionistName: z.string().trim().min(2).max(80).optional(),
  receptionistEmail: z.string().trim().email('Enter a valid receptionist email').optional(),
  plan: z.nativeEnum(PlanTier),
  phone: z.string().optional(),
  address: z.string().optional(),
  tagline: z.string().optional(),
  logoUrl: z
    .string()
    .max(MAX_LOGO_DATA_URI_LEN, 'Logo image is too large (max 500 KB)')
    .refine((v) => isSafeLogoUrl(v, { allowEmpty: true, allowRelative: true }), 'Invalid or unsafe logo URL')
    .optional(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  upiId: z.string().trim().max(100).refine(isValidUpiId, 'Enter a valid UPI ID (e.g. clinic@upi)').optional(),
  enabledModules: z.array(z.nativeEnum(ModuleKey)).optional(),
  shiftTimings: z
    .object({
      Morning: z.object({ start: z.string(), end: z.string(), enabled: z.boolean() }),
      Evening: z.object({ start: z.string(), end: z.string(), enabled: z.boolean() }),
    })
    .optional(),
  adminEmail: z.string().trim().email().optional(),
  adminPassword: z.string().min(8, 'Admin password must be at least 8 characters').max(100).optional(),
  doctorName: z.string().trim().min(2, 'Doctor name must be at least 2 characters').max(80),
  doctorSpecialty: z
    .string()
    .trim()
    .transform((v) => (v.length === 0 ? undefined : v))
    .pipe(z.string().min(2, 'Doctor specialty must be at least 2 characters').max(80).optional())
    .optional(),
  doctorFee: z.number().int().min(0).max(50000).optional(),
  doctorDefaultMins: z.number().int().min(2).max(60).optional(),
  doctorEmail: z.string().trim().email('Enter a valid doctor email'),
  doctorPassword: z.string().min(8).max(100).optional(),
  receptionists: z.array(receptionistInputSchema).optional(),
});

const patchClinicSchema = z.object({
  clinicId: z.string().min(1).optional(),
  updateSuperAdminEmail: z
    .object({
      newEmail: z.string().trim().email('Enter a valid email address'),
    })
    .optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  plan: z.nativeEnum(PlanTier).optional(),
  extendDays: z.number().int().min(1).max(365).optional(),
  maxDoctors: z.number().int().min(1).max(50).optional(),
  dailyTokenCap: z.number().int().min(10).max(5000).optional(),
  paymentGatewayEnabled: z.boolean().optional(),
  whatsappCloudApiEnabled: z.boolean().optional(),
  moduleToggle: z
    .object({
      moduleKey: z.nativeEnum(ModuleKey),
      enabled: z.boolean(),
    })
    .optional(),
  branding: z
    .object({
      name: z.string().min(2).max(80).optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
      tagline: z.string().optional(),
      logoUrl: z
        .string()
        .max(MAX_LOGO_DATA_URI_LEN, 'Logo image is too large (max 500 KB)')
        .refine((v) => isSafeLogoUrl(v, { allowEmpty: true, allowRelative: true }), 'Invalid or unsafe logo URL')
        .optional(),
      brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      upiId: z.string().optional(),
    })
    .optional(),
  addReceptionist: receptionistInputSchema.optional(),
  updateUserPermissions: z
    .object({
      userId: z.string().min(1),
      permissions: z.array(permissionItemSchema),
    })
    .optional(),
  toggleUser: z
    .object({
      userId: z.string().min(1),
      isActive: z.boolean(),
    })
    .optional(),
  resetPassword: z
    .object({
      userId: z.string().min(1),
      newPassword: z.string().min(8, 'Password must be at least 8 characters').max(100),
    })
    .optional(),
  updateUserEmail: z
    .object({
      userId: z.string().min(1),
      newEmail: z.string().trim().email('Enter a valid email address'),
    })
    .optional(),
});

function formatZodIssue(err: z.ZodError): string {
  const issue = err.issues[0];
  if (!issue) return 'Invalid hospital or staff details.';
  const field = issue.path.length ? `${issue.path.join('.')}: ` : '';
  return `${field}${issue.message}`;
}

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const q = (req.nextUrl.searchParams.get('q') || '').trim();
    const statusParam = (req.nextUrl.searchParams.get('status') || '').trim().toUpperCase();
    const planParam = (req.nextUrl.searchParams.get('plan') || '').trim().toUpperCase();
    const pageRaw = Number(req.nextUrl.searchParams.get('page') || '1');
    const limitRaw = Number(req.nextUrl.searchParams.get('limit') || '50');
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(200, Math.floor(limitRaw)) : 50;
    const skip = (page - 1) * limit;

    const where: Prisma.ClinicWhereInput = {
      ...(statusParam === 'ACTIVE' || statusParam === 'SUSPENDED' ? { status: statusParam } : {}),
      ...(planParam === 'BASIC' || planParam === 'PRO' || planParam === 'ULTRA' ? { plan: planParam } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, clinics] = await Promise.all([
      db.clinic.count({ where }),
      db.clinic.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          modules: true,
          doctors: {
            select: {
              id: true,
              name: true,
              specialty: true,
              consultationFee: true,
              doctorState: true,
              userId: true,
            },
          },
          users: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
              userPermissions: true,
            },
          },
          _count: { select: { doctors: true, patients: true, queueTokens: true, users: true, invoices: true } },
        },
      }),
    ]);

    return NextResponse.json({
      clinics,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireSuperAdmin();
    const parsed = createClinicSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: formatZodIssue(parsed.error) }, { status: 400 });
    }

    const d = parsed.data;
    const genPassword = () => `Qfc-${crypto.randomBytes(6).toString('base64url')}`;
    const receptionists = d.receptionists?.length
      ? d.receptionists
      : d.receptionistName && d.receptionistEmail
        ? [{ name: d.receptionistName, email: d.receptionistEmail, password: undefined, permissions: undefined }]
        : [];
    if (!receptionists.length) {
      return NextResponse.json({ error: 'Receptionist name and email are required' }, { status: 400 });
    }
    const whatsappNumber = normalizePhone10(d.whatsappNumber || d.phone || '');
    if ((d.whatsappNumber || d.phone) && !isValidPhone10(whatsappNumber)) {
      return NextResponse.json({ error: 'Enter a valid Indian WhatsApp number (10 digits starting 6, 7, 8 or 9)' }, { status: 400 });
    }
    let slug = d.slug || d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    if (await db.clinic.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${slug.slice(0, 34)}-${crypto.randomBytes(2).toString('hex')}`;
    }
    const doctorPassword = d.doctorPassword || genPassword();
    const recPasswords = receptionists.map((r) => r.password || genPassword());
    const emailsToCheck = [
      d.doctorEmail,
      ...(d.adminEmail ? [d.adminEmail] : []),
      ...receptionists.map((r) => r.email),
    ];
    const emailChecks = await Promise.all(emailsToCheck.map((em) => verifyEmailDeliverable(em)));
    const badEmail = emailChecks.find((c) => !c.valid);
    if (badEmail) {
      return NextResponse.json({ error: badEmail.reason || 'Invalid email' }, { status: 400 });
    }

    const ent = PLAN_ENTITLEMENTS[d.plan];
    const shiftTimings = d.shiftTimings ?? DEFAULT_SHIFT_TIMINGS;
    const opdHours = d.timings || formatOpdHoursFromShifts(shiftTimings);
    const enabledSet = new Set(d.enabledModules?.length ? d.enabledModules : ent.defaultModules);

    const docHash = await bcrypt.hash(doctorPassword, 10);
    const recHashes = await Promise.all(recPasswords.map((pw) => bcrypt.hash(pw, 10)));
    const adminHash = d.adminPassword ? await bcrypt.hash(d.adminPassword, 10) : null;

    const clinic = await db.$transaction(async (tx) => {
      const created = await tx.clinic.create({
        data: {
          slug,
          name: d.name,
          plan: d.plan,
          phone: whatsappNumber,
          city: d.city ?? '',
          paymentGatewayEnabled: d.plan === 'ULTRA' && d.paymentGatewayEnabled === true,
          whatsappCloudApiEnabled: d.plan === 'ULTRA' && d.whatsappCloudApiEnabled === true,
          address: d.address ?? '',
          tagline: d.tagline ?? '',
          logoUrl: d.logoUrl ?? '',
          brandColor: d.brandColor ?? '#0075de',
          upiId: d.upiId ?? '',
          shiftTimings: shiftTimings as unknown as Prisma.InputJsonValue,
          opdHours,
          renewsAt: new Date(Date.now() + 30 * 86_400_000),
          maxDoctors: ent.maxDoctors,
          dailyTokenCap: ent.dailyTokenCap,
        },
      });

      await tx.clinicModule.createMany({
        data: MODULE_CATALOG.map((m) => ({
          clinicId: created.id,
          moduleKey: m.key,
          enabled: enabledSet.has(m.key),
        })),
      });

      await tx.rolePermission.createMany({
        data: buildDefaultRolePermissions(created.id),
      });

      if (d.adminEmail && adminHash) {
        await tx.user.create({
          data: {
            email: d.adminEmail.toLowerCase().trim(),
            name: `${d.name} Admin`,
            passwordHash: adminHash,
            role: 'CLINIC_ADMIN',
            clinicId: created.id,
          },
        });
      }

      const docUser = await tx.user.create({
        data: {
          email: d.doctorEmail.toLowerCase().trim(),
          name: d.doctorName,
          passwordHash: docHash,
          role: 'DOCTOR',
          clinicId: created.id,
        },
      });

      await tx.doctor.create({
        data: {
          clinicId: created.id,
          userId: docUser.id,
          name: d.doctorName,
          specialty: d.doctorSpecialty ?? 'General Physician',
          consultationFee: d.doctorFee ?? 500,
          defaultMins: d.doctorDefaultMins ?? 10,
          shifts: ['Morning', 'Evening'],
        },
      });

      for (let i = 0; i < receptionists.length; i++) {
        const rec = receptionists[i];
        const recUser = await tx.user.create({
          data: {
            email: rec.email.toLowerCase().trim(),
            name: rec.name,
            passwordHash: recHashes[i],
            role: 'RECEPTIONIST',
            clinicId: created.id,
          },
        });
        if (rec.permissions?.length) {
          await tx.userPermission.createMany({
            data: rec.permissions.map((p) => ({
              userId: recUser.id,
              moduleKey: p.moduleKey,
              canRead: p.canRead,
              canCreate: p.canCreate,
              canUpdate: p.canUpdate,
              canDelete: p.canDelete,
            })),
          });
        }
      }

      await tx.auditLog.create({
        data: {
          clinicId: created.id,
          userId: admin.id,
          action: 'CLINIC_PROVISIONED',
          entityType: 'Clinic',
          entityId: created.id,
          metadata: {
            plan: d.plan,
            slug,
            receptionistCount: receptionists.length,
          },
        },
      });

      return created;
    });

    const origin = resolvePublicBaseUrl(req.nextUrl.origin);
    const loginUrl = `${origin}/login`;
    void Promise.resolve().then(() => sendWelcomeEmail({
      to: d.doctorEmail.toLowerCase().trim(),
      recipientName: d.doctorName,
      role: 'DOCTOR',
      hospitalName: clinic.name,
      hospitalSlug: clinic.slug,
      temporaryPassword: doctorPassword,
      loginUrl,
      plan: clinic.plan,
      renewsAt: clinic.renewsAt,
    })).catch(() => undefined);
    receptionists.forEach((rec, i) => {
      void Promise.resolve().then(() => sendWelcomeEmail({
        to: rec.email.toLowerCase().trim(),
        recipientName: rec.name,
        role: 'RECEPTIONIST',
        hospitalName: clinic.name,
        hospitalSlug: clinic.slug,
        temporaryPassword: recPasswords[i],
        loginUrl,
      })).catch(() => undefined);
    });

    const bookingUrl = `${origin}/book/${clinic.slug}`;
    const trackUrl = `${origin}/track/${clinic.slug}`;
    const copyMessage = [
      `Namaste ${d.doctorName}, your QueueForClinic is ready for ${clinic.name}.`,
      `Login: ${loginUrl}`,
      `Doctor: ${d.doctorEmail.toLowerCase().trim()} / ${doctorPassword}`,
      ...receptionists.map((r, i) => `Receptionist: ${r.email.toLowerCase().trim()} / ${recPasswords[i]}`),
      `Patient link: ${trackUrl}`,
    ].join('\n');
    return NextResponse.json(
      { clinic, bookingUrl, trackUrl, loginUrl, copyMessage, credentials: { doctor: { email: d.doctorEmail.toLowerCase().trim(), password: doctorPassword }, receptionists: receptionists.map((r, i) => ({ name: r.name, email: r.email.toLowerCase().trim(), password: recPasswords[i] })) } },
      { status: 201 }
    );
  } catch (err) {
    return apiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await requireSuperAdmin();
    const parsed = patchClinicSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: formatZodIssue(parsed.error) }, { status: 400 });
    }

    const d = parsed.data;
    if (d.updateSuperAdminEmail) {
      const emailCheck = await verifyEmailDeliverable(d.updateSuperAdminEmail.newEmail);
      if (!emailCheck.valid) {
        return NextResponse.json({ error: emailCheck.reason || 'Invalid email address' }, { status: 400 });
      }
      const conflict = await db.user.findUnique({ where: { email: emailCheck.email } });
      if (conflict && conflict.id !== admin.id) {
        return NextResponse.json({ error: 'This email is already assigned to another account.' }, { status: 409 });
      }
      const updated = await db.user.update({
        where: { id: admin.id },
        data: { email: emailCheck.email },
        select: { id: true, email: true, role: true },
      });
      return NextResponse.json({ user: updated });
    }
    if (!d.clinicId) {
      return NextResponse.json({ error: 'clinicId: Required' }, { status: 400 });
    }
    const clinic = await db.clinic.findUnique({ where: { id: d.clinicId } });
    if (!clinic) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

    if (d.moduleToggle) {
      await db.clinicModule.upsert({
        where: {
          clinicId_moduleKey: { clinicId: d.clinicId, moduleKey: d.moduleToggle.moduleKey },
        },
        update: { enabled: d.moduleToggle.enabled },
        create: {
          clinicId: d.clinicId,
          moduleKey: d.moduleToggle.moduleKey,
          enabled: d.moduleToggle.enabled,
        },
      });
    }

    if (d.addReceptionist) {
      const emailCheck = await verifyEmailDeliverable(d.addReceptionist.email);
      if (!emailCheck.valid) {
        return NextResponse.json({ error: emailCheck.reason || 'Invalid receptionist email' }, { status: 400 });
      }
      const recPw = d.addReceptionist.password || `Qfc-${crypto.randomBytes(6).toString('base64url')}`;
      const pwHash = await bcrypt.hash(recPw, 10);
      const recUser = await db.user.create({
        data: {
          email: emailCheck.email,
          name: d.addReceptionist.name,
          passwordHash: pwHash,
          role: 'RECEPTIONIST',
          clinicId: d.clinicId,
        },
      });
      if (d.addReceptionist.permissions?.length) {
        await db.userPermission.createMany({
          data: d.addReceptionist.permissions.map((p) => ({
            userId: recUser.id,
            moduleKey: p.moduleKey,
            canRead: p.canRead,
            canCreate: p.canCreate,
            canUpdate: p.canUpdate,
            canDelete: p.canDelete,
          })),
        });
      }
      void sendWelcomeEmail({
        to: emailCheck.email,
        recipientName: d.addReceptionist.name,
        role: 'RECEPTIONIST',
        hospitalName: clinic.name,
        hospitalSlug: clinic.slug,
        temporaryPassword: recPw,
        loginUrl: `${resolvePublicBaseUrl(req.nextUrl.origin)}/login`,
      });
    }

    if (d.updateUserPermissions) {
      const targetUser = await db.user.findFirst({
        where: { id: d.updateUserPermissions.userId, clinicId: d.clinicId },
      });
      if (!targetUser) {
        return NextResponse.json({ error: 'Staff member not found in hospital' }, { status: 404 });
      }
      for (const p of d.updateUserPermissions.permissions) {
        await db.userPermission.upsert({
          where: { userId_moduleKey: { userId: targetUser.id, moduleKey: p.moduleKey } },
          update: {
            canRead: p.canRead,
            canCreate: p.canCreate,
            canUpdate: p.canUpdate,
            canDelete: p.canDelete,
          },
          create: {
            userId: targetUser.id,
            moduleKey: p.moduleKey,
            canRead: p.canRead,
            canCreate: p.canCreate,
            canUpdate: p.canUpdate,
            canDelete: p.canDelete,
          },
        });
      }
    }

    if (d.toggleUser) {
      await db.user.updateMany({
        where: { id: d.toggleUser.userId, clinicId: d.clinicId },
        data: { isActive: d.toggleUser.isActive },
      });
    }

    if (d.resetPassword) {
      const passwordHash = await bcrypt.hash(d.resetPassword.newPassword, 10);
      const updatedUser = await db.user.updateMany({
        where: { id: d.resetPassword.userId, clinicId: d.clinicId },
        data: { passwordHash },
      });
      if (updatedUser.count === 0) {
        return NextResponse.json({ error: 'Staff user not found in this clinic' }, { status: 404 });
      }
    }

    if (d.updateUserEmail) {
      const emailCheck = await verifyEmailDeliverable(d.updateUserEmail.newEmail);
      if (!emailCheck.valid) {
        return NextResponse.json({ error: emailCheck.reason || 'Invalid email address' }, { status: 400 });
      }
      const conflict = await db.user.findUnique({ where: { email: emailCheck.email } });
      if (conflict && conflict.id !== d.updateUserEmail.userId) {
        return NextResponse.json({ error: 'This email is already assigned to another account.' }, { status: 409 });
      }
      const targetUser = await db.user.findFirst({
        where: { id: d.updateUserEmail.userId, clinicId: d.clinicId },
      });
      if (!targetUser) {
        return NextResponse.json({ error: 'Staff user not found in this clinic' }, { status: 404 });
      }
      await db.user.update({
        where: { id: targetUser.id },
        data: { email: emailCheck.email },
      });
      if (targetUser.role === 'DOCTOR' || targetUser.role === 'RECEPTIONIST' || targetUser.role === 'CLINIC_ADMIN') {
        void sendWelcomeEmail({
          to: emailCheck.email,
          recipientName: targetUser.name,
          role: targetUser.role,
          hospitalName: clinic.name,
          hospitalSlug: clinic.slug,
          loginUrl: `${resolvePublicBaseUrl(req.nextUrl.origin)}/login`,
          isEmailUpdate: true,
        });
      }
    }

    const updateData: Record<string, unknown> = {};
    if (d.status) updateData.status = d.status;
    const effectivePlan = d.plan ?? clinic.plan;
    if (d.plan) {
      const ent = PLAN_ENTITLEMENTS[d.plan];
      updateData.plan = d.plan;
      updateData.maxDoctors = ent.maxDoctors;
      updateData.dailyTokenCap = ent.dailyTokenCap;
      if (d.plan !== 'ULTRA') {
        updateData.paymentGatewayEnabled = false;
        updateData.whatsappCloudApiEnabled = false;
      }
    }
    if (d.maxDoctors !== undefined) {
      updateData.maxDoctors = d.maxDoctors;
    }
    if (d.dailyTokenCap !== undefined) {
      updateData.dailyTokenCap = d.dailyTokenCap;
    }
    // Ultra toggles: superadmin only, auto-off on Basic/Pro
    if (d.paymentGatewayEnabled !== undefined) {
      updateData.paymentGatewayEnabled = effectivePlan === 'ULTRA' && d.paymentGatewayEnabled;
    }
    if (d.whatsappCloudApiEnabled !== undefined) {
      updateData.whatsappCloudApiEnabled = effectivePlan === 'ULTRA' && d.whatsappCloudApiEnabled;
    }
    if (d.extendDays) {
      const base = Math.max(clinic.renewsAt.getTime(), Date.now());
      updateData.renewsAt = new Date(base + d.extendDays * 86_400_000);
    }
    if (d.branding) {
      if (d.branding.name !== undefined) updateData.name = d.branding.name;
      if (d.branding.phone !== undefined) updateData.phone = d.branding.phone ? normalizePhone10(d.branding.phone) : '';
      if (d.branding.address !== undefined) updateData.address = d.branding.address;
      if (d.branding.tagline !== undefined) updateData.tagline = d.branding.tagline;
      if (d.branding.logoUrl !== undefined) updateData.logoUrl = d.branding.logoUrl;
      if (d.branding.brandColor !== undefined) updateData.brandColor = d.branding.brandColor;
      if (d.branding.upiId !== undefined) updateData.upiId = d.branding.upiId;
    }

    const updated =
      Object.keys(updateData).length > 0
        ? await db.clinic.update({ where: { id: d.clinicId }, data: updateData })
        : clinic;

    await db.auditLog.create({
      data: {
        clinicId: d.clinicId,
        userId: admin.id,
        action: 'CLINIC_UPDATED',
        entityType: 'Clinic',
        entityId: d.clinicId,
        metadata: {
          status: d.status,
          plan: d.plan,
          extendDays: d.extendDays,
          moduleToggle: d.moduleToggle,
        },
      },
    });

    return NextResponse.json({ clinic: updated });
  } catch (err) {
    return apiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await requireSuperAdmin();
    const email = (req.nextUrl.searchParams.get('email') || '').trim().toLowerCase();
    if (email) {
      const user = await db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, include: { clinic: { select: { id: true, name: true, slug: true } } } });
      if (!user) return NextResponse.json({ deleted: false, email, reason: 'not found' });
      if (user.role === 'SUPER_ADMIN') return NextResponse.json({ error: 'Cannot delete superadmin' }, { status: 400 });
      const info = { email: user.email, name: user.name, role: user.role, clinic: user.clinic };
      await db.$transaction(async (tx) => {
        await tx.user.delete({ where: { id: user.id } });
        await tx.auditLog.create({
          data: {
            clinicId: user.clinic?.id ?? null,
            userId: admin.id,
            action: 'USER_DELETED',
            entityType: 'User',
            entityId: user.id,
            metadata: { email: user.email, role: user.role },
          },
        });
      });
      return NextResponse.json({ deleted: true, ...info });
    }
    const clinicId = req.nextUrl.searchParams.get('clinicId') || '';
    if (!clinicId) return NextResponse.json({ error: 'clinicId required' }, { status: 400 });
    await db.$transaction(async (tx) => {
      await tx.paymentIntent.deleteMany({ where: { clinicId } });
      await tx.invoice.deleteMany({ where: { clinicId } });
      await tx.queueToken.deleteMany({ where: { clinicId } });
      await tx.patient.deleteMany({ where: { clinicId } });
      await tx.clinic.delete({ where: { id: clinicId } });
      await tx.auditLog.create({
        data: {
          clinicId: null,
          userId: admin.id,
          action: 'CLINIC_DELETED',
          entityType: 'Clinic',
          entityId: clinicId,
          metadata: {},
        },
      });
    });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return apiError(err);
  }
}
