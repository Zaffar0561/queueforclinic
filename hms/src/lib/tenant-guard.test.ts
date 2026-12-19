import { beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.fn();
const findUniqueMock = vi.fn();

vi.mock('@/lib/auth', () => ({ auth: () => authMock() }));
vi.mock('@/lib/db', () => ({
  db: { user: { findUnique: (...args: unknown[]) => findUniqueMock(...args) } },
}));

import { requireSuperAdmin, requireTenantSession } from '@/lib/guard';

function dbUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-a',
    email: 'desk@clinic-a.example',
    name: 'Desk A',
    role: 'RECEPTIONIST',
    clinicId: 'clinic-a',
    isActive: true,
    clinic: {
      id: 'clinic-a',
      slug: 'clinic-a',
      status: 'ACTIVE',
      renewsAt: new Date(Date.now() + 30 * 24 * 3600_000),
      graceDays: 3,
      modules: [{ enabled: true }],
      rolePermissions: [
        { role: 'RECEPTIONIST', canRead: true, canCreate: true, canUpdate: true, canDelete: false },
      ],
    },
    userPermissions: [],
    ...overrides,
  };
}

describe('tenant isolation guard', () => {
  beforeEach(() => {
    authMock.mockReset();
    findUniqueMock.mockReset();
    authMock.mockResolvedValue({ user: { id: 'user-a' } });
  });

  it('derives clinicId from DB user, never from client input', async () => {
    findUniqueMock.mockResolvedValue(dbUser());
    const { clinicId, user } = await requireTenantSession('OPD_QUEUE', 'canRead');
    expect(clinicId).toBe('clinic-a');
    expect(user.clinicId).toBe('clinic-a');
  });

  it('rejects superadmin on tenant routes and receptionist on superadmin', async () => {
    findUniqueMock.mockResolvedValue(dbUser({ role: 'SUPER_ADMIN', clinicId: null, clinic: null }));
    await expect(requireTenantSession('OPD_QUEUE', 'canRead')).rejects.toMatchObject({ status: 403 });

    findUniqueMock.mockResolvedValue(dbUser());
    await expect(requireSuperAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it('rejects inactive user and paused clinic even with a valid session token', async () => {
    findUniqueMock.mockResolvedValue(dbUser({ isActive: false }));
    await expect(requireTenantSession('OPD_QUEUE', 'canRead')).rejects.toMatchObject({ status: 401 });

    const paused = dbUser();
    (paused.clinic as Record<string, unknown>).status = 'SUSPENDED';
    findUniqueMock.mockResolvedValue(paused);
    await expect(requireTenantSession('OPD_QUEUE', 'canRead')).rejects.toMatchObject({ status: 402 });
  });

  it('rejects missing module permission for receptionist', async () => {
    const u = dbUser();
    (u.clinic as Record<string, unknown>).rolePermissions = [
      { role: 'RECEPTIONIST', canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ];
    findUniqueMock.mockResolvedValue(u);
    await expect(requireTenantSession('OPD_QUEUE', 'canCreate')).rejects.toMatchObject({ status: 403 });
  });
});
