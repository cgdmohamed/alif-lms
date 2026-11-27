import type { ReactNode } from 'react';
import { Eye, LoaderCircle, Radio } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDate } from '../api/client';
import type { LiveKitToken, LivePlaybackSource, LiveSession } from '../api/types';
import { statusInfo } from '../i18n/status';
import { Badge, Button, ErrorBanner } from './ui';
import type { LiveHostState } from './LiveKitHostRoom';
import { TechnicalDetails, TechnicalJson } from './TechnicalDetails';

const RECORDING_UNAVAILABLE_NOTE = 'التسجيل غير متاح حالياً. تواصل مع مسؤول المنصة.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function configErrorText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = configErrorText(item);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const key of ['code', 'message', 'reason', 'error', 'details'] as const) {
    if (!(key in value)) continue;
    const found = configErrorText(value[key]);
    if (found) return found;
  }
  return null;
}

function hasConfigError(value: unknown): boolean {
  const text = configErrorText(value);
  return text !== null && /RECORDING|STORAGE_CONFIG|CONFIGURATION|configur|إعدادات|تكوين/i.test(text);
}

/** Playback URLs can be signed; show only origin and path in the UI. */
function safePlaybackLabel(url: string | null): string {
  if (!url) return '—';
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return 'رابط المعاينة';
  }
}

function SettingRow({
  label,
  value,
  ltr = false,
}: {
  label: string;
  value: ReactNode;
  ltr?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2.5 text-sm last:border-0">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span dir={ltr ? 'ltr' : undefined} className="min-w-0 truncate text-end font-medium">
        {value}
      </span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
      <div className="rounded-xl bg-muted/30 px-3">{children}</div>
    </section>
  );
}

