import type {SaveProgress} from '../../../launcher/app/services/cloud-saves';
export function readNativeLauncherStatistics(): Promise<{progress: SaveProgress[]; playtimeSeconds: number; playCount: number}>;
