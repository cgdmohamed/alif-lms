import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, FileDropzone, Input, Modal, ModalCancel, Pagination, RadioGroup, SearchableSelect, SegmentedToggle, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';
import { ContractsPanel } from '../components/ContractsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { BusyButton, ErrorState, LoadingState, PageHeader } from '../components/system';
import { useFormChanges } from '../lib/useFormChanges';

type OfferItemForm = { courseId: string; seats: number; periodMonths: number; priceSar: string };
type ResourceKey = 'invoices' | 'licenses' | 'requests' | 'statement';
type ResourceState = { status: 'loading' | 'ready' | 'error'; error?: string };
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
  NONE: 'محتسبة',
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

/** Scales entered line prices to before VAT; 1 on invoices issued when prices excluded it. */
function netRatio(invoice: { subtotalHalalas: number; offer?: { items?: Array<{ seats: number; periodMonths: number; unitPriceHalalas: number }> } | null }) {
  const entered = (invoice.offer?.items ?? []).reduce((sum, item) => sum + item.seats * item.periodMonths * item.unitPriceHalalas, 0);
  return entered ? invoice.subtotalHalalas / entered : 1;
}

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
  const [uploading, setUploading] = useState(false);
  const [pendingDismiss, setPendingDismiss] = useState<CourseAccessRequest | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<Invoice['installments'][number] | null>(null);
  const [pendingPublish, setPendingPublish] = useState(false);
  const [resources, setResources] = useState<Record<ResourceKey, ResourceState>>({
    invoices: { status: 'loading' }, licenses: { status: 'loading' },
    requests: { status: 'loading' }, statement: { status: 'loading' },
  });
  const request = useRef(0);
  const offerFormValue = { offerSchool, items, discountMode, discountSar, discountPercent, discountReason };
  const { dirty: offerDirty, markSaved: markOfferSaved } = useFormChanges(offerFormValue, showOffer ? 'offer' : null);
  const { dirty: invoiceDirty, markSaved: markInvoiceSaved } = useFormChanges(installment, selected?.id ?? null);
  const openInvoice = useCallback((invoice: Invoice) => {
    setInstallment(emptyInstallmentForm);
    setVoidReason('');
    setVoidOpen(false);
    setRejectingId(null);
    setRejectReason('');
    setModalNotice(null);
    setError(null);
    setSelected(invoice);
    // List rows omit the per-course breakdown; fetch the canonical detail so
    // the modal always shows the line items. Failures keep the row's basics.
    if (invoice.offer === undefined) {
      const query = needsSchoolFilter ? `?schoolId=${invoice.schoolId}` : '';
      api<Invoice>(`/billing/invoices/${invoice.id}${query}`)
        .then((detail) => {
          setSelected((current) => (current && current.id === invoice.id ? detail : current));
        })
        .catch(() => undefined);
    }
  }, [needsSchoolFilter]);

  const load = useCallback(() => {
    const current = ++request.current;
    if (needsSchoolFilter && !filterSchool) {
      setInvoiceResult({ items: [], total: 0, page: 1, pageSize, totalPages: 1 });
      setLicenseResult({ items: [], total: 0, page: 1, pageSize, totalPages: 1 });
      setStatement(null);
      setResources({ invoices: { status: 'ready' }, licenses: { status: 'ready' }, requests: { status: 'ready' }, statement: { status: 'ready' } });
      setError(null);
      return;
    }
    setResources({ invoices: { status: 'loading' }, licenses: { status: 'loading' }, requests: { status: 'loading' }, statement: { status: 'loading' } });
    const query = new URLSearchParams({ page: String(invoicePage), pageSize: String(pageSize) });
    if (filterSchool) query.set('schoolId', filterSchool);
    const licenseQuery = new URLSearchParams({ page: String(licensePage), pageSize: String(pageSize) });
    if (filterSchool) licenseQuery.set('schoolId', filterSchool);
    const requestQuery = new URLSearchParams({ page: String(requestPage), pageSize: String(pageSize) });
    if (filterSchool) requestQuery.set('schoolId', filterSchool);
    async function read<T>(key: ResourceKey, promise: Promise<T>, apply: (data: T) => void) {
      try {
        const data = await promise;
        if (current !== request.current) return;
        apply(data);
        setResources((value) => ({ ...value, [key]: { status: 'ready' } }));
      } catch (err) {
        if (current === request.current) setResources((value) => ({ ...value, [key]: { status: 'error', error: errorText(err) } }));
      }
    }
    void Promise.all([
      read('invoices', api<Paginated<Invoice>>(`/billing/invoices?${query.toString()}`), setInvoiceResult),
      read('licenses', api<Paginated<License>>(`/billing/licenses?${licenseQuery.toString()}`), setLicenseResult),
      read('requests', isOwner
        ? api<Paginated<CourseAccessRequest>>(`/library/access-requests?${requestQuery.toString()}`)
        : Promise.resolve(emptyRequestResult), setRequestResult),
      read('statement', filterSchool
        ? api<SchoolStatement>(`/billing/statements?schoolId=${filterSchool}`)
        : Promise.resolve(null), setStatement),
    ]);
  }, [
    filterSchool,
    invoicePage,
    licensePage,
    requestPage,
    pageSize,
    isOwner,
    needsSchoolFilter,
  ]);

  useEffect(() => { load(); return () => { ++request.current; }; }, [load]);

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
        openInvoice(invoice);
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
  }, [initialInvoiceId, onInvoiceConsumed, filterSchool, needsSchoolFilter, openInvoice]);

  useEffect(() => {
    setInvoicePage(1);
    setLicensePage(1);
    setRequestPage(1);
  }, [filterSchool]);

  const createOffer = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!offerSchool || items.some((item) => !item.courseId)) {
      setError('اختر المدرسة ودورة لكل بند قبل حفظ العرض.');
      return;
    }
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
      markOfferSaved();
      setNotice('تم إنشاء العرض. يمكنك الآن إصدار الفاتورة.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const issueInvoice = async (asDraft: boolean) => {
    if (!lastOffer || busy) return;
    setBusy(true);
    setError(null);
    try {
      const issued = await api<Invoice>('/billing/invoices', {
        method: 'POST',
        body: {
          offerId: lastOffer.id,
          status: asDraft ? 'DRAFT' : 'AWAITING_TRANSFER',
        },
      });
      // Issuance returns the invoice and licenses, while the detail workflow also
      // needs installments and school metadata. Read the canonical detail shape.
      const detailQuery = needsSchoolFilter ? `?schoolId=${issued.schoolId}` : '';
      const invoice = await api<Invoice>(`/billing/invoices/${issued.id}${detailQuery}`);
      setLastOffer(null);
      setShowOffer(false);
      setNotice(null);
      setInvoicePage(1);
      load();
      openInvoice(invoice);
      setModalNotice(asDraft ? `تم حفظ الفاتورة ${invoice.number} كمسودة` : `تم إصدار الفاتورة ${invoice.number}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const uploadEvidence = async (file: File | undefined) => {
    if (!selected || !file || busy) return;
    setBusy(true);
    setUploading(true);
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
      setUploading(false);
      setBusy(false);
    }
  };

  const recordInstallment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || busy) return;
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
      markInvoiceSaved(emptyInstallmentForm);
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
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(`/billing/invoices/${selected.id}/publish`, {
        method: 'POST',
      });
      setSelected(updated);
      setPendingPublish(false);
      setModalNotice('تم نشر الفاتورة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const voidCurrentInvoice = async () => {
    if (!selected || !voidReason.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api<Invoice>(`/billing/invoices/${selected.id}/void`, {
        method: 'POST',
        body: { reason: voidReason.trim() },
      });
      setSelected(updated);
      setVoidReason('');
      setVoidOpen(false);
      setModalNotice('تم إلغاء الفاتورة');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const decideInstallment = async (installmentId: string, approve: boolean) => {
    if (busy) return;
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
      setPendingApproval(null);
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
  ): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await api(`/library/access-requests/${request.id}`, {
        method: 'PATCH',
        body: { status },
      });
      setNotice(status === 'FULFILLED' ? 'تم تسجيل طلب الوصول كمُلبى' : 'تم رفض طلب الوصول');
      load();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const confirmDismiss = async () => {
    if (!pendingDismiss) return;
    if (await resolveRequest(pendingDismiss, 'DISMISSED')) setPendingDismiss(null);
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="الفوترة والتراخيص"
        description="عروض الاشتراك والفواتير والدفعات، مع متابعة حالة التراخيص وكشف حساب المدرسة."
        actions={canManageBilling ? (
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
        ) : undefined}
      />

      {!showOffer && !selected && <SuccessBanner message={notice} />}
      {!showOffer && !selected && <ErrorBanner error={error} />}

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

      {(!needsSchoolFilter || filterSchool) && <>
      {isOwner && (
        <Card title="طلبات الوصول" subtitle={resources.requests.status === 'ready' ? `${requestResult.total} طلب من المدارس` : undefined}>
          {resources.requests.status === 'loading' ? <LoadingState label="جارٍ تحميل طلبات الوصول..." /> : resources.requests.status === 'error' ? <ErrorState message={resources.requests.error} onRetry={load} /> : requestResult.items.length === 0 ? (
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
          {resources.requests.status === 'ready' && <Pagination
            {...requestResult}
            onPageChange={setRequestPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setRequestPage(1);
            }}
          />}
        </Card>
      )}

      {filterSchool && resources.statement.status !== 'ready' && <Card title="كشف حساب المدرسة">
        {resources.statement.status === 'loading' ? <LoadingState label="جارٍ تحميل كشف الحساب..." /> : <ErrorState message={resources.statement.error} onRetry={load} />}
      </Card>}
      {statement && resources.statement.status === 'ready' && (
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
              تنزيل كشف الحساب كاملاً (CSV)
            </Button>
          </div>
        </Card>
      )}

      <Card title="الفواتير" subtitle={resources.invoices.status === 'ready' ? `${invoiceResult.total} فاتورة` : undefined}>
        {resources.invoices.status === 'loading' ? <LoadingState label="جارٍ تحميل الفواتير..." /> : resources.invoices.status === 'error' ? <ErrorState message={resources.invoices.error} onRetry={load} /> : invoiceResult.items.length === 0 ? (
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
                    <TableCell><bdi>{formatSar(invoice.totalHalalas)}</bdi></TableCell>
                    <TableCell><bdi>{invoice.discountHalalas ? formatSar(invoice.discountHalalas) : '—'}</bdi></TableCell>
                    <TableCell><bdi>{formatSar(invoice.paidAmountHalalas)}</bdi></TableCell>
                    <TableCell><bdi>{formatSar(invoice.totalHalalas - invoice.paidAmountHalalas)}</bdi></TableCell>
                    <TableCell><bdi>{formatDate(invoice.issuedAt ?? invoice.createdAt)}</bdi></TableCell>
                    <TableCell>
                      <div className="row">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                              openInvoice(invoice);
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
        {resources.invoices.status === 'ready' && <Pagination
          {...invoiceResult}
          onPageChange={setInvoicePage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setInvoicePage(1);
          }}
        />}
      </Card>

      <Card title="التراخيص النشطة" subtitle={resources.licenses.status === 'ready' ? `${licenseResult.total} ترخيص` : undefined}>
        {resources.licenses.status === 'loading' ? <LoadingState label="جارٍ تحميل التراخيص..." /> : resources.licenses.status === 'error' ? <ErrorState message={resources.licenses.error} onRetry={load} /> : licenseResult.items.length === 0 ? (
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
        {resources.licenses.status === 'ready' && <Pagination
          {...licenseResult}
          onPageChange={setLicensePage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setLicensePage(1);
          }}
        />}
      </Card>

      <ContractsPanel schoolId={filterSchool} isOwner={isOwner} onChanged={load} />
      </>}

      {showOffer && (
        <Modal title="إنشاء عرض اشتراك" onClose={() => setShowOffer(false)} wide dirty={offerDirty} busy={busy}>
          <ErrorBanner error={error} />
          <SuccessBanner message={notice} />
          <form className="form-grid" onSubmit={(event) => void createOffer(event)}>
            <fieldset className="contents" disabled={busy || Boolean(lastOffer)}>
              <Field label="المدرسة" required className="md:col-span-2">
                <SearchableSelect
                  required
                  label="المدرسة"
                  placeholder="اختر مدرسة"
                  searchPlaceholder="ابحث عن مدرسة"
                  emptyMessage="لا توجد مدارس"
                  value={offerSchool}
                  onValueChange={setOfferSchool}
                  options={schools.map((school) => ({ value: school.id, label: school.name }))}
                />
              </Field>

              <section className="space-y-4 border-t pt-4 md:col-span-2" aria-labelledby="offer-items-title">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 id="offer-items-title" className="text-base font-semibold">بنود العرض</h3>
                    <p className="text-sm text-muted-foreground">حدد الدورة والمقاعد والمدة والسعر لكل بند.</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setItems([...items, { courseId: '', seats: 5, periodMonths: 12, priceSar: '100' }])}
                  >
                    <Plus className="size-4" aria-hidden />
                    بند جديد
                  </Button>
                </div>
                {items.map((item, index) => (
                  <section className="space-y-3 rounded-lg border bg-muted/10 p-4" aria-label={`البند ${index + 1}`} key={index}>
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold">البند {index + 1}</h4>
                      {items.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`حذف البند ${index + 1}`}
                          onClick={() => setItems(items.filter((_, itemIndex) => itemIndex !== index))}
                        >
                          <X className="size-4" aria-hidden />
                          حذف البند
                        </Button>
                      )}
                    </div>
                    <Field label="الدورة" required>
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
                        options={courses.map((course) => ({ value: course.id, label: course.name }))}
                      />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="عدد المقاعد" required>
                        <Input
                          required
                          type="number"
                          min={1}
                          value={item.seats}
                          onChange={(event) => {
                            const next = [...items];
                            next[index] = { ...item, seats: Number(event.target.value) };
                            setItems(next);
                          }}
                        />
                      </Field>
                      <Field label="مدة الاشتراك بالأشهر" required>
                        <Input
                          required
                          type="number"
                          min={1}
                          value={item.periodMonths}
                          onChange={(event) => {
                            const next = [...items];
                            next[index] = { ...item, periodMonths: Number(event.target.value) };
                            setItems(next);
                          }}
                        />
                      </Field>
                      <Field label="سعر المقعد بالريال (شامل الضريبة)" required>
                        <Input
                          required
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.priceSar}
                          onChange={(event) => {
                            const next = [...items];
                            next[index] = { ...item, priceSar: event.target.value };
                            setItems(next);
                          }}
                        />
                      </Field>
                    </div>
                  </section>
                ))}
                <p className="text-xs text-muted-foreground">الأسعار والخصم شاملة ضريبة القيمة المضافة 15٪.</p>
              </section>

              <section className="space-y-4 border-t pt-4 md:col-span-2" aria-labelledby="offer-discount-title">
                <h3 id="offer-discount-title" className="text-base font-semibold">الخصم</h3>
                <Field label="نوع الخصم">
                  <SegmentedToggle
                    label="نوع الخصم"
                    value={discountMode}
                    onChange={(mode) => {
                      setDiscountMode(mode);
                      setDiscountSar('');
                      setDiscountPercent('');
                    }}
                    options={[
                      { value: 'NONE', label: 'بدون خصم' },
                      { value: 'AMOUNT', label: 'مبلغ ثابت' },
                      { value: 'PERCENT', label: 'نسبة مئوية' },
                    ]}
                  />
                </Field>
                {discountMode === 'AMOUNT' && (
                  <Field label="قيمة الخصم بالريال" required>
                    <Input required type="number" min={0} step="0.01" value={discountSar} onChange={(event) => setDiscountSar(event.target.value)} />
                  </Field>
                )}
                {discountMode === 'PERCENT' && (
                  <Field label="نسبة الخصم" required hint="أدخل نسبة من 0 إلى 100">
                    <Input required type="number" min={0} max={100} step="0.01" value={discountPercent} onChange={(event) => setDiscountPercent(event.target.value)} />
                  </Field>
                )}
                <Field label="سبب الخصم (اختياري)">
                  <Textarea rows={2} maxLength={500} value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} />
                </Field>
              </section>
            </fieldset>

            <div className="form-actions">
              <ModalCancel disabled={busy} />
              <BusyButton type="submit" busy={busy} disabled={Boolean(lastOffer)}>
                {lastOffer ? 'تم حفظ العرض' : 'حفظ العرض'}
              </BusyButton>
            </div>
          </form>

          {lastOffer && (
            <section className="mt-5 space-y-4 border-t pt-5" aria-labelledby="issue-invoice-title">
              <Alert className="border-primary/30 bg-primary/5 text-primary">
                <AlertTitle>العرض جاهز لإصدار الفاتورة</AlertTitle>
                <AlertDescription>
                  حُفظ العرض بـ {lastOffer.items.length} {lastOffer.items.length === 1 ? 'بند' : 'بنود'}. اختر حالة الفاتورة الأولى؛ لن تُفعّل التراخيص إلا وفق قواعد السداد والاعتماد.
                </AlertDescription>
              </Alert>
              <Field label="حالة الفاتورة عند الإنشاء">
                <RadioGroup
                  cards
                  name="invoice-issue-mode"
                  value={issueAsDraft ? 'DRAFT' : 'ISSUE'}
                  disabled={busy}
                  onValueChange={(mode) => setIssueAsDraft(mode === 'DRAFT')}
                  options={[
                    { value: 'ISSUE', label: 'إصدار بانتظار التحويل', description: 'تصبح الفاتورة جاهزة لتسجيل الدفعات وإثباتاتها.' },
                    { value: 'DRAFT', label: 'حفظ كمسودة', description: 'راجع الفاتورة وانشرها لاحقاً قبل تسجيل الدفعات.' },
                  ]}
                />
              </Field>
              <div className="form-actions">
                <BusyButton type="button" busy={busy} onClick={() => void issueInvoice(issueAsDraft)}>
                  {issueAsDraft ? 'حفظ المسودة' : 'إصدار الفاتورة'}
                </BusyButton>
              </div>
            </section>
          )}
        </Modal>
      )}

      {selected && (
        <Modal title={`فاتورة ${selected.number}`} onClose={() => setSelected(null)} wide dirty={invoiceDirty} busy={busy}>
          <ErrorBanner error={error} />
          <SuccessBanner message={modalNotice} />
          <div className="kv-list">
            <div><span className="muted">المدرسة</span><strong>{selected.school?.name ?? '—'}</strong></div>
            <div><span className="muted">الحالة</span><StatusBadge status={selected.status} domain="invoice" /></div>
            <div><span className="muted">تاريخ الإصدار</span><strong><bdi>{formatDate(selected.issuedAt ?? selected.createdAt)}</bdi></strong></div>
            <div><span className="muted">تاريخ الاستحقاق</span><strong><bdi>{selected.dueAt ? formatDate(selected.dueAt) : '—'}</bdi></strong></div>
            {selected.voidedAt && <div><span className="muted">تاريخ الإلغاء</span><strong><bdi>{formatDate(selected.voidedAt)}</bdi></strong></div>}
            {selected.voidReason && <div><span className="muted">سبب الإلغاء</span><strong>{selected.voidReason}</strong></div>}
            <div><span className="muted">مرجع التحويل</span><strong dir="ltr">{selected.paymentReference}</strong></div>
            <div><span className="muted">الحساب البنكي</span><strong dir="ltr">{selected.bankAccountRef}</strong></div>
          </div>

          <h3>بنود الاشتراك</h3>
          {selected.offer?.items?.length ? (
            <div className="table-wrap">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>الدورة</TableHead>
                    <TableHead>المقاعد</TableHead>
                    <TableHead>الأشهر</TableHead>
                    <TableHead>سعر المقعد قبل الضريبة</TableHead>
                    <TableHead>إجمالي البند</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selected.offer.items.map((item) => (
                    <TableRow key={item.course?.id ?? item.course?.title}>
                      <TableCell>{item.course?.title ?? '—'}</TableCell>
                      <TableCell dir="ltr">{item.seats}</TableCell>
                      <TableCell dir="ltr">{item.periodMonths}</TableCell>
                      <TableCell><bdi>{formatSar(Math.round(item.unitPriceHalalas * netRatio(selected)))}</bdi></TableCell>
                      <TableCell><bdi>{formatSar(Math.round(item.seats * item.periodMonths * item.unitPriceHalalas * netRatio(selected)))}</bdi></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty>لا توجد بنود تفصيلية لهذه الفاتورة.</Empty>
          )}

          <h3>الملخص المالي</h3>
          <div className="kv-list">
            <div><span className="muted">المجموع الفرعي</span><strong><bdi>{formatSar(selected.subtotalHalalas)}</bdi></strong></div>
            {selected.discountHalalas > 0 && (
              <div>
                <span className="muted">
                  الخصم{selected.discountReason ? ` — ${selected.discountReason}` : ''}
                </span>
                <strong><bdi>{formatSar(selected.discountHalalas)}</bdi></strong>
              </div>
            )}
            <div>
              <span className="muted">الضريبة {selected.vatBasisPoints ? `(${selected.vatBasisPoints / 100}%)` : '15٪'}</span>
              <strong><bdi>{formatSar(selected.vatAmountHalalas)}</bdi></strong>
            </div>
            <div><span className="muted">الإجمالي</span><strong><bdi>{formatSar(selected.totalHalalas)}</bdi></strong></div>
            <div><span className="muted">إجمالي الدفعات المحتسبة</span><strong><bdi>{formatSar(selected.paidAmountHalalas)}</bdi></strong></div>
            <div><span className="muted">المتبقي</span><strong><bdi>{formatSar(selected.totalHalalas - selected.paidAmountHalalas)}</bdi></strong></div>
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
                    <TableHead>تاريخ الاستحقاق</TableHead>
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
                              onClick={() => setPendingApproval(row)}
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
                <Field
                  label="إثبات الدفع (اختياري)"
                  className="md:col-span-2"
                  hint="ارفع إثبات الدفع. تُحتسب الدفعة بعد اعتمادها من الفريق المالي."
                >
                  <div className="space-y-3">
                    <FileDropzone
                      label="اختر إثبات الدفع"
                      hint="PDF أو صورة أو مستند نصي"
                      accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.png,.jpg,.jpeg"
                      value={installment.evidenceFile}
                      disabled={busy}
                      onChange={(file) => setInstallment({
                        ...installment,
                        evidenceFile: file,
                        evidenceDocumentId: '',
                        evidenceFileName: '',
                      })}
                    />
                    {installment.evidenceDocumentId ? (
                      <p role="status" className="text-sm text-status-success">تم رفع «{installment.evidenceFileName}» وربطه بالدفعة الحالية.</p>
                    ) : installment.evidenceFile ? (
                      <p role="status" className="text-sm text-muted-foreground">الملف جاهز؛ ارفعه قبل تسجيل الدفعة.</p>
                    ) : null}
                    <BusyButton
                      type="button"
                      size="sm"
                      variant="outline"
                      busy={uploading}
                      busyLabel="جارٍ رفع المرفق..."
                      disabled={busy || !installment.evidenceFile || Boolean(installment.evidenceDocumentId)}
                      onClick={() => void uploadEvidence(installment.evidenceFile ?? undefined)}
                    >
                      {installment.evidenceDocumentId ? 'تم رفع المرفق' : 'رفع المرفق'}
                    </BusyButton>
                  </div>
                </Field>
                <div className="form-actions">
                  <BusyButton
                    type="submit"
                    busy={busy && !uploading}
                    busyLabel="جارٍ تسجيل الدفعة..."
                    disabled={busy || Boolean(installment.evidenceFile && !installment.evidenceDocumentId)}
                  >
                    تسجيل الدفعة
                  </BusyButton>
                </div>
              </form>
            )}

          <div className="form-actions border-t pt-4">
            <ModalCancel disabled={busy}>إغلاق</ModalCancel>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void downloadPdf(selected)}
            >
              <Download className="size-4" aria-hidden />
              تنزيل PDF
            </Button>
            {canManageBilling && selected.status === 'DRAFT' && (
              <Button type="button" disabled={busy} onClick={() => setPendingPublish(true)}>
                نشر الفاتورة
              </Button>
            )}
            {canManageBilling && selected.status !== 'PAID' && selected.status !== 'VOID' && (
              <Button type="button" variant="destructive" disabled={busy} onClick={() => setVoidOpen(true)}>
                إلغاء الفاتورة
              </Button>
            )}
          </div>
        </Modal>
      )}

      {selected && rejectingId && (
        <Modal
          title="رفض دفعة"
          onClose={() => { setRejectingId(null); setRejectReason(''); }}
          dirty={Boolean(rejectReason)}
          busy={busy}
        >
          <ErrorBanner error={error} />
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void decideInstallment(rejectingId, false); }}>
            <p className="text-sm leading-6 text-muted-foreground">
              لن تُحسب الدفعة ضمن المدفوع. سيظهر سبب الرفض بجوارها في سجل الفاتورة.
            </p>
            <Field label="سبب رفض الدفعة" required>
              <Textarea
                required
                minLength={2}
                rows={3}
                maxLength={500}
                autoFocus
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="مثال: مرجع التحويل غير واضح في المرفق"
              />
            </Field>
            <div className="form-actions">
              <ModalCancel disabled={busy}>متابعة المراجعة</ModalCancel>
              <BusyButton type="submit" variant="destructive" busy={busy} disabled={!rejectReason.trim()}>
                تأكيد رفض الدفعة
              </BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {selected && voidOpen && (
        <Modal
          title={`إلغاء الفاتورة ${selected.number}`}
          onClose={() => { setVoidOpen(false); setVoidReason(''); }}
          dirty={Boolean(voidReason)}
          busy={busy}
        >
          <ErrorBanner error={error} />
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void voidCurrentInvoice(); }}>
            <Alert variant="destructive">
              <AlertTitle>إلغاء فاتورة قائمة</AlertTitle>
              <AlertDescription>تصبح الفاتورة ملغاة وغير مؤثرة في الرصيد، مع بقاء سجلها وسبب الإلغاء للمراجعة.</AlertDescription>
            </Alert>
            <Field label="سبب إلغاء الفاتورة" required>
              <Textarea
                required
                minLength={2}
                rows={3}
                maxLength={500}
                autoFocus
                value={voidReason}
                onChange={(event) => setVoidReason(event.target.value)}
              />
            </Field>
            <div className="form-actions">
              <ModalCancel disabled={busy}>متابعة المراجعة</ModalCancel>
              <BusyButton type="submit" variant="destructive" busy={busy} disabled={!voidReason.trim()}>
                تأكيد إلغاء الفاتورة
              </BusyButton>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(pendingApproval)}
        onOpenChange={(open) => { if (!open) setPendingApproval(null); }}
        title="اعتماد دفعة وإثباتها"
        description={pendingApproval ? `سيتم اعتماد دفعة بقيمة ${formatSar(pendingApproval.amountHalalas)}${pendingApproval.bankReference ? ` ومرجع ${pendingApproval.bankReference}` : ''}. ستُحسب ضمن المدفوع وقد تُفعّل التراخيص إذا اكتمل السداد.` : undefined}
        confirmLabel="اعتماد الدفعة"
        destructive={false}
        busy={busy}
        error={error}
        onConfirm={() => { if (pendingApproval) void decideInstallment(pendingApproval.id, true); }}
      />

      <ConfirmDialog
        open={pendingPublish}
        onOpenChange={setPendingPublish}
        title={selected ? `نشر الفاتورة ${selected.number}` : 'نشر الفاتورة'}
        description="بعد نشر المسودة، تصبح الفاتورة بانتظار التحويل ويمكنك تسجيل الدفعات."
        confirmLabel="نشر الفاتورة"
        destructive={false}
        busy={busy}
        error={error}
        onConfirm={publishInvoice}
      />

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
        error={error}
        onConfirm={() => void confirmDismiss()}
      />
    </div>
  );
}
