'use client';

import { createContext, useContext, type ReactNode } from 'react';

type MusicConfigContextValue = {
  startTime: number;
};

const MusicConfigContext = createContext<MusicConfigContextValue>({
  startTime: 0,
});

export function MusicConfigProvider({
  startTime = 0,
  children,
}: {
  startTime?: number;
  children: ReactNode;
}) {
  const safeStartTime =
    typeof startTime === 'number' && Number.isFinite(startTime) && startTime > 0
      ? Math.floor(startTime)
      : 0;

  return (
    <MusicConfigContext.Provider value={{ startTime: safeStartTime }}>
      {children}
    </MusicConfigContext.Provider>
  );
}

export function useMusicConfig(): MusicConfigContextValue {
  return useContext(MusicConfigContext);
}
