// Type-only bridge to the preload contract, so renderer code never imports from electron/.
export type { ElectronAPI, MiniWindowState, UpdateState } from '../../electron/src/shared/api';
