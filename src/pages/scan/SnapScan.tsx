/**
 * Single-card "snap" mode: the camera with a card-shaped guide and a shutter.
 * One tap keeps the frame on screen, and the page hands the card in it to the
 * still reader, whose match list is the way to add the card. Nothing is read
 * live here: the choice is made from one sharp picture, like a binder page.
 *
 * The press must be seen to have worked, and that the phone may move from then
 * on. So the view stops at once, blinks, and says so; and this screen stays as
 * it is until the card has been read, with nothing moved or gone dark.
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
import { CameraIcon, CheckIcon, CloseIcon } from '@/ui/icons';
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

/** Puts the sharpest of the few frames from now on into `best`, the first of them before it returns: a tap shakes the phone for an instant. */
async function sharpestFrame(video: HTMLVideoElement, guide: Box, best: HTMLCanvasElement): Promise<void> {
  const until = performance.now() + BURST_MS;
  const k = Math.min(1, PREVIEW_MAX_WIDTH / video.videoWidth);
  const g = { x: (guide.x + BURST_REGION.x * guide.w) * k, y: (guide.y + BURST_REGION.y * guide.h) * k, w: BURST_REGION.w * guide.w * k, h: BURST_REGION.h * guide.h * k };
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
}

export function SnapScan({
  cardAspect,
  Icon,
  onCaptured,
  reading,
  onFile,
  onExit,
  overlay,
  children,
}: {
  cardAspect: number;
  Icon?: IconComponent;
  /** Settles when the card has been read, or could not be. */
  onCaptured: (capture: SnapCapture) => Promise<void>;
  /** The picture being read (its address), while one is. */
  reading?: string;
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
  const frozenRef = useRef<HTMLCanvasElement>(null);
  /** Counts the presses; 0 while none is being worked on. */
  const pressRef = useRef(0);
  const pressesRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 });
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  /** From the press until its card has been read: the picture on `frozenRef` covers the camera. */
  const [taken, setTaken] = useState(false);
  const frozen = taken || !!reading;

  /** The camera rests while a card is read, which then goes faster; another number here opens it again. */
  const [opening, setOpening] = useState(0);
  const release = () => {
    pressRef.current = 0;
    setTaken(false);
    if (!streamRef.current) setOpening((n) => n + 1);
  };
  // Back, or ×, while the card was being read: the camera again.
  const wasReading = useRef(false);
  useEffect(() => {
    if (wasReading.current && !reading) release();
    wasReading.current = !!reading;
  }, [reading]);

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
  }, [opening]);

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
    const source = frozenRef.current;
    if (!video || !video.videoWidth || !source || !guide || !visible || frozen || pressRef.current) return;
    const press = ++pressesRef.current;
    pressRef.current = press;
    try {
      const sharpest = sharpestFrame(video, guide, source);
      setTaken(true);
      // Felt as well as seen. The first frame is kept by now, and a later one blurred by the buzz loses to it.
      navigator.vibrate?.(25);
      await sharpest;
      if (!streamRef.current) return; // left the screen meanwhile
      stopCamera(streamRef.current);
      streamRef.current = null;
      const k = source.width / videoSize.w;
      const scaled = (b: Box): Box => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
      await onCaptured({ source, visible: scaled(visible), guide: scaled(guide) });
    } finally {
      if (pressRef.current === press) release();
    }
  }

  return (
    <div className="scan-page">
      <div className="scan-view" ref={viewRef}>
        <video ref={videoRef} className={`scan-video${live ? '' : ' hidden'}`} poster={BLANK_POSTER} playsInline muted autoPlay />
        <canvas ref={frozenRef} className="scan-video" data-snap-frozen hidden={!taken} />
        {/* Loaded under the frozen picture too: the page that shows the match then has it at once. */}
        {reading && <img src={reading} alt="" className="scan-video" hidden={taken} />}
        {!live && !frozen && <CameraPlaceholder Icon={Icon} text={error ?? 'Starting camera…'} live={!error} />}
        {guideEl && live && <div className={`snap-guide${frozen ? ' taken' : ''}`} style={{ left: guideEl.x, top: guideEl.y, width: guideEl.w, height: guideEl.h }} />}
        {taken && <div className="snap-flash" />}
        {frozen && (
          <div className="scan-busy" role="status" data-snap-taken>
            <div className="snap-sign">
              <div className="spinner-ring" />
              <div className="snap-got-it">Got it</div>
              <div>You can move the phone</div>
            </div>
          </div>
        )}
        <div className="scan-hud">
          <span className="scan-status">
            <span className={`scan-dot${live || frozen ? ' live' : ''}`} />
            {frozen ? 'Reading the card…' : error ? error : 'Snap a card'}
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
      {/* Left in place, out of reach, while the card is read: the picture above it must not move. */}
      <div className={`scan-bottom${frozen ? ' waiting' : ''}`} inert={frozen}>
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
          <button type="button" className="shutter" aria-label="Take the photo" disabled={!live || frozen || !!error} onClick={() => void capture()}>
            {frozen ? <CheckIcon size={30} /> : <CameraIcon size={26} />}
          </button>
        </div>
      </div>
    </div>
  );
}
