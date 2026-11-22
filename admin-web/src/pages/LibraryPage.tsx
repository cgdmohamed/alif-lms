import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { api, apiUpload, resolveLessonVideoUrl } from '../api/client';
import type {
  Course,
  CourseDetail,
  CourseStatus,
  Lesson as CourseLesson,
  LessonType,
  Module as CourseModule,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { RichTextEditor } from '../components/RichTextEditor';
import { VideoPlayer } from '../components/VideoPlayer';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, FileDropzone, Input, Modal, NativeSelect, SegmentedToggle, SortableList, SuccessBanner, Textarea } from '../components/ui';

const STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: 'مسودة',
  PUBLISHED: 'منشورة',
  ARCHIVED: 'مؤرشفة',
};

type Kind = 'course' | 'module' | 'lesson' | 'question' | null;

const newQuestionForm = () => ({
  prompt: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  points: 1,
});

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
  const [previewLessonId, setPreviewLessonId] = useState<string | null>(null);
  const [collapsedModules, setCollapsedModules] = useState<Set<string>>(new Set());
  const [editingLessonId, setEditingLessonId] = useState('');
  const [editingQuestionId, setEditingQuestionId] = useState('');
  const [expandedQuizLessonId, setExpandedQuizLessonId] = useState<string | null>(null);

  const [courseForm, setCourseForm] = useState({ title: '', description: '', status: 'DRAFT' as CourseStatus });
  const [moduleForm, setModuleForm] = useState({ title: '' });
  const [lessonForm, setLessonForm] = useState({
    title: '',
    type: 'VIDEO' as LessonType,
    content: '',
  });
  const [videoMode, setVideoMode] = useState<'upload' | 'link'>('upload');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [questionForm, setQuestionForm] = useState(newQuestionForm);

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
        if (editingLessonId) {
          const body: { title: string; content: string; videoKey?: string } = {
            title: lessonForm.title,
            content: lessonForm.content,
          };
          if (lessonForm.type === 'VIDEO' && videoMode === 'link') {
            const url = videoUrl.trim();
            if (!url) throw new Error('أدخل رابط الفيديو الخارجي');
            body.videoKey = url;
          }
          await api(`/library/lessons/${editingLessonId}`, { method: 'PATCH', body });
          if (lessonForm.type === 'VIDEO' && videoMode === 'upload' && videoFile) {
            const data = new FormData();
            data.append('file', videoFile);
            await apiUpload(`/library/lessons/${editingLessonId}/video`, data);
          }
          setEditingLessonId('');
          afterChange('تم تحديث الدرس');
        } else {
          const module = detail?.modules.find((item) => item.id === parentId);
          const body: {
            title: string;
            content?: string;
            order: number;
            type: LessonType;
            videoKey?: string;
          } = {
            title: lessonForm.title,
            type: lessonForm.type,
            ...(lessonForm.content ? { content: lessonForm.content } : {}),
            order: module?.lessons.length ?? 0,
          };
          if (lessonForm.type === 'VIDEO') {
            if (videoMode === 'link') {
              const url = videoUrl.trim();
              if (!url) throw new Error('أدخل رابط الفيديو الخارجي');
              body.videoKey = url;
            } else if (!videoFile) {
              throw new Error('اسحب ملف الفيديو أو اختر رابطاً خارجياً');
            }
          }
          const created = await api<CourseLesson>(`/library/modules/${parentId}/lessons`, {
            method: 'POST',
            body,
          });
          if (lessonForm.type === 'VIDEO' && videoMode === 'upload' && videoFile) {
            const data = new FormData();
            data.append('file', videoFile);
            await apiUpload(`/library/lessons/${created.id}/video`, data);
          }
          afterChange('تمت إضافة الدرس');
        }
        setLessonForm({ title: '', type: 'VIDEO', content: '' });
        setVideoMode('upload');
        setVideoFile(null);
        setVideoUrl('');
      } else if (kind === 'question' && parentId) {
        if (editingQuestionId) {
          await api(`/library/questions/${editingQuestionId}`, {
            method: 'PATCH',
            body: questionForm,
          });
        } else {
          await api(`/library/lessons/${parentId}/questions`, {
            method: 'POST',
            body: questionForm,
          });
        }
        setQuestionForm(newQuestionForm());
        afterChange(editingQuestionId ? 'تم تحديث السؤال' : 'تمت إضافة السؤال');
      }
      setKind(null);
      setParentId('');
      setEditingQuestionId('');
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
    if (next === 'lesson') {
      setEditingLessonId('');
      setLessonForm({ title: '', type: 'VIDEO', content: '' });
      setVideoMode('upload');
      setVideoFile(null);
      setVideoUrl('');
    }
  };

  const toggleModule = (moduleId: string) => {
    setCollapsedModules((current) => {
      const next = new Set(current);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const openLessonEdit = (moduleId: string, lesson: CourseLesson) => {
    setKind('lesson');
    setParentId(moduleId);
    setEditingLessonId(lesson.id);
    setLessonForm({ title: lesson.title, type: lesson.type, content: lesson.content ?? '' });
    const externalUrl = lesson.videoKey && /^https?:\/\//i.test(lesson.videoKey) ? lesson.videoKey : '';
    setVideoMode(externalUrl ? 'link' : 'upload');
    setVideoUrl(externalUrl);
    setVideoFile(null);
    setError(null);
  };

  const removeLesson = async (lesson: CourseLesson) => {
    if (!window.confirm(`حذف الدرس «${lesson.title}»؟ لا يمكن التراجع عن ذلك.`)) return;
    setError(null);
    try {
      await api(`/library/lessons/${lesson.id}`, { method: 'DELETE' });
      if (previewLessonId === lesson.id) setPreviewLessonId(null);
      afterChange('تم حذف الدرس');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const openQuestionEditor = (lessonId: string, question?: CourseLesson['questions'][number]) => {
    setKind('question');
    setParentId(lessonId);
    setEditingQuestionId(question?.id ?? '');
    setQuestionForm(
      question
        ? {
            prompt: question.prompt,
            options: [...question.options],
            correctIndex: question.correctIndex,
            points: question.points,
          }
        : newQuestionForm(),
    );
    setError(null);
  };

  const removeQuestion = async (questionId: string, prompt: string) => {
    if (!window.confirm(`حذف السؤال «${prompt}»؟ لا يمكن التراجع عن ذلك.`)) return;
    setError(null);
    try {
      await api(`/library/questions/${questionId}`, { method: 'DELETE' });
      afterChange('تم حذف السؤال');
    } catch (err) {
      setError(errorText(err));
    }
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
              renderItem={(module, _index, handle) => {
                const collapsed = collapsedModules.has(module.id);
                return (
                <div className="module-block">
                  <div className="module-head">
                    <div className="flex min-w-0 items-center gap-2">
                      {handle}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-w-0 justify-start gap-1"
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? 'توسيع' : 'طي'} الوحدة ${module.title}`}
                        onClick={() => toggleModule(module.id)}
                      >
                        <ChevronDown className={cn('transition-transform', collapsed && '-rotate-90')} />
                        <strong className="truncate">
                          {module.order + 1}. {module.title}
                        </strong>
                      </Button>
                      <small className="muted">{module.lessons.length} دروس</small>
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
                  {collapsed ? null : module.lessons.length === 0 ? (
                    <p className="muted tiny">لا توجد دروس.</p>
                  ) : (
                    <SortableList<CourseLesson>
                      items={module.lessons}
                      getKey={(lesson) => lesson.id}
                      onReorder={(lessons) => reorderLessons(module.id, lessons)}
                      label={`ترتيب دروس ${module.title}`}
                      disabled={!isOwner || savingOrder}
                      renderItem={(lesson, _lessonIndex, lessonHandle) => {
                        const videoUrl = resolveLessonVideoUrl(lesson.videoKey);
                        const expanded = previewLessonId === lesson.id;
                        const quizOpen = expandedQuizLessonId === lesson.id;
                        return (
                          <div className={expanded || quizOpen ? 'lesson-row flex-wrap' : 'lesson-row'}>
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
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-expanded={quizOpen}
                                onClick={() => setExpandedQuizLessonId(quizOpen ? null : lesson.id)}
                              >
                                <ChevronDown className={cn('h-4 w-4 transition-transform', quizOpen && 'rotate-180')} />
                                الاختبار ({lesson.questions.length})
                              </Button>
                              {videoUrl && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setPreviewLessonId(expanded ? null : lesson.id)}
                                >
                                  {expanded ? 'إخفاء الفيديو' : 'معاينة الفيديو'}
                                </Button>
                              )}
                              {isOwner && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost" size="sm"
                                    onClick={() => openQuestionEditor(lesson.id)}
                                  >
                                    سؤال جديد
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`تعديل الدرس ${lesson.title}`}
                                    title="تعديل الدرس"
                                    onClick={() => openLessonEdit(module.id, lesson)}
                                  >
                                    <Pencil />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    className="text-destructive hover:text-destructive"
                                    aria-label={`حذف الدرس ${lesson.title}`}
                                    title="حذف الدرس"
                                    onClick={() => void removeLesson(lesson)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </>
                              )}
                            </div>
                            {expanded && videoUrl ? (
                              <div className="mt-3 w-full">
                                <VideoPlayer src={videoUrl} title={lesson.title} className="overflow-hidden rounded-lg" />
                              </div>
                            ) : null}
                            {quizOpen ? (
                              <div className="mt-3 w-full space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                                {lesson.questions.length === 0 ? (
                                  <p className="muted tiny">لا توجد أسئلة في هذا الاختبار بعد.</p>
                                ) : null}
                                {lesson.questions.map((question, index) => (
                                  <div
                                    key={question.id}
                                    className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border bg-background p-3"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <strong className="block">{index + 1}. {question.prompt}</strong>
                                      <ul className="mt-1 space-y-1">
                                        {question.options.map((option, optionIndex) => (
                                          <li key={optionIndex} className="tiny flex flex-wrap items-center gap-1">
                                            {optionIndex === question.correctIndex ? (
                                              <Check className="h-3 w-3 text-primary" />
                                            ) : null}
                                            <span>{option}</span>
                                            {optionIndex === question.correctIndex ? (
                                              <Badge tone="success">الصحيحة</Badge>
                                            ) : null}
                                          </li>
                                        ))}
                                      </ul>
                                      <small className="muted block">{question.points} نقطة</small>
                                    </div>
                                    {isOwner ? (
                                      <div className="row">
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-sm"
                                          aria-label={`تعديل السؤال ${index + 1}`}
                                          title="تعديل السؤال"
                                          onClick={() => openQuestionEditor(lesson.id, question)}
                                        >
                                          <Pencil />
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-sm"
                                          className="text-destructive hover:text-destructive"
                                          aria-label={`حذف السؤال ${index + 1}`}
                                          title="حذف السؤال"
                                          onClick={() => void removeQuestion(question.id, question.prompt)}
                                        >
                                          <Trash2 />
                                        </Button>
                                      </div>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      }}
                    />
                  )}
                </div>
                );
              }}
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
        <Modal title={editingLessonId ? 'تعديل الدرس' : 'درس جديد'} onClose={() => setKind(null)} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="عنوان الدرس">
              <Input required minLength={2} value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} />
            </Field>
            <Field
              label="النوع"
              hint={editingLessonId ? 'لا يمكن تغيير نوع الدرس بعد إنشائه' : undefined}
            >
              <NativeSelect
                disabled={Boolean(editingLessonId)}
                value={lessonForm.type}
                onChange={(e) => setLessonForm({ ...lessonForm, type: e.target.value as LessonType })}
              >
                <option value="VIDEO">فيديو</option>
                <option value="LIVE_RECORDING">تسجيل لايف</option>
              </NativeSelect>
            </Field>
            {lessonForm.type === 'VIDEO' && (
              <Field
                label="مصدر الفيديو"
                hint={
                  editingLessonId && videoMode === 'upload'
                    ? 'اتركه فارغاً للاحتفاظ بالفيديو الحالي، أو اختر ملفاً جديداً لاستبداله'
                    : undefined
                }
              >
                <div className="flex flex-col gap-3">
                  <SegmentedToggle
                    value={videoMode}
                    onChange={setVideoMode}
                    label="مصدر الفيديو"
                    options={[
                      { value: 'upload', label: 'رفع ملف' },
                      { value: 'link', label: 'رابط خارجي' },
                    ]}
                  />
                  {videoMode === 'upload' ? (
                    <FileDropzone
                      value={videoFile}
                      onChange={setVideoFile}
                      label="اسحب ملف الفيديو هنا"
                      hint="MP4 أو WebM أو MOV — حتى 500 ميجابايت"
                      accept="video/mp4,video/webm,video/quicktime"
                      disabled={busy}
                    />
                  ) : (
                    <Input
                      dir="ltr"
                      type="url"
                      required
                      placeholder="https://example.com/lesson.mp4"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                    />
                  )}
                </div>
              </Field>
            )}
            <Field label="محتوى الدرس (اختياري)" hint="يُعرض للطلاب داخل الدرس بعد تنسيقه وتنظيفه آمنياً">
              <RichTextEditor
                key={editingLessonId || 'new'}
                value={lessonForm.content}
                onChange={(content) => setLessonForm((current) => ({ ...current, content }))}
                disabled={busy}
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {kind === 'question' && (
        <Modal title={editingQuestionId ? 'تعديل السؤال' : 'سؤال جديد'} onClose={() => setKind(null)} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="نص السؤال">
              <Input
                required
                minLength={2}
                value={questionForm.prompt}
                onChange={(e) => setQuestionForm((current) => ({ ...current, prompt: e.target.value }))}
              />
            </Field>
            <Field label="الخيارات والإجابة الصحيحة" hint="اضغط على زر «الصحيحة» بجانب الخيار الصحيح؛ لا حاجة لإدخال رقم">
              <div className="space-y-2">
                {questionForm.options.map((option, index) => (
                  <div key={index} className="row gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={questionForm.correctIndex === index ? 'default' : 'outline'}
                      aria-pressed={questionForm.correctIndex === index}
                      onClick={() =>
                        setQuestionForm((current) => ({ ...current, correctIndex: index }))
                      }
                    >
                      {questionForm.correctIndex === index ? <Check className="h-4 w-4" /> : null}
                      الصحيحة
                    </Button>
                    <Input
                      required
                      aria-label={`الخيار ${index + 1}`}
                      value={option}
                      onChange={(e) => {
                        const options = [...questionForm.options];
                        options[index] = e.target.value;
                        setQuestionForm((current) => ({ ...current, options }));
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={questionForm.options.length <= 2}
                      aria-label={`حذف الخيار ${index + 1}`}
                      title="حذف الخيار"
                      onClick={() =>
                        setQuestionForm((current) => {
                          const options = current.options.filter((_, i) => i !== index);
                          const correctIndex =
                            index === current.correctIndex
                              ? 0
                              : index < current.correctIndex
                                ? current.correctIndex - 1
                                : current.correctIndex;
                          return { ...current, options, correctIndex };
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={questionForm.options.length >= 6}
                  onClick={() =>
                    setQuestionForm((current) => ({
                      ...current,
                      options: [...current.options, ''],
                    }))
                  }
                >
                  <Plus /> خيار جديد
                </Button>
              </div>
            </Field>
            <Field label="النقاط">
              <Input
                type="number"
                min={1}
                value={questionForm.points}
                onChange={(e) =>
                  setQuestionForm((current) => ({ ...current, points: Number(e.target.value) }))
                }
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إلغاء</Button>
              <Button type="submit" disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
