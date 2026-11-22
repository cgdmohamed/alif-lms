import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, apiDownload, formatDate, formatSar, sarToHalalas } from '../api/client';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type { Invoice, License, Offer } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Card, Empty, ErrorBanner, errorText, Field, Modal, SuccessBanner } from '../components/ui';

type OfferItemForm = { courseId: string; seats: number; periodMonths: number; priceSar: string };

const STATUS_TONE: Record<string, string> = {
  PAID: 'success',
  PARTIAL: 'warning',
  AWAITING_TRANSFER: 'info',
  DRAFT: 'neutral',
  VOID: 'danger',
};

export function BillingPage() {
  const { me } = useAuth();
  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const { schools } = useSchoolOptions();
  const { courses } = useCourseOptions();

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [licenses, setLicenses] = useState<License[]>([]);
  const [filterSchool, setFilterSchool] = useState('');
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [showOffer, setShowOffer] = useState(false);
  const [offerSchool, setOfferSchool] = useState('');
  const [items, setItems] = useState<OfferItemForm[]>([
    { courseId: '', seats: 5, periodMonths: 12, priceSar: '100' },
  ]);
  const [lastOffer, setLastOffer] = useState<Offer | null>(null);
  const [installment, setInstallment] = useState({ amountSar: '', bankReference: '', note: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const query = filterSchool ? `?schoolId=${filterSchool}` : '';
    Promise.all([api<Invoice[]>(`/billing/invoices${query}`), api<License[]>(`/billing/licenses${query}`)])
      .then(([invoiceRows, licenseRows]) => {
        setInvoices(invoiceRows);
        setLicenses(licenseRows);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [filterSchool]);

  useEffect(load, [load]);

  const createOffer = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const offer = await api<Offer>('/billing/offers', {
        method: 'POST',
        body: {
          schoolId: offerSchool,
          items: items.map((item) => ({
            courseId: item.courseId,
            seats: item.seats,
            periodMonths: item.periodMonths,
            unitPriceHalalas: sarToHalalas(item.priceSar),
          })),
        },
      });
      setLastOffer(offer);
      setNotice('تم إنشاء العرض. يمكنك الآن إصدار الفاتورة.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const issueInvoice = async () => {
    if (!lastOffer) return;
    setBusy(true);
    setError(null);
    try {
      const invoice = await api<Invoice>('/billing/invoices', {
        method: 'POST',
        body: { offerId: lastOffer.id },
      });
      setLastOffer(null);
      setShowOffer(false);
      setNotice(`تم إصدار الفاتورة ${invoice.number}`);
      load();
      setSelected(invoice);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const recordInstallment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(`/billing/invoices/${selected.id}/installments`, {
        method: 'POST',
        body: {
          amountHalalas: sarToHalalas(installment.amountSar),
          ...(installment.bankReference ? { bankReference: installment.bankReference } : {}),
          ...(installment.note ? { note: installment.note } : {}),
          receivedAt: new Date().toISOString(),
        },
      });
      setSelected(updated);
      setInstallment({ amountSar: '', bankReference: '', note: '' });
      setNotice('تم تسجيل الدفعة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (invoice: Invoice) => {
    try {
      await apiDownload(`/billing/invoices/${invoice.id}/pdf`, `invoice-${invoice.number}.pdf`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>الفوترة والتراخيص</h1>
          <p className="muted">عروض → فاتورة → دفعات جزئية → تفعيل التراخيص عند اكتمال السداد.</p>
        </div>
        {isOwner && (
          <button
            type="button"
            className="button primary"
            onClick={() => {
              setShowOffer(true);
              setOfferSchool(schools[0]?.id ?? '');
            }}
          >
            عرض اشتراك جديد
          </button>
        )}
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <div className="filter-bar">
        <Field label="تصفية حسب المدرسة">
          <select value={filterSchool} onChange={(e) => setFilterSchool(e.target.value)}>
            <option value="">كل المدارس</option>
            {schools.map((school) => (
              <option key={school.id} value={school.id}>{school.name}</option>
            ))}
          </select>
        </Field>
      </div>

      <Card title="الفواتير" subtitle={`${invoices.length} فاتورة`}>
        {invoices.length === 0 ? (
          <Empty>لا توجد فواتير.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>رقم الفاتورة</th>
                  <th>المدرسة</th>
                  <th>الحالة</th>
                  <th>الإجمالي</th>
                  <th>المدفوع</th>
                  <th>المتبقي</th>
                  <th>التاريخ</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td dir="ltr">{invoice.number}</td>
                    <td>{invoice.school?.name ?? '—'}</td>
                    <td>
                      <Badge tone={STATUS_TONE[invoice.status] ?? 'neutral'}>{invoice.status}</Badge>
                    </td>
                    <td>{formatSar(invoice.totalHalalas)}</td>
                    <td>{formatSar(invoice.paidAmountHalalas)}</td>
                    <td>{formatSar(invoice.totalHalalas - invoice.paidAmountHalalas)}</td>
                    <td>{formatDate(invoice.issuedAt ?? invoice.createdAt)}</td>
                    <td>
                      <div className="row">
                        <button type="button" className="button small" onClick={() => setSelected(invoice)}>
                          تفاصيل
                        </button>
                        <button type="button" className="button small ghost" onClick={() => void downloadPdf(invoice)}>
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="التراخيص النشطة" subtitle={`${licenses.length} ترخيص`}>
        {licenses.length === 0 ? (
          <Empty>لا توجد تراخيص نشطة.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>الدورة</th>
                  <th>المدرسة</th>
                  <th>المقاعد</th>
                  <th>المدة</th>
                  <th>الانتهاء</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {licenses.map((license) => (
                  <tr key={license.id}>
                    <td>{license.course?.title ?? license.courseId}</td>
                    <td>{schools.find((school) => school.id === license.schoolId)?.name ?? '—'}</td>
                    <td>{license.seats}</td>
                    <td>{license.periodMonths} شهر</td>
                    <td>{formatDate(license.expiresAt)}</td>
                    <td><Badge tone="success">فعّال</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {showOffer && (
        <Modal title="بناء عرض اشتراك" onClose={() => setShowOffer(false)} wide>
          <form className="form-grid" onSubmit={(event) => void createOffer(event)}>
            <Field label="المدرسة">
              <select required value={offerSchool} onChange={(e) => setOfferSchool(e.target.value)}>
                {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              </select>
            </Field>

            <div className="items-editor">
              <div className="items-head">
                <strong>بنود العرض</strong>
                <button
                  type="button"
                  className="button small"
                  onClick={() =>
                    setItems([...items, { courseId: '', seats: 5, periodMonths: 12, priceSar: '100' }])
                  }
                >
                  بند جديد
                </button>
              </div>
              {items.map((item, index) => (
                <div className="item-row" key={index}>
                  <select
                    required
                    value={item.courseId}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, courseId: e.target.value };
                      setItems(next);
                    }}
                  >
                    <option value="">اختر دورة</option>
                    {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                  <input
                    aria-label="المقاعد"
                    type="number"
                    min={1}
                    value={item.seats}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, seats: Number(e.target.value) };
                      setItems(next);
                    }}
                  />
                  <input
                    aria-label="الأشهر"
                    type="number"
                    min={1}
                    value={item.periodMonths}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, periodMonths: Number(e.target.value) };
                      setItems(next);
                    }}
                  />
                  <input
                    aria-label="سعر المقعد بالريال"
                    type="number"
                    min={0}
                    step="0.01"
                    value={item.priceSar}
                    onChange={(e) => {
                      const next = [...items];
                      next[index] = { ...item, priceSar: e.target.value };
                      setItems(next);
                    }}
                  />
                  {items.length > 1 && (
                    <button type="button" className="button small ghost" onClick={() => setItems(items.filter((_, i) => i !== index))}>
                      حذف
                    </button>
                  )}
                </div>
              ))}
              <small className="muted">الترتيب: دورة، مقاعد، أشهر، سعر المقعد بالريال (تُضاف ضريبة ١٥٪ تلقائياً).</small>
            </div>

            <div className="form-actions">
              <button type="button" className="button ghost" onClick={() => setShowOffer(false)}>إلغاء</button>
              <button type="submit" className="button primary" disabled={busy}>حفظ العرض</button>
            </div>
          </form>

          {lastOffer && (
            <div className="banner success mt">
              <div>
                <strong>تم إنشاء العرض</strong>
                <p className="tiny">سيتم إصدار فاتورة وتراخيص بانتظار الدفع.</p>
              </div>
              <button type="button" className="button primary" disabled={busy} onClick={() => void issueInvoice()}>
                إصدار الفاتورة
              </button>
            </div>
          )}
        </Modal>
      )}

      {selected && (
        <Modal title={`فاتورة ${selected.number}`} onClose={() => setSelected(null)} wide>
          <SuccessBanner message={notice} />
          <div className="kv-list">
            <div><span className="muted">المدرسة</span><strong>{selected.school?.name ?? '—'}</strong></div>
            <div><span className="muted">الحالة</span><Badge tone={STATUS_TONE[selected.status] ?? 'neutral'}>{selected.status}</Badge></div>
            <div><span className="muted">المجموع الفرعي</span><strong>{formatSar(selected.subtotalHalalas)}</strong></div>
            <div><span className="muted">الضريبة ١٥٪</span><strong>{formatSar(selected.vatAmountHalalas)}</strong></div>
            <div><span className="muted">الإجمالي</span><strong>{formatSar(selected.totalHalalas)}</strong></div>
            <div><span className="muted">المدفوع</span><strong>{formatSar(selected.paidAmountHalalas)}</strong></div>
            <div><span className="muted">مرجع التحويل</span><strong dir="ltr">{selected.paymentReference}</strong></div>
            <div><span className="muted">الحساب البنكي</span><strong dir="ltr">{selected.bankAccountRef}</strong></div>
          </div>

          <h3>الدفعات</h3>
          {selected.installments.length === 0 ? (
            <Empty>لا توجد دفعات مسجلة.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>المبلغ</th><th>المرجع</th><th>التاريخ</th><th>ملاحظة</th></tr></thead>
                <tbody>
                  {selected.installments.map((row) => (
                    <tr key={row.id}>
                      <td>{formatSar(row.amountHalalas)}</td>
                      <td dir="ltr">{row.bankReference ?? '—'}</td>
                      <td>{formatDate(row.receivedAt)}</td>
                      <td>{row.note ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {isOwner && selected.status !== 'PAID' && selected.status !== 'VOID' && (
            <form className="form-grid mt" onSubmit={(event) => void recordInstallment(event)}>
              <Field label="المبلغ المستلم بالريال">
                <input
                  required
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={installment.amountSar}
                  onChange={(e) => setInstallment({ ...installment, amountSar: e.target.value })}
                />
              </Field>
              <Field label="مرجع التحويل">
                <input dir="ltr" value={installment.bankReference} onChange={(e) => setInstallment({ ...installment, bankReference: e.target.value })} />
              </Field>
              <Field label="ملاحظة">
                <input value={installment.note} onChange={(e) => setInstallment({ ...installment, note: e.target.value })} />
              </Field>
              <div className="form-actions">
                <button type="submit" className="button primary" disabled={busy}>تسجيل الدفعة</button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
