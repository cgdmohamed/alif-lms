import { useState } from 'react';
import { Bell, BellOff, Check, CheckCheck, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Popover } from 'radix-ui';
import { formatDate } from '../api/client';
import { readNotificationRoute } from '../notifications/deepLink';
import { useNotifications } from '../notifications/NotificationProvider';
import { Badge, Button, Empty, errorText } from './ui';

const CATEGORY_LABELS: Record<string, string> = {
  LIVE: 'لقاءات',
  LEARNING: 'تعلّم',
  BILLING: 'فوترة',
  ACCESS: 'وصول',
  ACCOUNT: 'حساب',
  SCHOOL: 'مدرسة',
  MESSAGE: 'رسائل',
};

/** Header dropdown: latest notifications with read/delete actions and push controls. */
export function NotificationPanel({
  onDeepLink,
}: {
  onDeepLink: (route: unknown) => void;
}) {
  const {
    items,
    unreadCount,
    nextCursor,
    loading,
    loadingMore,
    error,
    wsConnected,
    pushStatus,
    pushMessage,
    refresh,
    loadMore,
    markRead,
    markAllRead,
    remove,
    enablePush,
    disablePush,
  } = useNotifications();

  return (
    <Popover.Content
      align="end"
      sideOffset={8}
      className="z-50 w-[min(24rem,calc(100vw-1.5rem))] rounded-lg border bg-popover p-0 text-popover-foreground shadow-lg outline-none"
    >
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <strong className="text-sm">الإشعارات</strong>
          <Badge tone={unreadCount > 0 ? 'danger' : 'neutral'} className="shrink-0">
            {unreadCount} غير مقروء
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="تحديث الإشعارات"
            aria-label="تحديث الإشعارات"
            onClick={() => void refresh()}
          >
            <RefreshCw className="size-4" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="تعليم الكل كمقروء"
            aria-label="تعليم كل الإشعارات كمقروء"
            disabled={unreadCount === 0}
            onClick={() => void markAllRead()}
          >
            <CheckCheck className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      <div className="max-h-[min(28rem,60vh)] overflow-y-auto overscroll-contain p-1">
        {error && <p className="px-2 py-1 text-xs text-destructive">{errorText(error)}</p>}
        {loading && items.length === 0 ? (
          <Empty>جارٍ تحميل الإشعارات...</Empty>
        ) : items.length === 0 ? (
          <Empty>لا توجد إشعارات.</Empty>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className={`flex items-start gap-1 rounded-md ${
                item.readAt ? '' : 'border-s-2 border-primary bg-primary/5'
              }`}
            >
              <button
                type="button"
                onClick={() => onDeepLink(readNotificationRoute(item.payload))}
                className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md px-2 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                title={item.title}
              >
                <span className="flex w-full min-w-0 items-center gap-2">
                  <strong className="min-w-0 flex-1 truncate text-sm">{item.title}</strong>
                  {!item.readAt && (
                    <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="غير مقروء" />
                  )}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground" dir="auto">
                  {item.body}
                </span>
                <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Badge tone="neutral" className="shrink-0 px-1.5 py-0">
                    {CATEGORY_LABELS[item.category] ?? item.category}
                  </Badge>
                  {formatDate(item.createdAt)}
                </span>
              </button>
              <div className="flex shrink-0 flex-col gap-0.5 pe-1 pt-1">
                {!item.readAt && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="تعليم كمقروء"
                    aria-label={`تعليم ${item.title} كمقروء`}
                    onClick={() => void markRead(item.id)}
                  >
                    <Check className="size-4" aria-hidden />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="حذف الإشعار"
                  aria-label={`حذف ${item.title}`}
                  onClick={() => void remove(item.id)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="space-y-2 border-t px-3 py-2">
        {nextCursor && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            disabled={loadingMore}
            onClick={() => void loadMore()}
          >
            {loadingMore ? 'جارٍ التحميل...' : 'عرض المزيد'}
          </Button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {pushStatus === 'enabled' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 px-2 text-xs"
              onClick={() => void disablePush()}
            >
              <BellOff className="size-4" aria-hidden />
              إيقاف الإشعارات
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1 px-2 text-xs"
              disabled={pushStatus === 'checking' || pushStatus === 'unsupported'}
              onClick={() => void enablePush()}
            >
              {pushStatus === 'checking' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Bell className="size-4" aria-hidden />
              )}
              تفعيل الإشعارات
            </Button>
          )}
          <small className="text-[11px] text-muted-foreground">
            {wsConnected ? 'تحديث مباشر' : 'تحديث دوري'}
          </small>
        </div>
        {pushMessage && <p className="text-[11px] text-muted-foreground">{pushMessage}</p>}
      </div>
    </Popover.Content>
  );
}

/** Unread bell beside the profile and quick actions in the header. */
export function NotificationBell({ onDeepLink }: { onDeepLink: (route: unknown) => void }) {
  const { unreadCount, refresh } = useNotifications();
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) void refresh();
      }}
    >
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="الإشعارات"
          aria-label={unreadCount > 0 ? `الإشعارات، ${unreadCount} غير مقروء` : 'الإشعارات'}
          className="relative text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
        >
          <Bell className="size-4" aria-hidden />
          {unreadCount > 0 && (
            <span
              aria-hidden
              className="absolute -end-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 text-destructive-foreground"
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <NotificationPanel onDeepLink={onDeepLink} />
      </Popover.Portal>
    </Popover.Root>
  );
}
