/** Marketing HTML is sanitized by the settings API on both reads and writes. */
export function MarketingRichText({ value, className = '' }: { value: string; className?: string }) {
  const classes = `marketing-rich-text min-w-0 break-words ${className}`;
  if (/<(?:p|br|strong|b|em|i|u|s|ul|ol|li|blockquote|h2|h3|a)(?:\s|>)/i.test(value)) {
    return <div className={classes} dangerouslySetInnerHTML={{ __html: value }} />;
  }
  return <div className={`${classes} whitespace-pre-wrap`}>{value}</div>;
}
