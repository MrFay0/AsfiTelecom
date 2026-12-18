import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library';
import { Camera, Focus, Flashlight, RefreshCw, X, ZoomIn } from 'lucide-react';
import type { Language } from '../../types';

interface BarcodeCameraModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onDetected: (code: string) => void;
}

interface ExtendedCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  torch?: boolean;
  zoom?: { min: number; max: number; step: number };
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  focusMode?: string;
  torch?: boolean;
  zoom?: number;
}

interface DetectedBarcodeItem {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<DetectedBarcodeItem[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

export function playScannerBeep(freq = 1080, durationMs = 75): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    window.setTimeout(() => {
      void ctx.close();
    }, durationMs + 60);
  } catch {
    // ignore audio block errors
  }
}

const TARGET_FORMATS = [
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.ITF,
  BarcodeFormat.QR_CODE,
];

function createZxingReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, TARGET_FORMATS);
  reader.setHints(hints);
  return reader;
}

function tryDecodeCanvas(
  reader: MultiFormatReader,
  canvas: HTMLCanvasElement,
  useGlobalHistogram = false
): string | null {
  try {
    const source = new HTMLCanvasElementLuminanceSource(canvas);
    const binarizer = useGlobalHistogram
      ? new GlobalHistogramBinarizer(source)
      : new HybridBinarizer(source);
    const bitmap = new BinaryBitmap(binarizer);
    const result = reader.decodeWithState(bitmap);
    const text = result?.getText()?.trim().toUpperCase();
    return text || null;
  } catch {
    return null;
  } finally {
    reader.reset();
  }
}

function drawRotatedFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  angleDeg: number,
  maxSide = 1280
): boolean {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return false;

  const scale = Math.min(1, maxSide / Math.max(vw, vh));
  const dw = Math.max(1, Math.round(vw * scale));
  const dh = Math.max(1, Math.round(vh * scale));

  if (angleDeg === 0) {
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, dw, dh);
    return true;
  }

  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = Math.max(1, Math.round(dw * cos + dh * sin));
  const rotH = Math.max(1, Math.round(dw * sin + dh * cos));

  canvas.width = rotW;
  canvas.height = rotH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, rotW, rotH);
  ctx.save();
  ctx.translate(rotW / 2, rotH / 2);
  ctx.rotate(rad);
  ctx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  return true;
}

function drawCenterZoomFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  cropFraction: number,
  targetWidth = 960
): boolean {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return false;

  const sw = Math.max(64, Math.round(vw * cropFraction));
  const sh = Math.max(48, Math.round(vh * cropFraction));
  const sx = Math.round((vw - sw) / 2);
  const sy = Math.round((vh - sh) / 2);

  const dw = targetWidth;
  const dh = Math.max(48, Math.round((sh / sw) * dw));
  canvas.width = dw;
  canvas.height = dh;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
  return true;
}

