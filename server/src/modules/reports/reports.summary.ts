import type { ReportKind } from './reports.schemas.js';

export type ReportSummaryFormat = 'number' | 'percent' | 'currency';
export type ReportSummaryMetric = {
  key: string;
  label: string;
  value: number;
  format: ReportSummaryFormat;
};
export type ReportSummaryItem = { key: string; label: string; value: number };
export type ReportSummarySeries = {
  key: string;
  title: string;
  description: string;
  format: ReportSummaryFormat;
  style: 'bars' | 'donut';
  items: ReportSummaryItem[];
};
export type ReportSummary = {
  kind: ReportKind;
  total: number;
  metrics: ReportSummaryMetric[];
  series: ReportSummarySeries[];
};

type Row = Record<string, string | number | boolean | null>;

const round = (value: number) => Math.round(value * 100) / 100;
const value = (row: Row, key: string): number => {
  const candidate = row[key];
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : 0;
};
const sum = (rows: Row[], key: string) => round(rows.reduce((total, row) => total + value(row, key), 0));
const average = (rows: Row[], key: string, predicate: (row: Row) => boolean = () => true) => {
  const matching = rows.filter(predicate);
  return matching.length ? round(matching.reduce((total, row) => total + value(row, key), 0) / matching.length) : 0;
};
const metric = (key: string, label: string, value: number, format: ReportSummaryFormat = 'number'): ReportSummaryMetric => ({
  key, label, value: round(value), format,
});
const bars = (
  key: string,
  title: string,
  description: string,
  items: ReportSummaryItem[],
  format: ReportSummaryFormat = 'number',
): ReportSummarySeries => ({ key, title, description, items, format, style: 'bars' });
const donut = (key: string, title: string, description: string, items: ReportSummaryItem[]): ReportSummarySeries => ({
  key, title, description, items, format: 'number', style: 'donut',
});

function distribution(rows: Row[], key: string): ReportSummaryItem[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const label = typeof row[key] === 'string' && row[key] ? row[key] : 'غير محدد';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ key: label, label, value: count }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'ar'));
}

function compare(
  rows: Row[],
  labelKeys: string[],
  valueKey: string,
  predicate: (row: Row) => boolean = () => true,
): ReportSummaryItem[] {
  return rows.filter(predicate)
    .map((row, index) => ({
      key: `${labelKeys.join('-')}-${index}`,
      label: labelKeys.map((key) => row[key]).filter((part) => typeof part === 'string' && part).join(' — ') || 'غير محدد',
      value: value(row, valueKey),
    }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'ar'))
    .slice(0, 8);
}

function groupSum(rows: Row[], labelKey: string, valueKey: string): ReportSummaryItem[] {
  const groups = new Map<string, number>();
  for (const row of rows) {
    const label = typeof row[labelKey] === 'string' && row[labelKey] ? row[labelKey] : 'غير محدد';
    groups.set(label, (groups.get(label) ?? 0) + value(row, valueKey));
  }
  return [...groups].map(([label, amount]) => ({ key: label, label, value: round(amount) }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'ar'))
    .slice(0, 8);
}

function progressDistribution(rows: Row[]): ReportSummaryItem[] {
  const bands = [
    { key: 'not-started', label: 'لم يبدأ (0%)', test: (pct: number) => pct === 0 },
    { key: 'under-50', label: 'أقل من 50%', test: (pct: number) => pct > 0 && pct < 50 },
    { key: '50-79', label: '50–79%', test: (pct: number) => pct >= 50 && pct < 80 },
    { key: '80-99', label: '80–99%', test: (pct: number) => pct >= 80 && pct < 100 },
    { key: 'complete', label: 'مكتمل (100%)', test: (pct: number) => pct >= 100 },
  ];
  return bands.map((band) => ({
    key: band.key,
    label: band.label,
    value: rows.filter((row) => band.test(value(row, 'progressPct'))).length,
  }));
}

