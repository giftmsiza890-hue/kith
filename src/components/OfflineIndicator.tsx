import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium shadow-lg"
      style={{ background: 'var(--kith-warn)', color: '#111317' }}
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline mode — showing cached app</span>
    </div>
  );
};
