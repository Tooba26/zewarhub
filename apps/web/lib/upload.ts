/** Uploads with a signed form straight to storage, reporting progress as it goes. */
export function sendToStorage(
  ticket: { url: string; fields: Record<string, string> },
  file: File,
  onProgress: (share: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const body = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) body.append(name, value);
    body.append('file', file);
    const request = new XMLHttpRequest();
    request.open('POST', ticket.url);
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Storage answered ${String(request.status)}`));
    });
    request.addEventListener('error', () => {
      reject(new Error('Network error'));
    });
    request.send(body);
  });
}
