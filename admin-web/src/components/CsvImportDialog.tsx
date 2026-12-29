import { useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import Papa from 'papaparse';
import { api } from '../api/client';
import { BusyButton } from './system';
import { Button, ErrorBanner, errorText, Field, FileDropzone, Modal, ModalCancel, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui';

type CsvField<Key extends string> = {
  key: Key;
  label: string;
  aliases: readonly string[];
  required?: boolean;
};

export type CsvImportResult = {
  created: number;
  failed: number;
  errors: ImportMessage[];
  skipped: ImportMessage[];
  codes?: Array<{ email: string; code: string }>;
};

type ImportMessage = { line: number; reason: string };
type ImportClass = { id: string; name: string; grade: string | null };
type ClassIssue = { name: string; ambiguous: boolean };
type ClassChoices = Record<string, string | null>;
type ImportReview = {
  ready: number;
  readyLines: number[];
  errors: ImportMessage[];
  skipped: ImportMessage[];
  classes?: ImportClass[];
  classIssues?: ClassIssue[];
};

export const studentCsvFields = [
  { key: 'name', label: 'اسم الطالب', aliases: ['الاسم', 'student_name'], required: true },
  { key: 'email', label: 'البريد الإلكتروني', aliases: ['البريد', 'الإيميل', 'student_email'], required: true },
  { key: 'className', label: 'اسم الصف', aliases: ['الصف', 'class', 'class_name', 'class_group'] },
] as const satisfies readonly CsvField<string>[];

const customerCsvFields = [
  { key: 'name', label: 'اسم العميل', aliases: ['customer_name'], required: true },
  { key: 'email', label: 'البريد الإلكتروني', aliases: ['البريد', 'الإيميل', 'customer_email'], required: true },
  { key: 'learnerName', label: 'اسم الطالب', aliases: ['learner_name', 'learner', 'student_name'], required: true },
  { key: 'grade', label: 'الصف', aliases: ['المرحلة', 'الصف الدراسي'] },
  { key: 'courseId', label: 'معرّف الدورة', aliases: ['معرف الدورة', 'course_id'] },
  { key: 'periodMonths', label: 'المدة بالأشهر', aliases: ['مدة الاشتراك', 'period_months'] },
] as const satisfies readonly CsvField<string>[];

const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[\s_-]+/g, '');

export function CsvImportDialog<Key extends string>({
  title, fields, sampleName, sampleRows, description, endpoint, schoolId, onClose, onImported,
}: {
  title: string;
  fields: readonly CsvField<Key>[];
  sampleName: string;
  sampleRows: string[][];
  description?: string;
  endpoint: string;
  schoolId?: string;
  onClose: () => void;
  onImported: (result: CsvImportResult) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<{ line: number; cells: string[] }>>([]);
  const [mapping, setMapping] = useState<Partial<Record<Key, number>>>({});
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [review, setReview] = useState<ImportReview | null>(null);
  const [classChoices, setClassChoices] = useState<ClassChoices>({});
  const [classIssues, setClassIssues] = useState<ClassIssue[]>([]);

  const ready = rows.length > 0 && fields.every((field) => !field.required || mapping[field.key] !== undefined);
  const valueFor = (cells: string[], key: Key) => cells[mapping[key] ?? -1] ?? '';

  function resetReview() {
    setReview(null);
    setClassChoices({});
    setClassIssues([]);
  }

  async function readFile(next: File | null) {
    setFile(next);
    setHeaders([]);
    setRows([]);
    setMapping({});
    resetReview();
    setResult(null);
    setError(null);
    if (!next) return;
    if (!/\.csv$/i.test(next.name) || next.size >= 1_048_576) {
      setError('اختر ملف CSV أصغر من 1 ميجابايت.');
      return;
    }
    setReading(true);
    try {
      const text = await next.text();
      if (text.includes('\uFFFD')) throw new Error('احفظ الملف بترميز UTF-8 ثم أعد رفعه.');
      const parsed = Papa.parse<string[]>(text, { delimitersToGuess: [',', ';', '\t'] });
      if (parsed.errors.length > 0) throw new Error('تعذّرت قراءة الملف. تأكّد من صيغة CSV وحاول مرة أخرى.');
      const records = parsed.data
        .map((cells, index) => ({ line: index + 1, cells: cells.map((cell) => cell.trim()) }))
        .filter(({ cells }) => cells.some(Boolean));
      const [header, ...data] = records;
      if (!header || data.length === 0) throw new Error('أضف صف عناوين وصف بيانات واحداً على الأقل.');
      const available = new Set(header.cells.map((_, index) => index));
      const initial: Partial<Record<Key, number>> = {};
      for (const field of fields) {
        const names = [field.key, field.label, ...field.aliases].map(normalizeHeader);
        const index = header.cells.findIndex((cell, column) => available.has(column) && names.includes(normalizeHeader(cell)));
        if (index >= 0) {
          initial[field.key] = index;
          available.delete(index);
        }
      }
      setHeaders(header.cells);
      setRows(data);
      setMapping(initial);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setReading(false);
    }
  }

  function downloadSample() {
    const csv = Papa.unparse([fields.map((field) => field.label), ...sampleRows]);
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = sampleName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function requestBody(choices: ClassChoices, approvedLines?: Set<number>) {
    const selectedRows = approvedLines ? rows.filter(({ line }) => approvedLines.has(line)) : rows;
    const mappedRows = selectedRows.map(({ cells, line }) => ({
      ...Object.fromEntries(fields.map(({ key }) => [key, valueFor(cells, key)])) as Record<Key, string>,
      line,
    }));
    const body = {
      rows: mappedRows,
      ...(schoolId ? { classChoices: Object.entries(choices).map(([name, classId]) => ({ name, classId })) } : {}),
    };
    if (new Blob([JSON.stringify(body)]).size > 1_048_576) {
      throw new Error('الملف كبير بعد مطابقة الأعمدة. قسّمه إلى ملفات أصغر.');
    }
    return body;
  }

  async function refreshReview(choices: ClassChoices) {
    const next = await api<ImportReview>(`${endpoint}/preview`, { method: 'POST', body: requestBody(choices) });
    setReview(next);
    setClassChoices(choices);
    setClassIssues((current) => {
      const issues = new Map(current.map((issue) => [issue.name, issue]));
      for (const issue of next.classIssues ?? []) issues.set(issue.name, issue);
      return [...issues.values()];
    });
  }

  async function applyClassChoice(name: string, classId: string | null | undefined) {
    if (busy) return;
    const next = { ...classChoices };
    if (classId === undefined) delete next[name];
    else next[name] = classId;
    setBusy(true);
    setError(null);
    try {
      await refreshReview(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function createMissingClass(name: string) {
    if (busy || !schoolId) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api<ImportClass>(`/schools/${schoolId}/classes`, { method: 'POST', body: { name } });
      // Class creation is explicit and is not rolled back if the import is cancelled.
      setReview(null);
      const next = { ...classChoices, [name]: created.id };
      setClassChoices(next);
      await refreshReview(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy || reading || result || (review && (!review.ready || review.classIssues?.length))) return;
    setBusy(true);
    setError(null);
    try {
      if (review) {
        const imported = await api<CsvImportResult>(endpoint, {
          method: 'POST',
          body: requestBody(classChoices, new Set(review.readyLines)),
        });
        setResult(imported);
        onImported(imported);
      } else {
        await refreshReview(classChoices);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} wide dirty={Boolean(file && !result)} busy={busy}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <ErrorBanner error={error} />
        {result ? (
          <div role="status" className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
            <p className="font-semibold">تم الاستيراد: {result.created} · تعذّر: {result.failed} · صفوف متخطّاة: {result.skipped.length}</p>
            <ImportMessages label="تعذّر الاستيراد" messages={result.errors} />
            <ImportMessages label="صفوف متخطّاة" messages={result.skipped} />
            <ImportMessages label="صفوف لم تُرسل لأنها تحتاج مراجعة" messages={review?.errors ?? []} />
            <ImportMessages label="صفوف تخطّتها المراجعة" messages={review?.skipped ?? []} />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">ارفع ملف CSV يبدأ بصف عناوين.</p>
              <Button type="button" size="sm" variant="outline" onClick={downloadSample}>
                <Download className="size-4" aria-hidden /> تنزيل ملف تجريبي
              </Button>
            </div>
            <FileDropzone
              label="ملف CSV"
              accept=".csv,text/csv"
              value={file}
              onChange={(next) => void readFile(next)}
              disabled={busy || reading}
            />
            {reading && <p role="status" className="text-sm text-muted-foreground">جارٍ قراءة الملف...</p>}
            {headers.length > 0 && (
              <>
                <section className="space-y-3">
                  <h3 className="font-semibold">مطابقة الأعمدة</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {fields.map(({ key, label, required }) => (
                      <Field key={key} label={required ? label : `${label} (اختياري)`}>
                        <select
                          className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
                          value={mapping[key] ?? ''}
                          disabled={busy}
                          onChange={(event) => {
                            const value = event.target.value;
                            setMapping((current) => ({ ...current, [key]: value === '' ? undefined : Number(value) }));
                            resetReview();
                          }}
                        >
                          <option value="">{required ? 'اختر عموداً' : 'تجاهل هذا الحقل'}</option>
                          {headers.map((header, index) => (
                            <option key={index} value={index} disabled={fields.some((field) => field.key !== key && mapping[field.key] === index)}>
                              {header || `العمود ${index + 1}`}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                  {description && <p className="text-sm text-muted-foreground">{description}</p>}
                </section>
                {ready && (
                  <section className="space-y-2">
                    <h3 className="font-semibold">معاينة · {rows.length} صف</h3>
                    <div className="table-wrap">
                      <Table>
                        <TableHeader>
                          <TableRow>{fields.filter(({ key }) => mapping[key] !== undefined).map(({ key, label }) => <TableHead key={key}>{label}</TableHead>)}</TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.slice(0, 3).map(({ line, cells }) => (
                            <TableRow key={line}>
                              {fields.filter(({ key }) => mapping[key] !== undefined).map(({ key }) => <TableCell key={key}><bdi>{valueFor(cells, key) || '—'}</bdi></TableCell>)}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </section>
                )}
                {review && (
                  <section className="space-y-3 rounded-lg border bg-muted/25 p-4">
                    <h3 className="font-semibold">نتيجة المراجعة</h3>
                    <p role="status" className="text-sm">جاهز: {review.ready} · يحتاج مراجعة: {review.errors.length} · متخطّى: {review.skipped.length}</p>
                    {classIssues.length > 0 && (
                      <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">اختر صفاً لكل اسم غير مطابق. إنشاء الصف يحفظه في المدرسة فوراً.</p>
                        {classIssues.map(({ name, ambiguous }) => (
                          <div key={name} className="flex flex-wrap items-end gap-2">
                            <Field label={name} className="min-w-40 flex-1" hint={ambiguous ? 'يوجد أكثر من صف بهذا الاسم.' : undefined}>
                              <select
                                className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
                                disabled={busy}
                                value={Object.hasOwn(classChoices, name) ? classChoices[name] ?? 'none' : ''}
                                onChange={(event) => void applyClassChoice(name, event.target.value === 'none' ? null : event.target.value || undefined)}
                              >
                                <option value="">اختر صفاً</option>
                                <option value="none">استيراد بدون صف</option>
                                {review.classes?.map((item) => (
                                  <option key={item.id} value={item.id}>{item.name}{item.grade ? ` — ${item.grade}` : ''} ({item.id.slice(0, 8)})</option>
                                ))}
                              </select>
                            </Field>
                            {!ambiguous && !review.classes?.some((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase()) && (
                              <Button type="button" variant="outline" disabled={busy} onClick={() => void createMissingClass(name)}>إنشاء الصف</Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <ImportMessages label="صفوف تحتاج مراجعة" messages={review.errors} />
                    <ImportMessages label="صفوف ستُتخطّى" messages={review.skipped} />
                  </section>
                )}
              </>
            )}
          </>
        )}
        <div className="flex justify-end gap-2">
          <ModalCancel disabled={busy}>{result ? 'إغلاق' : 'إلغاء'}</ModalCancel>
          {!result && (
            <BusyButton type="submit" busy={busy} disabled={!ready || reading || Boolean(review && (!review.ready || review.classIssues?.length))}>
              {review ? `استيراد الصفوف الجاهزة (${review.ready})` : 'مراجعة الملف'}
            </BusyButton>
          )}
        </div>
      </form>
    </Modal>
  );
}

function ImportMessages({ label, messages }: { label: string; messages: ImportMessage[] }) {
  if (!messages.length) return null;
  return (
    <div className="space-y-1 text-sm">
      <h4 className="font-medium">{label}</h4>
      <ul className="max-h-40 list-inside list-disc space-y-1 overflow-auto">
        {messages.map(({ line, reason }, index) => <li key={index}>الصف {line}: {reason}</li>)}
      </ul>
    </div>
  );
}

export function CustomerCsvImportDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  return (
    <CsvImportDialog
      title="استيراد العملاء"
      fields={customerCsvFields}
      sampleName="alif-customers-example.csv"
      sampleRows={[
        ['أحمد محمد', 'ahmed@example.com', 'عمر أحمد', 'الخامس', '', ''],
        ['أحمد محمد', 'ahmed@example.com', 'سارة أحمد', 'الثالث', '', ''],
      ]}
      description="الصفوف التي تشترك في البريد الإلكتروني تُجمع في حساب واحد. تحديد دورة يمنح وصولاً مجانياً دون فاتورة."
      endpoint="/storefront/admin/onboarding/import-customers"
      onClose={onClose}
      onImported={onImported}
    />
  );
}