/** Off-canvas session details, access, diagnostics and recording state outside the live stage. */
export function LiveStudioSettingsDialog({
  onClose,
  session,
  canManage,
  host,
  tokenInfo,
  playback,
  recordingView,
  busy,
  loading = false,
  onStartBroadcast,
  onWatch,
}: {
  onClose: () => void;
  session: LiveSession;
  canManage: boolean;
  host: LiveHostState | null;
  tokenInfo: LiveKitToken | null;
  playback: LivePlaybackSource | null;
  recordingView: { title: string; result: unknown } | null;
  busy: string | null;
  loading?: boolean;
  onStartBroadcast: () => void;
  onWatch: () => void;
}) {
  const actionDisabled = busy !== null || loading;
  const recordingResult = recordingView?.result;
  const recordingState =
    isRecord(recordingResult) && isRecord(recordingResult.state) ? recordingResult.state : null;
  const recordingStatus =
    typeof recordingState?.status === 'string'
      ? statusInfo(recordingState.status, 'recording').label
      : isRecord(recordingResult) && typeof recordingResult.status === 'string'
        ? statusInfo(recordingResult.status, 'recording').label
        : null;

  const diagnostics = {
    connection: host
      ? {
          status: host.status,
          active: host.active,
          expiresAt: host.expiresAt,
          mic: { enabled: host.micEnabled, available: host.micAvailable },
          camera: { enabled: host.cameraEnabled, available: host.cameraAvailable },
          screen: host.screenEnabled,
          whiteboard: host.whiteboardEnabled,
        }
      : null,
    access: tokenInfo
      ? {
          role: tokenInfo.role,
          participantRole: tokenInfo.participantRole,
          canPublish: tokenInfo.canPublish,
          canSubscribe: tokenInfo.canSubscribe,
          credentialsConfigured: tokenInfo.credentialsConfigured,
          expiresAt: tokenInfo.expiresAt,
        }
      : null,
    playback: playback
      ? {
          kind: playback.kind,
          mimeType: playback.mimeType,
          url: playback.url ? safePlaybackLabel(playback.url) : null,
        }
      : null,
    recording: recordingResult ?? null,
  };

  const canStartBroadcast = canManage && !host && session.status === 'LIVE';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        dir="rtl"
        aria-describedby={undefined}
        className="fixed inset-y-0 end-0 start-auto top-auto flex h-dvh max-h-none w-full max-w-md translate-x-0 translate-y-0 rounded-none border-0 border-s border-border bg-card p-0 shadow-2xl ring-0 duration-200 sm:max-w-md rtl:translate-x-0 data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-end data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-end"
      >
        <DialogHeader className="shrink-0 border-b px-5 py-4 pe-12 sm:px-6">
          <DialogTitle>إعدادات اللقاء</DialogTitle>
          {loading && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              جارٍ تحميل بيانات اللقاء…
            </p>
          )}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <div className="space-y-5">
            <Section title="معلومات اللقاء">
              <SettingRow
                label="الحالة"
                value={
                  <Badge tone={session.status === 'LIVE' ? 'success' : 'neutral'}>
                    {statusInfo(session.status, 'live').label}
                  </Badge>
                }
              />
              <SettingRow label="الدورة" value={session.course?.title ?? '—'} />
              <SettingRow label="المحاضر" value={session.instructor?.name ?? '—'} />
              <SettingRow label="المدرسة" value={session.school?.name ?? '—'} />
              <SettingRow label="الموعد" value={formatDate(session.scheduledAt)} />
              <SettingRow
                label="البدء الفعلي"
                value={session.startedAt ? formatDate(session.startedAt) : '—'}
              />
              <SettingRow
                label="الانتهاء الفعلي"
                value={session.endedAt ? formatDate(session.endedAt) : '—'}
              />
              <SettingRow
                label="التسجيل متوفر"
                value={
                  <Badge tone={session.hasRecording ? 'success' : 'neutral'}>
                    {session.hasRecording ? 'نعم' : 'لا'}
                  </Badge>
                }
              />
            </Section>

            <Section title="الوصول والصلاحيات">
              <SettingRow
                label="الدور"
                value={tokenInfo ? (tokenInfo.canPublish ? 'محاضر' : 'مشاهد') : '—'}
              />
              <SettingRow
                label="الصلاحية"
                value={tokenInfo ? (tokenInfo.canPublish ? 'بث ومشاهدة' : 'مشاهدة فقط') : '—'}
              />
              <SettingRow
                label="انتهاء الدخول"
                value={tokenInfo ? formatDate(tokenInfo.expiresAt) : '—'}
                ltr={Boolean(tokenInfo)}
              />
              {canStartBroadcast && (
                <div className="flex flex-wrap items-center gap-2 py-3">
                  <Button type="button" disabled={actionDisabled} onClick={onStartBroadcast}>
                    <Radio className="size-4" aria-hidden />
                    بدء البث
                  </Button>
                </div>
              )}
            </Section>

            <Section title="الاتصال والمعاينة">
              <SettingRow label="حالة البث" value={host ? host.statusLabel : 'غير متصل'} />
              <SettingRow
                label="انتهاء الاتصال"
                value={host ? formatDate(host.expiresAt) : '—'}
                ltr={Boolean(host)}
              />
              <SettingRow
                label="رابط المعاينة"
                value={safePlaybackLabel(playback?.url ?? null)}
                ltr={Boolean(playback?.url)}
              />
              <div className="py-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={actionDisabled || session.status === 'SCHEDULED'}
                  onClick={onWatch}
                >
                  <Eye className="size-4" aria-hidden />
                  فتح المعاينة
                </Button>
              </div>
            </Section>

            {canManage && (
              <Section title="التسجيل">
                <SettingRow label="الحالة" value={recordingStatus ?? '—'} />
                {hasConfigError(recordingResult) && (
                  <div className="py-3">
                    <ErrorBanner error={RECORDING_UNAVAILABLE_NOTE} />
                  </div>
                )}
              </Section>
            )}

            <TechnicalDetails label="عرض التشخيص">
              <TechnicalJson value={diagnostics} />
            </TechnicalDetails>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
