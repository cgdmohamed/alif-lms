import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { auditApi, formatDate } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import type { AuditLogDto, Paginated } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  Field,
  Input,
  NativeSelect,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';

const EMPTY: Paginated<AuditLogDto> = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 };

/** ISO range boundaries for the server's z.datetime() filter. */
const dayStart = (date: string) => `${date}T00:00:00.000Z`;
const dayEnd = (date: string) => `${date}T23:59:59.999Z`;

export function AuditLogsPage() {
  const { me } = useAuth();
  const { schools } = useSchoolOptions();
  const isOwner = me?.globalRole === 'PLATFORM_OWNER';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [action, setAction] = useState('');
  const [targetType, setTargetType] = useState('');
  const [actorId, setActorId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<AuditLogDto>>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** Monotonic id so a late response from a superseded query cannot win. */
  const requestId = useRef(0);

  const load = useCallback(
    (nextPage = page) => {
      const id = requestId.current + 1;
      requestId.current = id;
      setLoading(true);
      auditApi
        .list({
          page: nextPage,
          pageSize,
          ...(from ? { from: dayStart(from) } : {}),
          ...(to ? { to: dayEnd(to) } : {}),
          ...(action.trim() ? { action: action.trim() } : {}),
          ...(targetType.trim() ? { targetType: targetType.trim() } : {}),
          ...(actorId.trim() ? { actorId: actorId.trim() } : {}),
          ...(targetId.trim() ? { targetId: targetId.trim() } : {}),
          ...(isOwner && schoolId ? { schoolId } : {}),
        })
        .then((data) => {
          if (id !== requestId.current) return;
          setResult(data);
          setError(null);
        })
        .catch((err: unknown) => {
          if (id !== requestId.current) return;
          setResult(EMPTY);
          setError(err instanceof Error ? err.message : 'تعذر تحميل سجل التدقيق');
        })
        .finally(() => {
          if (id === requestId.current) setLoading(false);
        });
    },
    [page, pageSize, from, to, action, targetType, actorId, targetId, schoolId, isOwner],
  );

  useEffect(() => {
    load();
  }, [load]);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    // Use the updated page immediately; the effect for setPage(1) is a duplicate
    // and both responses are for page 1, so the sequence guard keeps the last one.
    load(1);
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>سجل التدقيق</h1>
          <p className="muted">
            {isOwner
              ? 'جميع الإجراءات المسجلة على مستوى المنصة.'
              : 'الإجراءات المسجلة داخل مدرستك فقط.'}
          </p>
        </div>
      </div>

      <Card title="البحث في السجل">
        <form className="filter-bar" onSubmit={apply}>
          <Field label="من تاريخ">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="إلى تاريخ">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="الإجراء">
            <Input
              placeholder="مثال: ADMIN_EXPORTED"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            />
          </Field>
          <Field label="نوع الهدف">
            <Input
              placeholder="مثال: Invoice"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
            />
          </Field>
          <Field label="معرف الفاعل">
            <Input
              dir="ltr"
              placeholder="User ID"
              value={actorId}
              onChange={(e) => setActorId(e.target.value)}
            />
          </Field>
          <Field label="معرف الهدف">
            <Input
              dir="ltr"
              placeholder="Target ID"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            />
          </Field>
          {isOwner && (
            <Field label="المدرسة">
              <NativeSelect value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
                <option value="">كل المدارس</option>
                {schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <div className="flex items-end gap-2">
            <Button type="submit" disabled={loading}>
              بحث
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => {
                setFrom('');
                setTo('');
                setAction('');
                setTargetType('');
                setActorId('');
                setTargetId('');
                setSchoolId('');
                setPage(1);
              }}
            >
              إعادة تعيين
            </Button>
          </div>
        </form>
      </Card>

      <Card title="النتائج" subtitle={`${result.total} إجراء مسجل`}>
        <ErrorBanner error={error} />
        {result.items.length === 0 ? (
          <Empty>لا توجد إجراءات مطابقة.</Empty>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>الإجراء</TableHead>
                    <TableHead>الفاعل</TableHead>
                    <TableHead>الهدف</TableHead>
                    <TableHead>تفاصيل</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatDate(row.createdAt)}</TableCell>
                      <TableCell>
                        <Badge>{row.action}</Badge>
                      </TableCell>
                      <TableCell>{row.actorName}</TableCell>
                      <TableCell>{row.targetType}</TableCell>
                      <TableCell>
                        {Object.entries(row.metadata).length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(row.metadata).map(([key, value]) => (
                              <span
                                key={key}
                                className="rounded bg-muted px-1.5 py-0.5 text-xs"
                              >
                                {key}: {String(value)}
                              </span>
                            ))}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination
              {...result}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </Card>
    </div>
  );
}
