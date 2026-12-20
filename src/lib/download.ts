/** Save text as a file through the browser. Nothing is uploaded. */
export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface ReadFile {
  name: string;
  text: string;
}

/** Read text files locally. Returns readable errors for files that are too large or fail to read. */
export async function readTextFiles(files: File[]): Promise<{ read: ReadFile[]; errors: string[] }> {
  const read: ReadFile[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      errors.push(`${file.name}: larger than 2 MB, skipped.`);
      continue;
    }
    if (/\.(msg|pdf|docx?|xlsx?|png|jpe?g|zip)$/i.test(file.name)) {
      errors.push(`${file.name}: unsupported file type. Use .eml or .txt, or paste the text.`);
      continue;
    }
    try {
      read.push({ name: file.name, text: await file.text() });
    } catch {
      errors.push(`${file.name}: could not be read.`);
    }
  }
  return { read, errors };
}
