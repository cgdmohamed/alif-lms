import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  CircleAlert,
  CircleCheck,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Presentation,
  Radio,
  ScreenShare,
  ScreenShareOff,
  Video,
  VideoOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Button, Tooltip, TooltipContent, TooltipTrigger } from './ui';
import type { LiveHostState } from './LiveKitHostRoom';

export type StudioNoticeTone = 'info' | 'success' | 'error';

function ControlButton({
  label,
  icon: Icon,
  on,
  muted,
  disabled,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  on?: boolean;
  muted?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="lg"
          variant={on ? 'secondary' : 'outline'}
          aria-label={label}
          aria-pressed={on}
          disabled={disabled}
          className={
            'h-16 flex-col gap-1 px-2 text-[11px] leading-none ' +
            (muted ? 'text-destructive hover:text-destructive' : '')
          }
          onClick={onClick}
        >
          <Icon className="size-5" aria-hidden />
          <span className="whitespace-nowrap">{label}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ConnectionIndicator({ host }: { host: LiveHostState | null }) {
  const tone = !host
    ? 'neutral'
    : host.status === 'connected'
      ? 'success'
      : host.status === 'error' || host.status === 'left'
        ? 'danger'
        : 'warning';
  const label = host?.statusLabel ?? 'معاينة الاستوديو';
  const pending = Boolean(host && host.status !== 'connected' && host.active);

  return (
    <Badge tone={tone} className="h-9 gap-2 px-3 text-sm">
      <span
        aria-hidden
        className={
          'size-2 rounded-full bg-current ' +
          (pending ? 'animate-pulse' : '')
        }
      />
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden">{host?.active ? 'متصل' : 'معاينة'}</span>
    </Badge>
  );
}

/** Small, contextual message anchored inside the stage instead of a page-wide banner. */
export function StudioNotice({
  tone,
  message,
  onDismiss,
}: {
  tone: StudioNoticeTone;
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const Icon = tone === 'error' ? CircleAlert : tone === 'success' ? CircleCheck : Radio;
  return (
    <div
      dir="rtl"
      role={tone === 'error' ? 'alert' : 'status'}
      className="absolute start-4 top-4 z-20 flex max-w-[min(26rem,calc(100%-2rem))] items-start gap-2 rounded-xl border bg-background/95 p-3 text-sm text-foreground shadow-lg backdrop-blur"
    >
      <Icon
        className={
          'mt-0.5 size-5 shrink-0 ' +
          (tone === 'error' ? 'text-destructive' : tone === 'success' ? 'text-status-success' : 'text-primary')
        }
        aria-hidden
      />
      <span className="min-w-0 flex-1 leading-6">{message}</span>
      {onDismiss && (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label="إخفاء التنبيه"
          onClick={onDismiss}
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}
    </div>
  );
}

/** Persistent bottom toolbar; the stage above it is the only area that broadcasts. */
export function LiveStudioToolbar({
  stageRef,
  host,
  actions,
}: {
  stageRef: RefObject<HTMLDivElement | null>;
  host: LiveHostState | null;
  actions?: ReactNode;
}) {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', sync);
    sync();
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [stageRef]);

  const toggleFullscreen = async () => {
    const node = stageRef.current;
    if (!node) return;
    try {
      if (document.fullscreenElement === node) await document.exitFullscreen();
      else await node.requestFullscreen();
    } catch {
      // The browser can reject fullscreen; the room stays usable without it.
    }
  };

  const ready = Boolean(host?.active);
  const fullscreenLabel = fullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة';

  return (
    <div className="shrink-0 rounded-2xl border bg-card/95 p-2 shadow-sm backdrop-blur">
      <div
        dir="rtl"
        className="grid h-[4.5rem] grid-cols-[1fr_auto_1fr] items-center gap-2 px-1"
        role="toolbar"
        aria-label="أدوات البث"
      >
        <div className="flex justify-start">
          <ConnectionIndicator host={host} />
        </div>

        <div className="flex items-center justify-center gap-1.5 overflow-x-auto">
          <ControlButton
            label={host?.micEnabled ? 'كتم المايك' : 'تشغيل المايك'}
            icon={host?.micEnabled ? Mic : MicOff}
            on={host?.micEnabled}
            muted={ready && !host?.micEnabled}
            disabled={!ready || !host?.micAvailable}
            onClick={host?.toggleMic}
          />
          <ControlButton
            label={host?.cameraEnabled ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
            icon={host?.cameraEnabled ? VideoOff : Video}
            on={host?.cameraEnabled}
            muted={ready && !host?.cameraEnabled}
            disabled={!ready || !host?.cameraAvailable}
            onClick={host?.toggleCamera}
          />
          <ControlButton
            label={host?.screenEnabled ? 'إيقاف المشاركة' : 'مشاركة الشاشة'}
            icon={host?.screenEnabled ? ScreenShareOff : ScreenShare}
            on={host?.screenEnabled}
            disabled={!ready || host?.whiteboardEnabled}
            onClick={host?.toggleScreen}
          />
          <ControlButton
            label={host?.whiteboardEnabled ? 'إيقاف السبورة' : 'سبورة'}
            icon={Presentation}
            on={host?.whiteboardEnabled}
            disabled={!ready || host?.screenEnabled}
            onClick={host?.toggleWhiteboard}
          />
          {actions}
          <ControlButton
            label={fullscreenLabel}
            icon={fullscreen ? Minimize2 : Maximize2}
            on={fullscreen}
            onClick={() => void toggleFullscreen()}
          />
        </div>

        <div aria-hidden />
      </div>
    </div>
  );
}

/** Visually distinct stage shell with a persistent, centered control bar. */
export function LiveStudioStage({
  children,
  actions,
  host = null,
  stageNotice,
  label = 'بث اللقاء المباشر',
}: {
  children: ReactNode;
  actions?: ReactNode;
  host?: LiveHostState | null;
  stageNotice?: ReactNode;
  label?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3 lg:p-4">
      <section
        ref={stageRef}
        dir="rtl"
        className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-neutral-950 shadow-[0_18px_50px_rgba(0,0,0,0.35)] ring-1 ring-black/10"
        aria-label={label}
      >
        {stageNotice}
        {children}
      </section>
      <LiveStudioToolbar stageRef={stageRef} host={host} actions={actions} />
    </div>
  );
}
