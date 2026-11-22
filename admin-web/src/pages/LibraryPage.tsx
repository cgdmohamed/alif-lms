import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type {
  Course,
  CourseDetail,
  CourseStatus,
  Lesson as CourseLesson,
  LessonType,
  Module as CourseModule,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, SortableList, SuccessBanner, Textarea } from '../components/ui';

const STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: 'مسودة',
  PUBLISHED: 'منشورة',
  ARCHIVED: 'مؤرشفة',
};

type Kind = 'course' | 'module' | 'lesson' | 'question' | null;

export function LibraryPage() {
  const { me } = useAuth();
  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const [courses, setCourses] = useState<Course[]>([]);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [kind, setKind] = useState<Kind>(null);
  const [parentId, setParentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  const [courseForm, setCourseForm] = useState({ title: '', description: '', status: 'DRAFT' as CourseStatus });
  const [moduleForm, setModuleForm] = useState({ title: '' });
  const [lessonForm, setLessonForm] = useState({
    title: '',
    type: 'VIDEO' as LessonType,
    videoKey: '',
  });
  const [questionForm, setQuestionForm] = useState({
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    points: 1,
  });

  const loadCourses = useCallback(() => {
    api<Course[]>('/library/courses')
      .then((rows) => {
        setCourses(rows);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, []);

  const loadDetail = useCallback((id: string) => {
    api<CourseDetail>(`/library/courses/${id}`)
      .then((value) => {
        setDetail(value);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, []);

  useEffect(loadCourses, [loadCourses]);

  const afterChange = (message: string) => {
    setNotice(message);
    loadCourses();
    if (detail) loadDetail(detail.id);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (kind === 'course') {
        await api('/library/courses', {
          method: 'POST',
          body: {
            title: courseForm.title,
            ...(courseForm.description ? { description: courseForm.description } : {}),
            status: courseForm.status,
          },
        });
        setCourseForm({ title: '', description: '', status: 'DRAFT' });
        afterChange('تم إنشاء الدورة');
      } else if (kind === 'module' && detail) {
        await api(`/library/courses/${detail.id}/modules`, {
          method: 'POST',
          body: { ...moduleForm, order: detail.modules.length },
        });
        setModuleForm({ title: '' });
        afterChange('تمت إضافة الوحدة');
      } else if (kind === 'lesson' && parentId) {
        const module = detail?.modules.find((item) => item.id === parentId);
        await api(`/library/modules/${parentId}/lessons`, {
          method: 'POST',
          body: {
            ...lessonForm,
            order: module?.lessons.length ?? 0,
            ...(lessonForm.videoKey ? { videoKey: lessonForm.videoKey } : {}),
          },
        });
        setLessonForm({ title: '', type: 'VIDEO', videoKey: '' });
        afterChange('تمت إضافة الدرس');
      } else if (kind === 'question' && parentId) {
        await api(`/library/lessons/${parentId}/questions`, {
          method: 'POST',
          body: questionForm,
        });
        setQuestionForm({ prompt: '', options: ['', '', '', ''], correctIndex: 0, points: 1 });
        afterChange('تمت إضافة السؤال');
      }
      setKind(null);
      setParentId('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const open = (next: Kind, id = '') => {
    setKind(next);
    setParentId(id);
    setError(null);
  };

  const publish = async (course: Course) => {
    try {
      const status: CourseStatus = course.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
      await api(`/library/courses/${course.id}`, { method: 'PATCH', body: { status } });
      afterChange(status === 'PUBLISHED' ? 'تم نشر الدورة' : 'تم إرجاع الدورة إلى المسودات');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const reorderModules = async (modules: CourseModule[]) => {
    if (!detail) return;
    const orderedIds = modules.map((module) => module.id);
    setDetail({
      ...detail,
      modules: modules.map((module, index) => ({ ...module, order: index })),
    });
    setSavingOrder(true);
    setError(null);
    try {
      await api(`/library/courses/${detail.id}/modules/reorder`, {
        method: 'PATCH',
        body: { orderedIds },
      });
      setNotice('تم تحديث ترتيب الوحدات');
    } catch (err) {
      setError(errorText(err));
      loadDetail(detail.id);
    } finally {
      setSavingOrder(false);
    }
  };

  const reorderLessons = async (moduleId: string, lessons: CourseLesson[]) => {
    if (!detail) return;
    const orderedIds = lessons.map((lesson) => lesson.id);
    setDetail({
      ...detail,
      modules: detail.modules.map((module) =>
        module.id === moduleId
          ? {
              ...module,
              lessons: lessons.map((lesson, index) => ({ ...lesson, order: index })),
            }
          : module,
      ),
    });
    setSavingOrder(true);
    setError(null);
    try {
      await api(`/library/modules/${moduleId}/lessons/reorder`, {
        method: 'PATCH',
        body: { orderedIds },
      });
      setNotice('تم تحديث ترتيب الدروس');
    } catch (err) {
      setError(errorText(err));
      loadDetail(detail.id);
    } finally {
      setSavingOrder(false);
    }
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>مكتبة الدورات</h1>
          <p className="muted">دورات المنصة تُترخَّص للمدارس، وتظهر للطلاب عند النشر.</p>
        </div>
        {isOwner && (
          <Button type="button"  onClick={() => open('course')}>
            دورة جديدة
          </Button>
        )}
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <div className="two-column">
        <Card title="الدورات" subtitle={`${courses.length} دورة`}>
          {courses.length === 0 ? (
            <Empty>لا توجد دورات بعد.</Empty>
          ) : (
            <div className="list">
              {courses.map((course) => (
                <div
                  key={course.id}
                  className={`list-item ${detail?.id === course.id ? 'selected' : ''}`}
                >
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto flex-col items-start gap-0 p-0 text-start"
                    onClick={() => loadDetail(course.id)}
                  >
                    <strong>{course.title}</strong>
                    <small className="muted">{course.description ?? 'لا يوجد وصف'}</small>
                  </Button>
                  <div className="row">
                    <Badge tone={course.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                      {STATUS_LABELS[course.status]}
                    </Badge>
                    {isOwner && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => void publish(course)}>
                        {course.status === 'PUBLISHED' ? 'إلغاء النشر' : 'نشر'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={detail?.title ?? 'تفاصيل الدورة'}
          subtitle={detail ? `${detail.modules.length} وحدات · اسحب الوحدات والدروس لتغيير الترتيب` : 'اختر دورة من القائمة'}
          actions={
            isOwner && detail ? (
              <Button type="button" size="sm" onClick={() => open('module')}>
                وحدة جديدة
              </Button>
            ) : undefined
          }
        >
          {!detail ? (
            <Empty>لم يتم اختيار دورة.</Empty>
          ) : detail.modules.length === 0 ? (
            <Empty>لا توجد وحدات في هذه الدورة.</Empty>
          ) : (
            <SortableList<CourseModule>
              items={detail.modules}
              getKey={(module) => module.id}
              onReorder={reorderModules}
              label="ترتيب الوحدات"
              disabled={!isOwner || savingOrder}
              renderItem={(module, _index, handle) => (
                <div className="module-block">
                  <div className="module-head">
                    <div className="flex min-w-0 items-center gap-2">
                      {handle}
                      <strong>
                        {module.order + 1}. {module.title}
                      </strong>
                    </div>
                    {isOwner && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => open('lesson', module.id)}
                      >
                        درس جديد
                      </Button>
                    )}
                  </div>
                  {module.lessons.length === 0 ? (
                    <p className="muted tiny">لا توجد دروس.</p>
                  ) : (
                    <SortableList<CourseLesson>
                      items={module.lessons}
                      getKey={(lesson) => lesson.id}
                      onReorder={(lessons) => reorderLessons(module.id, lessons)}
                      label={`ترتيب دروس ${module.title}`}
                      disabled={!isOwner || savingOrder}
                      renderItem={(lesson, _lessonIndex, lessonHandle) => (
                        <div className="lesson-row">
                          <div className="flex min-w-0 items-center gap-2">
                            {lessonHandle}
                            <div className="min-w-0">
                              <strong>{lesson.title}</strong>
                              <small className="muted block">
                                {lesson.type === 'LIVE_RECORDING' ? 'تسجيل لايف' : 'فيديو'}
                                {lesson.durationSeconds ? ` · ${lesson.durationSeconds} ث` : ''}
                              </small>
                            </div>
                          </div>
                          <div className="row">
                            <Badge>{lesson.questions.length} أسئلة</Badge>
                            {isOwner && (
                              <Button
                                type="button"
                                variant="ghost" size="sm"
                                onClick={() => open('question', lesson.id)}
                              >
                                سؤال
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    />
                  )}
                </div>
              )}
            />
          )}
        </Card>
      </div>

      {kind === 'course' && (
        <Modal title="دورة جديدة" onClose={() => setKind(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="عنوان الدورة">
              <Input required minLength={2} value={courseForm.title} onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })} />
            </Field>
            <Field label="الوصف (اختياري)">
              <Textarea rows={3} value={courseForm.description} onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })} />
            </Field>
            <Field label="الحالة">
              <NativeSelect value={courseForm.status} onChange={(e) => setCourseForm({ ...courseForm, status: e.target.value as CourseStatus })}>
                {(Object.keys(STATUS_LABELS) as CourseStatus[]).map((status) => (
                  <option key={status} value={status}>{STATUS_LABELS[status]}</option>
                ))}
              </NativeSelect>
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {kind === 'module' && (
        <Modal title="وحدة جديدة" onClose={() => setKind(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="عنوان الوحدة">
              <Input required minLength={2} value={moduleForm.title} onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {kind === 'lesson' && (
        <Modal title="درس جديد" onClose={() => setKind(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="عنوان الدرس">
              <Input required minLength={2} value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} />
            </Field>
            <Field label="النوع">
              <NativeSelect value={lessonForm.type} onChange={(e) => setLessonForm({ ...lessonForm, type: e.target.value as LessonType })}>
                <option value="VIDEO">فيديو</option>
                <option value="LIVE_RECORDING">تسجيل لايف</option>
              </NativeSelect>
            </Field>
            <Field label="مفتاح الفيديو (اختياري)">
              <Input dir="ltr" value={lessonForm.videoKey} onChange={(e) => setLessonForm({ ...lessonForm, videoKey: e.target.value })} />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {kind === 'question' && (
        <Modal title="سؤال جديد" onClose={() => setKind(null)} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="نص السؤال">
              <Input required minLength={2} value={questionForm.prompt} onChange={(e) => setQuestionForm({ ...questionForm, prompt: e.target.value })} />
            </Field>
            {questionForm.options.map((option, index) => (
              <Field key={index} label={`الخيار ${index + 1}`}>
                <Input
                  required
                  value={option}
                  onChange={(e) => {
                    const options = [...questionForm.options];
                    options[index] = e.target.value;
                    setQuestionForm({ ...questionForm, options });
                  }}
                />
              </Field>
            ))}
            <Field label="رقم الإجابة الصحيحة (يبدأ من ٠)">
              <Input
                type="number"
                min={0}
                max={questionForm.options.length - 1}
                value={questionForm.correctIndex}
                onChange={(e) => setQuestionForm({ ...questionForm, correctIndex: Number(e.target.value) })}
              />
            </Field>
            <Field label="النقاط">
              <Input type="number" min={1} value={questionForm.points} onChange={(e) => setQuestionForm({ ...questionForm, points: Number(e.target.value) })} />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
