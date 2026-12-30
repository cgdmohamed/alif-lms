import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, ChevronDown, ChevronLeft, Download, ImageIcon, Pencil, Paperclip, Plus, Trash2 } from 'lucide-react';
import { cn } from 'cn';
import { api, apiDownload, apiUpload, formatDate, resolveLessonVideoUrl, resolveMediaUrl } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import type {
  Course,
  CourseCategory,
  CourseDetail,
  CourseStatus,
  Lesson as CourseLesson,
  LessonAttachment,
  LessonKind,
  LessonType,
  LiveDeliverySource,
  Member,
  Module as CourseModule,
  Paginated,
  PlatformInstructor,
  Submission,
  SubmissionStatus,
  SubmissionType,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { PageHeader, PageSection } from '@/components/system';
import { ActivityDefinitionEditor } from '../components/ActivityDefinitionEditor';
import { ActivityBuilder } from '../components/activity-builder/ActivityBuilder';
import { makeDefinition, validateDefinition, type ActivityDefinition } from '../components/activity-builder/definition';
import { CourseCover } from '../components/CourseCover';
import { CourseRecordingsPanel } from '../components/CourseRecordingsPanel';
import { PendingActivities } from '../components/PendingActivities';
import { RichTextEditor } from '../components/RichTextEditor';
import { VideoPlayer } from '../components/VideoPlayer';
import { ActionsMenu, Badge, Button, Card, CategoryPicker, CoverUpload, Empty, ErrorBanner, errorText, Field, FileDropzone, Input, Modal, NativeSelect, Pagination, RadioGroup, SearchableSelect, SegmentedToggle, SortableList, SuccessBanner, Textarea } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { statusLabel } from '../i18n/status';

const COURSE_STATUSES: CourseStatus[] = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];

type Kind = 'course' | 'cover' | 'module' | 'lesson' | 'question' | 'submissions' | 'attachments' | null;

const formatFileSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const emptyCourseForm = () => ({
  title: '',
  description: '',
  targetAudience: '',
  lengthLabel: '',
  categoryIds: [] as string[],
  status: 'DRAFT' as CourseStatus,
  cover: null as File | null,
  directPurchaseEnabled: false,
  directPriceSar: '',
  directPeriodMonths: '',
});

const CONTENT_KIND_LABELS: Record<LessonKind, string> = {
  LESSON: 'درس',
  QUIZ: 'اختبار',
  ASSIGNMENT: 'تكليف',
  ACTIVITY: 'نشاط تفاعلي',
};

