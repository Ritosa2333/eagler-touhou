import type {RoomMusic} from '../../services/room-music';
import type {
  ProbeLane,
  ProbeMetric,
  createRoomNetwork,
} from '../../../src/launcher/room-network.mts';
import type { MultiplayerRoomService } from '../../services/multiplayer-room';
import type { TouchMovementMode } from '../../../src/launcher/game-preferences.mts';
import type { MultiplayerQuickChatModel } from '../../../../common/browser/multiplayer-quick-chat-model.mts';
import type {ReactNode} from 'react';
import type {MultiplayerProductId} from '../../../src/contracts/product-catalog.mts';
import type {DecisionStore} from '../../models/decisions';
export type RoomPanelKind = 'personal' | 'network' | 'spectators' | 'game' | 'music';
export interface RoomNetworkPresentation {
  subscribe(listener: () => void): () => void;
  getSnapshot(): number;
  metric(peer: string, lane: ProbeLane): ProbeMetric;
  capabilities(): ReturnType<ReturnType<typeof createRoomNetwork>['capabilities']>;
  retry(peer?: string): void;
  testLoss(): void;
  loss: ReturnType<typeof createRoomNetwork>['loss'];
  lossReady: ReturnType<typeof createRoomNetwork>['lossReady'];
}
export type RoomSaveNotice = 'temporarySave' | 'legacySaveRisk';
export interface RoomViewContext {
  transfer?: import('../../models/transfer').TransferSnapshot;
  launched: boolean;
  previewReady?: boolean;
  saveNotice?: RoomSaveNotice;
  th09NetworkOverlayOpen: boolean;
  launchStage: 'path' | 'preparing' | null;
  checking?: boolean;
  touchEnabled: boolean;
  touchMovementMode: TouchMovementMode;
}
export interface RoomViewProps {
  music?: RoomMusic | null;
  quickChat?: MultiplayerQuickChatModel;
  decisions: Pick<DecisionStore, 'askText'>;
  products: readonly MultiplayerProductId[];
  service: MultiplayerRoomService;
  network: RoomNetworkPresentation;
  context: RoomViewContext;
  assetUrl(path: string): string;
  onLeave(): void | Promise<void>;
  onCopyRoomCode(code: string): void | Promise<void>;
  guideHref: string;
  onOpenSettings(): void;
  settingsOpen: boolean;
  visible?: boolean;
  settingsClosing?: boolean;
  workspaceHost?: HTMLElement | null;
  workspaceStage?: HTMLElement | null;
  playbackControls?: ReactNode;
  playerSettings?: ReactNode;
  reloadPending?: boolean;
  onReloadResources?(): void;
  onRestoreSettings?(): void;
  onFullscreen?(): void;
  panel: { kind: RoomPanelKind; peerId?: string } | null;
  onOpenPanel(kind: RoomPanelKind, peerId?: string): void;
  onClosePanel(): void;
}