export const BarcodeCameraModal: React.FC<BarcodeCameraModalProps> = ({
  open,
  lang,
  onClose,
  onDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onDetectedRef = useRef(onDetected);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [lastDetected, setLastDetected] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomVal, setZoomVal] = useState(1);
  const [focusPulse, setFocusPulse] = useState(false);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const emitDetection = useCallback((rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    const now = Date.now();
    if (clean !== lastScanRef.current.code || now - lastScanRef.current.at > 1300) {
      lastScanRef.current = { code: clean, at: now };
      setLastDetected(clean);
      playScannerBeep();
      onDetectedRef.current(clean);
    }
  }, []);

  const triggerRefocus = useCallback(async () => {
    const track = trackRef.current;
    setFocusPulse(true);
    window.setTimeout(() => setFocusPulse(false), 550);
    if (!track || typeof track.getCapabilities !== 'function') return;

    try {
      const caps = track.getCapabilities() as ExtendedCapabilities;
      const modes = caps.focusMode || [];
      if (modes.includes('single-shot')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'single-shot' } as ExtendedConstraintSet],
        });
      }
      if (modes.includes('continuous')) {
        window.setTimeout(() => {
          void track
            .applyConstraints({
              advanced: [{ focusMode: 'continuous' } as ExtendedConstraintSet],
            })
            .catch(() => {});
        }, 250);
      }
    } catch {
      // ignore focus constraint errors on unsupported hardware
    }
  }, []);

  const handleToggleTorch = async () => {
    const track = trackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as ExtendedConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore
    }
  };

  const handleSetZoom = async (targetZoom: number) => {
    const track = trackRef.current;
    if (!track || !zoomRange) return;
    const clamped = Math.min(zoomRange.max, Math.max(zoomRange.min, targetZoom));
    setZoomVal(clamped);
    try {
      await track.applyConstraints({
        advanced: [{ zoom: clamped } as ExtendedConstraintSet],
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    let timerId: number | null = null;

    const stopStream = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      trackRef.current = null;
      setTorchSupported(false);
      setTorchOn(false);
      setZoomRange(null);
      setZoomVal(1);
    };

    const startScanner = async () => {
      setStatusMsg(lang === 'bn' ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting high-res camera...');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera API unavailable in this browser.');
        }

        const initialDevices = await navigator.mediaDevices.enumerateDevices();
        const initialVideos = initialDevices.filter((d) => d.kind === 'videoinput');
        if (!active) return;

        let targetId = selectedDeviceId;
        if (!targetId && initialVideos.length > 0) {
          const backCam = initialVideos.find((d) =>
            /back|rear|environment/i.test(d.label || '')
          );
          targetId = (backCam || initialVideos[0]).deviceId;
          if (targetId) setSelectedDeviceId(targetId);
        }

        const videoConstraints: MediaTrackConstraints = {
          width: { ideal: 1920, min: 640 },
          height: { ideal: 1080, min: 480 },
          ...(targetId
            ? { deviceId: { exact: targetId } }
            : { facingMode: { ideal: 'environment' } }),
        };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0] || null;
        trackRef.current = track;

        // Refresh device list after permission grant so labels appear
        const updatedDevices = await navigator.mediaDevices.enumerateDevices();
        if (active) {
          setDevices(updatedDevices.filter((d) => d.kind === 'videoinput'));
        }

        // Configure continuous autofocus, torch, and zoom capabilities
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as ExtendedCapabilities;
          if (caps.focusMode?.includes('continuous')) {
            try {
              await track.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as ExtendedConstraintSet],
              });
            } catch {
              // ignore if browser rejects focusMode
            }
          }
          if (caps.torch) {
            setTorchSupported(true);
          }
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            setZoomRange(caps.zoom);
            setZoomVal(Math.max(caps.zoom.min, Math.min(caps.zoom.max, 1)));
          }
        }

        const videoEl = videoRef.current;
        if (!videoEl) return;
        videoEl.srcObject = stream;
        await videoEl.play();
        if (!active) return;

        setStatusMsg('');

        // Setup Native BarcodeDetector (if browser supports it) + Multi-Angle ZXing fallback
        let nativeDetector: NativeBarcodeDetector | null = null;
        const DetectorCtor = (
          window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }
        ).BarcodeDetector;
        if (DetectorCtor) {
          try {
            const desired = [
              'code_128',
              'code_39',
              'ean_13',
              'ean_8',
              'upc_a',
              'upc_e',
              'itf',
              'qr_code',
            ];
            const supported = DetectorCtor.getSupportedFormats
              ? await DetectorCtor.getSupportedFormats()
              : desired;
            const usable = desired.filter((f) => supported.includes(f));
            if (usable.length > 0) {
              nativeDetector = new DetectorCtor({ formats: usable });
            }
          } catch {
            nativeDetector = null;
          }
        }

        const zxingReader = createZxingReader();
        const workCanvas = document.createElement('canvas');
        let passIndex = 0;

        const scanTick = async () => {
          if (!active) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            // 1. Try native hardware BarcodeDetector first (handles any angle & distance anywhere in frame)
            if (nativeDetector) {
              try {
                const found = await nativeDetector.detect(v);
                const hit = found.find((item) => item.rawValue && item.rawValue.trim().length > 0);
                if (hit?.rawValue) {
                  emitDetection(hit.rawValue);
                  if (active) {
                    timerId = window.setTimeout(() => void scanTick(), 140);
                  }
                  return;
                }
              } catch {
                // fall through to ZXing multi-pass
              }
            }

            // 2. Multi-angle & multi-scale ZXing pass (works even when small, distant, or tilted)
            let decoded: string | null = null;
            const pass = passIndex % 6;
            passIndex += 1;

            if (pass === 0) {
              // Full frame (0° and 90° handled by TRY_HARDER)
              if (drawRotatedFrame(v, workCanvas, 0, 1280)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, false);
              }
            } else if (pass === 1) {
              // Center 55% zoomed/upscaled for smaller/distant barcodes
              if (drawCenterZoomFrame(v, workCanvas, 0.55, 960)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, false);
              }
            } else if (pass === 2) {
              // Diagonal +45°
              if (drawRotatedFrame(v, workCanvas, 45, 1100)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, false);
              }
            } else if (pass === 3) {
              // Diagonal -45°
              if (drawRotatedFrame(v, workCanvas, -45, 1100)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, false);
              }
            } else if (pass === 4) {
              // Center 38% tight upscale with GlobalHistogramBinarizer (for tiny distant labels)
              if (drawCenterZoomFrame(v, workCanvas, 0.38, 960)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, true);
              }
            } else {
              // Slight tilt +22.5° with GlobalHistogramBinarizer
              if (drawRotatedFrame(v, workCanvas, 22.5, 1100)) {
                decoded = tryDecodeCanvas(zxingReader, workCanvas, true);
              }
            }

            if (decoded) {
              emitDetection(decoded);
            }
          }

          if (active) {
            timerId = window.setTimeout(() => void scanTick(), 80);
          }
        };

        timerId = window.setTimeout(() => void scanTick(), 100);
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setStatusMsg(
          lang === 'bn'
            ? `ক্যামেরা চালু করা যায়নি (${msg})। অনুগ্রহ করে ক্যামেরা অনুমতি দিন অথবা USB স্ক্যানার ব্যবহার করুন।`
            : `Unable to start camera (${msg}). Grant camera permission or use a USB scanner.`
        );
      }
    };

    void startScanner();

    return () => {
      active = false;
      stopStream();
    };
  }, [open, selectedDeviceId, lang, emitDetection]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-modal-in bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 bg-[#0B1F3A] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#EAB308]" />
            <h3 className="text-sm font-bold">
              {lang === 'bn' ? 'ক্যামেরা বারকোড স্ক্যানার' : 'Camera Barcode Scanner'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {devices.length > 1 && (
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-slate-500 shrink-0" />
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {devices.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Full-frame viewport — scans anywhere regardless of angle or distance */}
          <div
            onClick={() => void triggerRefocus()}
            title={lang === 'bn' ? 'ফোকাস করতে ট্যাপ করুন' : 'Tap to refocus'}
            className="relative bg-slate-950 rounded-xl overflow-hidden aspect-video flex items-center justify-center cursor-pointer select-none"
          >
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />

            {/* Unobtrusive wide corner brackets instead of a tight restrictive box */}
            <div className="pointer-events-none absolute inset-3">
              <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-[#EAB308]/85 rounded-tl" />
              <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-[#EAB308]/85 rounded-tr" />
              <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-[#EAB308]/85 rounded-bl" />
              <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-[#EAB308]/85 rounded-br" />
            </div>

            {focusPulse && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border-2 border-[#EAB308] animate-ping" />
              </div>
            )}

            <span className="pointer-events-none absolute bottom-2 left-3 px-2 py-0.5 rounded bg-slate-950/65 text-[10px] font-medium text-slate-200">
              {lang === 'bn'
                ? 'যেকোনো দিক বা দূরত্ব থেকে স্ক্যান করুন · ফোকাস করতে ট্যাপ করুন'
                : 'Any angle or distance · Tap video to refocus'}
            </span>
          </div>

          {/* Camera Hardware Controls: Refocus, Zoom, Flashlight */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void triggerRefocus()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-100 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                <Focus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'রিফোকাস' : 'Refocus'}</span>
              </button>

              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border rounded-lg cursor-pointer ${
                    torchOn
                      ? 'bg-[#EAB308] border-[#CA8A04] text-[#0B1F3A]'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ফ্ল্যাশ' : 'Flash'}</span>
                </button>
              )}
            </div>

            {zoomRange && (
              <div className="flex items-center gap-1 text-xs">
                <ZoomIn className="w-3.5 h-3.5 text-slate-500" />
                {[1, 1.5, 2]
                  .filter((z) => z >= zoomRange.min && z <= zoomRange.max)
                  .map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void handleSetZoom(preset)}
                      className={`px-2 py-1 rounded font-mono-num font-semibold border cursor-pointer ${
                        Math.abs(zoomVal - preset) < 0.15
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {preset}×
                    </button>
                  ))}
              </div>
            )}
          </div>

          {statusMsg && (
            <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {statusMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
            <span>
              {lastDetected ? (
                <>
                  {lang === 'bn' ? 'সর্বশেষ স্ক্যান:' : 'Last Scanned:'}{' '}
                  <strong className="font-mono-num text-emerald-700">{lastDetected}</strong>
                </>
              ) : lang === 'bn' ? (
                'ক্যামেরায় বারকোড স্পষ্ট দেখা গেলেই স্বয়ংক্রিয়ভাবে স্ক্যান হবে।'
              ) : (
                'Scans automatically as soon as the barcode is clearly visible.'
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-[#0B1F3A] text-white font-semibold rounded-lg hover:bg-[#132B4D] cursor-pointer"
            >
              {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
