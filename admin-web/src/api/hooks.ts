import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { api } from './client';
import type { Course, Paginated, School } from './types';

export type Option = { id: string; name: string };

export function useSchoolOptions() {
  const { me } = useAuth();
  const [schools, setSchools] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    // Scoped staff need a tenant picker: SCHOOL_MANAGE can list schools, while
    // finance staff intentionally lack that permission and use the billing picker.
    const isOwner = me?.globalRole === 'PLATFORM_OWNER';
    const canListSchools = isOwner || Boolean(me?.permissions?.includes('SCHOOL_MANAGE'));
    const isScopedFinance =
      !isOwner && !canListSchools && Boolean(me?.permissions?.includes('FINANCE_MANAGE'));
    if (canListSchools || isScopedFinance) {
      setLoading(true);
      const request = isScopedFinance
        ? api<Option[]>('/billing/school-options')
        : api<Paginated<School>>('/schools?pageSize=100').then((result) => result.items);
      request
        .then((rows) => {
          setSchools(rows.map((row) => ({ id: row.id, name: row.name })));
          setError(null);
        })
        .catch((err: unknown) => setError(err instanceof Error ? err.message : 'تعذر تحميل المدارس'))
        .finally(() => setLoading(false));
      return;
    }
    setSchools(
      (me?.memberships ?? [])
        .filter((membership) => membership.role !== 'STUDENT')
        .map((membership) => ({ id: membership.schoolId, name: membership.school.name })),
    );
    setLoading(false);
  }, [me]);

  useEffect(reload, [reload]);
  return { schools, loading, error, reload };
}

export function useCourseOptions() {
  const [courses, setCourses] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    api<Paginated<Course>>('/library/courses?pageSize=100')
      .then((result) => setCourses(result.items.map((row) => ({ id: row.id, name: row.title }))))
      .catch(() => setCourses([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(reload, [reload]);
  return { courses, loading, reload };
}
