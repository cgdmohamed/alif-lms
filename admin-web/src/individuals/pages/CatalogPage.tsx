import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BookOpen,
  CalendarDays,
  Clock3,
  GraduationCap,
  MessageCircle,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  TriangleAlert,
} from 'lucide-react';
import { storeApi, formatHalalas, storefrontMediaUrl, type StorefrontCourse } from '../api';
import { PublicLink } from '../../public/PublicLink';
import { courseUrl } from '../../public/courseUrl';

const highlights = [
  { label: 'شراء مباشر', icon: ShoppingBag },
  { label: 'الدفع نقداً في المقر', icon: Banknote },
  { label: 'التعلّم من تطبيق الجوال', icon: Smartphone },
];

const gridClass = 'grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3';

export function CatalogPage() {
  const [courses, setCourses] = useState<StorefrontCourse[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    storeApi<StorefrontCourse[]>('/storefront/catalog/courses')
      .then((value) => { if (active) { setCourses(value); setError(null); } })
      .catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [retry]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-l from-indigo-600 to-indigo-950 px-5 py-10 text-white shadow-sm sm:px-10 sm:py-12">
        <GraduationCap className="pointer-events-none absolute -bottom-8 left-4 size-44 -rotate-12 text-white/10 sm:size-56" aria-hidden />
        <div className="relative max-w-2xl">
          <h1 className="text-3xl leading-snug font-extrabold sm:text-4xl">تعلّم بلا حدود</h1>
          <p className="mt-3 text-base leading-relaxed text-white/85 sm:text-lg">
            دورات تدريبية عالية الجودة متاحة للجميع — اشترِ مباشرة وتعلّم من تطبيق الموبايل.
          </p>
          <ul className="mt-6 flex flex-wrap gap-2">
            {highlights.map(({ label, icon: Icon }) => (
              <li key={label} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-2 text-sm ring-1 ring-white/20">
                <Icon className="size-4 shrink-0" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-3xl border border-red-200 bg-red-50 p-8 text-center text-red-700">
          <TriangleAlert className="size-8" aria-hidden />
          <p>تعذر تحميل الدورات. حاول مرة أخرى.</p>
          <button
            type="button"
            onClick={() => { setError(null); setCourses(null); setRetry((value) => value + 1); }}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-white px-4 font-bold ring-1 ring-red-200 hover:bg-red-100"
          >
            <RefreshCw className="size-4" aria-hidden />
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {courses === null && !error ? (
        <div className={gridClass} role="status">
          <span className="sr-only">جارٍ تحميل الدورات</span>
          {[1, 2, 3].map((i) => (
            <div key={i} aria-hidden="true" className="h-80 rounded-3xl bg-white shadow-sm motion-safe:animate-pulse" />
          ))}
        </div>
      ) : null}

      {courses && courses.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-indigo-100 bg-white p-10 text-center text-slate-600">
          <BookOpen className="size-10 text-indigo-600" aria-hidden />
          <p>لا توجد دورات متاحة للشراء المباشر حالياً. عد قريباً!</p>
          <PublicLink href="/contact" className="inline-flex min-h-11 items-center gap-2 font-bold text-indigo-700 hover:underline">
            <MessageCircle className="size-4" aria-hidden />
            لديك سؤال؟ تواصل معنا
          </PublicLink>
        </div>
      ) : null}

      {courses && courses.length > 0 ? (
        <section aria-labelledby="catalog-courses">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="catalog-courses" className="text-2xl font-bold text-indigo-950">الدورات المتاحة</h2>
            <span className="rounded-full bg-white px-3 py-1 text-sm text-slate-600 ring-1 ring-indigo-100">
              عدد الدورات: {courses.length}
            </span>
          </div>
          <div className={gridClass}>
            {courses.map((course) => <CourseCard key={course.id} course={course} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function CourseCard({ course }: { course: StorefrontCourse }) {
  const cover = storefrontMediaUrl(course.coverUrl);
  const videoCover = /\.(mp4|m4v|webm|mov|ogg|ogv)(?:[?#]|$)/i.test(course.coverUrl ?? '');
  const facts = [
    { text: course.lengthLabel, icon: Clock3 },
    { text: `${course.lessonCount} درساً`, icon: BookOpen },
    { text: `الوصول بالأشهر: ${course.pricing.periodMonths}`, icon: CalendarDays },
  ].filter((fact) => fact.text);

  return (
    <PublicLink
      href={courseUrl(course.slug ?? course.id)}
      className="group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-indigo-100 bg-white text-right shadow-sm transition-shadow hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >
      <div className="aspect-video overflow-hidden bg-indigo-50">
        {cover ? (
          videoCover ? (
            <video src={cover} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          ) : (
            <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105" />
          )
        ) : (
          <div className="grid h-full place-items-center text-indigo-600">
            <BookOpen className="size-10" aria-hidden />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        {course.categories.length > 0 && (
          <p className="flex flex-wrap gap-2">
            {course.categories.map((category) => (
              <span key={category} className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">{category}</span>
            ))}
          </p>
        )}
        <h3 className="m-0 text-lg font-bold text-indigo-950 wrap-anywhere group-hover:text-indigo-700">{course.title}</h3>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          {facts.map(({ text, icon: Icon }) => (
            <li key={text} className="inline-flex items-center gap-1.5">
              <Icon className="size-4 shrink-0 text-indigo-500" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-3 border-t border-indigo-100 pt-4">
          <p>
            <bdi className="block text-xl font-extrabold text-indigo-950">{formatHalalas(course.pricing.totalHalalas)}</bdi>
            <span className="text-xs text-slate-500">شامل الضريبة</span>
          </p>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-700">
            عرض الدورة
            <ArrowLeft className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-1" aria-hidden />
          </span>
        </div>
      </div>
    </PublicLink>
  );
}
