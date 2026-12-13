export type CompetitionGame = 'th03' | 'th075' | 'th09';
type GameSummary = {games: number; wins: number};
export type RoomAccountProfile = Readonly<{
    username: string;
    avatar?: string;
    competitions?: Partial<Record<CompetitionGame,GameSummary>>;
    th09?: GameSummary;
}>;
export type Competition = Readonly<{characterLabelPrefix:string;characters:number;stateId:number;frameMs:number;replayLimit:number;extension:string}>;
export const COMPETITIONS: Readonly<Record<CompetitionGame, Competition>>;
export const competitionGames: readonly CompetitionGame[];
export function isCompetition(game:unknown): game is CompetitionGame;
export function competitionForProduct(product:unknown): CompetitionGame | null;
export function validCharacters(game:unknown,characters:unknown): characters is [number,number];
export function competitionPath(game:CompetitionGame,path:string,internal?:boolean): string;
export type MatchResult = {version:1;game:CompetitionGame;start:number;frames:number;winner?:0|1;characters?:[number,number]};
export function normalizeMatch(game:unknown,value:unknown): MatchResult | null;