/** Value for a datetime-local input: the stored instant shown in local time. */
function toLocalInput(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const SUBMISSION_TYPE_LABELS: Record<SubmissionType, string> = {
  TEXT: 'نص',
  FILE: 'ملف',
  BOTH: 'نص وملف',
};

const emptyLessonForm = (kind: LessonKind = 'LESSON', schoolId = '') => ({
  title: '',
  type: 'VIDEO' as LessonType,
  content: '',
  publicPreview: false,
  instructions: '',
  dueAt: '',
  submissionType: 'BOTH' as SubmissionType,
  maxPoints: '',
  timeLimitMinutes: '',
  itemKind: kind,
  liveSchoolId: schoolId,
  liveInstructorId: '',
  liveScheduledAt: '',
  liveDeliverySource: 'PLATFORM' as LiveDeliverySource,
});

const newQuestionForm = () => ({
  prompt: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  points: 1,
  mode: 'CHOICE' as 'CHOICE' | 'ACTIVITY',
  definition: makeDefinition('SINGLE_CHOICE') as ActivityDefinition,
});

export function LibraryPage({
  onOpenCourse,
  initialAction,
  onActionConsumed,
}: {
  onOpenCourse: (courseId: string) => void;
} & PageActionProps) {
  const { me } = useAuth();
  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const isCatalogOnly = !isOwner;
  const { schools } = useSchoolOptions();
  const [pageSize, setPageSize] = useState(10);
  const [coursePage, setCoursePage] = useState(1);
  const [courseResult, setCourseResult] = useState<Paginated<Course>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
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
  const [lockedActivityQuestion, setLockedActivityQuestion] = useState(false);
  const [definitionLoading, setDefinitionLoading] = useState(false);
  const [expandedQuizLessonId, setExpandedQuizLessonId] = useState<string | null>(null);
  const [submissionPage, setSubmissionPage] = useState(1);
  const [submissionResult, setSubmissionResult] = useState<Paginated<Submission>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [gradingId, setGradingId] = useState('');
  const [gradePoints, setGradePoints] = useState('');
  const [gradeFeedback, setGradeFeedback] = useState('');
  const [attachmentLesson, setAttachmentLesson] = useState<CourseLesson | null>(null);
  const [activityLesson, setActivityLesson] = useState<CourseLesson | null>(null);
  const [attachmentPage, setAttachmentPage] = useState(1);
  const [attachmentResult, setAttachmentResult] = useState<Paginated<LessonAttachment>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'lesson' | 'attachment' | 'question';
    id: string;
    label: string;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [courseForm, setCourseForm] = useState(emptyCourseForm);
  const [editingCourseId, setEditingCourseId] = useState('');
  const [categories, setCategories] = useState<CourseCategory[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [moduleForm, setModuleForm] = useState({ title: '' });
  const [lessonForm, setLessonForm] = useState(emptyLessonForm);
  const [videoMode, setVideoMode] = useState<'upload' | 'link'>('upload');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [questionForm, setQuestionForm] = useState(newQuestionForm);
  const [liveMembers, setLiveMembers] = useState<Member[]>([]);
  const [platformInstructors, setPlatformInstructors] = useState<PlatformInstructor[]>([]);

  const loadCourses = useCallback((targetPage = coursePage) => {
    const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
    if (categoryFilter) params.set('categoryId', categoryFilter);
    api<Paginated<Course>>(`/library/courses?${params.toString()}`)
      .then((data) => {
        setCourseResult(data);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [categoryFilter, coursePage, pageSize]);

  const loadDetail = useCallback((id: string) => {
    api<CourseDetail>(`/library/courses/${id}`)
      .then((value) => {
        setDetail(value);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, []);

  useEffect(() => {
    if (!detail?.id || !window.matchMedia('(max-width: 1279px)').matches) return;
    const workspace = document.getElementById('course-authoring');
    workspace?.focus({ preventScroll: true });
    workspace?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [detail?.id]);

  const loadCategories = useCallback(() => {
    api<CourseCategory[]>('/library/categories')
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  const loadSubmissions = useCallback((lessonId: string, targetPage = submissionPage) => {
    const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
    api<Paginated<Submission>>(`/library/lessons/${lessonId}/submissions?${params.toString()}`)
      .then((data) => {
        setSubmissionResult(data);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [submissionPage, pageSize]);

  useEffect(() => {
    if (kind === 'submissions' && parentId) loadSubmissions(parentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionPage, pageSize]);

  useEffect(loadCourses, [loadCourses]);

  useEffect(loadCategories, [loadCategories]);

  useEffect(() => {
    api<PlatformInstructor[]>('/live/instructors')
      .then(setPlatformInstructors)
      .catch(() => setPlatformInstructors([]));
  }, []);

  useEffect(() => {
    if (!lessonForm.liveSchoolId) {
      setLiveMembers([]);
      return;
    }
    api<Paginated<Member>>(`/schools/${lessonForm.liveSchoolId}/members?pageSize=100`)
      .then((data) => setLiveMembers(data.items))
      .catch(() => setLiveMembers([]));
  }, [lessonForm.liveSchoolId]);

  const liveInstructorOptions =
    lessonForm.liveDeliverySource === 'SCHOOL'
      ? liveMembers
          .filter(
            (member) =>
              member.status === 'ACTIVE' &&
              (member.role === 'SCHOOL_TEACHER' || member.role === 'SCHOOL_ADMIN'),
          )
          .map((member) => ({
            id: member.user.id,
            label: `${member.user.name} — ${member.user.email}`,
          }))
      : platformInstructors.map((instructor) => ({
          id: instructor.id,
          label: `${instructor.name} — ${instructor.email}`,
        }));

  const editingCourse = editingCourseId
    ? courseResult.items.find((course) => course.id === editingCourseId)
    : undefined;
  const coverCourse = parentId
    ? courseResult.items.find((course) => course.id === parentId)
    : undefined;

  const afterChange = (message: string) => {
    setNotice(message);
    setCoursePage(1);
    loadCourses(1);
    if (detail) loadDetail(detail.id);
  };

  const createCategoryOption = async (name: string): Promise<CourseCategory> => {
    const created = await api<CourseCategory>('/library/categories', {
      method: 'POST',
      body: { name },
    });
    setCategories((current) =>
      [...current.filter((item) => item.id !== created.id), created].sort((a, b) =>
        a.name.localeCompare(b.name, 'ar'),
      ),
    );
    return created;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (kind === 'course') {
        const wasEditing = Boolean(editingCourseId);
        if (!wasEditing && !courseForm.cover) throw new Error('ارفع غلاف الدورة أولاً');
        if (courseForm.categoryIds.length === 0) {
          throw new Error('اختر تصنيفاً واحداً على الأقل');
        }
        if (wasEditing) {
          await api(`/library/courses/${editingCourseId}`, {
            method: 'PATCH',
            body: {
              title: courseForm.title,
              description: courseForm.description,
              targetAudience: courseForm.targetAudience,
              lengthLabel: courseForm.lengthLabel,
              categoryIds: courseForm.categoryIds,
              status: courseForm.status,
              ...(courseForm.directPurchaseEnabled
                ? {
                    directPurchaseEnabled: true,
                    directPriceHalalas: Math.round(parseFloat(courseForm.directPriceSar || '0') * 100),
                    directPeriodMonths: parseInt(courseForm.directPeriodMonths || '0', 10),
                  }
                : { directPurchaseEnabled: false }),
            },
          });
          if (courseForm.cover) {
            const data = new FormData();
            data.append('cover', courseForm.cover);
            await apiUpload(`/library/courses/${editingCourseId}/cover`, data);
          }
        } else {
          const data = new FormData();
          data.append('title', courseForm.title);
          data.append('description', courseForm.description);
          data.append('targetAudience', courseForm.targetAudience);
          data.append('lengthLabel', courseForm.lengthLabel);
          data.append('categoryIds', JSON.stringify(courseForm.categoryIds));
          data.append('status', courseForm.status);
          data.append('directPurchaseEnabled', String(courseForm.directPurchaseEnabled));
          if (courseForm.directPurchaseEnabled) {
            data.append('directPriceHalalas', String(Math.round(parseFloat(courseForm.directPriceSar || '0') * 100)));
            data.append('directPeriodMonths', courseForm.directPeriodMonths);
          }
          data.append('cover', courseForm.cover as File);
          await apiUpload<Course>('/library/courses', data);
        }
        setCourseForm(emptyCourseForm());
        setEditingCourseId('');
        afterChange(wasEditing ? 'تم حفظ الدورة' : 'تم إنشاء الدورة');
      } else if (kind === 'cover' && parentId) {
        if (!coverFile) throw new Error('ارفع غلاف الدورة أولاً');
        const data = new FormData();
        data.append('cover', coverFile);
        await apiUpload(`/library/courses/${parentId}/cover`, data);
        setCoverFile(null);
        afterChange('تم تحديث غلاف الدورة');
      } else if (kind === 'module' && detail) {
        await api(`/library/courses/${detail.id}/modules`, {
          method: 'POST',
          body: { ...moduleForm, order: detail.modules.length },
        });
        setModuleForm({ title: '' });
        afterChange('تمت إضافة الوحدة');
      } else if (kind === 'lesson' && parentId) {
        const isAssignment = lessonForm.itemKind === 'ASSIGNMENT';
        const isQuiz = lessonForm.itemKind === 'QUIZ';
        const isActivity = lessonForm.itemKind === 'ACTIVITY';
        const isLive = lessonForm.itemKind === 'LESSON' && lessonForm.type === 'LIVE';
        const canPreview = lessonForm.itemKind === 'LESSON' && (lessonForm.type === 'VIDEO' || lessonForm.type === 'TEXT');
        const videoToUpload = lessonForm.itemKind === 'LESSON' && lessonForm.type === 'VIDEO' && videoMode === 'upload' ? videoFile : null;
        const previewFields = canPreview ? { publicPreview: lessonForm.publicPreview && !videoToUpload } : {};
        if (
          lessonForm.itemKind === 'LESSON' &&
          lessonForm.type === 'TEXT' &&
          !lessonForm.content.trim()
        ) {
          throw new Error('أدخل محتوى الدرس النصي');
        }
        if (
          isLive &&
          !editingLessonId &&
          (!lessonForm.liveSchoolId ||
            !lessonForm.liveInstructorId ||
            !lessonForm.liveScheduledAt)
        ) {
          throw new Error('اختر المدرسة والمحاضر وموعد اللقاء المباشر');
        }
        const assignmentFields = {
          ...(isAssignment
            ? {
                instructions: lessonForm.instructions,
                dueAt: lessonForm.dueAt ? new Date(lessonForm.dueAt).toISOString() : undefined,
                submissionType: lessonForm.submissionType,
                maxPoints: lessonForm.maxPoints ? Number(lessonForm.maxPoints) : undefined,
                timeLimitMinutes: lessonForm.timeLimitMinutes
                  ? Number(lessonForm.timeLimitMinutes)
                  : undefined,
              }
            : {}),
        };
        if (editingLessonId) {
          const body = {
            title: lessonForm.title,
            content: lessonForm.content,
            ...previewFields,
            ...assignmentFields,
          };
          if (!isQuiz && !isAssignment && !isActivity && lessonForm.type === 'VIDEO' && videoMode === 'link') {
            const url = videoUrl.trim();
            if (!url) throw new Error('أدخل رابط الفيديو الخارجي');
            Object.assign(body, { videoKey: url });
          }
          await api(`/library/lessons/${editingLessonId}`, { method: 'PATCH', body });
          if (videoToUpload) {
            const data = new FormData();
            data.append('file', videoToUpload);
            await apiUpload(`/library/lessons/${editingLessonId}/video`, data);
            if (lessonForm.publicPreview) {
              await api(`/library/lessons/${editingLessonId}`, { method: 'PATCH', body: { publicPreview: true } });
            }
          }
          setEditingLessonId('');
          afterChange('تم حفظ العنصر');
        } else {
          const module = detail?.modules.find((item) => item.id === parentId);
          const body = {
            title: lessonForm.title,
            kind: lessonForm.itemKind,
            type: isQuiz || isAssignment || isActivity ? 'VIDEO' : lessonForm.type,
            ...(lessonForm.content ? { content: lessonForm.content } : {}),
            order: module?.lessons.length ?? 0,
            ...assignmentFields,
            ...previewFields,
            ...(isLive
              ? {
                  live: {
                    schoolId: lessonForm.liveSchoolId,
                    instructorId: lessonForm.liveInstructorId,
                    scheduledAt: new Date(lessonForm.liveScheduledAt).toISOString(),
                    deliverySource: lessonForm.liveDeliverySource,
                    deliveryException: false,
                    visibleSchoolIds: [],
                  },
                }
              : {}),
          };
          if (!isQuiz && !isAssignment && !isActivity && lessonForm.type === 'VIDEO') {
            if (videoMode === 'link') {
              const url = videoUrl.trim();
              if (!url) throw new Error('أدخل رابط الفيديو الخارجي');
              Object.assign(body, { videoKey: url });
            } else if (!videoFile) {
              throw new Error('اسحب ملف الفيديو أو اختر رابطاً خارجياً');
            }
          }
          const created = await api<CourseLesson>(`/library/modules/${parentId}/lessons`, {
            method: 'POST',
            body,
          });
          if (videoToUpload) {
            const data = new FormData();
            data.append('file', videoToUpload);
            await apiUpload(`/library/lessons/${created.id}/video`, data);
            if (lessonForm.publicPreview) {
              await api(`/library/lessons/${created.id}`, { method: 'PATCH', body: { publicPreview: true } });
            }
          }
          afterChange(`تمت إضافة ${CONTENT_KIND_LABELS[lessonForm.itemKind]}`);
        }
        setLessonForm(emptyLessonForm());
        setVideoMode('upload');
        setVideoFile(null);
        setVideoUrl('');
      } else if (kind === 'question' && parentId) {
        const isActivity = questionForm.mode === 'ACTIVITY';
        if (isActivity) {
          const errors = validateDefinition(questionForm.definition);
          if (errors.length > 0) throw new Error(errors[0]);
        }
        const body = {
          prompt: questionForm.prompt,
          points: questionForm.points,
          ...(isActivity
            ? {
                activityKind: questionForm.definition.config.kind,
                activityConfig: questionForm.definition.config,
                answerSpec: questionForm.definition.answerSpec,
              }
            : {
                options: questionForm.options,
                correctIndex: questionForm.correctIndex,
              }),
        };
        if (editingQuestionId) {
          await api(`/library/questions/${editingQuestionId}`, {
            method: 'PATCH',
            body,
          });
        } else {
          await api(`/library/lessons/${parentId}/questions`, {
            method: 'POST',
            body,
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

  const open = (next: Kind, id = '', itemKind: LessonKind = 'LESSON') => {
    setKind(next);
    setParentId(id);
    setError(null);
    if (next === 'course') {
      setEditingCourseId(id);
      const course = id ? courseResult.items.find((item) => item.id === id) : undefined;
      setCourseForm({
        title: course?.title ?? '',
        description: course?.description ?? '',
        targetAudience: course?.targetAudience ?? '',
        lengthLabel: course?.lengthLabel ?? '',
        categoryIds: course?.categories?.map((category) => category.id) ?? [],
        status: course?.status ?? 'DRAFT',
        cover: null,
        directPurchaseEnabled: (course as { directPurchaseEnabled?: boolean })?.directPurchaseEnabled ?? false,
        directPriceSar: (course as { directPriceHalalas?: number })?.directPriceHalalas
          ? String((course as { directPriceHalalas?: number }).directPriceHalalas! / 100)
          : '',
        directPeriodMonths: (course as { directPeriodMonths?: number })?.directPeriodMonths
          ? String((course as { directPeriodMonths?: number }).directPeriodMonths)
          : '',
      });
    }
    if (next === 'cover') setCoverFile(null);
    if (next === 'lesson') {
      setEditingLessonId('');
      setLessonForm(emptyLessonForm(itemKind, me?.schoolId ?? ''));
      setLiveMembers([]);
      setVideoMode('upload');
      setVideoFile(null);
      setVideoUrl('');
    }
    if (next === 'submissions') {
      setGradingId('');
      setGradePoints('');
      setGradeFeedback('');
      setSubmissionPage(1);
      loadSubmissions(id, 1);
    }
  };

  useEffect(() => {
    if (initialAction === 'create-course') {
      open('course');
      onActionConsumed?.();
    }
    // `open` is recreated on every render; only the incoming action should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction, onActionConsumed]);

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
    setError(null);
    setEditingLessonId(lesson.id);
    setLessonForm({
      ...emptyLessonForm(lesson.kind),
      title: lesson.title,
      type: lesson.type,
      content: lesson.content ?? '',
      publicPreview: lesson.publicPreview ?? false,
      instructions: lesson.instructions ?? '',
      dueAt: lesson.dueAt ? toLocalInput(lesson.dueAt) : '',
      submissionType: lesson.submissionType,
      maxPoints: lesson.maxPoints ? String(lesson.maxPoints) : '',
      timeLimitMinutes: lesson.timeLimitMinutes ? String(lesson.timeLimitMinutes) : '',
    });
    const externalUrl =
      lesson.videoUrl && /^https?:\/\//i.test(lesson.videoUrl) ? lesson.videoUrl : '';
    setVideoMode(externalUrl ? 'link' : 'upload');
    setVideoUrl(externalUrl);
    setVideoFile(null);
    setError(null);
  };

  const removeLesson = (lesson: CourseLesson) => {
    setPendingDelete({ kind: 'lesson', id: lesson.id, label: lesson.title });
  };

  const loadAttachments = async (lessonId: string, targetPage = attachmentPage) => {
    try {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
      setAttachmentResult(
        await api<Paginated<LessonAttachment>>(`/library/lessons/${lessonId}/attachments?${params.toString()}`),
      );
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    if (kind === 'attachments' && attachmentLesson) void loadAttachments(attachmentLesson.id);
    // Reload when the page controls change; openAttachments handles the initial load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachmentPage, pageSize]);

  const openAttachments = (lesson: CourseLesson) => {
    setAttachmentLesson(lesson);
    setAttachmentFile(null);
    setAttachmentResult({ items: [], total: 0, page: 1, pageSize, totalPages: 1 });
    setAttachmentPage(1);
    setError(null);
    setKind('attachments');
    void loadAttachments(lesson.id, 1);
  };

  const uploadAttachment = async () => {
    if (!attachmentLesson || !attachmentFile) return;
    setAttachmentBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', attachmentFile);
      await apiUpload<LessonAttachment>(
        `/library/lessons/${attachmentLesson.id}/attachments`,
        form,
      );
      setAttachmentFile(null);
      await loadAttachments(attachmentLesson.id);
      afterChange('تم رفع المرفق');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setAttachmentBusy(false);
    }
  };

  const removeAttachment = (attachment: LessonAttachment) => {
    setPendingDelete({ kind: 'attachment', id: attachment.id, label: attachment.fileName });
  };

  const downloadAttachment = async (attachment: LessonAttachment) => {
    try {
      await apiDownload(`/library/attachments/${attachment.id}/file`, attachment.fileName);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const openQuestionEditor = (lessonId: string, question?: CourseLesson['questions'][number]) => {
    setKind('question');
    setParentId(lessonId);
    setEditingQuestionId(question?.id ?? '');
    const isActivityQuestion = Boolean(question?.activityKind && question.activityConfig);
    setLockedActivityQuestion(isActivityQuestion);
    setDefinitionLoading(isActivityQuestion);
    setQuestionForm(
      question
        ? {
            ...newQuestionForm(),
            prompt: question.prompt,
            options: [...question.options],
            correctIndex: question.correctIndex,
            points: question.points,
            mode: isActivityQuestion ? 'ACTIVITY' : 'CHOICE',
            definition: makeDefinition(question.activityKind ?? 'SINGLE_CHOICE'),
          }
        : newQuestionForm(),
    );
    setError(null);
    if (question && isActivityQuestion) {
      void api<ActivityDefinition>(`/library/questions/${question.id}/definition`)
        .then((definition) =>
          setQuestionForm((current) => ({ ...current, definition })),
        )
        .catch((err: unknown) => {
          setError(errorText(err));
          setKind(null);
        })
        .finally(() => setDefinitionLoading(false));
    }
  };

  const removeQuestion = (questionId: string, prompt: string) => {
    setPendingDelete({ kind: 'question', id: questionId, label: prompt });
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (pendingDelete.kind === 'lesson') {
        await api(`/library/lessons/${pendingDelete.id}`, { method: 'DELETE' });
        if (previewLessonId === pendingDelete.id) setPreviewLessonId(null);
        afterChange('تم حذف الدرس');
      } else if (pendingDelete.kind === 'attachment') {
        await api(`/library/attachments/${pendingDelete.id}`, { method: 'DELETE' });
        if (attachmentLesson) await loadAttachments(attachmentLesson.id);
        afterChange('تم حذف المرفق');
      } else {
        await api(`/library/questions/${pendingDelete.id}`, { method: 'DELETE' });
        afterChange('تم حذف السؤال');
      }
      setPendingDelete(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  const reloadSubmissions = () => {
    if (parentId) loadSubmissions(parentId);
  };

  const returnToStudent = async (submission: Submission) => {
    setError(null);
    setBusy(true);
    try {
      await api(`/library/submissions/${submission.id}/grade`, {
        method: 'PATCH',
        body: {
          points: submission.points ?? 0,
          feedback: submission.feedback ?? '',
          status: 'RETURNED' satisfies SubmissionStatus,
        },
      });
      setNotice('أُعيد التسليم إلى الطالب');
      reloadSubmissions();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const grade = async (submission: Submission) => {
    setError(null);
    setBusy(true);
    try {
      await api(`/library/submissions/${submission.id}/grade`, {
        method: 'PATCH',
        body: {
          points: Number(gradePoints),
          feedback: gradeFeedback,
          status: 'GRADED' satisfies SubmissionStatus,
        },
      });
      setGradingId('');
      setGradePoints('');
      setGradeFeedback('');
      setNotice('تم حفظ الدرجة');
      reloadSubmissions();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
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
      <PageHeader
        title={isCatalogOnly ? 'كتالوج الدورات' : 'مكتبة الدورات'}
        description={
          isCatalogOnly
            ? 'استكشف الدورات المنشورة وتصنيفاتها وتفاصيلها.'
            : 'دورات المنصة تُترخَّص للمدارس، وتظهر للطلاب عند النشر.'
        }
        actions={
          isOwner ? (
            <Button type="button" onClick={() => open('course')}>
              <Plus className="size-4" aria-hidden />
              دورة جديدة
            </Button>
          ) : undefined
        }
      />

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      {isOwner || me?.schoolRole === 'SCHOOL_TEACHER' || me?.schoolRole === 'SCHOOL_ADMIN' ? <PendingActivities /> : null}

      {isCatalogOnly ? (
        <div className="space-y-4">
          <PageSection title="تصفية الدورات">
            <SearchableSelect
              options={categories.map((category) => ({
                value: category.id,
                label: category.name,
              }))}
              value={categoryFilter}
              onValueChange={(value) => {
                setCategoryFilter(value);
                setCoursePage(1);
              }}
              placeholder="كل التصنيفات"
              searchPlaceholder="ابحث عن تصنيف..."
              emptyMessage="لا توجد تصنيفات"
              clearLabel="كل التصنيفات"
              clearable
              label="التصنيف"
            />
          </PageSection>
          {courseResult.items.length === 0 ? (
            <Empty>لا توجد دورات مطابقة.</Empty>
          ) : (
            <PageSection title="الدورات" description={`${courseResult.total} دورة`}>
              <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
                {courseResult.items.map((course) => (
                  <CourseCatalogCard
                    key={course.id}
                    course={course}
                    onOpen={() => onOpenCourse(course.id)}
                  />
                ))}
              </div>
            </PageSection>
          )}
          <Pagination
            {...courseResult}
            onPageChange={setCoursePage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setCoursePage(1);
            }}
          />
        </div>
      ) : (
      <div className={detail ? 'grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.7fr)]' : 'grid min-w-0 gap-4'}>
        <PageSection title="الدورات" description={`${courseResult.total} دورة`}>
          {courseResult.items.length === 0 ? (
            <Empty>لا توجد دورات بعد.</Empty>
          ) : (
            <div id="course-list" className="list scroll-mt-36" role="list" tabIndex={-1} aria-label="الدورات المتاحة للتحرير">
              {courseResult.items.map((course) => (
                <div
                  key={course.id}
                  role="listitem"
                  className={`flex min-w-0 items-start justify-between gap-3 border-b px-2 py-4 transition-colors last:border-b-0 hover:bg-secondary ${
                    detail?.id === course.id ? 'rounded-md bg-accent' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <CourseCover
                      title={course.title}
                      coverUrl={course.coverUrl}
                      coverType={course.coverType}
                      className="w-16 shrink-0 sm:w-20"
                    />
                    <div className="min-w-0 space-y-1">
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto min-w-0 justify-start whitespace-normal p-0 text-start"
                        aria-pressed={detail?.id === course.id}
                        aria-controls="course-authoring"
                        onClick={() => loadDetail(course.id)}
                      >
                        <strong className="wrap-anywhere">{course.title}</strong>
                      </Button>
                      <p className="muted tiny line-clamp-2">{course.description ?? 'لا يوجد وصف'}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={course.status} domain="course" />
                        {course.targetAudience && (
                          <small className="muted">{course.targetAudience}</small>
                        )}
                        {course.categories?.slice(0, 3).map((category) => (
                          <Badge key={category.id} tone="info">{category.name}</Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                  {isOwner && (
                    <ActionsMenu
                      label={`خيارات الدورة ${course.title}`}
                      items={[
                        { label: 'تعديل البيانات', onSelect: () => open('course', course.id) },
                        {
                          label: course.status === 'PUBLISHED' ? 'إلغاء النشر' : 'نشر',
                          onSelect: () => void publish(course),
                        },
                      ]}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
          <Pagination
            {...courseResult}
            onPageChange={setCoursePage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setCoursePage(1);
            }}
          />
        </PageSection>

        <section id="course-authoring" tabIndex={-1} className={'min-w-0 scroll-mt-36 ' + (detail ? 'order-first xl:order-none' : '')} aria-label="مساحة تحرير الدورة">
        <PageSection
          title={detail?.title ?? 'تفاصيل الدورة'}
          className={!detail ? 'border-0 bg-transparent !p-0' : undefined}
          description={detail ? `${detail.modules.length} وحدات · اسحب الوحدات وعناصر المحتوى لتغيير الترتيب` : 'اختر دورة من القائمة'}
          actions={
            isOwner && detail ? (
              <>
                <Button type="button" variant="ghost" size="sm" className="xl:hidden" onClick={() => {
                  const list = document.getElementById('course-list');
                  list?.focus({ preventScroll: true });
                  list?.scrollIntoView({ block: 'start', behavior: 'instant' });
                }}>اختيار دورة أخرى</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => open('course', detail.id)}>
                  <Pencil className="size-4" aria-hidden />
                  تعديل بيانات الدورة
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => open('cover', detail.id)}>
                  <ImageIcon className="size-4" aria-hidden />
                  تغيير الغلاف
                </Button>
                <Button type="button" size="sm" onClick={() => open('module')}>
                  <Plus className="size-4" aria-hidden />
                  وحدة جديدة
                </Button>
              </>
            ) : undefined
          }
        >
          {!detail ? (
            <p className="text-sm text-muted-foreground">افتح اسم دورة لعرض الوحدات وأدوات تحرير المحتوى.</p>
          ) : (
            <>
              <div className="mb-4">
                <CourseRecordingsPanel courseId={detail.id} />
              </div>
              {detail.modules.length === 0 ? (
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
                <div className="space-y-3 border-b border-border/60 pb-4 last:border-b-0">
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
                      <small className="muted">{module.lessons.length} عناصر</small>
                    </div>
                    {isOwner && (
                      <ActionsMenu
                        label={`خيارات الوحدة ${module.title}`}
                        items={[
                          { label: 'درس جديد', onSelect: () => open('lesson', module.id, 'LESSON') },
                          { label: 'اختبار جديد', onSelect: () => open('lesson', module.id, 'QUIZ') },
                          { label: 'تكليف جديد', onSelect: () => open('lesson', module.id, 'ASSIGNMENT') },
                          { label: 'نشاط تفاعلي جديد', onSelect: () => open('lesson', module.id, 'ACTIVITY') },
                        ]}
                      />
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
                        const videoUrl = resolveLessonVideoUrl(lesson.videoUrl);
                        const expanded = previewLessonId === lesson.id;
                        const quizOpen = expandedQuizLessonId === lesson.id;
                        return (
                          <div className={expanded || quizOpen ? 'lesson-row flex-wrap' : 'lesson-row'}>
                            <div className="flex min-w-0 items-center gap-2">
                              {lessonHandle}
                              <div className="min-w-0">
                                 <strong>{lesson.title}</strong>
                                 {lesson.publicPreview && <Badge tone="info" className="ms-2">معاينة مجانية</Badge>}
                                <small className="muted block">
                                  {lesson.kind === 'ACTIVITY'
                                    ? CONTENT_KIND_LABELS.ACTIVITY
                                    : lesson.kind === 'QUIZ'
                                      ? `اختبار · ${lesson.questions.length} سؤال`
                                      : lesson.kind === 'ASSIGNMENT'
                                        ? `تكليف · ${SUBMISSION_TYPE_LABELS[lesson.submissionType]}${lesson.maxPoints ? ` · ${lesson.maxPoints} نقطة` : ''}`
                                        : lesson.type === 'TEXT'
                                          ? 'نص'
                                          : lesson.type === 'LIVE_RECORDING'
                                            ? 'تسجيل لقاء'
                                            : lesson.type === 'LIVE'
                                              ? 'لقاء مباشر'
                                              : 'فيديو'}
                                  {lesson.kind === 'LESSON' && lesson.durationSeconds
                                    ? (
                                       <>
                                         {' · '}
                                         <span dir="ltr" className="tabular-nums">{lesson.durationSeconds}</span>
                                         {' ث'}
                                       </>
                                     )
                                    : ''}
                                </small>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {lesson.kind === 'QUIZ' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-expanded={quizOpen}
                                  onClick={() => setExpandedQuizLessonId(quizOpen ? null : lesson.id)}
                                >
                                  <ChevronDown className={cn('h-4 w-4 transition-transform', quizOpen && 'rotate-180')} />
                                  الأسئلة ({lesson.questions.length})
                                </Button>
                              )}
                              {lesson.kind === 'LESSON' && videoUrl && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setPreviewLessonId(expanded ? null : lesson.id)}
                                >
                                  {expanded ? 'إخفاء الفيديو' : 'معاينة الفيديو'}
                                </Button>
                              )}
                              {lesson.kind === 'ASSIGNMENT' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => open('submissions', lesson.id)}
                                >
                                  تسليمات الطلاب
                                </Button>
                              )}
                              {lesson.kind === 'LESSON' && lesson.type !== 'LIVE_RECORDING' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openAttachments(lesson)}
                                >
                                  <Paperclip className="h-4 w-4" />
                                  المرفقات ({lesson.attachments.length})
                                </Button>
                              )}
                              {isOwner && (
                                <>
                                  {lesson.kind === 'QUIZ' && (
                                    <Button
                                      type="button"
                                      variant="ghost" size="sm"
                                      onClick={() => openQuestionEditor(lesson.id)}
                                    >
                                      سؤال جديد
                                    </Button>
                                  )}
                                  {lesson.kind === 'ACTIVITY' && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setActivityLesson(lesson)}
                                    >
                                      {lesson.activityKind ? 'تعديل النشاط' : 'نشاط تفاعلي'}
                                    </Button>
                                  )}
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
                            {expanded && lesson.kind === 'LESSON' && videoUrl ? (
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
                                      <div className="flex flex-wrap items-center justify-end gap-2">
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
            </>
          )}
        </PageSection>
        </section>
      </div>
      )}

      {kind === 'course' && (
        <Modal
          title={editingCourseId ? 'تعديل الدورة' : 'دورة جديدة'}
          onClose={() => setKind(null)}
          wide
          footer={
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setKind(null)}>
                إلغاء
              </Button>
              <Button type="submit" form="course-form" disabled={busy}>
                {busy ? 'جارٍ الحفظ...' : 'حفظ'}
              </Button>
            </>
          }
        >
          <form
            id="course-form"
            className="space-y-4"
            onSubmit={(event) => void submit(event)}
            aria-busy={busy}
          >
            <Field label="عنوان الدورة">
              <Input
                required
                minLength={2}
                disabled={busy}
                value={courseForm.title}
                onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              />
            </Field>
            <Field label="الوصف">
              <Textarea
                rows={3}
                disabled={busy}
                value={courseForm.description}
                onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="الجمهور المستهدف">
                <Input
                  required
                  minLength={2}
                  disabled={busy}
                  placeholder="مثال: طلاب المرحلة المتوسطة"
                  value={courseForm.targetAudience}
                  onChange={(e) => setCourseForm({ ...courseForm, targetAudience: e.target.value })}
                />
              </Field>
              <Field label="المدة">
                <Input
                  required
                  disabled={busy}
                  placeholder="مثال: 12 ساعة"
                  value={courseForm.lengthLabel}
                  onChange={(e) => setCourseForm({ ...courseForm, lengthLabel: e.target.value })}
                />
              </Field>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">التصنيفات</p>
              <CategoryPicker
                categories={categories}
                value={courseForm.categoryIds}
                disabled={busy}
                onChange={(categoryIds) => setCourseForm({ ...courseForm, categoryIds })}
                canCreate
                onCreate={createCategoryOption}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">غلاف الدورة</p>
              <CoverUpload
                value={courseForm.cover}
                disabled={busy}
                previewUrl={resolveMediaUrl(editingCourse?.coverUrl)}
                previewType={editingCourse?.coverType ?? 'IMAGE'}
                onChange={(cover) => setCourseForm({ ...courseForm, cover })}
              />
            </div>
            <div className="space-y-1.5 rounded-lg border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={courseForm.directPurchaseEnabled}
                  onChange={(e) => setCourseForm({ ...courseForm, directPurchaseEnabled: e.target.checked })}
                  className="accent-primary"
                />
                تفعيل البيع المباشر (قناة «ألف للأفراد»)
              </label>
              {courseForm.directPurchaseEnabled ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="سعر المقعد شامل الضريبة (ر.س)">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={busy}
                      placeholder="مثال: 500"
                      value={courseForm.directPriceSar}
                      onChange={(e) => setCourseForm({ ...courseForm, directPriceSar: e.target.value })}
                    />
                  </Field>
                  <Field label="مدة الإتاحة (بالأشهر)">
                    <Input
                      type="number"
                      min="1"
                      max="36"
                      disabled={busy}
                      placeholder="مثال: 3"
                      value={courseForm.directPeriodMonths}
                      onChange={(e) => setCourseForm({ ...courseForm, directPeriodMonths: e.target.value })}
                    />
                  </Field>
                </div>
              ) : null}
            </div>
            <Field label="الحالة">
              <NativeSelect
                disabled={busy}
                value={courseForm.status}
                onChange={(e) => setCourseForm({ ...courseForm, status: e.target.value as CourseStatus })}
              >
                {COURSE_STATUSES.map((status) => (
                  <option key={status} value={status}>{statusLabel(status, 'course')}</option>
                ))}
              </NativeSelect>
            </Field>
          </form>
        </Modal>
      )}

      {kind === 'cover' && parentId && (
        <Modal
          title={`تغيير غلاف ${coverCourse?.title ?? 'الدورة'}`}
          onClose={() => setKind(null)}
          footer={
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setKind(null)}>
                إلغاء
              </Button>
              <Button type="submit" form="cover-form" disabled={busy || !coverFile}>
                {busy ? 'جارٍ الحفظ...' : 'حفظ'}
              </Button>
            </>
          }
        >
          <form id="cover-form" className="space-y-3" onSubmit={(event) => void submit(event)}>
            <CoverUpload
              value={coverFile}
              disabled={busy}
              previewUrl={resolveMediaUrl(coverCourse?.coverUrl)}
              previewType={coverCourse?.coverType ?? 'IMAGE'}
              onChange={setCoverFile}
            />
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
        <Modal
          title={`${editingLessonId ? 'تعديل' : 'إضافة'} ${CONTENT_KIND_LABELS[lessonForm.itemKind]}`}
          onClose={() => setKind(null)}
          wide
          footer={
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setKind(null)}>
                إلغاء
              </Button>
              <Button type="submit" form="lesson-form" disabled={busy}>
                {busy ? 'جارٍ الحفظ...' : 'حفظ'}
              </Button>
            </>
          }
        >
          <form
            id="lesson-form"
            className="space-y-4"
            onSubmit={(event) => void submit(event)}
            aria-busy={busy}
          >
            {error && (
              <div id="lesson-error" className="[&>div]:mb-0">
                <ErrorBanner error={error} />
              </div>
            )}
            <Input
              required
              minLength={2}
              disabled={busy}
              aria-label={`عنوان ${CONTENT_KIND_LABELS[lessonForm.itemKind]}`}
              placeholder={`عنوان ${CONTENT_KIND_LABELS[lessonForm.itemKind]}`}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'lesson-error' : undefined}
              value={lessonForm.title}
              onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
            />
            {lessonForm.itemKind === 'LESSON' && lessonForm.type !== 'LIVE_RECORDING' && (
              <>
                <RadioGroup
                  name="lesson-type"
                  label="نوع الدرس"
                  title={
                    editingLessonId
                      ? 'لا يمكن تغيير نوع الدرس بعد إنشائه'
                      : lessonForm.type === 'TEXT'
                        ? 'درس النص يستخدم محرّر النصوص فقط'
                        : undefined
                  }
                  disabled={busy || Boolean(editingLessonId)}
                  value={lessonForm.type}
                  onValueChange={(type) => setLessonForm({ ...lessonForm, type })}
                  options={[
                    { value: 'VIDEO' as LessonType, label: 'فيديو' },
                    { value: 'TEXT' as LessonType, label: 'نص' },
                    { value: 'LIVE' as LessonType, label: 'لقاء مباشر' },
                  ]}
                />
                {lessonForm.type === 'LIVE' ? (
                  editingLessonId ? (
                    <p className="text-xs text-muted-foreground">
                      موعد اللقاء والمحاضر غير قابلين للتعديل من هنا.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <SearchableSelect
                        required
                        disabled={busy}
                        label="مدرسة اللقاء"
                        placeholder="المدرسة"
                        searchPlaceholder="ابحث عن مدرسة"
                        emptyMessage="لا توجد مدارس"
                        value={lessonForm.liveSchoolId}
                        onValueChange={(liveSchoolId) =>
                          setLessonForm({ ...lessonForm, liveSchoolId, liveInstructorId: '' })
                        }
                        options={schools.map((school) => ({
                          value: school.id,
                          label: school.name,
                        }))}
                      />
                      <SearchableSelect<LiveDeliverySource>
                        disabled={busy}
                        label="مصدر اللقاء"
                        placeholder="مصدر اللقاء"
                        searchPlaceholder="ابحث عن المصدر"
                        emptyMessage="لا يوجد مصدر"
                        value={lessonForm.liveDeliverySource}
                        onValueChange={(liveDeliverySource) => {
                          if (!liveDeliverySource) return;
                          setLessonForm({
                            ...lessonForm,
                            liveDeliverySource,
                            liveInstructorId: '',
                          });
                        }}
                        options={[
                          { value: 'PLATFORM', label: 'مدرسو المنصة' },
                          { value: 'SCHOOL', label: 'معلمو المدرسة' },
                        ]}
                      />
                      <SearchableSelect
                        required
                        disabled={busy}
                        label="محاضر اللقاء"
                        placeholder="المحاضر"
                        searchPlaceholder="ابحث عن محاضر"
                        emptyMessage="لا يوجد محاضرون"
                        value={lessonForm.liveInstructorId}
                        onValueChange={(liveInstructorId) =>
                          setLessonForm({ ...lessonForm, liveInstructorId })
                        }
                        options={liveInstructorOptions.map((instructor) => ({
                          value: instructor.id,
                          label: instructor.label,
                        }))}
                      />
                      <Input
                        required
                        type="datetime-local"
                        disabled={busy}
                        aria-label="موعد اللقاء"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'lesson-error' : undefined}
                        value={lessonForm.liveScheduledAt}
                        onChange={(e) =>
                          setLessonForm({ ...lessonForm, liveScheduledAt: e.target.value })
                        }
                      />
                    </div>
                  )
                ) : lessonForm.type === 'VIDEO' ? (
                  <div className="space-y-2">
                    <SegmentedToggle
                      value={videoMode}
                      onChange={setVideoMode}
                      label="مصدر الفيديو"
                      disabled={busy}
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
                        hint={
                          editingLessonId
                            ? 'اتركه فارغاً للاحتفاظ بالفيديو الحالي، أو اختر ملفاً جديداً لاستبداله'
                            : 'MP4 أو WebM أو MOV — حتى 500 ميجابايت'
                        }
                        accept="video/mp4,video/webm,video/quicktime"
                        disabled={busy}
                      />
                    ) : (
                      <Input
                        dir="ltr"
                        type="url"
                        required
                        disabled={busy}
                        aria-label="رابط الفيديو"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'lesson-error' : undefined}
                        placeholder="https://example.com/lesson.mp4"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                      />
                    )}
                  </div>
                ) : null}
              </>
            )}
            {lessonForm.itemKind === 'LESSON' && (lessonForm.type === 'TEXT' || lessonForm.type === 'VIDEO') && (
              <label className="flex items-start gap-3 rounded-xl border bg-muted/30 p-3 text-sm">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={lessonForm.publicPreview}
                  onChange={(event) => setLessonForm((current) => ({ ...current, publicPreview: event.target.checked }))}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span>
                  <span className="block font-semibold">إتاحة الدرس كمعاينة مجانية</span>
                  <span className="text-muted-foreground">يمكن للزوار قراءة محتوى هذا الدرس أو مشاهدة الفيديو دون تسجيل الدخول أو الشراء.</span>
                </span>
              </label>
            )}
            {lessonForm.itemKind === 'ASSIGNMENT' && (
              <>
                <RichTextEditor
                  key={`instructions-${editingLessonId || 'new'}`}
                  value={lessonForm.instructions}
                  onChange={(instructions) => setLessonForm((current) => ({ ...current, instructions }))}
                  placeholder="تعليمات التكليف..."
                  disabled={busy}
                />
                <div className="space-y-4">
                  <NativeSelect
                    disabled={busy}
                    aria-label="نوع التسليم"
                    value={lessonForm.submissionType}
                    onChange={(e) => setLessonForm({ ...lessonForm, submissionType: e.target.value as SubmissionType })}
                  >
                    {(Object.keys(SUBMISSION_TYPE_LABELS) as SubmissionType[]).map((type) => (
                      <option key={type} value={type}>{SUBMISSION_TYPE_LABELS[type]}</option>
                    ))}
                  </NativeSelect>
                  <Input
                    type="datetime-local"
                    disabled={busy}
                    aria-label="موعد التسليم"
                    value={lessonForm.dueAt}
                    onChange={(e) => setLessonForm({ ...lessonForm, dueAt: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    disabled={busy}
                    aria-label="أعلى درجة"
                    placeholder="أعلى درجة (اختياري)"
                    value={lessonForm.maxPoints}
                    onChange={(e) => setLessonForm({ ...lessonForm, maxPoints: e.target.value })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    disabled={busy}
                    aria-label="المدة بالدقائق"
                    placeholder="المدة بالدقائق (اختياري)"
                    value={lessonForm.timeLimitMinutes}
                    onChange={(e) => setLessonForm({ ...lessonForm, timeLimitMinutes: e.target.value })}
                  />
                </div>
              </>
            )}
            <RichTextEditor
              key={editingLessonId || 'new'}
              value={lessonForm.content}
              onChange={(content) => setLessonForm((current) => ({ ...current, content }))}
              placeholder={
                lessonForm.itemKind === 'QUIZ'
                  ? 'وصف الاختبار (اختياري)...'
                  : lessonForm.itemKind === 'LESSON' && lessonForm.type === 'TEXT'
                    ? 'محتوى الدرس...'
                    : 'محتوى الدرس (اختياري)...'
              }
              disabled={busy}
            />
          </form>
        </Modal>
      )}

      {kind === 'attachments' && attachmentLesson && (
        <Modal title={`مرفقات الدرس: ${attachmentLesson.title}`} onClose={() => setKind(null)} wide>
          <div className="form-grid">
            <div className="space-y-2">
              <p className="muted text-sm">ملفات تُحمَّل للطلاب داخل الدرس؛ لا تظهر مفاتيح التخزين في الواجهات.</p>
              {attachmentResult.items.length === 0 ? (
                <Empty>لا توجد مرفقات بعد.</Empty>
              ) : (
                <div className="list">
                  {attachmentResult.items.map((attachment) => (
                    <div key={attachment.id} className="list-item">
                      <div className="min-w-0">
                        <strong className="block truncate">{attachment.fileName}</strong>
                        <small className="muted">
                          {formatFileSize(attachment.sizeBytes)} · {formatDate(attachment.createdAt)}
                        </small>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void downloadAttachment(attachment)}
                        >
                          <Download className="h-4 w-4" />
                          تنزيل
                        </Button>
                        {isOwner && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="text-destructive hover:text-destructive"
                            aria-label={`حذف المرفق ${attachment.fileName}`}
                            title="حذف المرفق"
                            onClick={() => void removeAttachment(attachment)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Pagination
                {...attachmentResult}
                onPageChange={setAttachmentPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setAttachmentPage(1);
                }}
              />
            </div>
            {isOwner && (
              <Field
                label="إضافة مرفق"
                hint="PDF أو Word أو نص أو صور أو ZIP — حتى 25 ميجابايت"
              >
                <FileDropzone
                  value={attachmentFile}
                  onChange={setAttachmentFile}
                  label="اسحب ملف المرفق هنا"
                  hint="ملف واحد في كل مرة"
                  accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.png,.jpg,.jpeg,.gif,.zip"
                  disabled={attachmentBusy}
                />
                <div className="form-actions">
                  <Button
                    type="button"
                    disabled={!attachmentFile || attachmentBusy}
                    onClick={() => void uploadAttachment()}
                  >
                    رفع المرفق
                  </Button>
                </div>
              </Field>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>إغلاق</Button>
            </div>
          </div>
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
            <Field label="نوع السؤال">
              <SegmentedToggle
                value={questionForm.mode}
                disabled={lockedActivityQuestion}
                onChange={(mode) =>
                  setQuestionForm((current) => ({
                    ...current,
                    mode,
                    definition: makeDefinition(current.definition.config.kind),
                  }))
                }
                options={[
                  { value: 'CHOICE', label: 'اختيار من متعدد' },
                  { value: 'ACTIVITY', label: 'نشاط تفاعلي' },
                ]}
              />
            </Field>
            {questionForm.mode === 'ACTIVITY' ? (
              definitionLoading ? (
                <p className="py-8 text-center text-sm text-muted-foreground">جارٍ تحميل التعريف...</p>
              ) : (
                <ActivityBuilder
                  definition={questionForm.definition}
                  onChange={(definition) =>
                    setQuestionForm((current) => ({ ...current, definition }))
                  }
                />
              )
            ) : (
            <Field label="الخيارات والإجابة الصحيحة" hint="اختر الإجابة الصحيحة من بين الخيارات.">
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
            )}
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
              <Button
                type="submit"
                disabled={
                  busy ||
                  definitionLoading ||
                  (questionForm.mode === 'ACTIVITY' && validateDefinition(questionForm.definition).length > 0)
                }
              >
                حفظ
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {kind === 'submissions' && (
        <Modal title="تسليمات الطلاب" onClose={() => setKind(null)} wide>
          <SuccessBanner message={notice} />
          {submissionResult.items.length === 0 ? (
            <Empty>لا توجد تسليمات لهذا التكليف بعد.</Empty>
          ) : (
            <div className="space-y-3">
              {submissionResult.items.map((submission) => (
                <div key={submission.id} className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>{submission.student?.name ?? 'طالب'}</strong>
                      <small className="muted block" dir="ltr">{submission.student?.email}</small>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <StatusBadge status={submission.status} domain="submission" />
                      {submission.isLate && <small className="muted">متأخر</small>}
                      {submission.status === 'GRADED' && (
                        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void returnToStudent(submission)}>
                          إعادة للطالب
                        </Button>
                      )}
                      {submission.fileName && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            void apiDownload(
                              `/library/submissions/${submission.id}/file`,
                              submission.fileName ?? 'submission',
                            ).catch((err: unknown) => setError(errorText(err)))
                          }
                        >
                          تنزيل الملف
                        </Button>
                      )}
                    </div>
                  </div>
                  {submission.text && <p className="whitespace-pre-wrap text-sm">{submission.text}</p>}
                  {submission.status === 'GRADED' && (
                    <small className="muted block">
                      الدرجة: {submission.points} · {submission.feedback || 'لا يوجد تعليق'}
                    </small>
                  )}
                  {gradingId === submission.id ? (
                    <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
                      <Input
                        type="number"
                        min={0}
                        placeholder="الدرجة"
                        value={gradePoints}
                        onChange={(e) => setGradePoints(e.target.value)}
                      />
                      <Input
                        placeholder="تعليق للمعلم (اختياري)"
                        value={gradeFeedback}
                        onChange={(e) => setGradeFeedback(e.target.value)}
                      />
                      <Button type="button" disabled={busy} onClick={() => void grade(submission)}>
                        حفظ الدرجة
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setGradingId(submission.id);
                        setGradePoints(submission.points ? String(submission.points) : '');
                        setGradeFeedback(submission.feedback ?? '');
                      }}
                    >
                      {submission.status === 'GRADED' ? 'تعديل الدرجة' : 'تقييم'}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          <Pagination
            {...submissionResult}
            onPageChange={setSubmissionPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setSubmissionPage(1);
            }}
          />
        </Modal>
      )}

      {activityLesson ? (
        <ActivityDefinitionEditor
          lessonId={activityLesson.id}
          lessonTitle={activityLesson.title}
          onClose={() => setActivityLesson(null)}
          onSaved={() => {
            setActivityLesson(null);
            afterChange('تم حفظ تعريف النشاط');
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={
          pendingDelete?.kind === 'lesson'
            ? 'حذف الدرس'
            : pendingDelete?.kind === 'attachment'
              ? 'حذف المرفق'
              : 'حذف السؤال'
        }
        description={
          pendingDelete
            ? `سيتم حذف «${pendingDelete.label}» نهائياً. لا يمكن التراجع عن هذا الإجراء.`
            : undefined
        }
        confirmLabel="حذف"
        busy={confirmBusy}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

/** Read-only catalog card used by school admins; metadata comes from the course list API. */
function CourseCatalogCard({
  course,
  onOpen,
}: {
  course: Course;
  onOpen: () => void;
}) {
  return (
    <div className="h-full">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`تفاصيل ${course.title}`}
        className="block h-full w-full rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Card
          className="h-full overflow-hidden border-primary/30 transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CourseCover
            title={course.title}
            coverUrl={course.coverUrl}
            coverType={course.coverType}
            className="rounded-none border-0 border-b border-primary/20"
          />
          <div className="space-y-3 p-4">
            <div>
              <h3 className="text-base font-semibold leading-snug">{course.title}</h3>
              <p className="muted tiny">{course.targetAudience || 'الجمهور المستهدف غير محدد'}</p>
            </div>
            {(course.categories?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {course.categories?.map((category) => (
                  <Badge key={category.id} tone="info">{category.name}</Badge>
                ))}
              </div>
            )}
            <span className="muted tiny flex items-center gap-1">
              تفاصيل الدورة
              <ChevronLeft className="size-3" aria-hidden />
            </span>
          </div>
        </Card>
      </button>
    </div>
  );
}
