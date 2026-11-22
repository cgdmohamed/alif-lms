import sanitizeHtml from 'sanitize-html';

/** Only formatting that can be rendered natively in the mobile lesson viewer. */
const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h2',
  'h3',
  'a',
  'code',
  'pre',
];

/**
 * Rich text arrives as HTML from the admin editor. Sanitize here so stored
 * content can be rendered in both web and native clients without XSS.
 */
export function sanitizeLessonContent(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  const html = sanitizeHtml(value, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
    },
  });
  return html.trim() || null;
}
