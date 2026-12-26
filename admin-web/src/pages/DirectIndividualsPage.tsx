import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Badge, Button, Modal, Input, Field, Textarea } from '../components/ui';
import { DirectOrdersPage } from './DirectOrdersPage';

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

type Customer360 = {
  customer: {
    id: string;
    email: string;
    name: string;
    phone: string | null;
    emailVerifiedAt: string | null;
    policyVersion: string | null;
    policyAcceptedAt: string | null;
    createdAt: string;
  };
  learners: Array<{ id: string; name: string; grade: string | null; createdAt: string }>;
  orders: Array<{
    id: string;
    number: string;
    status: 'DRAFT' | 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'REVOKED';
    kind: 'PURCHASE' | 'RENEWAL' | 'GIFT';
    quantity: number;
    totalHalalas: number;
    vatAmountHalalas: number;
    periodMonths: number;
    invoiceNumber: string | null;
    paidAt: string | null;
    createdAt: string;
    course: { id: string; title: string };
    seats: Array<{ id: string; learnerProfileId: string; learnerName: string; accessExpiresAt: string }>;
  }>;
  stats: { learnerCount: number; orderCount: number; activeEntitlements: number; totalRevenueHalalas: number };
  recentActivity: Array<{ id: string; action: string; targetType: string; targetId: string | null; metadata: unknown; createdAt: string }>;
};

const CSV_TEMPLATE = `customer_name,customer_email,learner_name,grade,course_id,period_months
أحمد محمد,ahmed@example.com,ابن الأول,الخامس,,3
أحمد محمد,ahmed@example.com,ابنته,الثالث,,3
فاطمة علي,fatima@example.com,نفسها,,,6`;

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('ar-SA');
}
function formatDateTime(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('ar-SA');
}
function formatSar(halalas: number): string {
  return (halalas / 100).toLocaleString('ar-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ر.س';
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  PENDING_PAYMENT: 'بانتظار الدفع',
  PAID: 'مدفوعة',
  CANCELLED: 'ملغاة',
  REFUNDED: 'مسترجعة',
  REVOKED: 'موقوفة',
};
const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  DRAFT: 'outline',
  PENDING_PAYMENT: 'secondary',
  PAID: 'default',
  CANCELLED: 'outline',
  REFUNDED: 'destructive',
  REVOKED: 'destructive',
};
const KIND_LABEL: Record<string, string> = { PURCHASE: 'شراء', RENEWAL: 'تجديد', GIFT: 'هدية' };

