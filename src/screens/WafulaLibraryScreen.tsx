import { WafulaAssistantPanel } from '../components/WafulaAssistantPanel';

/**
 * Full-screen Wafula AI assistant page styled as a clean, airy conversational canvas.
 * Works both for public visitors (no login required, ephemeral chat) and signed-in school members.
 */
export function WafulaLibraryScreen() {
  return (
    <div className="h-dvh w-full bg-white dark:bg-slate-950 flex flex-col overflow-hidden">
      <WafulaAssistantPanel fullPage />
    </div>
  );
}
