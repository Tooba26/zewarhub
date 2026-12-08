'use client';

import type { PublicTryOn } from '@zewarhub/contracts';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Download,
  ImagePlus,
  LayoutPanelLeft,
  RotateCcw,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Case } from '@/components/ui/content';
import { Alert } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';
import {
  NO_ADJUSTMENT,
  faceAnchors,
  hits,
  layoutBoard,
  placeFreely,
  placeOnFace,
  type Adjustment,
  type FaceAnchors,
  type Placement,
} from '@/lib/try-on';

export interface StudioPiece {
  storeId: string;
  productId: string;
  title: string;
  tryOn: PublicTryOn;
}

type Mode = 'photo' | 'camera' | 'board';
type Notice =
  'loadingModel' | 'modelFailed' | 'noFace' | 'faceFound' | 'cameraDenied' | 'unreadable' | null;

const MAX_SIDE = 1280;
const STEP = 8;

/** Loads a piece's image so the finished picture can be saved, if storage allows it. */
function loadImage(url: string): Promise<{ image: HTMLImageElement; savable: boolean } | null> {
  const attempt = (shared: boolean) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      if (shared) image.crossOrigin = 'anonymous';
      image.onload = () => {
        resolve(image);
      };
      image.onerror = () => {
        resolve(null);
      };
      image.src = url;
    });
  return attempt(true).then(async (shared) => {
    if (shared) return { image: shared, savable: true };
    // Storage that does not share across sites still shows the image; it only cannot be saved.
    const plain = await attempt(false);
    return plain ? { image: plain, savable: false } : null;
  });
}

function drawPiece(context: CanvasRenderingContext2D, image: HTMLImageElement, p: Placement) {
  context.save();
  context.translate(p.x, p.y);
  context.rotate(p.rotation);
  if (p.mirrored) context.scale(-1, 1);
  context.drawImage(image, -p.width / 2, -p.height / 2, p.width, p.height);
  context.restore();
}

/**
 * The try-on preview. Everything happens in this browser: the photo, the camera picture and the
 * face points never leave the device. Pieces are drawn at their real size, measured against the
 * iris, and the customer can move and resize them.
 */
