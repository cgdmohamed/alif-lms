import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Trash2, UsersRound, X } from 'lucide-react';
import { api, courseRunsApi, formatDate } from '../api/client';
import { fetchAllPages } from '../api/pagination';
import { useFormChanges } from '../lib/useFormChanges';
import type {
  ClassGroup,
  Course,
  CourseRunDetail,
  CourseRunStatus,
  CourseRunSummary,
  EligibleCourseRunInstructor,
  Member,
  Paginated,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { BusyButton, EmptyState, ErrorState, LoadingState, PageHeader, PageSection } from '@/components/system';
import { StatusBadge } from '../components/StatusBadge';
import {
  Button,
  Empty,
  ErrorBanner,
  errorText,
  Field,
  Input,
  Modal,
  ModalCancel,
  NativeSelect,
  RadioGroup,
  Pagination,
  SearchableSelect,
  SuccessBanner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';
import { statusLabel } from '../i18n/status';

const STATUSES: CourseRunStatus[] = ['DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED'];
/** Server pagination cap; selection lists must load every page, not just the first. */
const MAX_PAGE_SIZE = 100;

const instructorHints: Record<EligibleCourseRunInstructor['role'], string> = {
  PLATFORM_OWNER: 'مدير المنصة',
  PLATFORM_INSTRUCTOR: 'مدرس المنصة',
  SCHOOL_ADMIN: 'أدمن المدرسة',
  SCHOOL_TEACHER: 'معلم المدرسة',
};

type RunForm = {
  name: string;
  courseId: string;
  period: string;
  status: CourseRunStatus;
  leadInstructorId: string;
  additionalInstructorIds: string[];
  classGroupIds: string[];
  studentIds: string[];
};

type InstructorOption = { value: string; label: string; hint: string };

type PendingRemoval =
  | { kind: 'member'; id: string; label: string }
  | { kind: 'instructor'; id: string; label: string }
  | null;

const EMPTY_FORM: RunForm = {
  name: '',
  courseId: '',
  period: '',
  status: 'DRAFT',
  leadInstructorId: '',
  additionalInstructorIds: [],
  classGroupIds: [],
  studentIds: [],
};

function emptyPage<T>(pageSize: number): Paginated<T> {
  return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
}

function SelectionChips({
  labels,
  onRemove,
  empty,
}: {
  labels: Array<{ id: string; label: string }>;
  onRemove: (id: string) => void;
  empty: string;
}) {
  if (labels.length === 0) return <p className="muted text-sm">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {labels.map((item) => (
        <span key={item.id} className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-md bg-accent py-1 ps-3 pe-1 text-sm text-accent-foreground">
          <span className="min-w-0 wrap-anywhere">{item.label}</span>
          <button
            type="button"
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`إزالة ${item.label}`}
            onClick={() => onRemove(item.id)}
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

export function CourseRunsPage({
  schoolId,
  embedded = false,
  initialModal = false,
  onChanged,
  onActionConsumed,
}: {
  schoolId: string;
  embedded?: boolean;
  initialModal?: boolean;
  onChanged?: () => void;
  onActionConsumed?: () => void;
}) {
  const { me, session } = useAuth();
  const isOwner =
    me?.globalRole === 'PLATFORM_OWNER' || session?.user.globalRole === 'PLATFORM_OWNER';
  const canAssignCourse = isOwner || (session?.user.schoolId === schoolId && session?.user.schoolRole === 'SCHOOL_ADMIN');
  const canManage =
    isOwner ||
    Boolean(me?.permissions?.includes('SCHOOL_MANAGE')) ||
    Boolean(me?.memberships.some((item) => item.schoolId === schoolId && item.role === 'SCHOOL_ADMIN')) ||
    Boolean(
      schoolId && session?.user.schoolId === schoolId && session?.user.schoolRole === 'SCHOOL_ADMIN',
    );
  // A new run needs this school's classes and students, which platform operations cannot read.
  const canCreate =
    canManage &&
    (isOwner ||
      session?.user.schoolId === schoolId ||
      Boolean(me?.memberships.some((item) => item.schoolId === schoolId)));
  const [result, setResult] = useState<Paginated<CourseRunSummary>>(emptyPage<CourseRunSummary>(10));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<CourseRunStatus | ''>('');
  const [instructorFilter, setInstructorFilter] = useState('');
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [students, setStudents] = useState<Member[]>([]);
  const [instructorOptions, setInstructorOptions] = useState<InstructorOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [detail, setDetail] = useState<CourseRunDetail | null>(null);
  const [form, setForm] = useState<RunForm>(EMPTY_FORM);
  const [pickClass, setPickClass] = useState('');
  const [pickStudent, setPickStudent] = useState('');
  const [pickAdditional, setPickAdditional] = useState('');
  const [pendingClassIds, setPendingClassIds] = useState<string[]>([]);
  const [pendingStudentIds, setPendingStudentIds] = useState<string[]>([]);
  const [pendingInstructorIds, setPendingInstructorIds] = useState<string[]>([]);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const listRequest = useRef(0);
  const optionsRequest = useRef(0);
  const { dirty, markSaved } = useFormChanges(form, modal ? `${modal}:${detail?.id ?? 'new'}` : null);

  const loadOptions = useCallback(async () => {
    const current = ++optionsRequest.current;
    if (!schoolId) {
      setCourses([]);
      setClasses([]);
      setStudents([]);
      setInstructorOptions([]);
      setOptionsLoading(false);
      return;
    }
    setOptionsLoading(true);
    setOptionsError(null);
    try {
      const [allCourses, allClasses, allStudents, eligibleInstructors] = await Promise.all([
        fetchAllPages<Course>((page) =>
          api<Paginated<Course>>(`/library/courses?page=${page}&pageSize=${MAX_PAGE_SIZE}`),
        ),
        fetchAllPages<ClassGroup>((page) =>
          api<Paginated<ClassGroup>>(
            `/schools/${schoolId}/classes?page=${page}&pageSize=${MAX_PAGE_SIZE}`,
          ),
        ),
        fetchAllPages<Member>((page) =>
          api<Paginated<Member>>(
            `/schools/${schoolId}/members?role=STUDENT&page=${page}&pageSize=${MAX_PAGE_SIZE}`,
          ),
        ),
        fetchAllPages<EligibleCourseRunInstructor>((page) =>
          courseRunsApi.eligibleInstructors(schoolId, { page, pageSize: MAX_PAGE_SIZE }),
        ),
      ]);
      if (current !== optionsRequest.current) return;
      setCourses(allCourses);
      setClasses(allClasses);
      setStudents(allStudents);
      setInstructorOptions(
        eligibleInstructors.map((instructor) => ({
          value: instructor.userId,
          label: instructor.name,
          hint: instructorHints[instructor.role],
        })),
      );
    } catch (err: unknown) {
      if (current === optionsRequest.current) setOptionsError(errorText(err));
    } finally {
      if (current === optionsRequest.current) setOptionsLoading(false);
    }
  }, [schoolId]);

  const load = useCallback(async () => {
    const current = ++listRequest.current;
    if (!schoolId) {
      setResult(emptyPage<CourseRunSummary>(pageSize));
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (query) params.set('q', query);
      if (courseFilter) params.set('courseId', courseFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (instructorFilter) params.set('instructorId', instructorFilter);
      const next = await courseRunsApi.list(schoolId, Object.fromEntries(params));
      if (current !== listRequest.current) return;
      setResult(next);
      if (next.totalPages > 0 && page > next.totalPages) setPage(next.totalPages);
    } catch (err: unknown) {
      if (current === listRequest.current) setLoadError(errorText(err));
    } finally {
      if (current === listRequest.current) setLoading(false);
    }
  }, [schoolId, page, pageSize, query, courseFilter, statusFilter, instructorFilter]);

  useEffect(() => {
    void load();
    return () => { ++listRequest.current; };
  }, [load]);
  useEffect(() => {
    void loadOptions();
    return () => { ++optionsRequest.current; };
  }, [loadOptions]);

  useEffect(() => {
    setPage(1);
    setQuery('');
    setCourseFilter('');
    setStatusFilter('');
    setInstructorFilter('');
  }, [schoolId]);

  useEffect(() => {
    if (!initialModal) return;
    if (canCreate) {
      setForm(EMPTY_FORM);
      setDetail(null);
      setModal('create');
      setNotice(null);
    }
    onActionConsumed?.();
  }, [initialModal, canCreate, onActionConsumed]);

  const labelFor = {
    course: (id: string) => courses.find((course) => course.id === id)?.title ?? '—',
    instructor: (id: string) => instructorOptions.find((item) => item.value === id)?.label ?? '—',
    classGroup: (id: string) => classes.find((item) => item.id === id)?.name ?? '—',
    student: (id: string) => students.find((item) => item.user.id === id)?.user.name ?? '—',
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setDetail(null);
    setPickClass('');
    setPickStudent('');
    setPickAdditional('');
    setPendingClassIds([]);
    setPendingStudentIds([]);
    setPendingInstructorIds([]);
    setError(null);
    setNotice(null);
    setModal('create');
  };

  const openEdit = async (runId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await courseRunsApi.get(schoolId, runId);
      setDetail(next);
      setForm({
        name: next.name,
        courseId: next.courseId,
        period: next.period ?? '',
        status: next.status,
        leadInstructorId: next.leadInstructorId,
        additionalInstructorIds: next.instructors.map((item) => item.userId),
        classGroupIds: [
          ...new Set(next.members.map((item) => item.sourceClassGroupId).filter(Boolean) as string[]),
        ],
        studentIds: next.members.map((item) => item.studentId),
      });
      setPickClass('');
      setPickStudent('');
      setPickAdditional('');
      setPendingClassIds([]);
      setPendingStudentIds([]);
      setPendingInstructorIds([]);
      setModal('edit');
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const refreshDetail = useCallback(async () => {
    if (!detail) return;
    const next = await courseRunsApi.get(schoolId, detail.id);
    setDetail(next);
    await load();
    onChanged?.();
  }, [detail, schoolId, load, onChanged]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (modal === 'create') {
        const created = await courseRunsApi.create(schoolId, {
          name: form.name.trim(),
          courseId: form.courseId,
          period: form.period.trim() || undefined,
          status: form.status,
          leadInstructorId: form.leadInstructorId,
          additionalInstructorIds: form.additionalInstructorIds,
          members: {
            classGroupIds: form.classGroupIds,
            studentIds: form.studentIds,
          },
        });
        setNotice(`تم إنشاء المجموعة «${created.name}».`);
        setModal(null);
      } else if (detail) {
        const updated = await courseRunsApi.update(schoolId, detail.id, {
          name: form.name.trim(),
          period: form.period.trim() || null,
          status: form.status,
          leadInstructorId: form.leadInstructorId,
        });
        setDetail(updated);
        setNotice(`تم حفظ المجموعة «${updated.name}».`);
        markSaved();
      }
      await load();
      onChanged?.();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const assignGroupCourse = async () => {
    if (!detail || busy || !canAssignCourse) return;
    setBusy(true);
    setError(null);
    try {
      const { assigned } = await courseRunsApi.assignCourse(schoolId, detail.id);
      setNotice(assigned ? `تم إسناد الدورة إلى ${assigned} طالب.` : 'لا يوجد طلاب بحاجة إلى إسناد.');
      await refreshDetail();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const addMembers = async () => {
    if (!detail || (pendingClassIds.length === 0 && pendingStudentIds.length === 0)) return;
    setBusy(true);
    setError(null);
    try {
      const added = await courseRunsApi.addMembers(schoolId, detail.id, {
        classGroupIds: pendingClassIds,
        studentIds: pendingStudentIds,
      });
      setNotice(`تمت إضافة ${added.added} عضواً؛ العدد الكلي ${added.totalMembers}.`);
      setPendingClassIds([]);
      setPendingStudentIds([]);
      await refreshDetail();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const addInstructors = async () => {
    if (!detail || pendingInstructorIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const added = await courseRunsApi.addInstructors(schoolId, detail.id, {
        userIds: pendingInstructorIds,
      });
      setNotice(`تمت إضافة ${added.added} محاضر.`);
      setPendingInstructorIds([]);
      await refreshDetail();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoval = async () => {
    if (!detail || !pendingRemoval) return;
    setBusy(true);
    setError(null);
    try {
      if (pendingRemoval.kind === 'member') {
        await courseRunsApi.removeMember(schoolId, detail.id, pendingRemoval.id);
        setNotice('تمت إزالة العضو من المجموعة.');
      } else {
        await courseRunsApi.removeInstructor(schoolId, detail.id, pendingRemoval.id);
        setNotice('تمت إزالة المحاضر من المجموعة.');
      }
      setPendingRemoval(null);
      await refreshDetail();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const classOptions = classes.map((item) => ({
    value: item.id,
    label: item.name,
    hint: `${item.studentCount} طالب`,
  }));
  const studentOptions = students.map((item) => ({
    value: item.user.id,
    label: item.user.name,
    hint: item.classGroup?.name ?? 'بدون صف',
  }));
  const instructorPickOptions = instructorOptions.filter(
    (option) =>
      option.value !== form.leadInstructorId &&
      !(modal === 'edit' ? detail?.instructors.some((item) => item.userId === option.value) : form.additionalInstructorIds.includes(option.value)),
  );

  const content = (
    <PageSection
      title="المجموعات التدريبية"
      description="إدارة الطلاب والمحاضرين واللقاءات في مجموعة واحدة."
      actions={
        canCreate ? (
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            مجموعة جديدة
          </Button>
        ) : undefined
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="بحث">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setQuery(queryInput.trim());
            }}
            className="flex gap-2"
          >
            <Input
              value={queryInput}
              maxLength={80}
              placeholder="اسم المجموعة أو الدورة"
              type="search"
              aria-label="اسم المجموعة أو الدورة"
              onChange={(event) => setQueryInput(event.target.value)}
            />
            <Button type="submit" variant="outline" size="sm">بحث</Button>
          </form>
        </Field>
        <Field label="الدورة">
          <SearchableSelect
            options={[
              { value: '', label: 'كل الدورات' },
              ...courses.map((course) => ({ value: course.id, label: course.title })),
            ]}
            value={courseFilter}
            onValueChange={(value) => {
              setPage(1);
              setCourseFilter(value);
            }}
            clearable
          />
        </Field>
        <Field label="الحالة">
          <NativeSelect
            value={statusFilter}
            onChange={(event) => {
              setPage(1);
              setStatusFilter(event.target.value as CourseRunStatus | '');
            }}
          >
            <option value="">كل الحالات</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>{statusLabel(status, 'courseRun')}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="المحاضر">
          <SearchableSelect
            options={[
              { value: '', label: 'كل المحاضرين' },
              ...instructorOptions,
            ]}
            value={instructorFilter}
            onValueChange={(value) => {
              setPage(1);
              setInstructorFilter(value);
            }}
            clearable
          />
        </Field>
      </div>

      {loading ? <LoadingState label="جارٍ تحميل المجموعات..." /> : loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : result.items.length === 0 ? (
        <EmptyState title="لا توجد مجموعات تدريبية مطابقة." description="غيّر نطاق البحث، أو أنشئ مجموعة إذا كانت هذه أول مجموعة للمدرسة." />
      ) : (
        <div className="table-wrap overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>المجموعة</TableHead>
                <TableHead>الدورة</TableHead>
                <TableHead>المحاضر الرئيسي</TableHead>
                <TableHead>الفترة</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>الأعضاء</TableHead>
                <TableHead>المحاضرون</TableHead>
                <TableHead>آخر تحديث</TableHead>
                <TableHead>إجراءات</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((run) => (
                <TableRow key={run.id}>
                  <TableCell><strong>{run.name}</strong></TableCell>
                  <TableCell>{run.course.title}</TableCell>
                  <TableCell>{run.leadInstructor.name}</TableCell>
                  <TableCell dir="ltr" className="tabular-nums">{run.period ?? '—'}</TableCell>
                  <TableCell><StatusBadge status={run.status} domain="courseRun" /></TableCell>
                  <TableCell dir="ltr" className="tabular-nums">{run.memberCount}</TableCell>
                  <TableCell dir="ltr" className="tabular-nums">{run.instructorCount}</TableCell>
                  <TableCell>{formatDate(run.updatedAt)}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void openEdit(run.id)}
                    >
                      <Pencil className="size-4" aria-hidden />
                      تفاصيل
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {!loading && !loadError && <Pagination
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
        totalPages={result.totalPages}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />}
    </PageSection>
  );

  return (
    <div className={embedded ? 'space-y-4' : 'page-stack'}>
      {!embedded && (
        <PageHeader
          title="المجموعات التدريبية"
          description="إدارة المجموعات المرتبطة بالمدرسة والدورات والمحاضرين."
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading}
              onClick={() => {
                void load();
                void loadOptions();
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
              تحديث
            </Button>
          }
        />
      )}
      {!modal && <ErrorBanner error={error} />}
      {!modal && <SuccessBanner message={notice} />}
      {!modal && <ErrorBanner error={optionsError} onRetry={() => void loadOptions()} />}
      {content}

      {modal && (
        <Modal
          title={modal === 'create' ? 'مجموعة تدريبية جديدة' : `تفاصيل ${detail?.name ?? 'المجموعة'}`}
          onClose={() => setModal(null)}
          wide
          dirty={dirty || pendingClassIds.length > 0 || pendingStudentIds.length > 0 || pendingInstructorIds.length > 0}
          busy={busy}
        >
          <ErrorBanner error={error} />
          <SuccessBanner message={notice} />
          <ErrorBanner error={optionsError} onRetry={() => void loadOptions()} />
          {optionsLoading && <p role="status" className="mb-4 text-sm text-muted-foreground">جارٍ تحميل خيارات المدرسة والمحاضرين...</p>}
          <form className="form-grid" onSubmit={(event) => void save(event)}>
            <Field label="اسم المجموعة">
              <Input
                required
                minLength={2}
                maxLength={120}
                value={form.name}
                disabled={!canManage}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </Field>
            <Field label="الدورة" hint={modal === 'edit' ? 'لا يمكن تغيير دورة المجموعة بعد إنشائها' : undefined}>
              <SearchableSelect
                options={courses.map((course) => ({ value: course.id, label: course.title }))}
                value={form.courseId}
                disabled={modal === 'edit' || !canManage || optionsLoading || Boolean(optionsError)}
                required
                onValueChange={(value) => setForm((current) => ({ ...current, courseId: value }))}
              />
            </Field>
            <Field label="الفترة (اختياري)">
              <Input
                maxLength={50}
                value={form.period}
                disabled={!canManage}
                onChange={(event) => setForm((current) => ({ ...current, period: event.target.value }))}
              />
            </Field>
            <Field label="الحالة" className="md:col-span-2">
              <RadioGroup
                cards name="course-run-status"
                value={form.status}
                disabled={!canManage}
                onValueChange={(status) =>
                  setForm((current) => ({
                    ...current,
                    status,
                  }))
                }
                options={STATUSES.map((status) => ({ value: status, label: statusLabel(status, 'courseRun') }))}
              />
            </Field>
            <Field label="المحاضر الرئيسي">
              <SearchableSelect
                options={instructorOptions.map((option) => option)}
                value={form.leadInstructorId}
                disabled={!canManage || optionsLoading || Boolean(optionsError)}
                required
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    leadInstructorId: value,
                    additionalInstructorIds: current.additionalInstructorIds.filter((id) => id !== value),
                  }))
                }
              />
            </Field>

            {modal === 'create' && (
              <>
                <h3 className="m-0 border-t pt-4 text-lg font-bold md:col-span-2">أعضاء المجموعة</h3>
                <Field label="إضافة صفوف كاملة" hint="يمكن اختيار أكثر من صف في المجموعة الواحدة">
                  <SearchableSelect
                    options={classOptions}
                    value={pickClass}
                    placeholder="اختر صفاً لإضافته"
                    onValueChange={(value) => {
                      if (value && !form.classGroupIds.includes(value)) {
                        setForm((current) => ({
                          ...current,
                          classGroupIds: [...current.classGroupIds, value],
                        }));
                      }
                      setPickClass('');
                    }}
                  />
                </Field>
                <div>
                  <p className="mb-1 text-sm font-medium">الصفوف المختارة</p>
                  <SelectionChips
                    labels={form.classGroupIds.map((id) => ({ id, label: labelFor.classGroup(id) }))}
                    empty="لم تُختر صفوف؛ يمكن اختيار طلاب مباشرة."
                    onRemove={(id) =>
                      setForm((current) => ({
                        ...current,
                        classGroupIds: current.classGroupIds.filter((item) => item !== id),
                      }))
                    }
                  />
                </div>
                <Field label="إضافة طلاب مباشرة" hint="يبقى الطالب في المجموعة إذا انتقل إلى صف آخر.">
                  <SearchableSelect
                    options={studentOptions}
                    value={pickStudent}
                    placeholder="اختر طالباً لإضافته"
                    onValueChange={(value) => {
                      if (value && !form.studentIds.includes(value)) {
                        setForm((current) => ({
                          ...current,
                          studentIds: [...current.studentIds, value],
                        }));
                      }
                      setPickStudent('');
                    }}
                  />
                </Field>
                <div>
                  <p className="mb-1 text-sm font-medium">الطلاب المباشرون</p>
                  <SelectionChips
                    labels={form.studentIds.map((id) => ({ id, label: labelFor.student(id) }))}
                    empty="لا يوجد طلاب مباشرون."
                    onRemove={(id) =>
                      setForm((current) => ({
                        ...current,
                        studentIds: current.studentIds.filter((item) => item !== id),
                      }))
                    }
                  />
                </div>
                <Field label="محاضرون إضافيون">
                  <SearchableSelect
                    options={instructorPickOptions}
                    value={pickAdditional}
                    placeholder="اختر محاضراً إضافياً"
                    onValueChange={(value) => {
                      if (value && !form.additionalInstructorIds.includes(value)) {
                        setForm((current) => ({
                          ...current,
                          additionalInstructorIds: [...current.additionalInstructorIds, value],
                        }));
                      }
                      setPickAdditional('');
                    }}
                  />
                </Field>
                <div>
                  <p className="mb-1 text-sm font-medium">المحاضرون الإضافيون</p>
                  <SelectionChips
                    labels={form.additionalInstructorIds.map((id) => ({
                      id,
                      label: labelFor.instructor(id),
                    }))}
                    empty="لا يوجد محاضرون إضافيون."
                    onRemove={(id) =>
                      setForm((current) => ({
                        ...current,
                        additionalInstructorIds: current.additionalInstructorIds.filter(
                          (item) => item !== id,
                        ),
                      }))
                    }
                  />
                </div>
              </>
            )}

            {canManage && (
              <div className="form-actions">
                <ModalCancel disabled={busy}>
                  إغلاق
                </ModalCancel>
                <BusyButton type="submit" busy={busy} busyLabel="جارٍ الحفظ..." disabled={optionsLoading || Boolean(optionsError) || !form.courseId || !form.leadInstructorId}>
                  {modal === 'create' ? 'إنشاء المجموعة' : 'حفظ التعديلات'}
                </BusyButton>
              </div>
            )}
          </form>

          {modal === 'edit' && detail && (
            <div className="mt-5 space-y-4 border-t pt-4">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">طلاب المجموعة</h3>
                  {canAssignCourse && detail.members.some((member) => member.courseAccess === 'UNASSIGNED') && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void assignGroupCourse()}>
                      إسناد الدورة للطلاب
                    </Button>
                  )}
                </div>
                {detail.members.length === 0 ? (
                  <Empty>لا يوجد أعضاء في هذه المجموعة.</Empty>
                ) : (
                  <div className="table-wrap overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>الطالب</TableHead>
                          <TableHead>الصف عند الإضافة</TableHead>
                          <TableHead>تاريخ الإضافة</TableHead>
                          <TableHead>الوصول إلى الدورة</TableHead>
                          <TableHead>إزالة</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.members.map((member) => (
                          <TableRow key={member.id}>
                            <TableCell>
                              {member.student.name}
                              <small className="muted block" dir="ltr">{member.student.email}</small>
                            </TableCell>
                            <TableCell>{labelFor.classGroup(member.sourceClassGroupId ?? '')}</TableCell>
                            <TableCell>{formatDate(member.joinedAt)}</TableCell>
                            <TableCell>{{
                              GRANTED: 'متاح',
                              UNASSIGNED: 'لم تُسند الدورة',
                              UNAVAILABLE: 'الترخيص أو المقاعد غير متاحة',
                              INACTIVE: 'الطالب غير نشط',
                            }[member.courseAccess]}</TableCell>
                            <TableCell>
                              {canManage && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="icon-sm"
                                  aria-label={`إزالة ${member.student.name}`}
                                  onClick={() =>
                                    setPendingRemoval({
                                      kind: 'member',
                                      id: member.id,
                                      label: member.student.name,
                                    })
                                  }
                                >
                                  <Trash2 className="size-4" aria-hidden />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {canManage && (
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <Field label="إضافة صفوف">
                      <SearchableSelect
                        options={classOptions}
                        value={pickClass}
                        placeholder="اختر صفاً"
                        onValueChange={(value) => {
                          if (value && !pendingClassIds.includes(value)) {
                            setPendingClassIds((current) => [...current, value]);
                          }
                          setPickClass('');
                        }}
                      />
                    </Field>
                    <Field label="إضافة طلاب">
                      <SearchableSelect
                        options={studentOptions}
                        value={pickStudent}
                        placeholder="اختر طالباً"
                        onValueChange={(value) => {
                          if (value && !pendingStudentIds.includes(value)) {
                            setPendingStudentIds((current) => [...current, value]);
                          }
                          setPickStudent('');
                        }}
                      />
                    </Field>
                    <div>
                      <p className="mb-1 text-sm font-medium">صفوف جديدة</p>
                      <SelectionChips
                        labels={pendingClassIds.map((id) => ({ id, label: labelFor.classGroup(id) }))}
                        empty="لم تُختر صفوف جديدة."
                        onRemove={(id) => setPendingClassIds((current) => current.filter((item) => item !== id))}
                      />
                    </div>
                    <div>
                      <p className="mb-1 text-sm font-medium">طلاب جدد</p>
                      <SelectionChips
                        labels={pendingStudentIds.map((id) => ({ id, label: labelFor.student(id) }))}
                        empty="لم يُختر طلاب جدد."
                        onRemove={(id) => setPendingStudentIds((current) => current.filter((item) => item !== id))}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy || (pendingClassIds.length === 0 && pendingStudentIds.length === 0)}
                        onClick={() => void addMembers()}
                      >
                        <UsersRound className="size-4" aria-hidden />
                        إضافة الأعضاء المحددين
                      </Button>
                    </div>
                  </div>
                )}
              </section>

              <section className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">المحاضرون الإضافيون</h3>
                  <span className="muted tiny tabular-nums" dir="ltr">{detail.instructors.length} محاضر</span>
                </div>
                {detail.instructors.length === 0 ? (
                  <Empty>لا يوجد محاضرون إضافيون.</Empty>
                ) : (
                  <div className="table-wrap overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>الاسم</TableHead>
                          <TableHead>البريد الإلكتروني</TableHead>
                          <TableHead>تاريخ الإضافة</TableHead>
                          <TableHead>إزالة</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.instructors.map((instructor) => (
                          <TableRow key={instructor.id}>
                            <TableCell>{instructor.user.name}</TableCell>
                            <TableCell dir="ltr">{instructor.user.email}</TableCell>
                            <TableCell>{formatDate(instructor.createdAt)}</TableCell>
                            <TableCell>
                              {canManage && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="icon-sm"
                                  aria-label={`إزالة ${instructor.user.name}`}
                                  onClick={() =>
                                    setPendingRemoval({
                                      kind: 'instructor',
                                      id: instructor.userId,
                                      label: instructor.user.name,
                                    })
                                  }
                                >
                                  <Trash2 className="size-4" aria-hidden />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {canManage && (
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <Field label="إضافة محاضر">
                      <SearchableSelect
                        options={instructorPickOptions}
                        value={pickAdditional}
                        placeholder="اختر محاضراً"
                        onValueChange={(value) => {
                          if (value && !pendingInstructorIds.includes(value)) {
                            setPendingInstructorIds((current) => [...current, value]);
                          }
                          setPickAdditional('');
                        }}
                      />
                    </Field>
                    <div>
                      <p className="mb-1 text-sm font-medium">محاضرون جدد</p>
                      <SelectionChips
                        labels={pendingInstructorIds.map((id) => ({ id, label: labelFor.instructor(id) }))}
                        empty="لم يُختر محاضرون جدد."
                        onRemove={(id) => setPendingInstructorIds((current) => current.filter((item) => item !== id))}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy || pendingInstructorIds.length === 0}
                        onClick={() => void addInstructors()}
                      >
                        <Plus className="size-4" aria-hidden />
                        إضافة المحاضرين المحددين
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </Modal>
      )}

      <ConfirmDialog
        open={pendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval(null);
        }}
        title={pendingRemoval?.kind === 'member' ? 'إزالة عضو من المجموعة' : 'إزالة محاضر من المجموعة'}
        description={`سيُزال «${pendingRemoval?.label ?? ''}» من هذه المجموعة التدريبية فقط.`}
        confirmLabel="إزالة"
        busy={busy}
        error={error}
        onConfirm={() => void confirmRemoval()}
      />
    </div>
  );
}
