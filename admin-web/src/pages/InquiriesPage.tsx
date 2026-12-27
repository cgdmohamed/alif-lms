import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Badge, Button, Card, errorText } from '../components/ui';

type Inquiry = {
  id: string;
  audience: 'INDIVIDUAL' | 'SCHOOL';
  name: string;
  email: string;
  phone: string | null;
  organization: string | null;
  message: string;
  status: 'NEW' | 'REVIEWED' | 'CLOSED';
  createdAt: string;
};

export function InquiriesPage() {
  const [items, setItems] = useState<Inquiry[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api<{ items: Inquiry[]; total: number }>(`/marketing/inquiries?page=${page}&pageSize=20`);
      setItems(result.items);
      setTotal(result.total);
    } catch (err) {
      setError(errorText(err));
    }
  }, [page]);
  useEffect(() => { void load(); }, [load]);

  const update = async (id: string, status: Inquiry['status']) => {
    setBusy(id);
    setError('');
    try {
      const changed = await api<Inquiry>(`/marketing/inquiries/${id}`, { method: 'PATCH', body: { status } });
      setItems((current) => current.map((item) => item.id === id ? changed : item));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">طلبات التواصل</h2>
        <p className="text-sm text-muted-foreground">استفسارات الأفراد وطلبات المدارس، تظهر لمالك المنصة فقط.</p>
      </div>
      {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p> : null}
      {!items.length ? <Card><p className="text-sm text-muted-foreground">لا توجد طلبات تواصل بعد.</p></Card> : items.map((item) => (
        <Card key={item.id} title={item.name} subtitle={`${item.audience === 'SCHOOL' ? 'مدرسة' : 'فرد'} · ${new Date(item.createdAt).toLocaleString('ar-SA')}`} actions={
          <Badge variant={item.status === 'NEW' ? 'default' : 'secondary'}>{item.status === 'NEW' ? 'جديد' : item.status === 'REVIEWED' ? 'تمت المراجعة' : 'مغلق'}</Badge>
        }>
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-4">
              <a href={`mailto:${item.email}`} className="text-[#4f46e5] hover:underline">{item.email}</a>
              {item.phone ? <a href={`tel:${item.phone.replace(/[^\d+]/g, '')}`} dir="ltr" className="text-[#4f46e5] hover:underline">{item.phone}</a> : null}
              {item.organization ? <span>{item.organization}</span> : null}
            </div>
            <p className="whitespace-pre-wrap leading-7">{item.message}</p>
            <div className="flex flex-wrap gap-2">
              {(['NEW', 'REVIEWED', 'CLOSED'] as const).map((status) => (
                <Button key={status} size="sm" variant={item.status === status ? 'default' : 'outline'} disabled={busy === item.id} onClick={() => void update(item.id, status)}>
                  {status === 'NEW' ? 'جديد' : status === 'REVIEWED' ? 'تمت المراجعة' : 'مغلق'}
                </Button>
              ))}
            </div>
          </div>
        </Card>
      ))}
      {total > 20 ? <div className="flex items-center justify-center gap-3">
        <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>السابق</Button>
        <span>{page} / {Math.ceil(total / 20)}</span>
        <Button variant="outline" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>التالي</Button>
      </div> : null}
    </div>
  );
}
