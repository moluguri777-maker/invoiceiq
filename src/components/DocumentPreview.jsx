import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { formatFileSize } from '../services/api.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export default function DocumentPreview({
  documentUrl,
  mimeType,
  filename,
  fileSize,
  documentType,
}) {
  const isPdf = mimeType === 'application/pdf';
  const canvasRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPageNumber(1);
    setRotation(0);

    if (!isPdf) {
      setPdfDoc(null);
      setNumPages(1);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const loadingTask = pdfjsLib.getDocument({ url: documentUrl });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Unable to render PDF preview.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      loadingTask.destroy().catch(() => {});
    };
  }, [documentUrl, isPdf]);

  useEffect(() => {
    if (!isPdf || !pdfDoc || !canvasRef.current) return undefined;

    let renderTask = null;
    let cancelled = false;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const viewport = page.getViewport({ scale: 1.35 * zoom, rotation });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        const ratio = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        renderTask = page.render({ canvasContext: context, viewport });
        return renderTask.promise;
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setError('Unable to draw this PDF page.');
        }
      });

    return () => {
      cancelled = true;
      if (renderTask && typeof renderTask.cancel === 'function') {
        renderTask.cancel();
      }
    };
  }, [isPdf, pdfDoc, pageNumber, zoom, rotation]);

  const docTypeLabel =
    documentType === 'digital_pdf'
      ? 'Digital PDF'
      : documentType === 'scanned_pdf'
      ? 'Scanned PDF'
      : 'Image Scan';

  return (
    <div className="flex h-full min-h-[540px] flex-col overflow-hidden rounded-xl border border-[#1e2b42] bg-[#0c1320]">
      {/* Viewer toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e2b42] px-4 py-2.5 bg-[#0f1726]">
        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-300">
          <FileText className="h-3.5 w-3.5 shrink-0 text-sky-300" />
          <span className="truncate max-w-[180px] font-medium" title={filename}>
            {filename || 'Invoice Document'}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-400 whitespace-nowrap">{docTypeLabel}</span>
          {fileSize ? (
            <>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
              <span className="font-mono-num text-slate-400 hidden sm:inline whitespace-nowrap">
                {formatFileSize(fileSize)}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {isPdf && numPages > 1 && (
            <div className="mr-2 flex items-center gap-1 border-r border-[#1e2b42] pr-2">
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136] disabled:opacity-35"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-num px-1.5 text-xs text-slate-300 whitespace-nowrap">
                {pageNumber} / {numPages}
              </span>
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                disabled={pageNumber >= numPages}
                className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136] disabled:opacity-35"
                aria-label="Next page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136]"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono-num min-w-[42px] text-center text-xs text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))))}
            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136]"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136]"
            aria-label="Rotate 90 degrees"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <a
            href={documentUrl}
            download={filename || 'invoice'}
            className="ml-1 rounded-md p-1.5 text-slate-300 transition-colors hover:bg-[#162136] hover:text-sky-300"
            aria-label="Download original document"
            title="Download original document"
          >
            <Download className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Scrollable canvas/image stage */}
      <div className="flex-1 overflow-auto bg-[#070b13] p-4">
        {loading ? (
          <div className="flex h-full min-h-[420px] items-center justify-center">
            <div className="text-center">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
              <p className="mt-3 text-xs text-slate-400">Loading document preview...</p>
            </div>
          </div>
        ) : error ? (
          <div className="flex h-full min-h-[420px] flex-col items-center justify-center text-center p-6">
            <p className="text-sm font-medium text-rose-300">{error}</p>
            <a
              href={documentUrl}
              download={filename || 'invoice'}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#24334d] bg-[#162136] px-4 py-2 text-xs font-medium text-slate-100 hover:border-sky-400/50"
            >
              <Download className="h-3.5 w-3.5" />
              Download original file
            </a>
          </div>
        ) : isPdf ? (
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className="rounded shadow-xl bg-white max-w-none"
            />
          </div>
        ) : (
          <div className="flex min-h-[420px] items-center justify-center">
            <img
              src={documentUrl}
              alt={filename || 'Uploaded invoice scan'}
              referrerPolicy="no-referrer"
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: 'center center',
              }}
              className="max-w-full rounded shadow-xl transition-transform duration-150 bg-white"
              onError={() => setError('Unable to load image preview.')}
            />
          </div>
        )}
      </div>
    </div>
  );
}
