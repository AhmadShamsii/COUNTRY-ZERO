import { create } from 'zustand';

export type MapStatus = 'loading' | 'ready' | 'error' | 'unsupported';

/** Shared so the HUD can hold back the question until the map can be seen. */
export const useMapStatus = create<{ status: MapStatus; set: (s: MapStatus) => void }>((set) => ({
  status: 'loading',
  set: (status) => set({ status }),
}));
