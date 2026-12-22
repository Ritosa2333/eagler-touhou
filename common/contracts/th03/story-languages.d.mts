export interface StoryLanguage {readonly id:string;readonly locale:string;readonly title:string;readonly native:number;readonly path?:string}
export const storyLanguages: readonly StoryLanguage[];
export function availableStoryLanguages(paths: ReadonlySet<string>): StoryLanguage[];
export function assertStoryText(bytes: Uint8Array,locale:string): void;
export function roomDisplayLanguage(id:string,uiLocale:string): StoryLanguage;
