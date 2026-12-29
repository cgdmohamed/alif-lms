import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Banknote, BookOpen, CalendarDays, ChevronDown, FileText, Layers3, PlayCircle } from 'lucide-react';
import { storeApi, formatHalalas, storefrontMediaUrl, storefrontPreviewVideoUrl, type StorefrontCourse } from '../api';
import { navigate } from '../IndividualsApp';
import { useCustomerSession } from '../useCustomerSession';
import { PublicLink } from '../../public/PublicLink';
import { courseMeta } from '../../public/courseMeta';
import { courseUrl, parseCourseSlug } from '../../public/courseUrl';
import { PublicPageMeta } from '../../public/seo';
import { absoluteUrl } from '../../public/site';
import { CourseShareButtons } from './CourseShareButtons';

export function CourseDetailPage({ courseSlug }: { courseSlug: string }) {
  const [course, setCourse] = useState<StorefrontCourse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [openModules, setOpenModules] = useState<string[]>([]);
  const session = useCustomerSession();

  useEffect(() => {
    let active = true;
    setCourse(null);
    setError(null);
    setPreviewId(null);
    setOpenModules([]);
    storeApi<StorefrontCourse>(`/storefront/catalog/courses/${encodeURIComponent(courseSlug)}`)
      .then((value) => {
        if (!active) return;
        const canonicalSlug = value.slug ?? value.id;
        // Replace legacy UUID / old-slug URLs with the canonical slug URL in place.
        if (parseCourseSlug(window.location.pathname) !== canonicalSlug) {
          window.history.replaceState({}, '', courseUrl(canonicalSlug));
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
        setCourse(value);
      })
      .catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [courseSlug]);

  const backLink = (
    <PublicLink
      href="/individuals"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 hover:text-indigo-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >
      <ArrowRight className="size-4" aria-hidden />
      كل الدورات
    </PublicLink>
  );

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-indigo-100 bg-white px-6 py-12 text-center shadow-sm">
        <PublicPageMeta
          title="الدورة غير متاحة | ألف المستقبل"
          description="هذه الدورة غير متاحة للشراء المباشر حالياً."
          path={window.location.pathname}
          noIndex
        />
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
          <BookOpen className="size-7" aria-hidden />
        </div>
        <h1 className="text-2xl font-bold text-indigo-950">الدورة غير متاحة</h1>
        <p className="mt-2 text-slate-600">هذه الدورة غير متاحة للشراء المباشر حالياً.</p>
        <div className="mt-5">{backLink}</div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="mx-auto max-w-7xl space-y-4" aria-busy="true" role="status">
        <span className="sr-only">جارٍ تحميل الدورة</span>
        {backLink}
        <div aria-hidden="true" className="grid gap-5 motion-safe:animate-pulse lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="min-h-56 rounded-3xl bg-white" />
          <div className="min-h-64 rounded-3xl bg-white lg:min-h-96" />
        </div>
      </div>
    );
  }

  const canonicalSlug = course.slug ?? course.id;
  const canonical = Boolean(course.slug) && parseCourseSlug(window.location.pathname) === canonicalSlug;
  const cover = storefrontMediaUrl(course.coverUrl);
  const videoCover = /\.(mp4|m4v|webm|mov|ogg|ogv)(?:[?#]|$)/i.test(course.coverUrl ?? '');
  const firstPreview = course.modules?.flatMap((module) => module.lessons).find((lesson) => lesson.publicPreview);
  const checkoutPath = `/individuals/checkout/${course.id}`;
  const courseFacts = [
    { label: 'الوحدات', value: course.moduleCount, icon: Layers3 },
    { label: 'الدروس', value: course.lessonCount, icon: BookOpen },
    { label: 'مدة الوصول بالأشهر', value: course.pricing.periodMonths, icon: CalendarDays },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4 sm:space-y-5">
      <PublicPageMeta {...courseMeta(course, canonical)} />
      <nav aria-label="مسار الدورة">{backLink}</nav>
      <header className="grid min-w-0 gap-5 rounded-3xl border border-indigo-100 bg-linear-to-bl from-white to-indigo-50 p-4 shadow-sm sm:p-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)] lg:items-center lg:p-8">
        <div className="min-w-0 space-y-4">
          {course.categories.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {course.categories.map((category) => (
                <li key={category} className="rounded-full border border-indigo-100 bg-white px-3 py-1 text-xs font-medium text-indigo-800">
                  {category}
                </li>
              ))}
            </ul>
          )}
          <h1 className="text-3xl leading-snug font-extrabold text-indigo-950 wrap-anywhere sm:text-4xl lg:text-5xl lg:leading-tight">
            {course.title}
          </h1>
          {course.targetAudience && <p className="leading-relaxed text-slate-600">{course.targetAudience}</p>}
          {firstPreview && (
            <a
              href={`#lesson-${firstPreview.id}`}
              onClick={(event) => {
                event.preventDefault();
                const moduleId = course.modules?.find((module) => module.lessons.some((lesson) => lesson.id === firstPreview.id))?.id;
                setPreviewId(firstPreview.id);
                if (moduleId) setOpenModules((ids) => [...ids, moduleId]);
                // Wait for a collapsed module to render before scrolling to the lesson.
                requestAnimationFrame(() => document.getElementById(`lesson-${firstPreview.id}`)?.scrollIntoView());
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 font-bold text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <PlayCircle className="size-5" aria-hidden /> معاينة مجانية
            </a>
          )}
          <dl className="grid grid-cols-3 divide-x divide-indigo-100 overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm">
            {courseFacts.map(({ label, value, icon: Icon }) => (
              <div key={label} className="flex min-w-0 flex-col items-center gap-2 px-2 py-4 text-center sm:flex-row sm:justify-center sm:gap-3 sm:text-start">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-col-reverse">
                  <dt className="text-xs leading-snug text-slate-500">{label}</dt>
                  <dd className="m-0 text-2xl leading-tight font-extrabold text-indigo-950 tabular-nums">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
        <div className="aspect-video min-w-0 overflow-hidden rounded-2xl border border-indigo-100 bg-indigo-50 shadow-sm">
          {cover ? (
            videoCover ? (
              <video src={cover} controls playsInline preload="metadata" aria-label={course.title} className="h-full w-full bg-indigo-950 object-contain" />
            ) : (
              <img src={cover} alt={course.title} className="h-full w-full object-contain" />
            )
          ) : (
            <div className="grid h-full place-items-center bg-linear-to-bl from-indigo-100 to-white text-indigo-600">
              <div className="grid size-20 place-items-center rounded-3xl border border-indigo-100 bg-white shadow-sm">
                <BookOpen className="size-9" aria-hidden />
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <section aria-labelledby="course-enrollment" className="min-w-0 overflow-hidden rounded-3xl border border-indigo-100 bg-white shadow-sm lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
          <div className="space-y-4 p-5 sm:p-6">
            <div>
              <h2 id="course-enrollment" className="text-sm font-semibold text-slate-600">سعر المقعد شامل الضريبة</h2>
              <p className="mt-1 text-3xl font-extrabold text-indigo-950">
                <bdi>{formatHalalas(course.pricing.totalHalalas)}</bdi>
              </p>
            </div>
            <dl className="space-y-2 border-t border-indigo-100 pt-3 text-sm text-slate-600">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <dt>السعر قبل الضريبة</dt>
                <dd className="font-semibold text-indigo-950"><bdi>{formatHalalas(course.pricing.subtotalHalalas)}</bdi></dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <dt>ضريبة القيمة المضافة</dt>
                <dd className="font-semibold text-indigo-950"><bdi>{formatHalalas(course.pricing.vatAmountHalalas)}</bdi></dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => {
                if (!session) {
                  navigate(`/individuals/login?next=${encodeURIComponent(checkoutPath)}`);
                  return;
                }
                if (!session.customer.emailVerifiedAt) {
                  navigate('/individuals/verify-email');
                  return;
                }
                navigate(checkoutPath);
              }}
              className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-center font-bold text-white transition-colors hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              {session ? 'اشترِ الآن' : 'سجّل الدخول للشراء'}
              <ArrowLeft className="size-4 shrink-0" aria-hidden />
            </button>
            <p className="flex items-center justify-center gap-2 rounded-xl bg-indigo-50 px-3 py-2.5 text-center text-sm text-indigo-900">
              <Banknote className="size-4 shrink-0" aria-hidden />
              الدفع نقداً في المقر
            </p>
            <CourseShareButtons key={course.id} title={course.title} url={absoluteUrl(courseUrl(canonicalSlug))} />
          </div>
        </section>

        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          {course.description && (
            <section className="rounded-3xl border border-indigo-100 bg-white p-5 shadow-sm sm:p-8">
              <h2 className="text-xl font-bold text-indigo-950">عن الدورة</h2>
              <p className="mt-3 leading-loose whitespace-pre-line text-slate-700 wrap-anywhere">{course.description}</p>
            </section>
          )}
          {Boolean(course.modules?.length) && (
            <section className="rounded-3xl border border-indigo-100 bg-white p-5 shadow-sm sm:p-8">
              <h2 className="text-xl font-bold text-indigo-950">محتوى الدورة</h2>
              <ol className="mt-4 space-y-3">
                {course.modules?.map((module, index) => {
                  const collapsible = index > 0;
                  const expanded = !collapsible || openModules.includes(module.id);
                  const heading = (
                    <>
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-sm font-bold text-indigo-700 tabular-nums" aria-hidden>
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 font-semibold text-indigo-950 wrap-anywhere">{module.title}</span>
                      <span className="shrink-0 text-xs text-slate-600">{module.lessonCount} درساً</span>
                    </>
                  );
                  return (
                  <li key={module.id} className="min-w-0 overflow-hidden rounded-2xl border border-indigo-100">
                    <h3 className="m-0 bg-indigo-50/70">
                      {collapsible ? (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setOpenModules((ids) => expanded ? ids.filter((id) => id !== module.id) : [...ids, module.id])}
                          className="flex min-h-15 w-full min-w-0 cursor-pointer items-center gap-3 px-3 py-3 text-start transition-colors hover:bg-indigo-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 sm:px-4"
                        >
                          {heading}
                          <ChevronDown className={`size-5 shrink-0 text-indigo-600 motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
                        </button>
                      ) : (
                        <span className="flex min-w-0 items-center gap-3 px-3 py-3 sm:px-4">{heading}</span>
                      )}
                    </h3>
                    {expanded && (
                    <ul className="divide-y divide-indigo-50">
                      {module.lessons.map((lesson) => {
                        const open = lesson.publicPreview && previewId === lesson.id;
                        const Icon = lesson.type === 'VIDEO' && lesson.kind === 'LESSON' ? PlayCircle : FileText;
                        return (
                          <li key={lesson.id} id={`lesson-${lesson.id}`} className="min-w-0 scroll-mt-24 px-3 py-2 sm:px-4">
                            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                              <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-indigo-950">
                                <Icon className="size-4 shrink-0 text-indigo-500" aria-hidden />
                                <span className="wrap-anywhere">{lesson.title}</span>
                              </span>
                              {lesson.publicPreview && (
                                <button
                                  type="button"
                                  aria-expanded={open}
                                  aria-label={`${open ? 'إغلاق المعاينة المجانية' : 'معاينة مجانية'}: ${lesson.title}`}
                                  onClick={() => setPreviewId(open ? null : lesson.id)}
                                  className="min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600"
                                >
                                  {open ? 'إغلاق المعاينة' : 'معاينة مجانية'}
                                </button>
                              )}
                            </div>
                            {open && <LessonPreview key={`${course.id}:${lesson.id}`} courseId={course.id} lessonId={lesson.id} />}
                          </li>
                        );
                      })}
                    </ul>
                    )}
                  </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function LessonPreview({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const [preview, setPreview] = useState<{ title: string; content: string | null; videoUrl: string | null } | null>(null);
  const [error, setError] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void storeApi<NonNullable<typeof preview>>(`/storefront/catalog/courses/${courseId}/lessons/${lessonId}/preview`)
      .then((data) => { if (active) setPreview(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [courseId, lessonId]);

  if (error) return <p role="alert" className="py-3 text-sm text-slate-600">تعذّر فتح معاينة الدرس.</p>;
  if (!preview) return <p role="status" className="py-3 text-sm text-slate-600">جارٍ تحميل المعاينة...</p>;
  const url = preview.videoUrl && storefrontPreviewVideoUrl(preview.videoUrl);
  return (
    <div className="mb-2 space-y-4 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3 sm:p-4">
      {url && !videoFailed && (
        <video
          controls playsInline preload="metadata" src={url} aria-label={preview.title}
          className="aspect-video w-full rounded-xl bg-indigo-950 object-contain"
          onError={() => setVideoFailed(true)}
        />
      )}
      {videoFailed && (
        /^https?:\/\//i.test(preview.videoUrl ?? '') && url
          ? <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-indigo-700 underline">فتح الفيديو في نافذة جديدة</a>
          : <p role="alert" className="text-sm text-slate-600">تعذّر تشغيل الفيديو.</p>
      )}
      {preview.content && (
        <div className="rich-text-content max-h-none min-h-0 overflow-visible leading-loose text-slate-700 wrap-anywhere" dangerouslySetInnerHTML={{ __html: preview.content }} />
      )}
    </div>
  );
}
