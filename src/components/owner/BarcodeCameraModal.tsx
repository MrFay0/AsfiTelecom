import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, RefreshCw, X } from 'lucide-react';
import type { Language } from '../../types';

interface BarcodeCameraModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onDetected: (code: string) => void;
}

export function playScannerBeep(freq = 1080, durationMs = 75): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

export const BarcodeCameraModal: React.FC<BarcodeCameraModalProps> = ({
  open,
  lang,
  onClose,
  onDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [lastDetected, setLastDetected] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    let active = true;

    const startScanner = async () => {
      setStatusMsg(lang === 'bn' ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...');
      try {
        const videoDevices = await BrowserMultiFormatReader.listVideoInputDevices();
        if (!active) return;
        setDevices(videoDevices);

        let targetId = selectedDeviceId;
        if (!targetId && videoDevices.length > 0) {
          const backCam = videoDevices.find((d) =>
            /back|rear|environment/i.test(d.label || '')
          );
          targetId = (backCam || videoDevices[0]).deviceId;
          setSelectedDeviceId(targetId);
        }

        const reader = new BrowserMultiFormatReader();
        if (!videoRef.current) return;

        controlsRef.current?.stop();
        controlsRef.current = await reader.decodeFromVideoDevice(
          targetId || undefined,
          videoRef.current,
          (result, _err, controls) => {
            if (!active) {
              controls.stop();
              return;
            }
            if (result) {
              const raw = result.getText().trim().toUpperCase();
              const now = Date.now();
              if (
                raw &&
                (raw !== lastScanRef.current.code || now - lastScanRef.current.at > 1300)
              ) {
                lastScanRef.current = { code: raw, at: now };
                setLastDetected(raw);
                playScannerBeep();
                onDetected(raw);
              }
            }
          }
        );
        if (active) setStatusMsg('');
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
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [open, selectedDeviceId, lang, onDetected]);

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

        <div className="p-5 space-y-4">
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

          <div className="relative bg-slate-950 rounded-xl overflow-hidden aspect-video flex items-center justify-center">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-6 border-2 border-[#EAB308]/80 rounded-lg">
              <div className="absolute inset-x-4 top-1/2 h-0.5 bg-red-500/70" />
            </div>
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
                'স্টিকারের বারকোড ক্যামেরার ফ্রেমের ভেতর ধরুন।'
              ) : (
                'Hold the product barcode inside the yellow scan frame.'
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
