/**
 * Single-card "snap" mode: the camera with a card-shaped guide and a shutter.
 * One tap keeps the frame on screen, and the page hands the card in it to the
 * still reader, whose match list is the way to add the card. Nothing is read
 * live here: the choice is made from one sharp picture, like a binder page.
 *
 * The picture is the preview itself, not a photo asked of the camera
 * afterwards (ImageCapture.takePhoto, which binder pages use). That photo came
 * a moment later, when the hand had moved and the lens was focusing again, so
 * the card jumped or blurred; and one card fills the preview with as many
 * pixels (some 1,100 across) as the reader takes from any photo.
 */
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  coverTransform,
  grabFrame,
  mapBox,
  startCamera,
  stopCamera,
  visibleRegion,
  type Box,
} from '@/scanner';
import { sampleRgba } from '@/scanner/grid';
import { sharpness } from '@/scanner/guidance';
import { CameraIcon, CloseIcon } from '@/ui/icons';
import { BLANK_POSTER, CameraPlaceholder } from './shared';

type IconComponent = ComponentType<{ size?: number; className?: string }>;

/** 4:3 like page mode: more pixels on the card than a 16:9 stream. */
const SNAP_CAMERA = { facingMode: 'environment' as const, width: 2560, height: 1920 };
const PREVIEW_MAX_WIDTH = 4096;
/** Frames looked at for the sharpest, the one at the press first, and how long the press may take in all. */
const BURST = 4;
const BURST_MS = 250;
/** The part of the guide the frames are compared on, at the camera's own pixels: where a card has its print. */
const BURST_REGION = { x: 0.15, y: 0.5, w: 0.7, h: 0.35 };
/** The guide fills this share of the visible height (less when the width binds). */
const GUIDE_SHARE = 0.8;
const GUIDE_MAX_WIDTH_SHARE = 0.9;

/** What a snap hands back: the frame, the part of it that was on screen and where the guide was (frame px). */
export interface SnapCapture {
  source: HTMLCanvasElement;
  visible: Box;
  guide: Box;
}

/** The card guide: a card-shaped box centred in `visible` (frame px). */
export function cardGuide(visible: Box, cardAspect: number): Box {
  let h = visible.h * GUIDE_SHARE;
  let w = h * cardAspect;
  if (w > visible.w * GUIDE_MAX_WIDTH_SHARE) {
    w = visible.w * GUIDE_MAX_WIDTH_SHARE;
    h = w / cardAspect;
  }
  return { x: visible.x + (visible.w - w) / 2, y: visible.y + (visible.h - h) / 2, w, h };
}

/** Width of the guide in the picture that is read: small print needs the first, and more than the second only costs time. */
const CARD_MIN_WIDTH = 800;
const CARD_MAX_WIDTH = 1100;

/**
 * `part` of `source` as a canvas of its own, and `guide` in its pixels. The size goes by the guide, not by the
 * picture: on a wide screen the card is a small part of what is in view.
 */
export function cropTo(source: CanvasImageSource, part: Box, guide: Box): { canvas: HTMLCanvasElement; guide: Box } {
  const scale = Math.max(CARD_MIN_WIDTH / guide.w, Math.min(1, CARD_MAX_WIDTH / guide.w));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(part.w * scale));
  canvas.height = Math.max(1, Math.round(part.h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, part.x, part.y, part.w, part.h, 0, 0, canvas.width, canvas.height);
  return { canvas, guide: { x: (guide.x - part.x) * scale, y: (guide.y - part.y) * scale, w: guide.w * scale, h: guide.h * scale } };
}

/** The video's next frame, or a moment later where the browser does not say (Firefox) or the video has stopped. */
function nextFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((done) => {
    const id = setTimeout(done, 80);
    video.requestVideoFrameCallback?.(() => {
      clearTimeout(id);
      done();
    });
  });
}

