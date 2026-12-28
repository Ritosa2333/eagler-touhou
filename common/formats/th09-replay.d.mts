export declare const TH09_REPLAY_MATCH_SCHEMA: 'eagler-touhou/th09-match-replay/1';
export interface Th09ReplayMatch {
  schema: typeof TH09_REPLAY_MATCH_SCHEMA;
  names: [string, string];
  startedAt: number;
  frames: number;
  winner: 0 | 1;
  /** Replay input offsets, independent of network/menu ticks. Absent in older files. */
  roundStarts?: number[];
}
export declare function parseTh09ReplayMatch(value: unknown): Th09ReplayMatch | null;
export declare function th09ReplayMetadataPath(path: string): string;
export declare function validateMotionReplay(bytes: Uint8Array, game: number): boolean;
export declare function validateChargeReplay(bytes: Uint8Array, game: number): boolean;
export declare function exportReplayName(name: string, bytes: Uint8Array, game: number): string;
export declare function importReplayName(name: string, bytes: Uint8Array, game: number): string;
