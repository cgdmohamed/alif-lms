import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  Badge, Button, Modal, Input, Field, Textarea,
} from '../components/ui';

type CustomerRow = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  learnerCount: number;
};

type CourseOption = { id: string; title: string };

const CSV_TEMPLATE = `customer_name,customer_email,learner_name,grade,course_id,period_months
أحمد محمد,ahmed@example.com,ابن الأول,الخامس,,3
أحمد محمد,ahmed@example.com,ابنته,الثالث,,3
فاطمة علي,fatima@example.com,نفسها,,,6`;

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('ar-SA');
}

export function DirectCustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createModal, setCreateModal] = useState(false);
  const [importModal, setImportModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importResult, setImportResult] = useState<{
    created: number; failed: number; errors: Array<{ line: number; reason: string }>;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Create form state.
  const [form, setForm] = useState({
    name: '', email: '', phone: '',
    learners: [{ name: '', grade: '' }] as Array<{ name: string; grade: string }>,
    courseId: '',
  });

  const load = useCallback(async (targetPage = 1) => {
    try {
      const result = await api<{ items: CustomerRow[]; total: number; page: number; totalPages: number }>(
        `/storefront/admin/onboarding/customers?page=${targetPage}&pageSize=50`,
      );
      setCustomers(result.items);
      setPage(result.page);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل العملاء.');
    }
  }, []);

  useEffect(() => { void load(1); }, []);

  useEffect(() => {
    // Consume all pages (server caps pageSize at 100) so older purchasable
    // courses remain selectable in the onboarding order picker.
    let active = true;
    const all: CourseOption[] = [];
    const loadCourses = async () => {
      let current = 1;
      let totalPages = 1;
      do {
        const result = await api<{ items: CourseOption[]; totalPages: number }>(
          `/library/courses?page=${current}&pageSize=100`,
        );
        all.push(...result.items);
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      if (active) setCourses(all);
    };
    void loadCourses().catch(() => {
      if (active) setCourses([]);
    });
    return () => {
      active = false;
    };
  }, []);

  const createCustomer = async () => {
    if (busy || !form.name.trim() || !form.email.trim() || form.learners.some((l) => !l.name.trim())) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ customerId: string; email: string }>('/storefront/admin/onboarding/create-customer', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim() || undefined,
          learners: form.learners
            .filter((l) => l.name.trim())
            .map((l) => ({ name: l.name.trim(), grade: l.grade.trim() || undefined })),
          ...(form.courseId ? {
            order: { courseId: form.courseId, seats: form.learners.map((_, i) => ({ learnerIndex: i })) },
          } : {}),
        },
      });
      setCreateModal(false);
      setForm({ name: '', email: '', phone: '', learners: [{ name: '', grade: '' }], courseId: '' });
      setNotice(`تم إنشاء الحساب (${result.email}) وإرسال رابط التفعيل.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setBusy(false);
    }
  };

  const importCustomers = async () => {
    if (busy || !csvText.trim()) return;
    setBusy(true);
    setError(null);
    setImportResult(null);
    try {
      const result = await api<{
        created: number; failed: number; errors: Array<{ line: number; reason: string }>;
      }>('/storefront/admin/onboarding/import-customers', {
        method: 'POST',
        body: { csv: csvText },
      });
      setImportResult(result);
      setCsvText('');
      setNotice(`تم استيراد ${result.created} حساب${result.failed > 0 ? ` وفشل ${result.failed}` : ''}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الاستيراد.');
    } finally {
      setBusy(false);
    }
  };

  const resendActivation = async (customerId: string) => {
    try {
      await api('/storefront/admin/onboarding/resend-activation', {
        method: 'POST',
        body: { customerId },
      });
      setNotice('تم إعادة إرسال رابط التفعيل.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الإرسال.');
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'alif-customers-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">إدارة العملاء</h1>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setCreateModal(true)}>إنشاء حساب</Button>
          <Button size="sm" variant="outline" onClick={() => setImportModal(true)}>استيراد CSV</Button>
        </div>
      </div>

      {notice ? <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      {customers === null ? (
        <div className="animate-pulse rounded-xl border p-8" />
      ) : customers.length === 0 ? (
        <div className="rounded-xl border p-8 text-center text-muted-foreground">
          لا يوجد عملاء بعد — أنشئ حساباً جديداً أو استورد ملف CSV.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="p-3 text-right font-medium">العميل</th>
                <th className="p-3 text-right font-medium">البريد</th>
                <th className="p-3 text-right font-medium">المتعلمون</th>
                <th className="p-3 text-right font-medium">تاريخ الإنشاء</th>
                <th className="p-3 text-right font-medium">الحالة</th>
                <th className="p-3 text-right font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id} className="border-b">
                  <td className="p-3 font-medium">{customer.name}</td>
                  <td className="p-3" dir="ltr">{customer.email}</td>
                  <td className="p-3">{customer.learnerCount}</td>
                  <td className="p-3">{formatDate(customer.createdAt)}</td>
                  <td className="p-3">
                    <Badge variant={customer.emailVerifiedAt ? 'default' : 'secondary'}>
                      {customer.emailVerifiedAt ? 'مُفعّل' : 'بانتظار التفعيل'}
                    </Badge>
                  </td>
                  <td className="p-3">
                    {!customer.emailVerifiedAt ? (
                      <Button size="sm" variant="outline" onClick={() => void resendActivation(customer.id)}>
                        إعادة إرسال التفعيل
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span className="text-muted-foreground">
              {total} عميل — صفحة {page} من {totalPages}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => void load(page - 1)}>
                السابق
              </Button>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => void load(page + 1)}>
                التالي
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create customer modal */}
      {createModal ? (
        <Modal
          title="إنشاء حساب عميل جديد"
          onClose={() => setCreateModal(false)}
          footer={
            <Button
              disabled={busy || !form.name.trim() || !form.email.trim() || form.learners.some((l) => !l.name.trim())}
              onClick={() => void createCustomer()}
            >
              {busy ? 'جارٍ الإنشاء...' : 'إنشاء + إرسال التفعيل'}
            </Button>
          }
        >
          <div className="space-y-3">
            <Field label="اسم المشتري">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="البريد الإلكتروني">
              <Input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="الهاتف (اختياري)">
              <Input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>

            <div className="border-t pt-3">
              <p className="mb-2 text-sm font-medium">ملفات التعلم</p>
              {form.learners.map((learner, index) => (
                <div key={index} className="mb-2 grid grid-cols-[1fr_auto] gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder={`اسم المتعلم ${index + 1}`}
                      value={learner.name}
                      onChange={(e) => {
                        const next = [...form.learners];
                        next[index] = { ...learner, name: e.target.value };
                        setForm({ ...form, learners: next });
                      }}
                    />
                    <Input
                      placeholder="الصف"
                      value={learner.grade}
                      onChange={(e) => {
                        const next = [...form.learners];
                        next[index] = { ...learner, grade: e.target.value };
                        setForm({ ...form, learners: next });
                      }}
                    />
                  </div>
                  {form.learners.length > 1 ? (
                    <Button
                      size="sm" variant="ghost"
                      onClick={() => setForm({ ...form, learners: form.learners.filter((_, i) => i !== index) })}
                    >
                      ✕
                    </Button>
                  ) : null}
                </div>
              ))}
              {form.learners.length < 10 ? (
                <Button size="sm" variant="outline" onClick={() => setForm({ ...form, learners: [...form.learners, { name: '', grade: '' }] })}>
                  + متعلم إضافي
                </Button>
              ) : null}
            </div>

            <Field label="إنشاء طلب نقدي لدورة (اختياري)">
              <select
                value={form.courseId}
                onChange={(e) => setForm({ ...form, courseId: e.target.value })}
                className="w-full rounded-md border bg-transparent px-3 py-2 text-sm"
              >
                <option value="">— بدون طلب —</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </select>
            </Field>
          </div>
        </Modal>
      ) : null}

      {/* Import CSV modal */}
      {importModal ? (
        <Modal
          title="استيراد عملاء من CSV"
          onClose={() => { setImportModal(false); setImportResult(null); }}
          footer={
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={downloadTemplate}>تنزيل القالب</Button>
              <Button
                size="sm"
                disabled={busy || !csvText.trim()}
                onClick={() => void importCustomers()}
              >
                {busy ? 'جارٍ الاستيراد...' : 'استيراد'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              الصيغة: customer_name, customer_email, learner_name, grade, course_id (اختياري), period_months
              <br />
              عدة صفات بنفس البريد = عميل واحد بعدة متعلمين.
            </p>
            <Textarea
              rows={8}
              placeholder="الصق محتوى ملف CSV هنا..."
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="font-mono text-xs"
              dir="ltr"
            />
            {importResult ? (
              <div className={`rounded-lg p-3 text-sm ${importResult.failed > 0 ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-700'}`}>
                <p>تم إنشاء {importResult.created} حساب.</p>
                {importResult.failed > 0 ? <p>فشل {importResult.failed} حساب.</p> : null}
                {importResult.errors.length > 0 ? (
                  <ul className="mt-2 list-inside list-disc text-xs">
                    {importResult.errors.slice(0, 10).map((err, i) => (
                      <li key={i}>سطر {err.line}: {err.reason}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
