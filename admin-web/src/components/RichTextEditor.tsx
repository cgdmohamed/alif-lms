import { useEffect, useState, type ReactNode } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Bold,
  Heading2,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Underline as UnderlineIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { Button, Field, Input, Modal } from './ui';

type Props = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  disabled?: boolean;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
};

function ToolButton({
  label,
  active = false,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon-sm"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/**
 * Reusable Arabic RTL rich text editor. Emits sanitizable HTML; the server is
 * responsible for stripping anything outside the supported formatting set.
 */
export function RichTextEditor({
  value,
  onChange,
  placeholder = 'اكتب محتوى الدرس هنا...',
  disabled = false,
  'aria-labelledby': labelledBy,
  'aria-describedby': describedBy,
}: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false },
        underline: {},
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: value || '',
    editable: !disabled,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'rich-text-content',
        dir: 'rtl',
        ...(labelledBy ? { 'aria-labelledby': labelledBy } : { 'aria-label': placeholder }),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.isEmpty ? '' : current.getHTML()),
  });

  useEffect(() => {
    if (!editor || editor.isDestroyed || value === editor.getHTML()) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value]);

  if (!editor) return <div className="rich-text-editor" />;

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('https://');
  const [linkError, setLinkError] = useState<string | null>(null);

  const openLinkDialog = () => {
    setLinkValue((editor.getAttributes('link').href as string | undefined) ?? 'https://');
    setLinkError(null);
    setLinkOpen(true);
  };

  const applyLink = () => {
    const href = linkValue.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href)) {
      setLinkError('استخدم رابطاً يبدأ بـ https:// أو http:// أو mailto:');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setLinkOpen(false);
  };

  return (
    <div className={cn('rich-text-editor', disabled && 'cursor-not-allowed border-input bg-muted text-muted-foreground')}>
      <div className="rich-text-toolbar" role="toolbar" aria-label="أدوات تنسيق النص">
        <ToolButton
          label="عريض"
          active={editor.isActive('bold')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold />
        </ToolButton>
        <ToolButton
          label="مائل"
          active={editor.isActive('italic')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic />
        </ToolButton>
        <ToolButton
          label="تحته خط"
          active={editor.isActive('underline')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <UnderlineIcon />
        </ToolButton>
        <ToolButton
          label="عنوان"
          active={editor.isActive('heading', { level: 2 })}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 />
        </ToolButton>
        <ToolButton
          label="قائمة نقطية"
          active={editor.isActive('bulletList')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List />
        </ToolButton>
        <ToolButton
          label="قائمة مرقمة"
          active={editor.isActive('orderedList')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered />
        </ToolButton>
        <ToolButton
          label="اقتباس"
          active={editor.isActive('blockquote')}
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote />
        </ToolButton>
        <ToolButton
          label="رابط"
          active={editor.isActive('link')}
          disabled={disabled}
          onClick={openLinkDialog}
        >
          <LinkIcon />
        </ToolButton>
      </div>
      <EditorContent editor={editor} />
      {linkOpen && (
        <Modal title="إضافة رابط" onClose={() => setLinkOpen(false)} footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setLinkOpen(false)}>إلغاء</Button>
            <Button type="button" onClick={applyLink}>تطبيق</Button>
          </>
        }>
          <Field label="رابط الموقع" error={linkError ?? undefined} hint="يجب أن يبدأ بـ https:// أو http:// أو mailto:">
            <Input
              type="url"
              value={linkValue}
              onChange={(event) => setLinkValue(event.target.value)}
              dir="ltr"
            />
          </Field>
        </Modal>
      )}
    </div>
  );
}
