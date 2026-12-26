import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { Language } from '../types';

interface OfflineIndicatorProps {
  lang: Language;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ lang }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#0B1F3A] border border-[#EAB308]/60 px-3.5 py-2 text-xs font-semibold text-white shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#EAB308] shrink-0" />
      <span>
        {lang === 'bn'
          ? 'অফলাইন মোড — সংরক্ষিত ডেটা দেখানো হচ্ছে'
          : 'Offline Mode — Showing cached data'}
      </span>
    </div>
  );
};