/** The sharpest of the few frames from now on, as a canvas of its own: a tap shakes the phone for an instant. */
async function sharpestFrame(video: HTMLVideoElement, guide: Box): Promise<HTMLCanvasElement> {
  const until = performance.now() + BURST_MS;
  const k = Math.min(1, PREVIEW_MAX_WIDTH / video.videoWidth);
  const g = { x: (guide.x + BURST_REGION.x * guide.w) * k, y: (guide.y + BURST_REGION.y * guide.h) * k, w: BURST_REGION.w * guide.w * k, h: BURST_REGION.h * guide.h * k };
  const best = document.createElement('canvas');
  let bestScore = -1;
  for (let i = 0; i < BURST; i++) {
    const frame = grabFrame(video, PREVIEW_MAX_WIDTH);
    const { score } = sharpness(sampleRgba(frame, g, g.w, 2));
    if (score > bestScore) {
      bestScore = score;
      best.width = frame.width;
      best.height = frame.height;
      best.getContext('2d')!.drawImage(frame, 0, 0);
    }
    if (i === BURST - 1 || performance.now() > until) break;
    await nextFrame(video);
    if (!video.videoWidth) break; // the camera was closed meanwhile
  }
  return best;
}

export function SnapScan({
  cardAspect,
  Icon,
  onCaptured,
  onFile,
  onExit,
  overlay,
  children,
}: {
  cardAspect: number;
  Icon?: IconComponent;
  onCaptured: (capture: SnapCapture) => void;
  /** "Photo": pick one from the gallery instead. */
  onFile: () => void;
  onExit: () => void;
  /** Drawn over the camera view (the last-added bar). */
  overlay?: ReactNode;
  /** Extra rows under the camera (the mode toggle, the session bar). */
  children?: ReactNode;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 });
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    setError(null);
    setLive(false);
    startCamera(video, SNAP_CAMERA)
      .then((stream) => {
        if (cancelled) {
          stopCamera(stream);
          return;
        }
        streamRef.current = stream;
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    const onMeta = () => setVideoSize({ w: video.videoWidth, h: video.videoHeight });
    const onPlaying = () => {
      onMeta();
      setLive(true);
    };
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('playing', onPlaying);
    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('playing', onPlaying);
      stopCamera(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setViewSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const transform = useMemo(() => coverTransform(videoSize.w, videoSize.h, viewSize.w, viewSize.h), [videoSize, viewSize]);
  const visible = useMemo(
    () => (videoSize.w && viewSize.w ? visibleRegion(videoSize.w, videoSize.h, transform, viewSize.w, viewSize.h) : null),
    [videoSize, viewSize, transform],
  );
  const guide = useMemo(() => (visible ? cardGuide(visible, cardAspect) : null), [visible, cardAspect]);
  const guideEl = guide ? mapBox(guide, transform) : null;

  async function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !guide || !visible || capturingRef.current) return;
    capturingRef.current = true;
    setCapturing(true);
    try {
      const source = await sharpestFrame(video, guide);
      if (!streamRef.current) return; // left the screen meanwhile
      const k = source.width / videoSize.w;
      const scaled = (b: Box): Box => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
      onCaptured({ source, visible: scaled(visible), guide: scaled(guide) });
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  }

  return (
    <div className="scan-page">
      <div className="scan-view" ref={viewRef}>
        <video ref={videoRef} className={`scan-video${live ? '' : ' hidden'}`} poster={BLANK_POSTER} playsInline muted autoPlay />
        {!live && <CameraPlaceholder Icon={Icon} text={error ?? 'Starting camera…'} live={!error} />}
        {guideEl && live && <div className="snap-guide" style={{ left: guideEl.x, top: guideEl.y, width: guideEl.w, height: guideEl.h }} />}
        <div className="scan-hud">
          <span className="scan-status">
            <span className={`scan-dot${live ? ' live' : ''}`} />
            {error ? error : 'Snap a card'}
          </span>
          <span className="btn-row">
            <button type="button" className="btn ghost" style={{ color: '#fff' }} onClick={onFile}>
              Photo
            </button>
            <button type="button" className="icon-btn" style={{ color: '#fff' }} aria-label="Stop scanning" onClick={onExit}>
              <CloseIcon />
            </button>
          </span>
        </div>
        {overlay}
      </div>
      <div className="scan-bottom">
        {children}
        <div className="hint">
          {error ? (
            <>
              {error}. You can still{' '}
              <button type="button" className="link-btn" onClick={onFile}>
                scan a photo
              </button>
              .
            </>
          ) : (
            'Fill the frame with one card and tap the shutter. You pick the match from the list, like a binder page.'
          )}
        </div>
        <div className="shutter-row">
          <button type="button" className="shutter" aria-label="Take the photo" disabled={!live || capturing || !!error} onClick={() => void capture()}>
            <CameraIcon size={26} />
          </button>
        </div>
      </div>
    </div>
  );
}
