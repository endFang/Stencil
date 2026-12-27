export function toSafeFilename(title: string, fallbackBaseName: string): string {
  const base = title.trim() || fallbackBaseName;
  // Windows reserved characters: <>:"/\|?*
  const sanitized = base
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  return sanitized.length > 0 ? sanitized : fallbackBaseName;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.click();
  } finally {
    // Keep the URL alive until the browser has started the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export const exportToText = (title: string, content: string) => {
  try {
    const fileBase = toSafeFilename(title, 'document');
    downloadBlob(new Blob([content], { type: 'text/plain' }), `${fileBase}.md`);
  } catch (error) {
    console.error('Failed to export Markdown:', error);
    alert('Export failed while generating Markdown. See console for details.');
  }
};
