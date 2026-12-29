export declare function runtimeAssetNames(game: keyof typeof PRODUCT_GAMES, variant?: "normal" | "multiplayer", hasFile?: (path: string) => boolean): readonly string[];
export declare function sdlProgramFiles(game: keyof typeof PRODUCT_GAMES, hasFile?: (path: string) => boolean): {loader: string; wasm: string; symbols: string};
export declare const HOST_PROTOCOL = "eagler-touhou/1";
export declare const PRODUCT_FEATURE_POLICY: Readonly<{
    readonly thprac: Readonly<{
        runtimeRelease: true;
        hostManifestFeature: true;
        hostSurface: "features.thprac";
        hostValueSource: "server-request-and-runtime";
    }>;
    readonly languages: Readonly<{
        runtimeRelease: true;
        hostManifestFeature: false;
        hostSurface: "languages + languageOptions";
        hostValueSource: "language-catalog";
    }>;
    readonly focusHitbox: Readonly<{
        runtimeRelease: true;
        hostManifestFeature: true;
        hostSurface: "features.focusHitbox";
        hostValueSource: "runtime-release";
    }>;
}>;
export type ProductFeatureId = keyof typeof PRODUCT_FEATURE_POLICY;
export declare const PRODUCT_FEATURE_IDS: readonly ("focusHitbox" | "languages" | "thprac")[];
export type HostRuntimeFeatureId = {
    [K in ProductFeatureId]: (typeof PRODUCT_FEATURE_POLICY)[K]["hostManifestFeature"] extends true ? K : never;
}[ProductFeatureId];
export declare const HOST_RUNTIME_FEATURE_IDS: readonly HostRuntimeFeatureId[];
export type HostRuntimeFeatures = Readonly<Partial<Record<HostRuntimeFeatureId, boolean>>>;
export declare function isHostRuntimeFeatureId(value: string): value is HostRuntimeFeatureId;
export declare function languagePriority(id: string): number;
export interface TouchFunction {
    readonly mode: "tap" | "hold";
    readonly label: string;
    readonly action?: "charge" | "freeze";
    readonly key: Readonly<{code: string; key: string; keyCode: number; location?: number}>;
}
export declare const PRODUCT_GAMES: Readonly<{
    th01: Readonly<{
        testOnly:true; number:'01';title:'東方靈異伝';subtitle:'Highly Responsive to Prayers';cardArtwork:'th01-card.webp';
        storage:Readonly<{saveRoot:'/savesth01';scoreFile:'scores.dat';configFiles:readonly string[]}>;
        runtime:'./runtime/th01/th01.html';runtimeFileLayout:'directory';runtimeFileTree:true;runtimeAssets:readonly string[];requiredShared:readonly string[];
        dataProvider:'retail-memory';runtimeResourceTransport:'resources';
        package:Readonly<{dataFileId:'game-data';dataTarget:'/th01.data';musicSourceDirectories:Readonly<{ogg:'music'}>;musicMounts:Readonly<{ogg:'/bgm/akyu'}>}>;
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:'runtime-selection';embeddedOgg:true;sources:readonly ['original','akyu']}>;
        touchFire:Readonly<{mode:'held-key';labelKey:'touch.actionHold';key:Readonly<{code:'KeyZ';key:'z';keyCode:90}>}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string}>;
        replay:Readonly<{prefix:'th01';extensions:readonly string[];naming:'filename'}>;
        multiplayerRuntime:'./runtime/th01/multiplayer/th01.html';
        multiplayer:Readonly<{titleKey:'game.title.th01mp';gameplay:'cooperative';playerCounts:readonly [2,3];difficulties:readonly string[];loadouts:readonly MultiplayerLoadoutConfig[];peerTransportGlobal:'__th01PeerTransport';relaySourceEnvelope:true;spectator:true;titleRoomEntry:false;preflightWithoutRoom:true;challengeMode:false;inputTiming:Readonly<{rollbackLimit:8;sendPredictionLimit:8;rollbackDefault:true;runtimeTiming:true}>}>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th02: Readonly<{
        testOnly:true; practiceUI:'browser'; number:'02';title:'東方封魔録';subtitle:'the Story of Eastern Wonderland';cardArtwork:'th02-card.webp';
        builtinLanguages:readonly Readonly<{id:string;title:string;pack:null}>[];
        storage:Readonly<{saveRoot:'/soew/save';scoreFile:'soew-native-scores.dat';configFiles:readonly string[]}>;dataLayout:string;
        runtime:'./runtime/th02/th02.html';runtimeFileLayout:'directory';runtimeFileTree:true;runtimeAssets:readonly string[];requiredShared:readonly string[];
        dataProvider:'retail-memory';runtimeResourceTransport:'resources';
        package:Readonly<{dataFileId:'game-data';dataTarget:'/th02.data';musicSourceDirectories:Readonly<{ogg:'music'}>;musicMounts:Readonly<{ogg:'/bgm/akyu'}>}>;
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:'runtime-selection';embeddedOgg:true;onDemandOgg:true;sources:readonly ['original','akyu']}>;
        touchFire:Readonly<{mode:'toggle';labelKey:'touch.tapToggle'}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string}>;
        replay:Readonly<{prefix:'th02';extensions:readonly string[];naming:'filename'}>;
        multiplayerRuntime:'./runtime/th02/multiplayer/th02.html';
        multiplayer:Readonly<{titleKey:'game.title.th02mp';gameplay:'cooperative';playerCounts:readonly [2,3];difficulties:readonly string[];loadouts:readonly MultiplayerLoadoutConfig[];peerTransportGlobal:'__th02PeerTransport';initialStock: InitialStock;relaySourceEnvelope:true;spectator:true;titleRoomEntry:false;preflightWithoutRoom:true;challengeMode:true;challengeKeepBullets:true;inputTiming:Readonly<{rollbackLimit:6;sendPredictionLimit:6;rollbackDefault:true;runtimeTiming:true}>}>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th03: Readonly<{
        touchFunction: TouchFunction;
        testOnly:true; buildOptIn:true; number:'03';title:'東方夢時空';subtitle:'Phantasmagoria of Dim.Dream';cardArtwork:'th03-card.webp';
        storage:Readonly<{saveRoot:'/savesth03';scoreFile:'YUME.NEM';configFiles:readonly string[]}>;dataLayout:string;
        runtime:'./runtime/th03/th03.html';runtimeFileLayout:'directory';runtimeFileTree:true;runtimeAssets:readonly string[];requiredShared:readonly string[];
        dataProvider:'retail-memory';runtimeResourceTransport:'resources';
        package:Readonly<{dataFileId:'game-data';dataTarget:'/th03.data';musicSourceDirectories:Readonly<{ogg:'music'}>;musicMounts:Readonly<{ogg:'/bgm/akyu'}>}>;
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:'runtime-selection';embeddedOgg:true;sources:readonly ['original','akyu']}>;
        touchFire:Readonly<{mode:'toggle';labelKey:'touch.tapToggle'}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string}>;
        replay:Readonly<{prefix:'th03';extensions:readonly string[];naming:'filename'}>;
        multiplayerRuntime:'./runtime/th03/multiplayer/th03.html';
        multiplayer:Readonly<{titleKey:'game.title.th03mp';gameplay:'versus';inGameSelection:true;playerCounts:readonly [2];difficulties:readonly string[];loadouts:readonly MultiplayerLoadoutConfig[];peerTransportGlobal:'__th03PeerTransport';relaySourceEnvelope:true;spectator:true;titleRoomEntry:false;preflightWithoutRoom:true;challengeMode:false;inputTiming:Readonly<{rollbackLimit:12;sendPredictionLimit:6;rollbackDefault:true;runtimeTiming:true}>}>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th04: Readonly<{
        testOnly:true; practiceUI:'browser'; number:'04';title:'東方幻想郷';subtitle:'Lotus Land Story';cardArtwork:'th04-card.webp';
        storage:Readonly<{saveRoot:'/savesth04';scoreFile:'GENSOU.SCR';configFiles:readonly string[]}>;
        runtime:'./runtime/th04/th04.html';runtimeFileLayout:'directory';runtimeFileTree:true;runtimeAssets:readonly string[];requiredShared:readonly string[];
        dataProvider:'retail-memory';runtimeResourceTransport:'resources';
        package:Readonly<{dataFileId:'game-data';dataTarget:'/th04.data';musicSourceDirectories:Readonly<{ogg:'music'}>;musicMounts:Readonly<{ogg:'/bgm/akyu'}>}>;
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:'runtime-selection';embeddedOgg:true;sources:readonly ['original','akyu']}>;
        touchFire:Readonly<{mode:'toggle';labelKey:'touch.tapToggle'}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string}>;
        replay:Readonly<{prefix:'th04';extensions:readonly string[];naming:'filename'}>;
        multiplayerRuntime:'./runtime/th04/multiplayer/th04.html';
        multiplayer:Readonly<{titleKey:'game.title.th04mp';gameplay:'cooperative';playerCounts:readonly [2,3];difficulties:readonly string[];loadouts:readonly MultiplayerLoadoutConfig[];peerTransportGlobal:'__th04PeerTransport'; initialStock: InitialStock;relaySourceEnvelope:true;spectator:true;titleRoomEntry:false;preflightWithoutRoom:true;challengeMode:true;inputTiming:Readonly<{rollbackLimit:12;sendPredictionLimit:6;rollbackDefault:true;runtimeTiming:true}>}>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th05: Readonly<{
        testOnly: false; number: "05"; title: "東方怪綺談"; subtitle: "Mystic Square"; cardArtwork: "th05-card.webp";
        storage: Readonly<{saveRoot: "/savesth05"; scoreFile: "score.dat"; configFiles: readonly string[]}>;
        multiplayerRuntime: "./runtime/th05/multiplayer/th05.html";
        multiplayer: Readonly<MultiplayerProductConfig>;
        runtime: "./runtime/th05/th05.html"; runtimeFileLayout: "directory"; dataProvider: "retail-memory"; runtimeResourceTransport: "resources";
        requiredShared: readonly string[]; runtimeAssets: readonly string[];
        musicCapabilities: Readonly<{midi: false}>; musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"; sources: readonly ["original", "akyu"]}>;
        thpracRuntime: Readonly<{session: "native"}>;
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: false; sourceRepository: "https://github.com/Goan114/uth05win-vibe"}>;
        package: Readonly<{dataFileId: "game-data"; dataTarget: "/th05.data"; rawDataImport: Readonly<{fileNames: readonly string[]}>;
            musicSourceDirectories: Readonly<{ogg: "music"}>; musicMounts: Readonly<{ogg: "/music"}>}>;
        replay: Readonly<{prefix: "th05"; slotPrefix: "replay"; slots: 100; extensions: readonly ["rpy"]}>; features: Readonly<{thprac: true; languages: true; focusHitbox: true}>;
    }>;
    hsob: Readonly<{
        touchFunction: TouchFunction;
        testOnly: true; importOnly: true; number: "HSOB"; title: "東方真珠島"; subtitle: "Hollow Song of Birds"; cardArtwork: "hsob-card.webp";
        storage: Readonly<{saveRoot: "/savehsob"; scoreFile: "Package_common_SaveData.dat"; configFiles: readonly string[]}>;
        runtime: "./runtime/hsob/hsob.html"; runtimeFileLayout: "directory"; dataProvider: "retail-memory"; runtimeResourceTransport: "resources";
        requiredShared: readonly string[]; runtimeAssets: readonly string[];
        musicCapabilities: Readonly<{midi: false}>; musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"}>;
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: false; sourceRepository: "https://github.com/Ritosa2333/ph3-modern"}>;
        package: Readonly<{dataFileId: "game-data"; dataTarget: "/hsob.data"; musicSourceDirectories: Readonly<{ogg: "music"}>; musicMounts: Readonly<{ogg: "/game/script/th_hsob/music"}>}>;
        replay: Readonly<{prefix: "Main_replay"; extensions: readonly ["dat"]}>;
        features: Readonly<{thprac: false; languages: false; focusHitbox: false}>;
    }>;
    thsss: Readonly<{
        testOnly: true; number: "SSS"; title: "東方夏夜祭"; subtitle: "Shining Shooting Star"; cardArtwork: "thsss-card.webp";
        storage: Readonly<{saveRoot: "/savesthsss"; scoreFile: "Score.dat"; configFiles: readonly string[]}>;
        runtime: "./runtime/thsss/thsss.html"; runtimeFileLayout: "directory"; dataProvider: "retail-memory"; runtimeResourceTransport: "resources";
        requiredShared: readonly string[]; runtimeAssets: readonly string[];
        musicCapabilities: Readonly<{midi: false}>; musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"}>;
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: true; sourceRepository: "https://github.com/sblzdddd/THSSS-WASM"}>;
        package: Readonly<{dataFileId: "game-data"; dataTarget: "/thsss.dat"; rawDataImport: Readonly<{fileNames: readonly string[]}>; musicSourceDirectories: Readonly<{ogg: "BGM"}>; musicMounts: Readonly<{ogg: "/BGM"}>}>;
        replay: Readonly<{prefix: "thSSS"; extensions: readonly ["rpy", "trpy"]}>;
        thpracRuntime: Readonly<{session: "native"}>;
        features: Readonly<{thprac: true; languages: false; focusHitbox: false}>;
    }>;
    th06: Readonly<{
        readonly archiveFormat: "PBG3";
        cardArtwork: "th06-card.webp";
        number: "06";
        title: "東方紅魔郷";
        subtitle: "the Embodiment of Scarlet Devil";
        storage: Readonly<{
            saveRoot: "/savesth06";
            scoreFile: "score.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th06/th06.html";
        musicCapabilities: Readonly<{
            midi: true;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "midi-sentinel";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th06";
        }>;
        runtimeFileLayout: "directory"; runtimeAssets: readonly string[];
        dataProvider: "original-files";

        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/紅魔郷CM.DAT";
            musicSourceDirectories: Readonly<{
                wav: "bgm";
                ogg: "bgm";
            }>;
            musicMounts: Readonly<{
                wav: "/bgm";
                ogg: "/bgm";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th6";
        }>;
        multiplayerRuntime: "./runtime/th06/multiplayer/th06.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th06mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly (Readonly<{
                labelKey: "multiplayer.loadout.reimuA";
                glyph: "霊";
                character: 0;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuB";
                glyph: "霊";
                character: 0;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaA";
                glyph: "魔";
                character: 1;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaB";
                glyph: "魔";
                character: 1;
                shot: 1;
            }>)[];
            peerTransportGlobal: "__th06PeerTransport";
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: true;
        }>;
    }>;
    th07: Readonly<{
        readonly archiveFormat: "PBG4";
        cardArtwork: "th07-card.webp";
        cardPresentation: Readonly<{
            positionPercent: 58;
            artBrightness: 0.42;
            artSaturation: 0.62;
            glowBrightness: 0.8;
            glowSaturation: 0.88;
        }>;
        number: "07";
        title: "東方妖々夢";
        subtitle: "Perfect Cherry Blossom";
        storage: Readonly<{
            saveRoot: "/savesth07";
            scoreFile: "score.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th07/th07.html";
        musicCapabilities: Readonly<{
            midi: true;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "midi-sentinel";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th07";
        }>;
        runtimeFileLayout: "directory"; runtimeAssets: readonly string[];
        dataProvider: "original-files";

        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th07.dat";
            musicSourceDirectories: Readonly<{
                wav: ".";
                ogg: "bgm-ogg";
            }>;
            musicMounts: Readonly<{
                wav: "/";
                ogg: "/bgm-ogg";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th7";
        }>;
        multiplayerRuntime: "./runtime/th07/multiplayer/th07.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th07mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly (Readonly<{
                labelKey: "multiplayer.loadout.reimuA";
                glyph: "霊";
                character: 0;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuB";
                glyph: "霊";
                character: 0;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaA";
                glyph: "魔";
                character: 1;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaB";
                glyph: "魔";
                character: 1;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.sakuyaA";
                glyph: "咲";
                character: 2;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.sakuyaB";
                glyph: "咲";
                character: 2;
                shot: 1;
            }>)[];
            peerTransportGlobal: "__th07PeerTransport";
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th075: Readonly<{
        number: "07.5"; title: "東方萃夢想"; subtitle: "Immaterial and Missing Power"; cardArtwork: "th075-card.webp";
        storage: Readonly<{saveRoot:"/savesth075";scoreFile:"score.dat";configFiles:readonly string[]}>;
        runtime: "./runtime/th075/th075.html"; inputProfile: "fighting";
        touchMovementModes: readonly ["joystick", "joystick-free"];
        touchActions: Readonly<{
            fire: Readonly<{label:"A";descriptionKey:"touch.fighting.light";bit:1;code:"KeyZ";key:"z";keyCode:90}>;
            bomb: Readonly<{label:"C";descriptionKey:"touch.fighting.projectile";bit:4;code:"KeyC";key:"c";keyCode:67}>;
            focus: Readonly<{label:"B";descriptionKey:"touch.fighting.heavy";bit:2;code:"KeyX";key:"x";keyCode:88}>;
            function: Readonly<{label:"D";descriptionKey:"touch.fighting.dash";bit:8;code:"KeyV";key:"v";keyCode:86}>;
        }>;
        touchFire: Readonly<{mode:"held-key";labelKey:"touch.actionHold";key:Readonly<{code:"KeyZ";key:"z";keyCode:90}>}>;
        musicCapabilities: Readonly<{midi:false}>;
        musicRuntime: Readonly<{localOggConfigureMode:"runtime-selection";requiresCompleteOgg:true;progressiveMultiplayer:true;startupTracks:readonly ['sys00_op.ogg','00a.ogg']}>;
        support: Readonly<{highRefreshRate:false;sourceRepository:"https://github.com/Goan114/th075"}>;
        runtimeFileLayout: "directory"; requiredShared: readonly string[]; runtimeAssets: readonly string[]; dataProvider: "retail-memory";
        package: Readonly<{dataFileId:"game-data";dataTarget:"/th075.data";maxImportBytes:number;musicSourceDirectories:Readonly<{ogg:"music"}>;musicMounts:Readonly<{ogg:"/music"}>}>;
        replay: Readonly<{prefix:"th075";extensions:readonly string[];naming:"filename"}>;
        multiplayerRuntime: "./runtime/th075/multiplayer/th075.html";
        multiplayer: Readonly<MultiplayerProductConfig>;
        features: Readonly<{thprac:false;languages:true;focusHitbox:false}>;
    }>;
    th08: Readonly<{
        sdlProgram: Readonly<{stem: string; previous: string}>;
        readonly archiveFormat: "PBGZ";
        thpracExtraFunctionKeys: readonly ["U"];
        cardArtwork: "th08-card.webp";
        number: "08";
        title: "東方永夜抄";
        subtitle: "Imperishable Night";
        storage: Readonly<{
            saveRoot: "/savesth08";
            scoreFile: "score.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th08/th08.html";
        musicCapabilities: Readonly<{
            midi: true;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "midi-sentinel";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th08";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th08.data";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "bgm-ogg";
            }>;
            musicMounts: Readonly<{
                ogg: "/bgm-ogg";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th8";
        }>;
        multiplayerRuntime: "./runtime/th08/multiplayer/th08.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th08mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{
                rollbackLimit: 8;
                sendPredictionLimit: 8;
                measuredStartup: true;
            }>;
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly (Readonly<{
                labelKey: "multiplayer.loadout.th08.reimuYukari";
                glyph: "霊";
                character: 0;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.marisaAlice";
                glyph: "魔";
                character: 1;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.sakuyaRemilia";
                glyph: "咲";
                character: 2;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.youmuYuyuko";
                glyph: "妖";
                character: 3;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.reimu";
                glyph: "霊";
                character: 4;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.yukari";
                glyph: "紫";
                character: 5;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.marisa";
                glyph: "魔";
                character: 6;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.alice";
                glyph: "愛";
                character: 7;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.sakuya";
                glyph: "咲";
                character: 8;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.remilia";
                glyph: "蕾";
                character: 9;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.youmu";
                glyph: "妖";
                character: 10;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.th08.yuyuko";
                glyph: "幽";
                character: 11;
                shot: 0;
            }>)[];
            peerTransportGlobal: "__th08PeerTransport"; waitOnInputLoss: true;
            preflightWithoutRoom: true;
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th09: Readonly<{
        readonly archiveFormat: "PBGZ-extended";
        cardArtwork: "th09-card.webp";
        number: "09";
        title: "東方花映塚";
        subtitle: "Phantasmagoria of Flower View";
        storage: Readonly<{
            saveRoot: "/savesth09";
            scoreFile: "score.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th09/th09.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            readonly mode: "held-key";
            readonly labelKey: "touch.holdFireCharge";
            readonly key: Readonly<{
                code: "KeyZ";
                key: "z";
                keyCode: 90;
            }>;
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th09";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th09.data";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "music";
            }>;
            musicMounts: Readonly<{
                ogg: "/music";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th9";
        }>;
        multiplayerRuntime: "./runtime/th09/th09.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th09mp";
            gameplay: "versus";
            inGameSelection: true;
            inputTiming: Readonly<{
                rollbackLimit: 8;
                measuredStartup: true;
                manualDelayLimit: 9;
            }>;
            playerCounts: readonly [2];
            difficulties: readonly string[];
            loadouts: readonly Readonly<{
                labelKey: `multiplayer.loadout.th09_${number}`;
                glyph: string;
                character: number;
                shot: 0;
            }>[];
            peerTransportGlobal: "__th09PeerTransport"; waitOnInputLoss: true; nativeUdp: true; manualRouteConfirmation: true;
            nativeProtocols: Readonly<Record<number, string>>;
            spectator: true;
            titleRoomEntry: true;
        }>;
        features: Readonly<{
            thprac: false;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th10: Readonly<{
        sdlProgram: Readonly<{stem: string; previous: string}>;
        readonly archiveFormat: "THA1-early";
        cardArtwork: "th10-card.webp";
        number: "10";
        title: "東方風神録";
        subtitle: "Mountain of Faith";
        storage: Readonly<{
            saveRoot: "/savesth10";
            scoreFile: "scoreth10.dat";
            configFiles: readonly string[];
            hintFiles: readonly string[];
        }>;
        display: Readonly<{
            faithBar: true;
        }>;
        runtime: "./runtime/th10/th10.html";
        thpracExtraFunctionKeys: readonly ["U"];
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "midi-sentinel";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th10";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th10.data";
            rawDataImport: Readonly<{ fileNames: readonly string[] }>;
            musicSourceDirectories: Readonly<{
                ogg: "bgm-ogg";
            }>;
            musicMounts: Readonly<{
                ogg: "/bgm-ogg";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th10";
        }>;
        multiplayerRuntime: "./runtime/th10/multiplayer/th10.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th10mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{
                rollbackLimit: 12;
                measuredStartup: true;
            }>;
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly (Readonly<{
                labelKey: "multiplayer.loadout.reimuA";
                glyph: "霊";
                character: 0;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuB";
                glyph: "霊";
                character: 0;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaA";
                glyph: "魔";
                character: 1;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaB";
                glyph: "魔";
                character: 1;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuC";
                glyph: "霊";
                character: 0;
                shot: 2;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaC";
                glyph: "魔";
                character: 1;
                shot: 2;
            }>)[];
            peerTransportGlobal: "__th10PeerTransport"; waitOnInputLoss: true; nativeUdp: true; nativeTag: "th10";
            nativeProtocols: Readonly<Record<number, string>>;
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th11: Readonly<{
        readonly archiveFormat: "THA1-early";
        touchFunction: TouchFunction;
        number: "11";
        title: "東方地霊殿";
        subtitle: "Subterranean Animism";
        cardArtwork: "th11-card.webp";
        storage: Readonly<{
            saveRoot: "/savesth11";
            scoreFile: "scoreth11.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th11/th11.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: false;
            sourceRepository: "https://github.com/YomotsuHisami/th11";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th11.dat";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "music";
            }>;
            musicMounts: Readonly<{
                ogg: "/music";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th11";
        }>;
        multiplayerRuntime: "./runtime/th11/multiplayer/th11.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th11mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{
                rollbackLimit: 12;
                sendPredictionLimit: 12;
                measuredStartup: true;
                manualDelayLimit: 9;
            }>;
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly (Readonly<{
                labelKey: "multiplayer.loadout.reimuA";
                glyph: "霊";
                character: 0;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuB";
                glyph: "霊";
                character: 0;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaA";
                glyph: "魔";
                character: 1;
                shot: 0;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaB";
                glyph: "魔";
                character: 1;
                shot: 1;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.reimuC";
                glyph: "霊";
                character: 0;
                shot: 2;
            }> | Readonly<{
                labelKey: "multiplayer.loadout.marisaC";
                glyph: "魔";
                character: 1;
                shot: 2;
            }>)[];
            peerTransportGlobal: "__th11PeerTransport"; waitOnInputLoss: true;
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th12: Readonly<{
        readonly archiveFormat: "THA1-short";
        number: "12";
        renderScales: readonly [1, 2];
        title: "東方星蓮船";
        subtitle: "Undefined Fantastic Object";
        cardArtwork: "th12-card.webp";
        storage: Readonly<{
            saveRoot: "/savesth12";
            scoreFile: "scoreth12.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th12/th12.html";
        runtimeFileLayout: "directory";
        runtimeAssets: readonly string[];
        requiredShared: readonly string[];
        dataProvider: "retail-memory";
        runtimeResourceTransport: "resources";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th12.data";
            nativePreparedArchive: Readonly<{name: string; bytes: number; sha256: string; layout: string}>;
            nativeArchive: Readonly<{path: string; bytes: number; sha256: string}>;
            musicSourceDirectories: Readonly<{
                ogg: "music";
            }>;
            musicMounts: Readonly<{
                ogg: "/music";
            }>;
        }>;
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            mode: "toggle";
            labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/Tweet-META/th12";
        }>;
        replay: Readonly<{
            prefix: "th12";
        }>;
        multiplayerRuntime: "./runtime/th12/multiplayer/th12.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th12mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{rollbackLimit: 12; sendPredictionLimit: 12; measuredStartup: true; manualDelayLimit: 9}>;
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly MultiplayerLoadoutConfig[];
            peerTransportGlobal: "__th12PeerTransport"; nativeTag: "th12mp";
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th128: Readonly<{
        readonly archiveFormat: "THA1-medium";
        touchFunction: TouchFunction;
        testOnly: true; importOnly: true;
        number: "12.8"; title: "妖精大戦争"; subtitle: "東方三月精"; cardArtwork: "th128.jpg";
        storage: Readonly<{saveRoot: "/savesth128"; scoreFile: "scoreth128.dat"; scoreReadOnly: true; configFiles: readonly string[]}>;
        runtime: "./runtime/th128/th128.html"; runtimeFileLayout: "directory"; runtimeFileTree: true; runtimeAssets: readonly string[];
        multiplayerRuntime: "./runtime/th128/multiplayer/th128.html";
        multiplayerRuntimeAssets: readonly string[];
        multiplayer: Readonly<MultiplayerProductConfig & {gameplay: "cooperative"; titleRoomEntry: false; spectator: true; challengeMode: true}>;
        requiredShared: readonly string[]; dataProvider: "retail-memory"; runtimeResourceTransport: "resources";
        package: Readonly<{dataFileId: "game-data"; dataTarget: "/th128.dat"; musicSourceDirectories: Readonly<{ogg: "music/ogg"}>; musicMounts: Readonly<{ogg: "/music"}>}>;
        musicCapabilities: Readonly<{midi: false}>;
        musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"; requiresCompleteOgg: true}>;
        localLanguageOptions: readonly Readonly<{id: "lang_zh-hans"; title: "简体中文"; pack: null}>[];
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: true}>;
        replay: Readonly<{prefix: "th128"; slotPrefix: "th128_"; slots: 25; extensions: readonly ["rpy"]}>;
        features: Readonly<{thprac: true; languages: false; focusHitbox: false}>;
    }>;
    th13: Readonly<{
        readonly archiveFormat: "THA1-long";
        touchFunction: TouchFunction;
        practiceUI: "browser";
        testOnly: true;
        buildOptIn: true;
        number: "13";
        title: "東方神霊廟";
        subtitle: "Ten Desires";
        cardArtwork: "th13-card.webp";
        storage: Readonly<{
            saveRoot: "/savesth13";
            scoreFile: "scoreth13.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th13/th13.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: false;
            sourceRepository: "https://github.com/AgentMystia/th13";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th13.data";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "bgm-ogg";
            }>;
            musicMounts: Readonly<{
                ogg: "/assets";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th13";
        }>;
        multiplayerRuntime: "./runtime/th13/multiplayer/th13.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th13mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{
                fixedPrediction: true;
                rollbackLimit: 12;
                sendPredictionLimit: 12;
                measuredStartup: true;
                manualDelayLimit: 9;
            }>;
            playerCounts: readonly [2, 3];
            difficulties: readonly ["Easy", "Normal", "Hard", "Lunatic", "Extra"];
            loadouts: readonly {
                labelKey: string;
                glyph: string;
                character: number;
                shot: number;
            }[];
            peerTransportGlobal: "__th13PeerTransport"; nativeTag: "th13mp";
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th14: Readonly<{
        number: "14"; title: "東方輝針城"; subtitle: "Double Dealing Character"; cardArtwork: "th14-card.jpg";
        runtime: "./runtime/th14/th14.html"; runtimeFileLayout: "directory"; dataProvider: "retail-memory";
        storage: Readonly<{saveRoot: "/savesth14"; scoreFile: "scoreth14.dat"; configFiles: readonly string[]}>;
        runtimeAssets: readonly string[]; requiredShared: readonly string[];
        musicCapabilities: Readonly<{midi: false}>;
        musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"}>;
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: false; sourceRepository: string}>;
        package: Readonly<{dataFileId:"game-data";dataTarget:"/th14.dat";rawDataImport:Readonly<{fileNames:readonly string[]}>;
            musicSourceDirectories:Readonly<{ogg:"music"}>;musicMounts:Readonly<{ogg:"/music"}>}>;
        replay: Readonly<{prefix: "th14"}>;
        multiplayerRuntime: "./runtime/th14/multiplayer/th14.html";
        multiplayer: Readonly<{titleKey:"game.title.th14mp";gameplay:"cooperative";challengeKeepBullets:true;
            playerCounts:readonly [2,3];difficulties:readonly ["Easy","Normal","Hard","Lunatic","Extra"];
            loadouts:ReadonlyArray<Readonly<{labelKey:string;glyph:string;character:number;shot:number}>>;
            peerTransportGlobal:"__th14PeerTransport"; nativeTag: "th14mp"; spectatorReplayPrefix: "th14mp";spectator:true;titleRoomEntry:false;
            inputTiming:Readonly<{rollbackLimit:12;sendPredictionLimit:12;manualDelayLimit:9}>}>;
        thpracRuntime: Readonly<{session: "native"}>;
        thpracExtraFunctionKeys: readonly ["U"];
        features: Readonly<{thprac:true;languages:true;focusHitbox:false}>;
    }>;
    th143: Readonly<{
        testOnly: true;
        scoreMatrix: Readonly<{rowLabel: string; columns: readonly Readonly<{value: number; label: string}>[]; rows: readonly Readonly<{value: number; label: string; columns: readonly number[]}>[]}>;
        number: "14.3"; title: "弾幕アマノジャク"; subtitle: "Impossible Spell Card"; cardArtwork: "th143-card.webp";
        storage: Readonly<{saveRoot: "/savesth143"; scoreFile: "scoreth143.dat"; configFiles: readonly string[]}>;
        runtime: "./runtime/th143/th143.html"; runtimeFileLayout: "directory"; runtimeFileTree: true; runtimeAssets: readonly string[];
        requiredShared: readonly string[]; dataProvider: "retail-memory"; runtimeResourceTransport: "resources";
        package: Readonly<{dataFileId: "game-data"; dataTarget: "/th143.dat"; rawDataImport: Readonly<{fileNames: readonly string[]}>; musicSourceDirectories: Readonly<{ogg: "music"}>; musicMounts: Readonly<{ogg: "/music"}>}>;
        musicCapabilities: Readonly<{midi: false}>;
        musicRuntime: Readonly<{localOggConfigureMode: "runtime-selection"; startupTracks: readonly string[]}>;
        touchFire: Readonly<{mode: "toggle"; labelKey: "touch.tapToggle"}>;
        support: Readonly<{highRefreshRate: false}>;
        replay: Readonly<{prefix: "th143"; slotPrefix: "th143_"; slots: 25; extensions: readonly ["rpy", "rpyx"]}>;
        thpracRuntime: Readonly<{session: "native"}>;
        features: Readonly<{thprac: true; languages: false; focusHitbox: false}>;
    }>;
    th15: Readonly<{
        number: "15";
        renderScales: readonly [2, 1];
        title: "東方紺珠伝";
        subtitle: "Legacy of Lunatic Kingdom";
        cardArtwork: "th15-card.webp";
        storage: Readonly<{
            saveRoot: "/savesth15";
            scoreFile: "scoreth15.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th15/th15.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        thpracExtraFunctionKeys: readonly ["U"];
        support: Readonly<{
            highRefreshRate: true;
            sourceRepository: "https://github.com/YomotsuHisami/th15";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th15.dat";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "music";
            }>;
            musicMounts: Readonly<{
                ogg: "/music";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th15";
        }>;
        multiplayerRuntime: "./runtime/th15/multiplayer/th15.html";
        multiplayer: Readonly<{
            titleKey: "game.title.th15mp";
            challengeKeepBullets: true;
            gameplay: "cooperative";
            inputTiming: Readonly<{
                rollbackLimit: 12;
                sendPredictionLimit: 12;
                rollbackDefault: false;
                measuredStartup: true;
                manualDelayLimit: 9;
            }>;
            playerCounts: readonly [2, 3];
            difficulties: readonly string[];
            loadouts: readonly Readonly<{
                labelKey: `multiplayer.loadout.th15_${string}`;
                glyph: string;
                character: number;
                shot: 0;
            }>[];
            peerTransportGlobal: "__th15PeerTransport"; waitOnInputLoss: true; chapterReward:true; nativeTag: "th15mp"; spectatorReplayPrefix: "th15mp";
            spectator: true;
            titleRoomEntry: false;
        }>;
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th16: Readonly<{
        touchFunction: TouchFunction;
        testOnly: true; buildOptIn: true;
        number: "16"; title: "東方天空璋"; subtitle: "Hidden Star in Four Seasons";
        scoreLoadouts: readonly Readonly<Pick<MultiplayerLoadoutConfig, 'character' | 'shot' | 'labelKey'>>[];
        storage: Readonly<{saveRoot:"/savesth16";scoreFile:"scoreth16.dat";configFiles:readonly string[]}>;
        runtime:"./runtime/th16/th16.html";runtimeFileLayout:"directory";dataProvider:"retail-memory";
        requiredShared:readonly string[];runtimeAssets:readonly string[];
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:"runtime-selection"}>;
        touchFire:Readonly<{mode:"toggle";labelKey:"touch.tapToggle"}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string;adaptationNotice:"early-test"}>;
        package:Readonly<{dataFileId:"game-data";dataTarget:"/th16.dat";musicSourceDirectories:Readonly<{ogg:"bgm-ogg"}>;musicMounts:Readonly<{ogg:"/bgm-ogg"}>;rawDataImport:Readonly<{fileNames:readonly string[]}>}>;
        replay:Readonly<{prefix:"th16"}>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th17: Readonly<{
        number: "17";
        title: "東方鬼形獣";
        subtitle: "Wily Beast and Weakest Creature";
        cardArtwork: "th17-card.webp";
        renderScales: readonly [2, 1];
        thpracRuntime: Readonly<{session: "native"}>;
        storage: Readonly<{
            saveRoot: "/savesth17";
            scoreFile: "scoreth17.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th17/th17.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            mode: "toggle";
            labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: false;
            sourceRepository: "https://github.com/Goan114/eagler-touhou";
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly ["/msgothic.ttc", "/unifont.otf"];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th17.dat";
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
            musicSourceDirectories: Readonly<{
                ogg: "music";
            }>;
            musicMounts: Readonly<{
                ogg: "/music";
            }>;
        }>;
        replay: Readonly<{
            prefix: "th17";
        }>;
        multiplayerRuntime: "./runtime/th17/multiplayer/th17.html";
        multiplayer: Readonly<MultiplayerProductConfig>;
        thpracExtraFunctionKeys: readonly ["U"];
        features: Readonly<{
            thprac: true;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
    th19: Readonly<{
        touchFunction: TouchFunction;
        testOnly: true;
        number: "19"; title: "東方獣王園"; subtitle: "Unfinished Dream of All Living Ghost";
        storage: Readonly<{saveRoot:"/savesth19";scoreFile:"scoreth19.dat";configFiles:readonly string[]}>;
        runtime:"./runtime/th19/th19.html";runtimeFileLayout:"directory";dataProvider:"retail-memory";
        requiredShared:readonly string[];runtimeAssets:readonly string[];
        musicCapabilities:Readonly<{midi:false}>;musicRuntime:Readonly<{localOggConfigureMode:"runtime-selection"}>;
        touchFire:Readonly<{mode:"toggle";labelKey:"touch.tapToggle"}>;
        support:Readonly<{highRefreshRate:false;sourceRepository:string}>;
        package:Readonly<{dataFileId:"game-data";dataTarget:"/th19.dat";rawDataImport:Readonly<{fileNames:readonly string[]}>;musicSourceDirectories:Readonly<{ogg:"music"}>;musicMounts:Readonly<{ogg:"/music"}>}>;
        replay:Readonly<{prefix:"th19"}>;multiplayerRuntime:"./runtime/th19/multiplayer/th19.html";
        multiplayer:Readonly<MultiplayerProductConfig>;
        features:Readonly<{thprac:false;languages:false;focusHitbox:false}>;
    }>;
    th20: Readonly<{
        testOnly: true;
        number: "20";
        title: "東方錦上京";
        subtitle: "Fossilized Wonders";
        cardArtwork: "th20-card.webp";
        storage: Readonly<{
            saveRoot: "/savesth20";
            scoreFile: "scoreth20.dat";
            configFiles: readonly string[];
        }>;
        runtime: "./runtime/th20/th20.html";
        musicCapabilities: Readonly<{
            midi: false;
        }>;
        musicRuntime: Readonly<{
            localOggConfigureMode: "runtime-selection";
        }>;
        touchFire: Readonly<{
            readonly mode: "toggle";
            readonly labelKey: "touch.tapToggle";
        }>;
        support: Readonly<{
            highRefreshRate: false;
            sourceRepository: "https://github.com/Goan114/touhou20";
            credit: Readonly<{
                name: "ぃ尐懒猫ゞ";
                url: "https://space.bilibili.com/15669619";
            }>;
        }>;
        runtimeFileLayout: "directory";
        requiredShared: readonly string[];
        runtimeAssets: readonly string[];
        dataProvider: "retail-memory";
        package: Readonly<{
            dataFileId: "game-data";
            dataTarget: "/th20.data";
            musicSourceDirectories: Readonly<{
                ogg: "bgm-ogg";
            }>;
            musicMounts: Readonly<{
                ogg: "/bgm-ogg";
            }>;
            rawDataImport: Readonly<{
                fileNames: readonly string[];
            }>;
        }>;
        replay: Readonly<{
            prefix: "th20";
        }>;
        features: Readonly<{
            thprac: false;
            languages: true;
            focusHitbox: false;
        }>;
    }>;
}>;
export type GameId = keyof typeof PRODUCT_GAMES;
export type ProductGame = (typeof PRODUCT_GAMES)[GameId];
export type MultiplayerGameId = {
    [K in GameId]: (typeof PRODUCT_GAMES)[K] extends {
        readonly multiplayerRuntime: string;
    } ? K : never;
}[GameId];
export type MultiplayerProductId = `${MultiplayerGameId}mp`;
export type ProductId = GameId | MultiplayerProductId;
export interface MultiplayerLoadoutConfig {
    labelKey: string;
    glyph: string;
    character: number;
    shot: number;
    selection?: readonly Readonly<{value: number; labelKey: string}>[];
}
export interface MultiplayerInputTimingConfig {
    fixedPrediction?: boolean;
    fixedStartPrediction?: boolean;
    runtimeTiming?: boolean;
    rollbackDefault?: boolean;
    /** Zero permits confirmed input only: no prediction, rollback or hybrid mode. */
    rollbackLimit: number;
    sendPredictionLimit?: number;
    measuredStartup?: boolean;
    manualDelayLimit?: number;
}
export interface InitialStock {
    readonly spares: number;
    readonly bombs: number;
    readonly maxSpares: number;
    readonly maxBombs: number;
    readonly lockDuringChallenge?: boolean;
}
export interface MultiplayerProductConfig {
    challengeMode?: boolean;
    challengeKeepBullets?: boolean;
    relaySourceEnvelope?: boolean;
    spectator?: boolean;
    gameOwnsRoomSocket?: boolean;
    titleRoomEntry?: boolean;
    loadoutFields?: readonly Readonly<{labelKey: string; dependsOn?: readonly number[]}>[];
    titleKey: string;
    gameplay: "cooperative" | "versus" | "parallel";
    inGameSelection?: boolean;
    inGameCharacterSelection?: boolean;
    inputTiming?: Readonly<MultiplayerInputTimingConfig>;
    playerCounts: readonly (2 | 3)[];
    difficulties: readonly string[];
    loadouts: readonly MultiplayerLoadoutConfig[];
    peerTransportGlobal: string;
    spectatorStage?: Readonly<{
        marker: string;
        schema?: number;
        abi?: number;
        retainRun?: boolean;
        roots?: readonly number[];
        maxFrames?: number;
        useByteBudget?: boolean;
    }>;
    initialStock?: InitialStock;
    allowRelayFallback?: boolean;
    versusRules?: boolean;
    spectatorTimeline?: boolean | "confirmed-inputs";
    chapterReward?: boolean;
    freezeMotivation?: boolean;
    randomPalette?: boolean;
    pauseMenu?: 'launcher' | 'runtime';
    nativeUdp?: boolean;
    waitOnInputLoss?: boolean;
    nativeProtocols?: Readonly<Record<number, string>>;
    manualRouteConfirmation?: boolean;
    nativeTag?: string;
    spectatorReplayPrefix?: string;
}
/** Interpret the same product timing declaration at every shared boundary. */
export declare function multiplayerInputTimingPolicy(product: Pick<MultiplayerProductConfig, "inputTiming"> | null | undefined): {
    measuredStartup: boolean;
    rollback: boolean;
    manualDelayLimit: number;
    predictionLimit: number;
};
export declare const PRODUCT_IDS: readonly ProductId[];
export declare const DEFAULT_PRODUCT_ID: ProductId;
export declare const DEFAULT_MULTIPLAYER_PRODUCT_ID: MultiplayerProductId;
export declare function isGameId(value: string): value is GameId;
export declare function productRequiresImport(gameId: GameId): boolean;
export declare function productEnabledForBuild(productId: string, testBuild?: boolean): boolean;
export declare function isProductId(value: string): value is ProductId;
export declare function isMultiplayerProductId(productId: string): productId is MultiplayerProductId;
export declare function gameIdForProduct(productId: ProductId): GameId;
export declare function gameIdForProduct(productId: string): GameId | string;
export declare function multiplayerProductIdForGame(gameId: string): MultiplayerProductId | null;
export declare function multiplayerConfigForProduct(productId: string): MultiplayerProductConfig | null;
export declare function productFeatureAvailable(gameId: string, featureId: ProductFeatureId, hostFeatures?: HostRuntimeFeatures | null): boolean;
export declare function createLocalProductManifest(): {
    protocol: string;
    shared: {
        resourceMode: "hosted";
        testBuild: boolean;
    };
    games: {
        [k: string]: {
            cardArtwork: "th06-card.webp";
            number: "06";
            title: "東方紅魔郷";
            subtitle: "the Embodiment of Scarlet Devil";
            storage: Readonly<{
                saveRoot: "/savesth06";
                scoreFile: "score.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th06/th06.html";
            musicCapabilities: Readonly<{
                midi: true;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "midi-sentinel";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th06";
            }>;
            dataProvider: "emscripten-preload";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th06.data";
                musicSourceDirectories: Readonly<{
                    wav: "bgm";
                    ogg: "bgm";
                }>;
                musicMounts: Readonly<{
                    wav: "/bgm";
                    ogg: "/bgm";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th6";
            }>;
            multiplayerRuntime: "./runtime/th06/multiplayer/th06.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th06mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly (Readonly<{
                    labelKey: "multiplayer.loadout.reimuA";
                    glyph: "霊";
                    character: 0;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuB";
                    glyph: "霊";
                    character: 0;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaA";
                    glyph: "魔";
                    character: 1;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaB";
                    glyph: "魔";
                    character: 1;
                    shot: 1;
                }>)[];
                peerTransportGlobal: "__th06PeerTransport";
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: true;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            cardArtwork: "th07-card.webp";
            cardPresentation: Readonly<{
                positionPercent: 58;
                artBrightness: 0.42;
                artSaturation: 0.62;
                glowBrightness: 0.8;
                glowSaturation: 0.88;
            }>;
            number: "07";
            title: "東方妖々夢";
            subtitle: "Perfect Cherry Blossom";
            storage: Readonly<{
                saveRoot: "/savesth07";
                scoreFile: "score.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th07/th07.html";
            musicCapabilities: Readonly<{
                midi: true;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "midi-sentinel";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th07";
            }>;
            dataProvider: "emscripten-preload";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th07.data";
                musicSourceDirectories: Readonly<{
                    wav: ".";
                    ogg: "bgm-ogg";
                }>;
                musicMounts: Readonly<{
                    wav: "/";
                    ogg: "/bgm-ogg";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th7";
            }>;
            multiplayerRuntime: "./runtime/th07/multiplayer/th07.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th07mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly (Readonly<{
                    labelKey: "multiplayer.loadout.reimuA";
                    glyph: "霊";
                    character: 0;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuB";
                    glyph: "霊";
                    character: 0;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaA";
                    glyph: "魔";
                    character: 1;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaB";
                    glyph: "魔";
                    character: 1;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.sakuyaA";
                    glyph: "咲";
                    character: 2;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.sakuyaB";
                    glyph: "咲";
                    character: 2;
                    shot: 1;
                }>)[];
                peerTransportGlobal: "__th07PeerTransport";
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            thpracExtraFunctionKeys: readonly ["U"];
            cardArtwork: "th08-card.webp";
            number: "08";
            title: "東方永夜抄";
            subtitle: "Imperishable Night";
            storage: Readonly<{
                saveRoot: "/savesth08";
                scoreFile: "score.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th08/th08.html";
            musicCapabilities: Readonly<{
                midi: true;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "midi-sentinel";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th08";
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th08.data";
                rawDataImport: Readonly<{
                    fileNames: readonly string[];
                }>;
                musicSourceDirectories: Readonly<{
                    ogg: "bgm-ogg";
                }>;
                musicMounts: Readonly<{
                    ogg: "/bgm-ogg";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th8";
            }>;
            multiplayerRuntime: "./runtime/th08/multiplayer/th08.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th08mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                inputTiming: Readonly<{
                    rollbackLimit: 8;
                    sendPredictionLimit: 8;
                    measuredStartup: true;
                }>;
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly (Readonly<{
                    labelKey: "multiplayer.loadout.th08.reimuYukari";
                    glyph: "霊";
                    character: 0;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.marisaAlice";
                    glyph: "魔";
                    character: 1;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.sakuyaRemilia";
                    glyph: "咲";
                    character: 2;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.youmuYuyuko";
                    glyph: "妖";
                    character: 3;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.reimu";
                    glyph: "霊";
                    character: 4;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.yukari";
                    glyph: "紫";
                    character: 5;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.marisa";
                    glyph: "魔";
                    character: 6;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.alice";
                    glyph: "愛";
                    character: 7;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.sakuya";
                    glyph: "咲";
                    character: 8;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.remilia";
                    glyph: "蕾";
                    character: 9;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.youmu";
                    glyph: "妖";
                    character: 10;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.th08.yuyuko";
                    glyph: "幽";
                    character: 11;
                    shot: 0;
                }>)[];
                peerTransportGlobal: "__th08PeerTransport"; waitOnInputLoss: true;
                preflightWithoutRoom: true;
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            cardArtwork: "th09-card.webp";
            number: "09";
            title: "東方花映塚";
            subtitle: "Phantasmagoria of Flower View";
            storage: Readonly<{
                saveRoot: "/savesth09";
                scoreFile: "score.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th09/th09.html";
            musicCapabilities: Readonly<{
                midi: false;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "runtime-selection";
            }>;
            touchFire: Readonly<{
                readonly mode: "held-key";
                readonly labelKey: "touch.holdFireCharge";
                readonly key: Readonly<{
                    code: "KeyZ";
                    key: "z";
                    keyCode: 90;
                }>;
            }>;
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th09";
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th09.data";
                rawDataImport: Readonly<{
                    fileNames: readonly string[];
                }>;
                musicSourceDirectories: Readonly<{
                    ogg: "music";
                }>;
                musicMounts: Readonly<{
                    ogg: "/music";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th9";
            }>;
            multiplayerRuntime: "./runtime/th09/th09.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th09mp";
                gameplay: "versus";
                inGameSelection: true;
                inputTiming: Readonly<{
                    rollbackLimit: 8;
                    measuredStartup: true;
                    manualDelayLimit: 9;
                }>;
                playerCounts: readonly [2];
                difficulties: readonly string[];
                loadouts: readonly Readonly<{
                    labelKey: `multiplayer.loadout.th09_${number}`;
                    glyph: string;
                    character: number;
                    shot: 0;
                }>[];
                peerTransportGlobal: "__th09PeerTransport"; waitOnInputLoss: true; nativeUdp: true; manualRouteConfirmation: true;
                nativeProtocols: Readonly<Record<number, string>>;
                spectator: true;
                titleRoomEntry: true;
            }>;
            features: Readonly<{
                thprac: false;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            cardArtwork: "th10-card.webp";
            number: "10";
            title: "東方風神録";
            subtitle: "Mountain of Faith";
            storage: Readonly<{
                saveRoot: "/savesth10";
                scoreFile: "scoreth10.dat";
                configFiles: readonly string[];
                hintFiles: readonly string[];
            }>;
            display: Readonly<{
                faithBar: true;
            }>;
            runtime: "./runtime/th10/th10.html";
            thpracExtraFunctionKeys: readonly ["U"];
            musicCapabilities: Readonly<{
                midi: false;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "midi-sentinel";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th10";
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th10.data";
                rawDataImport: Readonly<{ fileNames: readonly string[] }>;
                musicSourceDirectories: Readonly<{
                    ogg: "bgm-ogg";
                }>;
                musicMounts: Readonly<{
                    ogg: "/bgm-ogg";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th10";
            }>;
            multiplayerRuntime: "./runtime/th10/multiplayer/th10.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th10mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                inputTiming: Readonly<{
                    rollbackLimit: 12;
                    measuredStartup: true;
                }>;
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly (Readonly<{
                    labelKey: "multiplayer.loadout.reimuA";
                    glyph: "霊";
                    character: 0;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuB";
                    glyph: "霊";
                    character: 0;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaA";
                    glyph: "魔";
                    character: 1;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaB";
                    glyph: "魔";
                    character: 1;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuC";
                    glyph: "霊";
                    character: 0;
                    shot: 2;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaC";
                    glyph: "魔";
                    character: 1;
                    shot: 2;
                }>)[];
                peerTransportGlobal: "__th10PeerTransport"; waitOnInputLoss: true; nativeUdp: true; nativeTag: "th10";
                nativeProtocols: Readonly<Record<number, string>>;
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            number: "11";
            title: "東方地霊殿";
            subtitle: "Subterranean Animism";
            cardArtwork: "th11-card.webp";
            storage: Readonly<{
                saveRoot: "/savesth11";
                scoreFile: "scoreth11.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th11/th11.html";
            musicCapabilities: Readonly<{
                midi: false;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "runtime-selection";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: false;
                sourceRepository: "https://github.com/YomotsuHisami/th11";
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th11.dat";
                rawDataImport: Readonly<{
                    fileNames: readonly string[];
                }>;
                musicSourceDirectories: Readonly<{
                    ogg: "music";
                }>;
                musicMounts: Readonly<{
                    ogg: "/music";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th11";
            }>;
            multiplayerRuntime: "./runtime/th11/multiplayer/th11.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th11mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                inputTiming: Readonly<{
                    rollbackLimit: 12;
                    sendPredictionLimit: 12;
                    measuredStartup: true;
                    manualDelayLimit: 9;
                }>;
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly (Readonly<{
                    labelKey: "multiplayer.loadout.reimuA";
                    glyph: "霊";
                    character: 0;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuB";
                    glyph: "霊";
                    character: 0;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaA";
                    glyph: "魔";
                    character: 1;
                    shot: 0;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaB";
                    glyph: "魔";
                    character: 1;
                    shot: 1;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.reimuC";
                    glyph: "霊";
                    character: 0;
                    shot: 2;
                }> | Readonly<{
                    labelKey: "multiplayer.loadout.marisaC";
                    glyph: "魔";
                    character: 1;
                    shot: 2;
                }>)[];
                peerTransportGlobal: "__th11PeerTransport"; waitOnInputLoss: true;
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            number: "15";
            title: "東方紺珠伝";
            subtitle: "Legacy of Lunatic Kingdom";
            cardArtwork: "th15-card.webp";
            storage: Readonly<{
                saveRoot: "/savesth15";
                scoreFile: "scoreth15.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th15/th15.html";
            musicCapabilities: Readonly<{
                midi: false;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "runtime-selection";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            thpracExtraFunctionKeys: readonly ["U"];
            support: Readonly<{
                highRefreshRate: true;
                sourceRepository: "https://github.com/YomotsuHisami/th15";
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th15.dat";
                rawDataImport: Readonly<{
                    fileNames: readonly string[];
                }>;
                musicSourceDirectories: Readonly<{
                    ogg: "music";
                }>;
                musicMounts: Readonly<{
                    ogg: "/music";
                }>;
            }>;
            replay: Readonly<{
                prefix: "th15";
            }>;
            multiplayerRuntime: "./runtime/th15/multiplayer/th15.html";
            multiplayer: Readonly<{
                titleKey: "game.title.th15mp";
                challengeKeepBullets: true;
                gameplay: "cooperative";
                inputTiming: Readonly<{
                    rollbackLimit: 12;
                    sendPredictionLimit: 12;
                    measuredStartup: true;
                    manualDelayLimit: 9;
                }>;
                playerCounts: readonly [2, 3];
                difficulties: readonly string[];
                loadouts: readonly Readonly<{
                    labelKey: `multiplayer.loadout.th15_${string}`;
                    glyph: string;
                    character: number;
                    shot: 0;
                }>[];
                peerTransportGlobal: "__th15PeerTransport"; waitOnInputLoss: true; chapterReward:true; nativeTag: "th15mp"; spectatorReplayPrefix: "th15mp";
                spectator: true;
                titleRoomEntry: false;
            }>;
            features: Readonly<{
                thprac: true;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | {
            testOnly: true;
            number: "20";
            title: "東方錦上京";
            subtitle: "Fossilized Wonders";
            cardArtwork: "th20-card.webp";
            storage: Readonly<{
                saveRoot: "/savesth20";
                scoreFile: "scoreth20.dat";
                configFiles: readonly string[];
            }>;
            runtime: "./runtime/th20/th20.html";
            musicCapabilities: Readonly<{
                midi: false;
            }>;
            musicRuntime: Readonly<{
                localOggConfigureMode: "runtime-selection";
            }>;
            touchFire: Readonly<{
                readonly mode: "toggle";
                readonly labelKey: "touch.tapToggle";
            }>;
            support: Readonly<{
                highRefreshRate: false;
                sourceRepository: "https://github.com/Goan114/touhou20";
                credit: Readonly<{
                    name: "ぃ尐懒猫ゞ";
                    url: "https://space.bilibili.com/15669619";
                }>;
            }>;
            runtimeFileLayout: "directory";
            requiredShared: readonly string[];
            runtimeAssets: readonly string[];
            dataProvider: "retail-memory";
            package: Readonly<{
                dataFileId: "game-data";
                dataTarget: "/th20.data";
                musicSourceDirectories: Readonly<{
                    ogg: "bgm-ogg";
                }>;
                musicMounts: Readonly<{
                    ogg: "/bgm-ogg";
                }>;
                rawDataImport: Readonly<{
                    fileNames: readonly string[];
                }>;
            }>;
            replay: Readonly<{
                prefix: "th20";
            }>;
            features: Readonly<{
                thprac: false;
                languages: true;
                focusHitbox: false;
            }>;
            music: {
                midi: {
                    files: never[];
                    supported?: undefined;
                } | {
                    files: never[];
                    supported: boolean;
                };
            };
            languageOptions: {
                id: string;
                title: string;
                pack: null;
            }[];
        } | (typeof PRODUCT_GAMES.th19 & {music: {midi: {files: never[]; supported: boolean}};languageOptions: {id: string; title: string; pack: null}[];}) | (typeof PRODUCT_GAMES.th05 & {music: {midi: {files: never[]; supported: boolean}};languageOptions: {id: string; title: string; pack: null}[];}) | (typeof PRODUCT_GAMES.th12 & {
            music: {midi: {files: never[]; supported: boolean}};
            languageOptions: {id: string; title: string; pack: null}[];
        }) | (typeof PRODUCT_GAMES.th13 & {
            music: {midi: {files: never[]; supported: boolean}};
            languageOptions: {id: string; title: string; pack: null}[];
        });
    };
};
