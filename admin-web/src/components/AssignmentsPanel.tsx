import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type {
  Assignment,
  AssignmentTarget,
  ClassGroup,
  Course,
  Member,
  Paginated,
  SeatUsage,
} from '../api/types';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  Field,
  Input,
  Modal,
  NativeSelect,
  Pagination,
  SuccessBanner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui';

const EMPTY_FORM = {
  courseId: '',
  target: 'CLASS' as AssignmentTarget,
  classGroupId: '',
  studentId: '',
  dueAt: '',
};

type Props = {
  schoolId: string;
};

function SeatSummary({ usage }: { usage: SeatUsage | null }) {
  if (!usage) {
    return <Empty>لا يوجد ترخيص فعّال لهذه الدورة.</Empty>;
  }
  const tone = usage.remaining > 0 ? 'success' : 'danger';
  return (
    <div className="kv-list">
      <div><span className="muted">المقاعد</span><Badge tone="info">{usage.seats}</Badge></div>
      <div><span className="muted">المستخدم</span><Badge tone="warning">{usage.used}</Badge></div>
      <div><span className="muted">المتبقي</span><Badge tone={tone}>{usage.remaining}</Badge></div>
    </div>
  );
}

export function AssignmentsPanel({ schoolId }: Props) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [students, setStudents] = useState<Member[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<Assignment>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [seatUsage, setSeatUsage] = useState<SeatUsage | null>(null);
  const [formSeatUsage, setFormSeatUsage] = useState<SeatUsage | null>(null);
  const [filterCourseId, setFilterCourseId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [modalOpen, setModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<Paginated<Course>>('/library/courses?pageSize=100')
      .then((data) => {
        if (!active) return;
        setCourses(data.items);
        setFilterCourseId((current) => current || data.items[0]?.id || '');
      })
      .catch((err: unknown) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    Promise.all([
      api<Paginated<ClassGroup>>(`/schools/${schoolId}/classes?pageSize=100`),
      api<Paginated<Member>>(`/schools/${schoolId}/members?role=STUDENT&pageSize=100`),
    ])
      .then(([classData, memberData]) => {
        if (!active) return;
        setClasses(classData.items);
        setStudents(memberData.items.filter((member) => member.status === 'ACTIVE'));
      })
      .catch((err: unknown) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [schoolId]);

  const loadAssignments = useCallback(() => {
    if (!schoolId) {
      setResult({ items: [], total: 0, page, pageSize, totalPages: 1 });
      return;
    }
    let active = true;
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (filterCourseId) query.set('courseId', filterCourseId);
    api<Paginated<Assignment>>(`/schools/${schoolId}/assignments?${query.toString()}`)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((err: unknown) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [schoolId, filterCourseId, page, pageSize]);

  useEffect(loadAssignments, [loadAssignments]);

  useEffect(() => {
    setPage(1);
  }, [schoolId, filterCourseId]);

  useEffect(() => {
    if (!schoolId || !filterCourseId) {
      setSeatUsage(null);
      return;
    }
    let active = true;
    api<SeatUsage | null>(
      `/schools/${schoolId}/assignments/seats?courseId=${encodeURIComponent(filterCourseId)}`,
    )
      .then((usage) => {
        if (active) setSeatUsage(usage);
      })
      .catch((err: unknown) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [schoolId, filterCourseId]);

  useEffect(() => {
    if (!schoolId || !form.courseId || !modalOpen) {
      setFormSeatUsage(null);
      return;
    }
    let active = true;
    api<SeatUsage | null>(
      `/schools/${schoolId}/assignments/seats?courseId=${encodeURIComponent(form.courseId)}`,
    )
      .then((usage) => {
        if (active) setFormSeatUsage(usage);
      })
      .catch((err: unknown) => {
        if (active) setError(errorText(err));
      });
    return () => {
      active = false;
    };
  }, [schoolId, form.courseId, modalOpen]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, courseId: filterCourseId || courses[0]?.id || '' });
    setError(null);
    setNotice(null);
    setModalOpen(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/assignments`, {
        method: 'POST',
        body: {
          courseId: form.courseId,
          target: form.target,
          ...(form.target === 'CLASS'
            ? { classGroupId: form.classGroupId }
            : { studentId: form.studentId }),
          ...(form.dueAt ? { dueAt: new Date(form.dueAt).toISOString() } : {}),
        },
      });
      setNotice('تم تعيين الدورة');
      setModalOpen(false);
      setFilterCourseId(form.courseId);
      setPage(1);
      loadAssignments();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (assignmentId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/assignments/${assignmentId}`, { method: 'DELETE' });
      setNotice('تم إلغاء التعيين');
      loadAssignments();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const targetName = (assignment: Assignment): string => {
    if (assignment.target === 'CLASS') return assignment.classGroup?.name ?? 'صف محذوف';
    return assignment.student?.name ?? students.find((item) => item.user.id === assignment.studentId)?.user.name ?? 'طالب غير معروف';
  };

  return (
    <Card
      title="تعيين الدورات والمقاعد"
      subtitle="التعيين هو ما يمنح الطالب أو الصف الوصول إلى الدورة ضمن المقاعد المرخّصة."
      actions={<Button type="button" onClick={openCreate}>تعيين جديد</Button>}
    >
      <ErrorBanner error={error} />
      <SuccessBanner message={notice} />

      <div className="filter-bar">
        <Field label="الدورة">
          <NativeSelect value={filterCourseId} onChange={(event) => setFilterCourseId(event.target.value)}>
            <option value="">كل الدورات</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </NativeSelect>
        </Field>
      </div>

      <SeatSummary usage={seatUsage} />

      {result.items.length === 0 ? (
        <Empty>لا توجد تعيينات لهذه الدورة.</Empty>
      ) : (
        <div className="table-wrap">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الدورة</TableHead>
                <TableHead>نوع التعيين</TableHead>
                <TableHead>الهدف</TableHead>
                <TableHead>موعد الاستحقاق</TableHead>
                <TableHead>إجراء</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((assignment) => (
                <TableRow key={assignment.id}>
                  <TableCell>{assignment.course?.title ?? '—'}</TableCell>
                  <TableCell>
                    <Badge tone={assignment.target === 'CLASS' ? 'info' : 'neutral'}>
                      {assignment.target === 'CLASS' ? 'صف' : 'طالب'}
                    </Badge>
                  </TableCell>
                  <TableCell>{targetName(assignment)}</TableCell>
                  <TableCell>
                    {assignment.dueAt
                      ? new Date(assignment.dueAt).toLocaleDateString('ar-SA-u-nu-latn')
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => void remove(assignment.id)}
                    >
                      إلغاء
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Pagination
        {...result}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      {modalOpen && (
        <Modal title="تعيين دورة" onClose={() => setModalOpen(false)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="الدورة">
              <NativeSelect
                required
                value={form.courseId}
                onChange={(event) => setForm({ ...form, courseId: event.target.value })}
              >
                <option value="">اختر دورة</option>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
              </NativeSelect>
            </Field>
            <Field label="نوع التعيين">
              <NativeSelect
                value={form.target}
                onChange={(event) =>
                  setForm({
                    ...form,
                    target: event.target.value as AssignmentTarget,
                    classGroupId: '',
                    studentId: '',
                  })
                }
              >
                <option value="CLASS">صف كامل</option>
                <option value="STUDENT">طالب محدد</option>
              </NativeSelect>
            </Field>
            {form.target === 'CLASS' ? (
              <Field label="الصف">
                <NativeSelect
                  required
                  value={form.classGroupId}
                  onChange={(event) => setForm({ ...form, classGroupId: event.target.value })}
                >
                  <option value="">اختر صف</option>
                  {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </NativeSelect>
              </Field>
            ) : (
              <Field label="الطالب">
                <NativeSelect
                  required
                  value={form.studentId}
                  onChange={(event) => setForm({ ...form, studentId: event.target.value })}
                >
                  <option value="">اختر طالب</option>
                  {students.map((student) => (
                    <option key={student.user.id} value={student.user.id}>{student.user.name}</option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="موعد الاستحقاق (اختياري)">
              <Input
                type="datetime-local"
                value={form.dueAt}
                onChange={(event) => setForm({ ...form, dueAt: event.target.value })}
              />
            </Field>
            {form.courseId && <SeatSummary usage={formSeatUsage} />}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>إلغاء</Button>
              <Button type="submit" disabled={busy || !form.courseId}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}
    </Card>
  );
}