export function DirectIndividualsPage() {
  const [section, setSection] = useState<'people' | 'sales'>('people');
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    name: '', email: '', phone: '',
    learnerName: '', learnerGrade: '',
    courseId: '', periodMonths: '', cashOrder: false,
  });

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importResult, setImportResult] = useState<{
    created: number; existing: number; failed: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  // ملف العميل
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Customer360 | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const cRes = await api<{ items: CustomerRow[] }>('/storefront/admin/onboarding/customers?pageSize=100');
      setCustomers(cRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة الأفراد.');
    }
    try {
      const allCourses: CourseOption[] = [];
      let current = 1;
      let totalPages = 1;
      do {
        const result = await api<{ items: CourseOption[]; totalPages: number }>(
          `/storefront/admin/courses?page=${current}&pageSize=100`,
        );
        allCourses.push(...result.items);
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      setCourses(allCourses);
    } catch {
      // course picker is optional; keep the people list usable
      setCourses([]);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const loadProfile = useCallback(async (id: string) => {
    setProfileLoading(true);
    try {
      const data = await api<Customer360>(`/storefront/admin/onboarding/customers/${id}/360`);
      setProfile(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل ملف العميل.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const openProfile = async (id: string) => {
    setSelectedId(id);
    setProfile(null);
    await loadProfile(id);
  };

  const closeProfile = () => { setSelectedId(null); setProfile(null); };

  const createCustomer = async () => {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await api('/storefront/admin/onboarding/create-customer', {
        method: 'POST',
        body: {
          email: form.email,
          name: form.name,
          ...(form.phone ? { phone: form.phone } : {}),
          learners: [{ name: form.learnerName, ...(form.learnerGrade ? { grade: form.learnerGrade } : {}) }],
          ...(form.courseId ? { grants: [{ courseId: form.courseId, ...(form.periodMonths ? { periodMonths: Number(form.periodMonths) } : {}) }] } : {}),
          ...(form.cashOrder && form.courseId ? { cashOrder: { courseId: form.courseId, seatIndexes: [0] } } : {}),
        },
      });
      setCreateOpen(false);
      setForm({ name: '', email: '', phone: '', learnerName: '', learnerGrade: '', courseId: '', periodMonths: '', cashOrder: false });
      setNotice('تم إنشاء الحساب. أُرسل رابط التفعيل إلى بريد العميل (إن كان البريد مُهيّأ).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setBusy(false);
    }
  };

  const resendActivation = async (customerId: string) => {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await api('/storefront/admin/onboarding/resend-activation', { method: 'POST', body: { customerId } });
      setNotice('تم إرسال رابط تفعيل جديد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال رابط التفعيل.');
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (busy || !csvText.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await api<typeof importResult>('/storefront/admin/onboarding/import-customers', {
        method: 'POST',
        body: { csvText, sendActivationEmails: true },
      });
      setImportResult(result);
      setNotice(`تم: ${result?.created ?? 0} جديد، ${result?.existing ?? 0} موجود، ${result?.failed ?? 0} فشل.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ الاستيراد.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">الأفراد</h2>
          <p className="text-sm text-muted-foreground">إدارة حسابات الأفراد</p>
        </div>
        <div className="flex gap-2">
          {section === 'people' ? (
            <>
              <Button variant="outline" size="sm" onClick={() => { setImportOpen(true); setImportResult(null); }}>استيراد CSV</Button>
              <Button size="sm" onClick={() => setCreateOpen(true)}>إنشاء حساب فرد</Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex gap-2 border-b pb-2">
        <button type="button" className={`rounded-md px-3 py-1.5 text-sm ${section === 'people' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`} onClick={() => setSection('people')}>قائمة الأفراد</button>
        <button type="button" className={`rounded-md px-3 py-1.5 text-sm ${section === 'sales' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`} onClick={() => setSection('sales')}>المبيعات</button>
      </div>

      {section === 'sales' ? <DirectOrdersPage /> : (
      <>

      {error ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
      {notice ? <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div> : null}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-right">
            <tr>
              <th className="p-3 font-medium">الاسم</th>
              <th className="p-3 font-medium">البريد</th>
              <th className="p-3 font-medium">الهاتف</th>
              <th className="p-3 font-medium">المتعلمون</th>
              <th className="p-3 font-medium">التحقق</th>
              <th className="p-3 font-medium">التسجيل</th>
              <th className="p-3 font-medium">إجراء</th>
            </tr>
          </thead>
          <tbody>
            {(customers ?? []).map((c) => (
              <tr key={c.id} className="cursor-pointer border-t hover:bg-muted/20" onClick={() => void openProfile(c.id)}>
                <td className="p-3 font-medium">{c.name}</td>
                <td className="p-3 font-mono text-xs" dir="ltr">{c.email}</td>
                <td className="p-3 text-xs" dir="ltr">{c.phone ?? '—'}</td>
                <td className="p-3">{c.learnerCount}</td>
                <td className="p-3">
                  {c.emailVerifiedAt
                    ? <Badge variant="default">مفعّل</Badge>
                    : <Badge variant="secondary">بانتظار التفعيل</Badge>}
                </td>
                <td className="p-3 text-xs">{formatDate(c.createdAt)}</td>
                <td className="p-3" onClick={(e) => e.stopPropagation()}>
                  {!c.emailVerifiedAt ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void resendActivation(c.id)}>
                      إعادة إرسال التفعيل
                    </Button>
                  ) : <span className="text-xs text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
            {customers && customers.length === 0 ? (
              <tr><td className="p-6 text-center text-muted-foreground" colSpan={7}>لا يوجد أفراد بعد.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {/* ملف العميل */}
      {selectedId ? (
        <Modal
          title={profile ? `ملف العميل: ${profile.customer.name}` : 'ملف العميل'}
          onClose={closeProfile}
          footer={<Button variant="outline" onClick={closeProfile}>إغلاق</Button>}
        >
          {profileLoading || !profile ? (
            <p className="text-sm text-muted-foreground">جارٍ التحميل...</p>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                <Stat label="المتعلمون" value={String(profile.stats.learnerCount)} />
                <Stat label="الطلبات" value={String(profile.stats.orderCount)} />
                <Stat label="اشتراكات فعّالة" value={String(profile.stats.activeEntitlements)} />
                <Stat label="إيراد مدفوع (بدون الهدايا)" value={formatSar(profile.stats.totalRevenueHalalas)} />
              </div>

              <section className="space-y-2">
                <h4 className="text-sm font-semibold">بيانات الحساب</h4>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3 text-sm">
                  <Info label="الاسم" value={profile.customer.name} />
                  <Info label="البريد" value={profile.customer.email} dir="ltr" />
                  <Info label="الهاتف" value={profile.customer.phone ?? '—'} dir="ltr" />
                  <Info label="التحقق" value={profile.customer.emailVerifiedAt ? `مفعّل (${formatDate(profile.customer.emailVerifiedAt)})` : 'بانتظار التفعيل'} />
                  <Info label="السياسة" value={profile.customer.policyVersion ?? '—'} />
                  <Info label="تاريخ التسجيل" value={formatDateTime(profile.customer.createdAt)} />
                </div>
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-semibold">المتعلمون ({profile.learners.length})</h4>
                {profile.learners.length === 0 ? <p className="text-xs text-muted-foreground">لا يوجد متعلمون.</p> : (
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-right"><tr><th className="p-2">الاسم</th><th className="p-2">الصف</th><th className="p-2">أُضيف</th></tr></thead>
                      <tbody>
                        {profile.learners.map((l) => (
                          <tr key={l.id} className="border-t"><td className="p-2 font-medium">{l.name}</td><td className="p-2">{l.grade ?? '—'}</td><td className="p-2">{formatDate(l.createdAt)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-semibold">الطلبات ({profile.orders.length})</h4>
                {profile.orders.length === 0 ? <p className="text-xs text-muted-foreground">لا توجد طلبات.</p> : (
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-right">
                        <tr><th className="p-2">الرقم</th><th className="p-2">الدورة</th><th className="p-2">النوع</th><th className="p-2">الحالة</th><th className="p-2">الإجمالي</th><th className="p-2">المقاعد</th><th className="p-2">التاريخ</th></tr>
                      </thead>
                      <tbody>
                        {profile.orders.map((o) => (
                          <tr key={o.id} className="border-t align-top">
                            <td className="p-2 font-mono">{o.number}</td>
                            <td className="p-2">{o.course.title}</td>
                            <td className="p-2">{KIND_LABEL[o.kind] ?? o.kind}</td>
                            <td className="p-2"><Badge variant={STATUS_VARIANT[o.status] ?? 'outline'}>{STATUS_LABEL[o.status] ?? o.status}</Badge></td>
                            <td className="p-2">{formatSar(o.totalHalalas)}</td>
                            <td className="p-2">{o.seats.map((s) => s.learnerName).join('، ') || '—'}</td>
                            <td className="p-2">{formatDate(o.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="space-y-2">
                <h4 className="text-sm font-semibold">آخر النشاط</h4>
                {profile.recentActivity.length === 0 ? <p className="text-xs text-muted-foreground">لا يوجد نشاط مسجل.</p> : (
                  <ul className="space-y-1 rounded-md border p-3 text-xs">
                    {profile.recentActivity.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-2 border-b py-1 last:border-0">
                        <span><span className="font-medium">{a.action}</span> <span className="text-muted-foreground">· {a.targetType}</span></span>
                        <span className="text-muted-foreground" dir="ltr">{formatDateTime(a.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </Modal>
      ) : null}

      {/* Create modal */}
      {createOpen ? (
        <Modal
          title="إنشاء حساب فرد"
          onClose={() => setCreateOpen(false)}
          footer={<Button disabled={busy || !form.name || !form.email || !form.learnerName} onClick={() => void createCustomer()}>{busy ? 'جارٍ...' : 'إنشاء وإرسال التفعيل'}</Button>}
        >
          <div className="space-y-3">
            <Field label="اسم المشتري"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="البريد الإلكتروني"><Input dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="الهاتف (اختياري)"><Input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <div className="border-t pt-3">
              <p className="mb-2 text-sm font-medium">ملف المتعلم الأول</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="اسم المتعلم"><Input value={form.learnerName} onChange={(e) => setForm({ ...form, learnerName: e.target.value })} /></Field>
                <Field label="الصف (اختياري)"><Input value={form.learnerGrade} onChange={(e) => setForm({ ...form, learnerGrade: e.target.value })} /></Field>
              </div>
            </div>
            <div className="border-t pt-3 space-y-3">
              <p className="text-sm font-medium">منح دورة (اختياري)</p>
              <Field label="الدورة">
                <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
                  <option value="">— بدون منح —</option>
                  {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </Field>
              {form.courseId ? (
                <>
                  <Field label="المدة بالأشهر (اختياري — يُستخدم افتراضي الدورة)"><Input type="number" min={1} max={36} value={form.periodMonths} onChange={(e) => setForm({ ...form, periodMonths: e.target.value })} /></Field>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.cashOrder} onChange={(e) => setForm({ ...form, cashOrder: e.target.checked })} />
                    إنشاء طلب نقدي معلّق (بدلاً من منح مجاني)
                  </label>
                </>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">سيُنشأ الحساب غير مفعّل ويُرسل رابط تعيين كلمة المرور للبريد. التفعيل لا يتم من الإدارة.</p>
          </div>
        </Modal>
      ) : null}

      {/* Import modal */}
      {importOpen ? (
        <Modal
          title="استيراد أفراد (CSV)"
          onClose={() => { setImportOpen(false); setCsvText(''); setImportResult(null); }}
          footer={<Button disabled={busy || !csvText.trim()} onClick={() => void runImport()}>{busy ? 'جارٍ الاستيراد...' : 'استيراد'}</Button>}
        >
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">الصيغ: أعمدة CSV بنفس القالب. كل صف = متعلم. الصفوف لنفس البريد تُجمع في حساب واحد. لن تُنشأ طلبات نقدية بالاستيراد (منح مجاني فقط عند وجود course_id).</p>
            <button type="button" className="text-xs text-primary underline" onClick={() => setCsvText(CSV_TEMPLATE)}>تحميل القالب</button>
            <Field label="محتوى CSV">
              <Textarea rows={10} dir="ltr" value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder={CSV_TEMPLATE} />
            </Field>
            {importResult ? (
              <div className="rounded-md border p-3 text-sm">
                <p>جديد: {importResult.created} — موجود: {importResult.existing} — فشل: {importResult.failed}</p>
                {importResult.errors.length > 0 ? (
                  <ul className="mt-2 list-disc pr-5 text-xs text-destructive">
                    {importResult.errors.slice(0, 10).map((er, i) => <li key={i}>صف {er.row}: {er.message}</li>)}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
      </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-muted/20 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-base font-semibold">{value}</div>
    </div>
  );
}

function Info({ label, value, dir }: { label: string; value: string; dir?: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium" dir={dir}>{value}</div>
    </div>
  );
}
