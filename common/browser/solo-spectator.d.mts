interface RuntimeSource {
  game: string;
  canvas: HTMLCanvasElement;
  loader: string;
  core: unknown;
}
type Settings = {visibility:'off' | 'public'; title:string};
type Stage = {stage:number; difficulty:number; character:number; variant:number; mode:number; spell:number; section:number; phase:number};
type Listing = {id:string; game:string; title:string; username?:string; nickname:string; current:Stage|null; viewers:number};
type State = {role:'idle'|'connecting'|'publisher'|'viewer'; room:string|null; game:string|null; error:string|null;
  waitingForRun:boolean; title?:string; position:number; received:number; stage:number; current:Stage|null; paused:boolean; finished:boolean; buffering:boolean; followingLive:boolean; rate:number};
export interface SoloSpectator {
  settings():Promise<Settings>;
  configure(visibility:Settings['visibility'], title?:string):Promise<Settings>;
  list():Promise<Listing[]>;
  join(id:string):Promise<State>;
  state():State;
  subscribe(listener:(state:State)=>void):()=>void;
  pause():void;
  play():void;
  seek(frame:number):void;
  goLive():void;
  setRate(rate:number):void;
  leave():void;
}
export function createSoloSpectator(options:{
  accountRequest:(path:string, body?:Record<string, unknown>)=>Promise<unknown>;
  relayUrl:()=>string; createSocket?:(url:string)=>{
    readonly readyState:number;
    addEventListener<K extends keyof WebSocketEventMap>(type: K, listener:(event: WebSocketEventMap[K])=>void):void;
    close(code?:number, reason?:string):void;
    binaryType?:BinaryType; readonly bufferedAmount?:number; send(data:string|Uint8Array<ArrayBuffer>):void;
  };
}):{api:SoloSpectator;launch(source:RuntimeSource|null):Promise<void>};
declare global {
  interface Window {
    spectator?:SoloSpectator;
    eaglerSoloRuntime?:()=>RuntimeSource;
  }
}
