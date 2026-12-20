'use client';

import { useQuery } from '@tanstack/react-query';
import type { PermissionAction } from '@/lib/domain';

export interface MePermissionsResponse {
  user: {
    id?: string;
    name: string;
    email: string;
    role: string;
    clinicId: string | null;
    clinicSlug: string | null;
  };
  clinic: {
    name: string;
    slug: string;
    plan: string;
    logoUrl?: string;
    brandColor?: string;
    opdBookingOpen?: boolean;
  } | null;
  permissions: Array<{
    moduleKey: string;
    canRead: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canDelete: boolean;
  }>;
}

export function usePermissions() {
  const query = useQuery<MePermissionsResponse>({
    queryKey: ['me-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/permissions/me');
      if (!res.ok) throw new Error('Unauthorized');
      return res.json();
    },
    staleTime: 30_000,
  });

  const role = query.data?.user?.role ?? '';
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isClinicAdmin = role === 'CLINIC_ADMIN' || role === 'DOCTOR'; // Doctor = Admin
  const isRoleAdmin = role === 'CLINIC_ADMIN';
  const isDoctor = role === 'DOCTOR';
  const isReceptionist = role === 'RECEPTIONIST';

  const can = (moduleKey: string, action: PermissionAction): boolean => {
    if (isSuperAdmin) return false;
    const perm = query.data?.permissions?.find((p) => p.moduleKey === moduleKey);
    if (!perm) return false;
    if (isClinicAdmin) return true;
    return Boolean(perm[action]);
  };

  const canAccessPage = (href: string): boolean => {
    if (isSuperAdmin) return href.startsWith('/superadmin');
    if (href === '/app/dashboard') return true;
    if (href === '/app/profile') return true;
    if (href === '/app/change-password') return true;
    if (href === '/app/desk') return can('OPD_QUEUE', 'canRead');
    if (href === '/app/doctor') return (isClinicAdmin || isDoctor) && can('OPD_QUEUE', 'canRead');
    if (href === '/app/patients') return can('PATIENT_MASTER', 'canRead');
    if (href === '/app/billing') return can('OPD_BILLING', 'canRead');
    if (href === '/app/analytics') return can('OPD_QUEUE', 'canRead');
    if (href === '/app/settings') return isClinicAdmin && can('SETTINGS', 'canRead');
    return false;
  };

  return {
    ...query,
    role,
    isSuperAdmin,
    isClinicAdmin,
    isRoleAdmin,
    isDoctor,
    isReceptionist,
    can,
    canAccessPage,
  };
}
