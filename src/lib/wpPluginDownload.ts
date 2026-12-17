import JSZip from 'jszip';
import { authorizedServerFetch } from './firebase';

interface DeliverableItem {
  path: string;
  content: string;
}

export async function downloadWordPressPluginZip(): Promise<void> {
  const res = await authorizedServerFetch('/api/deliverables');
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Administrator access is required to fetch CMS connector plugin files.');
  }
  const data = (await res.json()) as { files?: DeliverableItem[] };
  const pluginFiles = (data.files || []).filter((f) =>
    f.path.startsWith('wordpress_plugin/shiva-blog-cms-connector/')
  );
  if (pluginFiles.length === 0) {
    throw new Error('CMS connector plugin files were not found.');
  }

  const zip = new JSZip();
  for (const file of pluginFiles) {
    const insidePath = file.path.replace(/^wordpress_plugin\//, '');
    zip.file(insidePath, file.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBrowserDownload(blob, 'shiva-blog-cms-connector.zip');
}

export async function downloadWordPressPluginPhp(): Promise<void> {
  const res = await authorizedServerFetch('/api/deliverables');
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Administrator access is required to fetch shiva-blog-cms-connector.php');
  }
  const data = (await res.json()) as { files?: DeliverableItem[] };
  const phpFile = (data.files || []).find((f) =>
    f.path.endsWith('shiva-blog-cms-connector.php')
  );
  if (!phpFile) throw new Error('shiva-blog-cms-connector.php not found.');

  const blob = new Blob([phpFile.content], { type: 'application/x-php;charset=utf-8' });
  triggerBrowserDownload(blob, 'shiva-blog-cms-connector.php');
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
