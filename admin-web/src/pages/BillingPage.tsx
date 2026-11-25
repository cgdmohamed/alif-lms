import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Download, FileText, Plus, X } from 'lucide-react';
import { api, apiDownload, formatDate, formatSar, sarToHalalas } from '../api/client';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type { CourseAccessRequest, Invoice, License, Offer, Paginated } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, Pagination, SearchableSelect, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

type OfferItemForm = { courseId: string; seats: number; periodMonths: number; priceSar: string };

const emptyRequestResult: Paginated<CourseAccessRequest> = {
  items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
};

export function BillingPage({
  initialAction,
  onActionConsumed,
  initialInvoiceId,
  onInvoiceConsumed,
}: PageActionProps & {
  initialInvoiceId?: string | null;
  onInvoiceConsumed?: () => void;
}) {
  const { me } = useAuth();
  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const { schools } = useSchoolOptions();
  const { courses } = useCourseOptions();

  const [invoicePage, setInvoicePage] = useState(1);
  const [licensePage, setLicensePage] = useState(1);
  const [requestPage, setRequestPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [invoiceResult, setInvoiceResult] = useState<Paginated<Invoice>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [licenseResult, setLicenseResult] = useState<Paginated<License>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [requestResult, setRequestResult] = useState<Paginated<CourseAccessRequest>>(emptyRequestResult);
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
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDismiss, setPendingDismiss] = useState<CourseAccessRequest | null>(null);

  const load = useCallback(() => {
    const query = new URLSearchParams({ page: String(invoicePage), pageSize: String(pageSize) });
    if (filterSchool) query.set('schoolId', filterSchool);
    const licenseQuery = new URLSearchParams({ page: String(licensePage), pageSize: String(pageSize) });
    if (filterSchool) licenseQuery.set('schoolId', filterSchool);
    const requestQuery = new URLSearchParams({ page: String(requestPage), pageSize: String(pageSize) });
    if (filterSchool) requestQuery.set('schoolId', filterSchool);
    Promise.all([
      api<Paginated<Invoice>>(`/billing/invoices?${query.toString()}`),
      api<Paginated<License>>(`/billing/licenses?${licenseQuery.toString()}`),
      isOwner
        ? api<Paginated<CourseAccessRequest>>(`/library/access-requests?${requestQuery.toString()}`)
        : Promise.resolve(emptyRequestResult),
    ])
      .then(([invoiceData, licenseData, requestData]) => {
        setInvoiceResult(invoiceData);
        setLicenseResult(licenseData);
        setRequestResult(requestData);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [filterSchool, invoicePage, licensePage, requestPage, pageSize, isOwner]);

  useEffect(load, [load]);

  useEffect(() => {
    if (initialAction === 'create-invoice') {
      setShowOffer(true);
      onActionConsumed?.();
    }
  }, [initialAction, onActionConsumed]);

  // Global search can land directly on an invoice detail without a list click.
  useEffect(() => {
    if (!initialInvoiceId) return;
    let cancelled = false;
    api<Invoice>(`/billing/invoices/${initialInvoiceId}`)
      .then((invoice) => {
        if (cancelled) return;
        setSelected(invoice);
        setModalNotice(null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorText(err));
      })
      .finally(() => {
        if (!cancelled) onInvoiceConsumed?.();
      });
    return () => {
      cancelled = true;
    };
  }, [initialInvoiceId, onInvoiceConsumed]);

  useEffect(() => {
    setInvoicePage(1);
    setLicensePage(1);
    setRequestPage(1);
  }, [filterSchool]);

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
      setNotice(null);
      setModalNotice(`تم إصدار الفاتورة ${invoice.number}`);
      setInvoicePage(1);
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
      setModalNotice('تم تسجيل الدفعة');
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

  /** Prefill the offer editor with the school, course and seats from a school request. */
  const prefillOffer = (request: CourseAccessRequest) => {
    setShowOffer(true);
    setOfferSchool(request.schoolId);
    setItems([
      {
        courseId: request.courseId,
        seats: request.requestedSeats,
        periodMonths: 12,
        priceSar: '100',
      },
    ]);
    setLastOffer(null);
    setNotice('تم تعبئة العرض من طلب الوصول. راجع المقاعد والسعر قبل الحفظ.');
  };

  const resolveRequest = async (
    request: CourseAccessRequest,
    status: 'FULFILLED' | 'DISMISSED',
  ) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/library/access-requests/${request.id}`, {
        method: 'PATCH',
        body: { status },
      });
      setNotice(status === 'FULFILLED' ? 'تم تسجيل طلب الوصول كمُلبى' : 'تم رفض طلب الوصول');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmDismiss = async () => {
    if (!pendingDismiss) return;
    await resolveRequest(pendingDismiss, 'DISMISSED');
    setPendingDismiss(null);
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>الفوترة والتراخيص</h1>
          <p className="muted">عروض → فاتورة → دفعات جزئية → تفعيل التراخيص عند اكتمال السداد.</p>
        </div>
        {isOwner && (
          <Button
            type="button"
            onClick={() => {
              setShowOffer(true);
              setOfferSchool(schools[0]?.id ?? '');
            }}
          >
            <Plus className="size-4" aria-hidden />
            عرض اشتراك جديد
          </Button>
        )}
      </div>

      <SuccessBanner message={selected ? null : notice} />
      <ErrorBanner error={error} />

      <div className="filter-bar">
        <Field label="تصفية حسب المدرسة">
          <SearchableSelect
            clearable
            label="تصفية حسب المدرسة"
            placeholder="كل المدارس"
            searchPlaceholder="ابحث عن مدرسة"
            emptyMessage="لا توجد مدارس"
            value={filterSchool}
            onValueChange={setFilterSchool}
            options={schools.map((school) => ({
              value: school.id,
              label: school.name,
            }))}
          />
        </Field>
      </div>

      {isOwner && (
        <Card title="طلبات الوصول" subtitle={`${requestResult.total} طلب من المدارس`}>
          {requestResult.items.length === 0 ? (
            <Empty>لا توجد طلبات وصول.</Empty>
          ) : (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>المدرسة</TableHead>
                    <TableHead>الدورة</TableHead>
                    <TableHead>المقاعد المطلوبة</TableHead>
                    <TableHead>مقدم الطلب</TableHead>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>الحالة</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requestResult.items.map((request) => (
                    <TableRow key={request.id}>
                      <TableCell>{request.school?.name ?? '—'}</TableCell>
                      <TableCell>{request.course?.title ?? request.courseId}</TableCell>
                      <TableCell dir="ltr">{request.requestedSeats}</TableCell>
                      <TableCell>{request.requestedBy?.name ?? '—'}</TableCell>
                      <TableCell>{formatDate(request.createdAt)}</TableCell>
                      <TableCell>
                        <StatusBadge status={request.status} domain="accessRequest" />
                      </TableCell>
                      <TableCell>
                        {request.status === 'PENDING' ? (
                          <div className="row">
                            <Button type="button" size="sm" onClick={() => prefillOffer(request)}>
                              <Plus className="size-4" aria-hidden />
                              إنشاء عرض
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void resolveRequest(request, 'FULFILLED')}
                            >
                              <Check className="size-4" aria-hidden />
                              تمت التلبية
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => setPendingDismiss(request)}
                            >
                              <X className="size-4" aria-hidden />
                              رفض
                            </Button>
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pagination
            {...requestResult}
            onPageChange={setRequestPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setRequestPage(1);
            }}
          />
        </Card>
      )}

      <Card title="الفواتير" subtitle={`${invoiceResult.total} فاتورة`}>
        {invoiceResult.items.length === 0 ? (
          <Empty>لا توجد فواتير.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم الفاتورة</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>الإجمالي</TableHead>
                  <TableHead>المدفوع</TableHead>
                  <TableHead>المتبقي</TableHead>
                  <TableHead>التاريخ</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoiceResult.items.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell dir="ltr">{invoice.number}</TableCell>
                    <TableCell>{invoice.school?.name ?? '—'}</TableCell>
                    <TableCell>
                      <StatusBadge status={invoice.status} domain="invoice" />
                    </TableCell>
                    <TableCell>{formatSar(invoice.totalHalalas)}</TableCell>
                    <TableCell>{formatSar(invoice.paidAmountHalalas)}</TableCell>
                    <TableCell>{formatSar(invoice.totalHalalas - invoice.paidAmountHalalas)}</TableCell>
                    <TableCell>{formatDate(invoice.issuedAt ?? invoice.createdAt)}</TableCell>
                    <TableCell>
                      <div className="row">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setModalNotice(null);
                            setSelected(invoice);
                          }}
                        >
                          <FileText className="size-4" aria-hidden />
                          تفاصيل
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => void downloadPdf(invoice)}>
                          <Download className="size-4" aria-hidden />
                          PDF
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination
          {...invoiceResult}
          onPageChange={setInvoicePage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setInvoicePage(1);
          }}
        />
      </Card>

      <Card title="التراخيص النشطة" subtitle={`${licenseResult.total} ترخيص`}>
        {licenseResult.items.length === 0 ? (
          <Empty>لا توجد تراخيص نشطة.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الدورة</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>المقاعد</TableHead>
                  <TableHead>المدة</TableHead>
                  <TableHead>الانتهاء</TableHead>
                  <TableHead>الحالة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {licenseResult.items.map((license) => (
                  <TableRow key={license.id}>
                    <TableCell>{license.course?.title ?? license.courseId}</TableCell>
                    <TableCell>{schools.find((school) => school.id === license.schoolId)?.name ?? '—'}</TableCell>
                    <TableCell>{license.seats}</TableCell>
                    <TableCell>{license.periodMonths} شهر</TableCell>
                    <TableCell>{formatDate(license.expiresAt)}</TableCell>
                    <TableCell><StatusBadge status="ACTIVE" domain="license" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination
          {...licenseResult}
          onPageChange={setLicensePage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setLicensePage(1);
          }}
        />
      </Card>

      {showOffer && (
        <Modal title="بناء عرض اشتراك" onClose={() => setShowOffer(false)} wide>
          <form className="form-grid" onSubmit={(event) => void createOffer(event)}>
            <Field label="المدرسة">
              <SearchableSelect
                required
                label="المدرسة"
                placeholder="اختر مدرسة"
                searchPlaceholder="ابحث عن مدرسة"
                emptyMessage="لا توجد مدارس"
                value={offerSchool}
                onValueChange={setOfferSchool}
                options={schools.map((school) => ({
                  value: school.id,
                  label: school.name,
                }))}
              />
            </Field>

            <div className="items-editor">
              <div className="items-head">
                <strong>بنود العرض</strong>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setItems([...items, { courseId: '', seats: 5, periodMonths: 12, priceSar: '100' }])
                  }
                >
                  بند جديد
                </Button>
              </div>
              {items.map((item, index) => (
                <div className="item-row" key={index}>
                  <SearchableSelect
                    required
                    label={`دورة البند ${index + 1}`}
                    placeholder="اختر دورة"
                    searchPlaceholder="ابحث عن دورة"
                    emptyMessage="لا توجد دورات"
                    value={item.courseId}
                    onValueChange={(courseId) => {
                      const next = [...items];
                      next[index] = { ...item, courseId };
                      setItems(next);
                    }}
                    options={courses.map((course) => ({
                      value: course.id,
                      label: course.name,
                    }))}
                  />
                  <Input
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
                  <Input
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
                  <Input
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
                    <Button type="button" variant="ghost" size="sm" onClick={() => setItems(items.filter((_, i) => i !== index))}>
                      حذف
                    </Button>
                  )}
                </div>
              ))}
              <small className="muted">الترتيب: دورة، مقاعد، أشهر، سعر المقعد بالريال (تُضاف ضريبة 15٪ تلقائياً).</small>
            </div>

            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowOffer(false)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ العرض</Button>
            </div>
          </form>

          {lastOffer && (
            <Alert className="mt-4 border-primary/30 bg-primary/5 text-primary">
              <AlertTitle>تم إنشاء العرض</AlertTitle>
              <AlertDescription>سيتم إصدار فاتورة وتراخيص بانتظار الدفع.</AlertDescription>
              <AlertAction>
                <Button type="button" size="sm" disabled={busy} onClick={() => void issueInvoice()}>
                  إصدار الفاتورة
                </Button>
              </AlertAction>
            </Alert>
          )}
        </Modal>
      )}

      {selected && (
        <Modal title={`فاتورة ${selected.number}`} onClose={() => setSelected(null)} wide>
          <SuccessBanner message={modalNotice} />
          <div className="kv-list">
            <div><span className="muted">المدرسة</span><strong>{selected.school?.name ?? '—'}</strong></div>
            <div><span className="muted">الحالة</span><StatusBadge status={selected.status} domain="invoice" /></div>
            <div><span className="muted">المجموع الفرعي</span><strong>{formatSar(selected.subtotalHalalas)}</strong></div>
            <div><span className="muted">الضريبة 15٪</span><strong>{formatSar(selected.vatAmountHalalas)}</strong></div>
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
              <Table>
                <TableHeader><TableRow><TableHead>المبلغ</TableHead><TableHead>المرجع</TableHead><TableHead>التاريخ</TableHead><TableHead>ملاحظة</TableHead></TableRow></TableHeader>
                <TableBody>
                  {selected.installments.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatSar(row.amountHalalas)}</TableCell>
                      <TableCell dir="ltr">{row.bankReference ?? '—'}</TableCell>
                      <TableCell>{formatDate(row.receivedAt)}</TableCell>
                      <TableCell>{row.note ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {isOwner && selected.status !== 'PAID' && selected.status !== 'VOID' && (
            <form className="form-grid mt" onSubmit={(event) => void recordInstallment(event)}>
              <Field label="المبلغ المستلم بالريال">
                <Input
                  required
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={installment.amountSar}
                  onChange={(e) => setInstallment({ ...installment, amountSar: e.target.value })}
                />
              </Field>
              <Field label="مرجع التحويل">
                <Input dir="ltr" value={installment.bankReference} onChange={(e) => setInstallment({ ...installment, bankReference: e.target.value })} />
              </Field>
              <Field label="ملاحظة">
                <Input value={installment.note} onChange={(e) => setInstallment({ ...installment, note: e.target.value })} />
              </Field>
              <div className="form-actions">
                <Button type="submit"  disabled={busy}>تسجيل الدفعة</Button>
              </div>
            </form>
          )}
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(pendingDismiss)}
        onOpenChange={(open) => {
          if (!open) setPendingDismiss(null);
        }}
        title="رفض طلب الوصول"
        description={
          pendingDismiss
            ? `سيُرفض طلب «${pendingDismiss.school?.name ?? 'المدرسة'}» للحصول على «${pendingDismiss.course?.title ?? 'الدورة'}». يمكن للمدرسة تقديم طلب جديد.`
            : undefined
        }
        confirmLabel="رفض الطلب"
        busy={busy}
        onConfirm={() => void confirmDismiss()}
      />
    </div>
  );
}
