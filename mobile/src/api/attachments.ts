import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { API_URL, getSession } from './client';
import type { LessonAttachment } from './types';

const safeFileName = (name: string): string =>
  name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '') || 'attachment';

function authHeaders(): Record<string, string> {
  const token = getSession()?.accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Downloads through the authenticated API so the private storage key is never
 * exposed. Native files land in the app cache and are handed to the OS viewer;
 * web uses a temporary object URL.
 */
export async function downloadAttachment(attachment: LessonAttachment): Promise<void> {
  const url = `${API_URL}/library/attachments/${attachment.id}/file`;
  const headers = authHeaders();

  if (Platform.OS === 'web') {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error('تعذر تنزيل المرفق');
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = attachment.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
    return;
  }

  const file = await File.downloadFileAsync(
    url,
    new File(Paths.cache, `attachment-${attachment.id}-${safeFileName(attachment.fileName)}`),
    { headers, idempotent: true },
  );
  if (await File.canPreview(file)) {
    await File.preview(file);
  }
}
