import type { ReactNode } from 'react';
import { statusInfo, type StatusDomain } from '../i18n/status';
import { Badge } from './ui';

/**
 * Single entry point for status chips. The registry owns the label, tone and icon so the
 * same backend value reads and looks the same on every admin surface.
 */
export function StatusBadge({
  status,
  domain,
  children,
  showIcon = false,
  className,
}: {
  status: string;
  domain?: StatusDomain;
  children?: ReactNode;
  showIcon?: boolean;
  className?: string;
}) {
  const info = statusInfo(status, domain);
  const Icon = info.icon;

  return (
    <Badge tone={info.tone} className={className} title={info.description}>
      {showIcon && Icon ? <Icon aria-hidden /> : null}
      {children ?? info.label}
    </Badge>
  );
}
