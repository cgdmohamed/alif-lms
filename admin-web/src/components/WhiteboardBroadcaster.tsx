import { Excalidraw, exportToCanvas } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Button, Tooltip, TooltipContent, TooltipTrigger } from './ui';

/** Fixed 1080p broadcast surface; the CSS size of the editor is irrelevant. */
export const WHITEBOARD_WIDTH = 1920;
export const WHITEBOARD_HEIGHT = 1080;

/** VITE_WHITEBOARD_FPS is clamped to 10–15 so the publisher stays in the tested range. */
const configuredFps = Number(import.meta.env.VITE_WHITEBOARD_FPS ?? 15);
export const WHITEBOARD_FPS = Number.isFinite(configuredFps)
  ? Math.min(15, Math.max(10, Math.round(configuredFps)))
  : 15;

const FRAME_MS = 1000 / WHITEBOARD_FPS;

/**
 * Embedded Excalidraw editor plus the dedicated canvas that is published to
 * LiveKit. The editor stays mounted even when another video source is active,
 * so the drawing survives camera/screen-share switches within the same session.
 */
export function WhiteboardBroadcaster({
  active,
  canvasRef,
}: {
  active: boolean;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
}) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const dirtyRef = useRef(false);
  const paintingRef = useRef(false);
  // Excalidraw rewrites <html dir/lang> for its own language. Capture the admin
  // shell values before its mount effect so leaving the studio can restore them.
  const documentAttrsRef = useRef({
    dir: document.documentElement.getAttribute('dir'),
    lang: document.documentElement.getAttribute('lang'),
  });
  const [ready, setReady] = useState(false);

  const paint = useCallback(async () => {
    const canvas = canvasRef.current;
    const api = apiRef.current;
    if (!canvas || !api) return;

    // exportToCanvas reuses the scene, not the editor's on-screen size, so a
    // hidden editor still exports correctly. The export canvas is content-sized;
    // centering it on the broadcast frame
    // keeps what the teacher draws in the middle of the editor in the middle of
    // the recording, independently of the editor's on-screen dimensions.
    const rendered = await exportToCanvas({
      elements: api.getSceneElements(),
      appState: api.getAppState(),
      files: api.getFiles(),
      exportPadding: 0,
      exportWithDarkMode: false,
    });
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, WHITEBOARD_WIDTH, WHITEBOARD_HEIGHT);
    if (!rendered.width || !rendered.height) return;
    const scale = Math.min(
      1,
      WHITEBOARD_WIDTH / rendered.width,
      WHITEBOARD_HEIGHT / rendered.height,
    );
    const width = rendered.width * scale;
    const height = rendered.height * scale;
    context.drawImage(
      rendered,
      (WHITEBOARD_WIDTH - width) / 2,
      (WHITEBOARD_HEIGHT - height) / 2,
      width,
      height,
    );
  }, [canvasRef]);

  const flush = useCallback(async () => {
    if (paintingRef.current) return;
    paintingRef.current = true;
    try {
      await paint();
    } catch {
      // Keep the last good frame; the next scene change retries the export.
    } finally {
      paintingRef.current = false;
    }
  }, [paint]);

  const handleChange = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  useEffect(() => {
    if (!active || !ready) return;
    dirtyRef.current = true;
    void flush();
    const timer = setInterval(() => {
      if (!dirtyRef.current || paintingRef.current) return;
      dirtyRef.current = false;
      void flush();
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [active, ready, flush]);

  useEffect(
    () => () => {
      const html = document.documentElement;
      const { dir, lang } = documentAttrsRef.current;
      if (dir === null) html.removeAttribute('dir');
      else html.setAttribute('dir', dir);
      if (lang === null) html.removeAttribute('lang');
      else html.setAttribute('lang', lang);
    },
    [],
  );

  const clearBoard = useCallback(() => {
    apiRef.current?.resetScene();
    dirtyRef.current = true;
  }, []);

  return (
    <>
      <div dir="rtl" className={active ? 'absolute inset-0' : 'hidden'}>
        <Excalidraw
          excalidrawAPI={(api) => {
            apiRef.current = api;
            setReady(true);
          }}
          onChange={handleChange}
          langCode="ar-SA"
          initialData={{ appState: { viewBackgroundColor: '#ffffff' } }}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}
        />
        <div className="absolute end-3 top-3 z-10">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label="مسح السبورة"
                disabled={!ready}
                className="gap-2 bg-background/95 shadow-sm backdrop-blur"
                onClick={clearBoard}
              >
                <Trash2 className="size-4" aria-hidden />
                <span>مسح السبورة</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>مسح كل الرسومات على السبورة</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={WHITEBOARD_WIDTH}
        height={WHITEBOARD_HEIGHT}
        className="pointer-events-none absolute -start-[9999px] top-0 h-px w-px opacity-0"
        aria-hidden
      />
    </>
  );
}
