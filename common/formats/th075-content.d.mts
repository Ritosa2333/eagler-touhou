export declare const CONTENT_SCHEMA: 'eagler-touhou/th075-content/1';
export declare const RESOURCE_SCHEMA: 'eagler-touhou/th075-resources/1';
export declare const SPLIT_SCHEMA: 'eagler-touhou/th075-multiplayer-assets/1';
export declare const RESOURCE_LAYOUT: string;
export declare const RESOURCE_COMPRESSION_OPTIONS: Readonly<{level:1}>;
export interface ResourceFile {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly rawBytes?: number;
  readonly rawSha256?: string;
}
export interface ResourceIndex {
  readonly schema: typeof RESOURCE_SCHEMA;
  readonly gameplayIdentity: string;
  readonly files: readonly ResourceFile[];
}
export declare function resourceFileName(file: ResourceFile): string;
export declare function validateResourceIndex(index: unknown): ResourceIndex;
export declare const CONTENT_LAYOUT: {schema: typeof CONTENT_SCHEMA; roots: string[]};
export declare function storyResource(path: string): boolean;
export declare function validGameplayIdentity(value: unknown): value is string;
export declare function gameplayIdentity(paths: string[], read: (path: string) => Promise<Uint8Array>): Promise<string>;
export declare function gameplayIdentityFromEntries(entries: readonly (readonly [string, string])[]): Promise<string>;
export interface ContentBundle {
  identity: string;
  gameplayIdentity?: string;
  paths: string[];
  read(path: string): Promise<Uint8Array>;
}
export declare function parseContentBundle(buffer: ArrayBuffer): ContentBundle;
export declare function openContentBundle(input: Blob | ArrayBuffer): Promise<ContentBundle>;
