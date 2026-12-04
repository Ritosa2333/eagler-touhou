export declare const CONTENT_SCHEMA: 'eagler-touhou/th075-content/1';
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