export function TryOnStudio({ pieces }: { pieces: StudioPiece[] }) {
  const t = useTranslations('tryOn');
  const [mode, setMode] = useState<Mode>('photo');
  const [notice, setNotice] = useState<Notice>(null);
  const [images, setImages] = useState<(HTMLImageElement | null)[]>([]);
  const [savable, setSavable] = useState(true);
  const [adjust, setAdjust] = useState<Adjustment[]>(() => pieces.map(() => NO_ADJUSTMENT));
  const [selected, setSelected] = useState(0);
  const [hasPicture, setHasPicture] = useState(false);

  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backdrop = useRef<ImageBitmap | null>(null);
  const anchors = useRef<FaceAnchors | null>(null);
  const placements = useRef<Placement[][]>([]);
  const model = useRef<Promise<FaceLandmarker | null> | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const drag = useRef<{ index: number; x: number; y: number } | null>(null);
  const adjustRef = useRef(adjust);
  const imagesRef = useRef(images);

  useEffect(() => {
    adjustRef.current = adjust;
    imagesRef.current = images;
  }, [adjust, images]);

  useEffect(() => {
    let alive = true;
    void Promise.all(pieces.map((piece) => loadImage(piece.tryOn.url))).then((loaded) => {
      if (!alive) return;
      setImages(loaded.map((entry) => entry?.image ?? null));
      setSavable(loaded.every((entry) => entry === null || entry.savable));
    });
    return () => {
      alive = false;
    };
  }, [pieces]);

  /** The face model: a few megabytes from this site, fetched only when it is first needed. */
  const loadModel = useCallback(() => {
    model.current ??= (async () => {
      try {
        const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
        const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        return await FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task' },
          runningMode: 'IMAGE',
          numFaces: 1,
        });
      } catch {
        return null;
      }
    })();
    return model.current;
  }, []);

  /** Draws the picture and every piece on it. */
  const paint = useCallback(() => {
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (!target || !context) return;
    const source = mode === 'camera' ? video.current : backdrop.current;
    if (mode === 'board') {
      const dress = backdrop.current;
      if (!dress) return;
      const board = layoutBoard(
        dress,
        pieces.map((piece) => piece.tryOn),
      );
      target.width = board.width;
      target.height = board.height;
      context.fillStyle = '#faf6ee';
      context.fillRect(0, 0, board.width, board.height);
      context.drawImage(dress, board.dress.x, board.dress.y, board.dress.width, board.dress.height);
      context.fillStyle = '#3b3326';
      context.font = '20px sans-serif';
      context.textAlign = 'center';
      placements.current = board.pieces.map((box, index) => {
        const image = imagesRef.current[index];
        if (image) context.drawImage(image, box.x, box.y, box.width, box.height);
        const piece = pieces[index];
        if (piece) {
          context.fillText(
            `${String(piece.tryOn.widthMm)} × ${String(piece.tryOn.heightMm)} mm`,
            box.x + box.width / 2,
            box.y + box.height + 26,
          );
        }
        return [];
      });
      return;
    }
    if (!source) return;
    const width = 'videoWidth' in source ? source.videoWidth : source.width;
    const height = 'videoHeight' in source ? source.videoHeight : source.height;
    if (width === 0 || height === 0) return;
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
    }
    context.drawImage(source, 0, 0, width, height);
    const face = anchors.current;
    placements.current = pieces.map((piece, index) => {
      const own = adjustRef.current[index] ?? NO_ADJUSTMENT;
      const placed = face
        ? placeOnFace(piece.tryOn, face, own)
        : placeFreely(piece.tryOn, index, pieces.length, { width, height }, own);
      const image = imagesRef.current[index];
      if (image) for (const p of placed) drawPiece(context, image, p);
      return placed;
    });
  }, [mode, pieces]);

  // A still picture is repainted whenever a piece moves or its image arrives.
  useEffect(() => {
    if (mode !== 'camera') paint();
  }, [adjust, images, mode, paint, hasPicture]);

  const stopCamera = useCallback(() => {
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  function switchTo(next: Mode) {
    stopCamera();
    backdrop.current?.close();
    backdrop.current = null;
    anchors.current = null;
    setHasPicture(false);
    setNotice(null);
    setAdjust(pieces.map(() => NO_ADJUSTMENT));
    setMode(next);
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    let bitmap: ImageBitmap;
    try {
      const full = await createImageBitmap(file);
      const scale = Math.min(1, MAX_SIDE / Math.max(full.width, full.height));
      bitmap =
        scale === 1
          ? full
          : await createImageBitmap(full, {
              resizeWidth: Math.round(full.width * scale),
              resizeHeight: Math.round(full.height * scale),
            });
      if (bitmap !== full) full.close();
    } catch {
      setNotice('unreadable');
      return;
    }
    backdrop.current?.close();
    backdrop.current = bitmap;
    anchors.current = null;
    setAdjust(pieces.map(() => NO_ADJUSTMENT));
    setHasPicture(true);
    if (mode === 'board') {
      setNotice(null);
      return;
    }
    setNotice('loadingModel');
    const landmarker = await loadModel();
    if (backdrop.current !== bitmap) return;
    if (!landmarker) {
      setNotice('modelFailed');
      return;
    }
    await landmarker.setOptions({ runningMode: 'IMAGE' });
    const found = landmarker.detect(bitmap).faceLandmarks[0];
    anchors.current = found ? faceAnchors(found, bitmap.width, bitmap.height) : null;
    setNotice(anchors.current ? 'faceFound' : 'noFace');
    paint();
  }

  async function startCamera() {
    setNotice('loadingModel');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch {
      setNotice('cameraDenied');
      return;
    }
    const element = video.current;
    if (!element) return;
    element.srcObject = stream.current;
    await element.play();
    setHasPicture(true);
    const landmarker = await loadModel();
    if (!landmarker) {
      setNotice('modelFailed');
    } else {
      await landmarker.setOptions({ runningMode: 'VIDEO' });
      setNotice(null);
    }
    const frame = () => {
      if (!stream.current) return;
      if (landmarker && element.readyState >= 2) {
        const found = landmarker.detectForVideo(element, performance.now()).faceLandmarks[0];
        anchors.current = found
          ? faceAnchors(found, element.videoWidth, element.videoHeight)
          : null;
      }
      paint();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** A pointer position in the canvas's own pixels. The camera view is shown mirrored. */
  function pointIn(event: PointerEvent<HTMLCanvasElement>) {
    const target = event.currentTarget;
    const box = target.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * target.width;
    const y = ((event.clientY - box.top) / box.height) * target.height;
    return { x: mode === 'camera' ? target.width - x : x, y };
  }

  function move(index: number, dx: number, dy: number) {
    setAdjust((all) =>
      all.map((a, i) => (i === index ? { ...a, dx: a.dx + dx, dy: a.dy + dy } : a)),
    );
  }

  function save() {
    canvas.current?.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'zewarhub-try-on.png';
      link.click();
      URL.revokeObjectURL(link.href);
    }, 'image/png');
  }

  const modes: { mode: Mode; icon: typeof Camera; label: string }[] = [
    { mode: 'photo', icon: ImagePlus, label: t('modePhoto') },
    { mode: 'camera', icon: Video, label: t('modeCamera') },
    { mode: 'board', icon: LayoutPanelLeft, label: t('modeBoard') },
  ];
  const own = adjust[selected] ?? NO_ADJUSTMENT;
  const adjustable = mode !== 'board' && hasPicture;

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label={t('modes')} className="flex flex-wrap gap-2">
        {modes.map(({ mode: value, icon: Icon, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => {
              switchTo(value);
            }}
            className={cn(
              'hl border-rule inline-flex min-h-11 items-center gap-2 rounded-full border px-4 transition-colors',
              mode === value && 'border-gold bg-gold/10 font-semibold',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Case gem="gold" className="flex flex-col gap-4 p-4">
          <p className="text-muted t-small">{t(`${mode}Lead`)}</p>
          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={mode === 'board' ? t('chooseDress') : t('choosePerson')}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Emptied, so choosing the same photo again (after changing mode) is still a change.
              event.target.value = '';
              void choose(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            {mode === 'camera' ? (
              <Button variant="secondary" onClick={() => void startCamera()} disabled={hasPicture}>
                <Camera aria-hidden className="size-4" />
                {t('startCamera')}
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => picker.current?.click()}>
                <ImagePlus aria-hidden className="size-4" />
                {mode === 'board' ? t('chooseDress') : t('choosePerson')}
              </Button>
            )}
            <Button variant="secondary" onClick={save} disabled={!hasPicture || !savable}>
              <Download aria-hidden className="size-4" />
              {t('save')}
            </Button>
          </div>
          {savable ? null : <p className="t-small text-muted">{t('cannotSave')}</p>}

          <p role="status" className="min-h-6 font-medium">
            {notice === 'loadingModel' ? t('loadingModel') : null}
            {notice === 'faceFound' ? t('faceFound') : null}
            {notice === 'noFace' ? t('noFace') : null}
          </p>
          {notice === 'modelFailed' || notice === 'cameraDenied' || notice === 'unreadable' ? (
            <div role="alert">
              <Alert tone="warning" title={t(notice)} />
            </div>
          ) : null}

          <video ref={video} playsInline muted className="hidden" />
          <canvas
            ref={canvas}
            role="img"
            aria-label={t('canvasAlt')}
            className={cn(
              'border-rule w-full touch-none rounded-xl border',
              !hasPicture && 'hidden',
              mode === 'camera' && '-scale-x-100',
              adjustable && 'cursor-grab',
            )}
            onPointerDown={(event) => {
              if (!adjustable) return;
              const point = pointIn(event);
              // The piece drawn last is on top, so it is found first.
              for (let index = placements.current.length - 1; index >= 0; index--) {
                if (placements.current[index]?.some((p) => hits(p, point))) {
                  drag.current = { index, ...point };
                  setSelected(index);
                  event.currentTarget.setPointerCapture(event.pointerId);
                  return;
                }
              }
            }}
            onPointerMove={(event) => {
              const held = drag.current;
              if (!held) return;
              const point = pointIn(event);
              move(held.index, point.x - held.x, point.y - held.y);
              drag.current = { index: held.index, ...point };
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          />
          <p className="t-small font-medium">{t('approximate')}</p>
          <p className="t-small text-muted flex items-start gap-2">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t('private')}
          </p>
        </Case>

        <Case gem="rose" className="flex flex-col gap-4 p-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium">{t('pieces')}</legend>
            {pieces.map((piece, index) => (
              <label
                key={piece.productId}
                className={cn(
                  'hl border-rule flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-2',
                  selected === index && 'border-gold bg-gold/10',
                )}
              >
                <input
                  type="radio"
                  name="piece"
                  checked={selected === index}
                  onChange={() => {
                    setSelected(index);
                  }}
                  className="accent-accent size-5 shrink-0"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  // Asked for the same way as the copy drawn on the picture. A plain request would be
                  // cached first, and the browser would then refuse to share that copy for saving.
                  crossOrigin={savable ? 'anonymous' : undefined}
                  src={piece.tryOn.url}
                  alt=""
                  className="checker size-10 rounded object-contain"
                />
                <span className="min-w-0">
                  <span className="block truncate">{piece.title}</span>
                  <span className="t-small text-muted block">
                    {t(`kind_${piece.tryOn.kind}`)} · {piece.tryOn.widthMm} × {piece.tryOn.heightMm}{' '}
                    mm
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          {mode === 'board' ? (
            <p className="t-small text-muted">{t('boardNote')}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="font-medium">{t('adjust')}</p>
              <p className="t-small text-muted">{t('adjustHint')}</p>
              <div className="grid w-fit grid-cols-3 gap-1" dir="ltr">
                <span />
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('moveUp')}
                  disabled={!adjustable}
                  onClick={() => {
                    move(selected, 0, -STEP);
                  }}
                >
                  <ArrowUp aria-hidden className="size-4" />
                </Button>
                <span />
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('moveLeft')}
                  disabled={!adjustable}
                  onClick={() => {
                    move(selected, mode === 'camera' ? STEP : -STEP, 0);
                  }}
                >
                  <ArrowLeft aria-hidden className="size-4" />
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('moveDown')}
                  disabled={!adjustable}
                  onClick={() => {
                    move(selected, 0, STEP);
                  }}
                >
                  <ArrowDown aria-hidden className="size-4" />
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={t('moveRight')}
                  disabled={!adjustable}
                  onClick={() => {
                    move(selected, mode === 'camera' ? -STEP : STEP, 0);
                  }}
                >
                  <ArrowRight aria-hidden className="size-4" />
                </Button>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="font-medium">
                  {t('size', { percent: Math.round(own.scale * 100) })}
                </span>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={Math.round(own.scale * 100)}
                  disabled={!adjustable}
                  className="accent-accent min-h-11"
                  onChange={(event) => {
                    const scale = Number(event.target.value) / 100;
                    setAdjust((all) => all.map((a, i) => (i === selected ? { ...a, scale } : a)));
                  }}
                />
              </label>
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!adjustable}
                  onClick={() => {
                    setAdjust((all) => all.map((a, i) => (i === selected ? NO_ADJUSTMENT : a)));
                  }}
                >
                  <RotateCcw aria-hidden className="size-4" />
                  {t('reset')}
                </Button>
              </div>
            </div>
          )}
        </Case>
      </div>
    </div>
  );
}
