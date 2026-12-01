import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Download, FileText, Plus, X } from 'lucide-react';
import { api, apiDownload, apiUpload, formatDate, formatSar, sarToHalalas } from '../api/client';
import { useCourseOptions, useSchoolOptions } from '../api/hooks';
import type {
  CourseAccessRequest,
  Invoice,
  License,
  Offer,
  Paginated,
  PaymentApprovalStatus,
  SchoolDocument,
  SchoolStatement,
  StatementEntry,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, Pagination, SearchableSelect, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

type OfferItemForm = { courseId: string; seats: number; periodMonths: number; priceSar: string };
type InstallmentForm = {
  amountSar: string;
  bankReference: string;
  note: string;
  dueAt: string;
  evidenceDocumentId: string;
  evidenceFileName: string;
  evidenceFile: File | null;
};

const emptyInstallmentForm: InstallmentForm = {
  amountSar: '',
  bankReference: '',
  note: '',
  dueAt: '',
  evidenceDocumentId: '',
  evidenceFileName: '',
  evidenceFile: null,
};

const emptyRequestResult: Paginated<CourseAccessRequest> = {
  items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
};

const statementTypeLabels: Record<StatementEntry['type'], string> = {
  INVOICE: 'فاتورة',
  DISCOUNT: 'خصم',
  PAYMENT: 'دفعة',
  VOID: 'إلغاء',
};

const approvalLabels: Record<PaymentApprovalStatus, string> = {
  NONE: 'محسوبة',
  PENDING: 'بانتظار الاعتماد',
  APPROVED: 'معتمدة',
  REJECTED: 'مرفوضة',
};

const approvalTones: Record<PaymentApprovalStatus, string> = {
  NONE: 'neutral',
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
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
  const canManageBilling =
    isOwner || Boolean(me?.permissions?.includes('FINANCE_MANAGE'));
  // Platform finance reads are only allowed with an explicit tenant filter.
  const needsSchoolFilter = canManageBilling && !isOwner;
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
  const [statement, setStatement] = useState<SchoolStatement | null>(null);
  const [filterSchool, setFilterSchool] = useState('');
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [showOffer, setShowOffer] = useState(false);
  const [offerSchool, setOfferSchool] = useState('');
  const [items, setItems] = useState<OfferItemForm[]>([
    { courseId: '', seats: 5, periodMonths: 12, priceSar: '100' },
  ]);
  const [lastOffer, setLastOffer] = useState<Offer | null>(null);
  const [discountMode, setDiscountMode] = useState<'NONE' | 'AMOUNT' | 'PERCENT'>('NONE');
  const [discountSar, setDiscountSar] = useState('');
  const [discountPercent, setDiscountPercent] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [issueAsDraft, setIssueAsDraft] = useState(false);
  const [installment, setInstallment] = useState<InstallmentForm>(emptyInstallmentForm);
  const [voidReason, setVoidReason] = useState('');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDismiss, setPendingDismiss] = useState<CourseAccessRequest | null>(null);

  const load = useCallback(() => {
    if (needsSchoolFilter && !filterSchool) {
      setInvoiceResult({ items: [], total: 0, page: 1, pageSize, totalPages: 1 });
      setLicenseResult({ items: [], total: 0, page: 1, pageSize, totalPages: 1 });
      setStatement(null);
      setError(null);
      return;
    }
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
      filterSchool
        ? api<SchoolStatement>(`/billing/statements?schoolId=${filterSchool}`)
        : Promise.resolve(null),
    ])
      .then(([invoiceData, licenseData, requestData, statementData]) => {
        setInvoiceResult(invoiceData);
        setLicenseResult(licenseData);
        setRequestResult(requestData);
        setStatement(statementData);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [
    filterSchool,
    invoicePage,
    licensePage,
    requestPage,
    pageSize,
    isOwner,
    needsSchoolFilter,
  ]);

  useEffect(load, [load]);

  useEffect(() => {
    if (initialAction === 'create-invoice') {
      setShowOffer(true);
      onActionConsumed?.();
    }
  }, [initialAction, onActionConsumed]);

  // Global search can land directly on an invoice detail without a list click.
  useEffect(() => {
    if (!initialInvoiceId || (needsSchoolFilter && !filterSchool)) return;
    let cancelled = false;
    const query = needsSchoolFilter ? `?schoolId=${filterSchool}` : '';
    api<Invoice>(`/billing/invoices/${initialInvoiceId}${query}`)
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
  }, [initialInvoiceId, onInvoiceConsumed, filterSchool, needsSchoolFilter]);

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
      const body: Record<string, unknown> = {
        schoolId: offerSchool,
        items: items.map((item) => ({
          courseId: item.courseId,
          seats: item.seats,
          periodMonths: item.periodMonths,
          unitPriceHalalas: sarToHalalas(item.priceSar),
        })),
      };
      if (discountMode === 'AMOUNT' && discountSar) {
        body.discountHalalas = sarToHalalas(discountSar);
      }
      if (discountMode === 'PERCENT' && discountPercent) {
        body.discountBasisPoints = Math.round(Number(discountPercent) * 100);
      }
      if (discountReason.trim()) body.discountReason = discountReason.trim();
      const offer = await api<Offer>('/billing/offers', { method: 'POST', body });
      setLastOffer(offer);
      setNotice('تم إنشاء العرض. يمكنك الآن إصدار الفاتورة.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const issueInvoice = async (asDraft: boolean) => {
    if (!lastOffer) return;
    setBusy(true);
    setError(null);
    try {
      const invoice = await api<Invoice>('/billing/invoices', {
        method: 'POST',
        body: {
          offerId: lastOffer.id,
          status: asDraft ? 'DRAFT' : 'AWAITING_TRANSFER',
        },
      });
      setLastOffer(null);
      setShowOffer(false);
      setNotice(null);
      setModalNotice(asDraft ? `تم حفظ الفاتورة ${invoice.number} كمسودة` : `تم إصدار الفاتورة ${invoice.number}`);
      setInvoicePage(1);
      load();
      setSelected(invoice);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const uploadEvidence = async (file: File | undefined) => {
    if (!selected || !file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const document = await apiUpload<SchoolDocument>(
        `/billing/invoices/${selected.id}/evidence`,
        form,
      );
      setInstallment((current) => ({
        ...current,
        evidenceDocumentId: document.id,
        evidenceFileName: document.fileName,
        evidenceFile: file,
      }));
      setModalNotice('تم رفع المرفق. ستبقى الدفعة بانتظار اعتماد المالية.');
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
          ...(installment.dueAt ? { dueAt: new Date(installment.dueAt).toISOString() } : {}),
          ...(installment.evidenceDocumentId
            ? { evidenceDocumentId: installment.evidenceDocumentId }
            : {}),
          receivedAt: new Date().toISOString(),
        },
      });
      setSelected(updated);
      setInstallment(emptyInstallmentForm);
      setModalNotice(
        installment.evidenceDocumentId
          ? 'تم تسجيل الدفعة بانتظار اعتماد المالية.'
          : 'تم تسجيل الدفعة',
      );
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const publishInvoice = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(`/billing/invoices/${selected.id}/publish`, {
        method: 'POST',
      });
      setSelected(updated);
      setModalNotice('تم نشر الفاتورة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const voidCurrentInvoice = async () => {
    if (!selected || !voidReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(`/billing/invoices/${selected.id}/void`, {
        method: 'POST',
        body: { reason: voidReason.trim() },
      });
      setSelected(updated);
      setVoidReason('');
      setModalNotice('تم إلغاء الفاتورة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const decideInstallment = async (installmentId: string, approve: boolean) => {
    if (!approve && !rejectReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(
        `/billing/installments/${installmentId}/${approve ? 'approve' : 'reject'}`,
        {
          method: 'POST',
          ...(approve ? {} : { body: { reason: rejectReason.trim() } }),
        },
      );
      setSelected(updated);
      setRejectingId(null);
      setRejectReason('');
      setModalNotice(approve ? 'تم اعتماد الدفعة وتفعيل التراخيص المستحقة' : 'تم رفض الدفعة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (invoice: Invoice) => {
    try {
      const query = needsSchoolFilter ? `?schoolId=${invoice.schoolId}` : '';
      await apiDownload(`/billing/invoices/${invoice.id}/pdf${query}`, `invoice-${invoice.number}.pdf`);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const downloadEvidence = async (invoiceId: string, documentId: string, fileName: string) => {
    try {
      await apiDownload(
        `/billing/invoices/${invoiceId}/evidence/${documentId}/file`,
        fileName,
      );
    } catch (err) {
      setError(errorText(err));
    }
  };

  const exportStatement = async () => {
    if (!filterSchool) return;
    try {
      await apiDownload(
        `/billing/statements/export.csv?schoolId=${filterSchool}`,
        `statement-${filterSchool}.csv`,
      );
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
    setDiscountMode('NONE');
    setDiscountSar('');
    setDiscountPercent('');
    setDiscountReason('');
    setIssueAsDraft(false);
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
        {canManageBilling && (
          <Button
            type="button"
            onClick={() => {
              setShowOffer(true);
              setOfferSchool(filterSchool || schools[0]?.id || '');
              setItems([{ courseId: '', seats: 5, periodMonths: 12, priceSar: '100' }]);
              setLastOffer(null);
              setDiscountMode('NONE');
              setDiscountSar('');
              setDiscountPercent('');
              setDiscountReason('');
              setIssueAsDraft(false);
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
        <Field label={needsSchoolFilter ? 'المدرسة (مطلوبة)' : 'تصفية حسب المدرسة'}>
          <SearchableSelect
            clearable={!needsSchoolFilter}
            label={needsSchoolFilter ? 'المدرسة (مطلوبة)' : 'تصفية حسب المدرسة'}
            placeholder={needsSchoolFilter ? 'اختر مدرسة' : 'كل المدارس'}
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

      {needsSchoolFilter && !filterSchool && (
        <Alert>
          <AlertTitle>حدد مدرسة للمتابعة</AlertTitle>
          <AlertDescription>
            صلاحية المالية تسمح بعرض البيانات المالية داخل مدرسة محددة فقط؛ اختر المدرسة لتظهر الفواتير وكشف الحساب.
          </AlertDescription>
        </Alert>
      )}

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

      {statement && (
        <Card
          title={`كشف حساب ${statement.schoolName}`}
          subtitle="الفواتير والخصومات والمدفوعات والإلغاءات"
        >
          <div className="kv-list">
            <div><span className="muted">الرصيد الافتتاحي</span><strong>{statement.openingBalanceSar}</strong></div>
            <div><span className="muted">إجمالي الفواتير</span><strong>{formatSar(statement.totalInvoicedHalalas)}</strong></div>
            <div><span className="muted">إجمالي الخصومات</span><strong>{formatSar(statement.totalDiscountHalalas)}</strong></div>
            <div><span className="muted">إجمالي المدفوعات</span><strong>{formatSar(statement.totalPaidHalalas)}</strong></div>
            <div><span className="muted">المستحق</span><strong>{statement.outstandingSar}</strong></div>
          </div>
          {statement.entries.length === 0 ? (
            <Empty>لا توجد حركات مالية لهذه المدرسة.</Empty>
          ) : (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>النوع</TableHead>
                    <TableHead>المرجع</TableHead>
                    <TableHead>البيان</TableHead>
                    <TableHead>المبلغ</TableHead>
                    <TableHead>الرصيد</TableHead>
                    <TableHead>التاريخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {statement.entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>
                        <div className="row">
                          {statementTypeLabels[entry.type]}
                          {!entry.effective && <Badge tone="neutral">غير مؤثر</Badge>}
                        </div>
                      </TableCell>
                      <TableCell dir="ltr">{entry.reference}</TableCell>
                      <TableCell>{entry.descriptionAr}</TableCell>
                      <TableCell dir="ltr">{entry.amountSar}</TableCell>
                      <TableCell dir="ltr">{entry.balanceSar}</TableCell>
                      <TableCell>{formatDate(entry.occurredAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="form-actions">
            <Button type="button" variant="outline" onClick={() => void exportStatement()}>
              <Download className="size-4" aria-hidden />
              تصدير CSV
            </Button>
          </div>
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
                  <TableHead>الخصم</TableHead>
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
                    <TableCell>{invoice.discountHalalas ? formatSar(invoice.discountHalalas) : '—'}</TableCell>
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

            <div className="form-grid">
              <Field label="الخصم">
                <NativeSelect
                  value={discountMode}
                  onChange={(event) => {
                    setDiscountMode(event.target.value as 'NONE' | 'AMOUNT' | 'PERCENT');
                    setDiscountSar('');
                    setDiscountPercent('');
                  }}
                >
                  <option value="NONE">بدون خصم</option>
                  <option value="AMOUNT">مبلغ ثابت بالريال</option>
                  <option value="PERCENT">نسبة مئوية</option>
                </NativeSelect>
              </Field>
              {discountMode === 'AMOUNT' && (
                <Field label="قيمة الخصم بالريال">
                  <Input
                    required
                    type="number"
                    min={0}
                    step="0.01"
                    value={discountSar}
                    onChange={(event) => setDiscountSar(event.target.value)}
                  />
                </Field>
              )}
              {discountMode === 'PERCENT' && (
                <Field label="نسبة الخصم">
                  <Input
                    required
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={discountPercent}
                    onChange={(event) => setDiscountPercent(event.target.value)}
                  />
                </Field>
              )}
              <Field label="سبب الخصم (اختياري)">
                <Input
                  maxLength={500}
                  value={discountReason}
                  onChange={(event) => setDiscountReason(event.target.value)}
                />
              </Field>
            </div>

            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowOffer(false)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ العرض</Button>
            </div>
          </form>

          {lastOffer && (
            <Alert className="mt-4 border-primary/30 bg-primary/5 text-primary">
              <AlertTitle>تم إنشاء العرض</AlertTitle>
              <AlertDescription>سيتم إنشاء فاتورة وتراخيص بانتظار الدفع.</AlertDescription>
              <AlertAction>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={issueAsDraft}
                    onChange={(event) => setIssueAsDraft(event.target.checked)}
                  />
                  حفظ كمسودة
                </label>
                <Button type="button" size="sm" disabled={busy} onClick={() => void issueInvoice(issueAsDraft)}>
                  {issueAsDraft ? 'حفظ المسودة' : 'إصدار الفاتورة'}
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
            <div><span className="muted">الخصم</span><strong>{selected.discountHalalas ? formatSar(selected.discountHalalas) : '—'}</strong></div>
            {selected.discountReason && <div><span className="muted">سبب الخصم</span><strong>{selected.discountReason}</strong></div>}
            <div><span className="muted">الضريبة 15٪</span><strong>{formatSar(selected.vatAmountHalalas)}</strong></div>
            <div><span className="muted">الإجمالي</span><strong>{formatSar(selected.totalHalalas)}</strong></div>
            <div><span className="muted">المدفوع</span><strong>{formatSar(selected.paidAmountHalalas)}</strong></div>
            <div><span className="muted">تاريخ الاستحقاق</span><strong>{selected.dueAt ? formatDate(selected.dueAt) : '—'}</strong></div>
            {selected.voidedAt && <div><span className="muted">تاريخ الإلغاء</span><strong>{formatDate(selected.voidedAt)}</strong></div>}
            {selected.voidReason && <div><span className="muted">سبب الإلغاء</span><strong>{selected.voidReason}</strong></div>}
            <div><span className="muted">مرجع التحويل</span><strong dir="ltr">{selected.paymentReference}</strong></div>
            <div><span className="muted">الحساب البنكي</span><strong dir="ltr">{selected.bankAccountRef}</strong></div>
          </div>

          <h3>الدفعات</h3>
          {selected.installments.length === 0 ? (
            <Empty>لا توجد دفعات مسجلة.</Empty>
          ) : (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>المبلغ</TableHead>
                    <TableHead>المرجع</TableHead>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>الاستحقاق</TableHead>
                    <TableHead>الاعتماد</TableHead>
                    <TableHead>المرفق</TableHead>
                    <TableHead>ملاحظة</TableHead>
                    <TableHead>الإجراءات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selected.installments.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatSar(row.amountHalalas)}</TableCell>
                      <TableCell dir="ltr">{row.bankReference ?? '—'}</TableCell>
                      <TableCell>{formatDate(row.receivedAt)}</TableCell>
                      <TableCell>{row.dueAt ? formatDate(row.dueAt) : '—'}</TableCell>
                      <TableCell>
                        <div className="row wrap">
                          <Badge tone={approvalTones[row.approvalStatus] as 'neutral' | 'success' | 'info' | 'warning' | 'danger'}>
                            {approvalLabels[row.approvalStatus]}
                          </Badge>
                          {row.rejectionReason && (
                            <small className="muted">{row.rejectionReason}</small>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {row.evidenceDocumentId ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void downloadEvidence(
                                selected.id,
                                row.evidenceDocumentId!,
                                row.evidenceDocument?.fileName ?? 'مرفق الدفع',
                              )
                            }
                          >
                            <FileText className="size-4" aria-hidden />
                            {row.evidenceDocument?.fileName ?? 'مرفق الدفع'}
                          </Button>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>{row.note ?? '—'}</TableCell>
                      <TableCell>
                        {canManageBilling && row.approvalStatus === 'PENDING' ? (
                          <div className="row wrap">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => void decideInstallment(row.id, true)}
                            >
                              <Check className="size-4" aria-hidden />
                              اعتماد
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setRejectingId(row.id);
                                setRejectReason('');
                              }}
                            >
                              <X className="size-4" aria-hidden />
                              رفض
                            </Button>
                            {rejectingId === row.id && (
                              <div className="row">
                                <Input
                                  aria-label="سبب رفض الدفعة"
                                  required
                                  maxLength={500}
                                  value={rejectReason}
                                  onChange={(event) => setRejectReason(event.target.value)}
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  disabled={busy || !rejectReason.trim()}
                                  onClick={() => void decideInstallment(row.id, false)}
                                >
                                  تأكيد الرفض
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setRejectingId(null);
                                    setRejectReason('');
                                  }}
                                >
                                  إلغاء
                                </Button>
                              </div>
                            )}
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

          {canManageBilling &&
            selected.status !== 'DRAFT' &&
            selected.status !== 'PAID' &&
            selected.status !== 'VOID' && (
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
                <Field label="تاريخ استحقاق الدفعة (اختياري)">
                  <Input
                    type="datetime-local"
                    value={installment.dueAt}
                    onChange={(e) => setInstallment({ ...installment, dueAt: e.target.value })}
                  />
                </Field>
                <Field label="ملاحظة">
                  <Input value={installment.note} onChange={(e) => setInstallment({ ...installment, note: e.target.value })} />
                </Field>
                <Field label="إثبات الدفع (اختياري)">
                  <div className="row wrap">
                    <Input
                      type="file"
                      accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.png,.jpg,.jpeg"
                      onChange={(e) =>
                        setInstallment({
                          ...installment,
                          evidenceFile: e.target.files?.[0] ?? null,
                          evidenceDocumentId: '',
                          evidenceFileName: '',
                        })
                      }
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || !installment.evidenceFile}
                      onClick={() => void uploadEvidence(installment.evidenceFile ?? undefined)}
                    >
                      رفع المرفق
                    </Button>
                  </div>
                  {installment.evidenceFileName ? (
                    <small className="muted">المرفق: {installment.evidenceFileName} — سيُعرض للاعتماد.</small>
                  ) : installment.evidenceFile ? (
                    <small className="muted">ارفع المرفق قبل تسجيل الدفعة.</small>
                  ) : null}
                </Field>
                <div className="form-actions">
                  <Button
                    type="submit"
                    disabled={busy || Boolean(installment.evidenceFile && !installment.evidenceDocumentId)}
                  >
                    تسجيل الدفعة
                  </Button>
                </div>
              </form>
            )}

          {canManageBilling && (
            <div className="form-actions">
              {selected.status === 'DRAFT' && (
                <Button type="button" disabled={busy} onClick={() => void publishInvoice()}>
                  نشر الفاتورة
                </Button>
              )}
              {selected.status !== 'PAID' && selected.status !== 'VOID' && (
                <div className="row wrap">
                  <Input
                    aria-label="سبب إلغاء الفاتورة"
                    maxLength={500}
                    placeholder="سبب الإلغاء"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy || !voidReason.trim()}
                    onClick={() => void voidCurrentInvoice()}
                  >
                    إلغاء الفاتورة
                  </Button>
                </div>
              )}
            </div>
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
