import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types';

interface PWAInstallButtonProps {
  lang: Language;
  variant?: 'utility' | 'footer' | 'owner';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  lang,
  variant = 'utility',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const labelInstall = lang === 'bn' ? 'অ্যাপ ইনস্টল' : 'Install App';
  const labelShort = lang === 'bn' ? 'ইনস্টল' : 'Install';

  const buttonClasses =
    variant === 'owner'
      ? 'btn-tactile inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-[#EAB308] bg-[#132B4D] border border-[#EAB308]/40 rounded-lg hover:bg-[#1B3B68] whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'footer'
        ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors'
        : 'inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#0B1F3A] bg-[#EAB308] hover:bg-[#CA8A04] rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={buttonClasses}
        aria-label={labelInstall}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={variant === 'utility' ? 'hidden sm:inline' : ''}>{labelInstall}</span>
        {variant === 'utility' && <span className="sm:hidden">{labelShort}</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={buttonClasses}
          aria-label={labelInstall}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className={variant === 'utility' ? 'hidden sm:inline' : ''}>{labelInstall}</span>
          {variant === 'utility' && <span className="sm:hidden">{labelShort}</span>}
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1F3A]/60 backdrop-blur-xs p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              className="animate-modal-in w-full max-w-sm rounded-2xl bg-white p-6 text-slate-800 shadow-2xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#0B1F3A] flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5 text-[#EAB308]" />
                  </div>
                  <div>
                    <h3
                      id="ios-install-title"
                      className="text-base font-bold text-[#0B1F3A]"
                    >
                      {lang === 'bn'
                        ? 'আইফোন / আইপ্যাডে ইনস্টল করুন'
                        : 'Install on iPhone / iPad'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {lang === 'bn' ? 'আসফি টেলিকম অ্যাপ' : 'Asfi Telecom App'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="p-1 text-slate-400 hover:text-[#0B1F3A] rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <Share className="w-4 h-4 text-[#0B1F3A] mt-0.5 shrink-0" />
                  <span>
                    {lang === 'bn' ? (
                      <>
                        ১. সাফারি (Safari) টুলবারে <strong>Share</strong> বাটনে ট্যাপ করুন।
                      </>
                    ) : (
                      <>
                        1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <PlusSquare className="w-4 h-4 text-[#0B1F3A] mt-0.5 shrink-0" />
                  <span>
                    {lang === 'bn' ? (
                      <>
                        ২. নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।
                      </>
                    ) : (
                      <>
                        2. Scroll down and tap <strong>Add to Home Screen</strong>.
                      </>
                    )}
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-tactile mt-5 w-full rounded-xl bg-[#0B1F3A] py-2.5 text-sm font-semibold text-white hover:bg-[#132B4D] cursor-pointer"
              >
                {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
