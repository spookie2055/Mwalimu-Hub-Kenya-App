import { Check, RefreshCw, WifiOff } from 'lucide-react';
import { useSaveStatus } from '../context/SaveStatusContext';

export function SaveStatusBadge({ onDark = false }: { onDark?: boolean }) {
  const { status } = useSaveStatus();

  if (status === 'offline') {
    return (
      <div
        role="status"
        className={`pill ${onDark ? '!bg-white/18 !text-[#fde68a]' : 'ae'} whitespace-nowrap shrink-0`}
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Offline</span>
      </div>
    );
  }

  if (status === 'retrying') {
    return (
      <div
        role="status"
        className={`pill ${onDark ? '!bg-white/18 !text-[#fde68a]' : 'ae'} whitespace-nowrap shrink-0`}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Retrying sync</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`pill ${onDark ? '!bg-white/15 !text-white' : 'ee'} whitespace-nowrap shrink-0`}
    >
      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Saved</span>
    </div>
  );
}