/** Aggregates complete filtered rows, never only the visible paginated page. */
export function summarizeReport(kind: ReportKind, rows: Row[], total: number): ReportSummary {
  const scored = (row: Row) => value(row, 'gradedAttempts') > 0;
  const base = { kind, total };
  switch (kind) {
    case 'students':
      return {
        ...base,
        metrics: [
          metric('records', 'سجلات التقدم', total),
          metric('averageProgress', 'متوسط الإنجاز', average(rows, 'progressPct'), 'percent'),
          metric('completedLessons', 'الدروس المكتملة', sum(rows, 'completedLessons')),
          metric('averageScore', 'متوسط الدرجات المقيّمة', average(rows, 'averageScorePct', scored), 'percent'),
        ],
        series: [
          bars('progress-bands', 'نطاقات إنجاز الطلاب', 'عدد سجلات التقدم في كامل النطاق المفلتر.', progressDistribution(rows)),
          donut('membership-status', 'حالة العضوية', 'توزيع سجلات التقرير حسب حالة العضوية.', distribution(rows, 'membershipStatus')),
        ],
      };
    case 'schools': {
      const financial = [
        { key: 'invoiced', label: 'إجمالي الفواتير', value: sum(rows, 'totalSar') },
        { key: 'paid', label: 'المدفوع', value: sum(rows, 'paidSar') },
        { key: 'outstanding', label: 'المتبقي', value: sum(rows, 'outstandingSar') },
      ];
      return {
        ...base,
        metrics: [
          metric('schools', 'المدارس', total),
          metric('students', 'الطلاب النشطون', sum(rows, 'activeStudents')),
          ...financial.map((item) => metric(item.key, item.label, item.value, 'currency')),
        ],
        series: [
          bars('financial', 'المقارنة المالية', 'إجماليات كاملة بالريال السعودي، وليست اتجاهاً زمنياً.', financial, 'currency'),
          donut('status', 'حالة المدارس', 'عدد المدارس في كل حالة.', distribution(rows, 'schoolStatus')),
        ],
      };
    }
    case 'classes':
      return {
        ...base,
        metrics: [
          metric('classes', 'الصفوف', total),
          metric('members', 'الأعضاء', sum(rows, 'members')),
          metric('activeStudents', 'الطلاب النشطون', sum(rows, 'activeStudents')),
          metric('gradedAttempts', 'المحاولات المقيّمة', sum(rows, 'gradedAttempts')),
        ],
        series: [
          bars('students', 'الطلاب النشطون حسب الصف', 'أعلى ثمانية صفوف؛ تشمل المقارنة كامل النطاق.', compare(rows, ['className', 'schoolName'], 'activeStudents')),
          bars('scores', 'متوسط الدرجات حسب الصف', 'الصفوف ذات المحاولات المقيّمة فقط.', compare(rows, ['className', 'schoolName'], 'averageScorePct', scored), 'percent'),
        ],
      };
    case 'courses':
      return {
        ...base,
        metrics: [
          metric('courses', 'الدورات', total),
          metric('learners', 'المتعلمون المسجلون', sum(rows, 'learners')),
          metric('completions', 'سجلات الإنجاز', sum(rows, 'completions')),
          metric('averageProgress', 'متوسط الإنجاز', average(rows, 'averageProgressPct'), 'percent'),
        ],
        series: [
          bars('progress', 'متوسط الإنجاز حسب الدورة', 'مقارنة مستقلة لكل دورة في كامل النطاق.', compare(rows, ['courseTitle'], 'averageProgressPct'), 'percent'),
          donut('status', 'حالة الدورات', 'توزيع الدورات حسب حالة النشر.', distribution(rows, 'courseStatus')),
        ],
      };
    case 'instructors':
      return {
        ...base,
        metrics: [
          metric('instructors', 'المحاضرون', total),
          metric('sessions', 'اللقاءات', sum(rows, 'sessions')),
          metric('endedSessions', 'اللقاءات المنتهية', sum(rows, 'endedSessions')),
          metric('attendedLearners', 'المتعلمون الحاضرون', sum(rows, 'attendedLearners')),
        ],
        series: [
          bars('sessions', 'اللقاءات حسب المحاضر', 'أعلى ثمانية محاضرين حسب عدد اللقاءات.', compare(rows, ['instructorName', 'schoolName'], 'sessions')),
          bars('attendance', 'الحضور حسب المحاضر', 'سجلات المتعلمين الحاضرين في كامل النطاق.', compare(rows, ['instructorName', 'schoolName'], 'attendedLearners')),
        ],
      };
    case 'sessions':
      return {
        ...base,
        metrics: [
          metric('sessions', 'اللقاءات', total),
          metric('attendance', 'سجلات الحضور', sum(rows, 'attendance')),
          metric('learners', 'المتعلمون', sum(rows, 'learners')),
          metric('launches', 'الأنشطة المطلقة', sum(rows, 'activityLaunches')),
        ],
        series: [
          donut('status', 'حالة اللقاءات', 'عدد اللقاءات في كل حالة.', distribution(rows, 'status')),
          bars('attendance', 'الحضور حسب الدورة', 'أعلى ثماني دورات في كامل النطاق المفلتر.', groupSum(rows, 'courseTitle', 'attendance')),
        ],
      };
    case 'activities': {
      const attempts = sum(rows, 'attempts');
      const graded = sum(rows, 'graded');
      const pending = sum(rows, 'pending');
      return {
        ...base,
        metrics: [
          metric('activities', 'الأنشطة', total),
          metric('attempts', 'المحاولات', attempts),
          metric('graded', 'المحاولات المقيّمة', graded),
          metric('averageScore', 'متوسط الدرجات', average(rows, 'averageScorePct', (row) => value(row, 'attempts') > 0), 'percent'),
        ],
        series: [
          donut('attempt-status', 'حالة المحاولات', 'المقيّم وقيد الانتظار والحالات الأخرى.', [
            { key: 'graded', label: 'مقيّمة', value: graded },
            { key: 'pending', label: 'قيد الانتظار', value: pending },
            { key: 'other', label: 'حالات أخرى', value: Math.max(0, attempts - graded - pending) },
          ]),
          bars('kinds', 'المحاولات حسب نوع النشاط', 'أعلى أنواع الأنشطة في كامل النطاق.', groupSum(rows, 'activityKind', 'attempts')),
        ],
      };
    }
    case 'groups':
      return {
        ...base,
        metrics: [
          metric('groups', 'المجموعات', total),
          metric('members', 'الأعضاء', sum(rows, 'members')),
          metric('sessions', 'اللقاءات', sum(rows, 'sessions')),
          metric('attendance', 'سجلات الحضور', sum(rows, 'attendance')),
        ],
        series: [
          donut('status', 'حالة المجموعات', 'عدد المجموعات في كل حالة.', distribution(rows, 'status')),
          bars('progress', 'متوسط الإنجاز حسب المجموعة', 'مقارنة مستقلة لكل مجموعة تدريبية.', compare(rows, ['runName', 'courseTitle'], 'averageProgressPct'), 'percent'),
        ],
      };
    case 'financial': {
      // Match statement effectiveness: drafts and void invoices remain visible
      // in the table/status chart but do not create a financial balance.
      const effective = rows.filter((row) => row.status !== 'مسودة' && row.status !== 'ملغية');
      const financial = [
        { key: 'invoiced', label: 'الفواتير المؤثرة', value: sum(effective, 'totalSar') },
        { key: 'paid', label: 'المدفوع المحسوب', value: sum(effective, 'paidSar') },
        { key: 'balance', label: 'المتبقي المؤثر', value: sum(effective, 'balanceSar') },
      ];
      return {
        ...base,
        metrics: [
          metric('invoices', 'كل الفواتير', total),
          metric('discounts', 'الخصومات المؤثرة', sum(effective, 'discountSar'), 'currency'),
          ...financial.map((item) => metric(item.key, item.label, item.value, 'currency')),
        ],
        series: [
          bars('totals', 'الفوترة والتحصيل', 'القيم المؤثرة فقط بالريال؛ المسودات والملغى خارج الإجماليات والأرصدة.', financial, 'currency'),
          donut('status', 'حالة الفواتير', 'عدد الفواتير في كل حالة.', distribution(rows, 'status')),
        ],
      };
    }
    case 'licensing': {
      const seats = sum(rows, 'seats');
      const assigned = sum(rows, 'assignedSeats');
      return {
        ...base,
        metrics: [
          metric('licenses', 'التراخيص', total),
          metric('seats', 'إجمالي المقاعد', seats),
          metric('assigned', 'المقاعد المسندة', assigned),
          metric('utilization', 'نسبة إسناد المقاعد', seats > 0 ? assigned / seats * 100 : 0, 'percent'),
        ],
        series: [
          donut('status', 'حالة التراخيص', 'عدد التراخيص في كل حالة.', distribution(rows, 'status')),
          bars('assigned', 'المقاعد المسندة حسب الدورة', 'إسناد فعلي ومدموج لكل دورة في كامل النطاق.', groupSum(rows, 'courseTitle', 'assignedSeats')),
        ],
      };
    }
  }
}
