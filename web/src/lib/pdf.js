// pdf.js, loaded only when someone uploads a PDF. Returns each page's text runs with positions.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function readPdf(data, onPage = () => {}) {
  const task = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false });
  const pdf = await task.promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    pages.push({
      width: vp.width,
      height: vp.height,
      items: tc.items.filter((it) => 'str' in it).map((it) => ({
        str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.hypot(it.transform[2], it.transform[3]),
      })),
    });
    page.cleanup();
    onPage(i, pdf.numPages);
  }
  await (task.destroy ? task.destroy() : pdf.destroy?.());
  return pages;
}
