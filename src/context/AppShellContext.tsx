import { createContext, useContext } from 'react';

interface AppShellContextValue {
  openOverflowMenu: () => void;
}

export const AppShellContext = createContext<AppShellContextValue>({
  openOverflowMenu: () => {},
});

export function useAppShell() {
  return useContext(AppShellContext);
}
