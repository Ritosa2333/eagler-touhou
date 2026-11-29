// Apply the room entry points to the mounted 1.10a scripts. The importer
// keeps the original script encodings, including CP932 and UTF-16LE.
function editScript(fs, relative, edits) {
  const path = '/game/script/' + relative;
  const original = fs.readFile(path);
  const utf16 = original[0] === 0xff && original[1] === 0xfe;
  const width = utf16 ? 2 : 1;
  const units = utf16 ? new Uint16Array(original.slice().buffer) : original;
  let source = '';
  for (let i = 0; i < units.length; i += 8192) {
    source += String.fromCharCode(...units.subarray(i, i + 8192));
  }
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  for (const [anchor, replacement, expected = 1] of edits) {
    const match = anchor.replaceAll('\n', newline);
    const parts = source.split(match);
    if (parts.length !== expected + 1) {
      throw new Error('THAD 1.10a room script changed: ' + relative + ' (' + anchor + ')');
    }
    source = parts.join(replacement.replaceAll('\n', newline));
  }
  const bytes = new Uint8Array(source.length * width);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < source.length; i++) {
    const unit = source.charCodeAt(i);
    if (utf16) view.setUint16(i * width, unit, true);
    else bytes[i] = unit;
  }
  fs.writeFile(path, bytes, {canOwn: true});
}

const titleMenu = '\t\tObjSound_Play(BGMName[1]);\n\t\t//SetAreaCommonData("Title", "particle", 0);';
const launchRoom = '\t\tObjSound_Play(BGMName[1]);\n' + `
        MarkThadRoomTitle;
        let roomDifficulty = TakeThadRoomDifficulty;
        if (roomDifficulty >= 0) {
            let extra = roomDifficulty == 4;
            let rank = roomDifficulty;
            if (extra) { rank = 0; }
            let type = GetThadRoomPlayerType;
            let codes = [11, 12, 21, 22, 31, 32];
            let names = ["ReimuA", "ReimuB", "MarisaA", "MarisaB", "OsloA", "OsloB"];
            SetCommonData("MySelect", 1);
            SetCommonData("MyPlacticeSelect", 0);
            SetCommonData("RankSelect", rank);
            SetCommonData("RankSelectEx", 0);
            SetCommonData("MyStgAmount", 6);
            if (extra) {
                SetCommonData("RankSelectEx", 1);
                SetCommonData("MyStgAmount", 1);
            }
            SetAreaCommonData("Title", "Difficulty", rank);
            SetAreaCommonData("Title", "PlayerType", codes[type]);
            SetAreaCommonData("Title", "GetPlayerID", names[type]);
            SetAreaCommonData("Title", "Stage_Index", 1);
            SetAreaCommonData("Title", "Spepla", 0);
            SetAreaCommonData("Replay", "Path", "NONE");
            StartScript(LoadScript("script/Package/Package_StageScene.dnh"));
        }
` + '\t\t//SetAreaCommonData("Title", "particle", 0);';

const pause = `while(!IsCloseScript(idScript))
	{
		yield;
	}

	PauseStageScene(false);`;

const roomHud = `
task DrawThadRoomHud {
    let seats = GetThadSeatCount;
    let height = 324 / seats;
    let challenge = IsThadChallenge;
    DrawThadHudBackground;
    CreateThadHudText(856, 504, 30, "Point Rate", [168, 221, 255]);
    ascent(seat in 0 .. seats) {
        DrawThadHudSeat(seat, 174 + seat * height, height, seats == 2, challenge);
    }
    // Keep the original power cap and score memo while using the seat HUD.
    loop {
        if (GetPlayerPower > 400) { SetPlayerPower(400); }
        SetAreaCommonData("GetPlayer", "GPP", truncate(GetPlayerPower));
        yield;
    }
}

function DrawThadHudBackground {
    let obj = ObjPrim_Create(OBJ_SPRITE_2D);
    ObjPrim_SetTexture(obj, "script/img/front/Frame.png");
    ObjSprite2D_SetSourceRect(obj, 837, 455, 1280, 547);
    ObjSprite2D_SetDestRect(obj, 835, 167, 1280, 547);
    Obj_SetRenderPriorityI(obj, 4);
}

function DrawThadHudSeparator(y) {
    let obj = ObjPrim_Create(OBJ_PRIMITIVE_2D);
    ObjPrim_SetPrimitiveType(obj, PRIMITIVE_TRIANGLEFAN);
    ObjPrim_SetVertexCount(obj, 4);
    ObjPrim_SetVertexPosition(obj, 0, 855, y, 0);
    ObjPrim_SetVertexPosition(obj, 1, 1260, y, 0);
    ObjPrim_SetVertexPosition(obj, 2, 1260, y + 1, 0);
    ObjPrim_SetVertexPosition(obj, 3, 855, y + 1, 0);
    ascent(i in 0 .. 4) { ObjPrim_SetVertexColor(obj, i, 231, 233, 226); }
    ObjRender_SetAlpha(obj, 140);
    Obj_SetRenderPriorityI(obj, 88);
}

function CreateThadHudText(x, y, size, text, rgb) {
    let id = ObjText_Create;
    ObjText_SetFontType(id, "MS PGothic");
    ObjText_SetFontSize(id, size);
    ObjText_SetFontBold(id, true);
    ObjText_SetFontColorTop(id, rgb[0], rgb[1], rgb[2]);
    ObjText_SetFontColorBottom(id, rgb[0], rgb[1], rgb[2]);
    ObjText_SetFontBorderWidth(id, 2);
    ObjText_SetFontBorderType(id, BORDER_FULL);
    ObjText_SetFontBorderColor(id, 0, 0, 0);
    ObjRender_SetPosition(id, x, y, 0);
    Obj_SetRenderPriorityI(id, 89);
    ObjText_SetText(id, text);
    return id;
}

task DrawThadHudSeat(seat, top, height, twoPlayers, challenge) {
    let line = 33;
    let size = 28;
    let iconSize = 27;
    let iconX = 1013;
    let iconY = top + 8;
    if (twoPlayers) {
        line = 49;
        size = 35;
        iconSize = 32;
        iconX = 1000;
        iconY = top + 9;
    }
    let lifeColor = [255, 191, 228];
    let spellColor = [193, 250, 195];
    let powerColor = [255, 173, 145];
    let badge = CreateThadHudText(854, top, size, IntToString(seat + 1) ~ "P", [249, 221, 152]);
    let lifeRow = ID_INVALID;
    let missCount = ID_INVALID;
    let lifePieces = ID_INVALID;
    let spellPieces = ID_INVALID;
    if (challenge) {
        CreateThadHudText(914, top, size, "Misses", lifeColor);
        missCount = CreateThadHudText(iconX + 38, top, size, "0", lifeColor);
    } else {
        CreateThadHudText(914, top, size, "Life", lifeColor);
        lifeRow = CreateThadStockRow;
        if (twoPlayers) {
            lifePieces = CreateThadHudText(914, top + 28, 18, "", lifeColor);
            spellPieces = CreateThadHudText(914, top + line + 28, 18, "", spellColor);
        }
    }
    CreateThadHudText(914, top + line, size, "Spell", spellColor);
    let spellRow = CreateThadStockRow;
    CreateThadHudText(914, top + 2 * line, size, "Power", powerColor);
    let power = CreateThadHudText(iconX, top + 2 * line, size, "", powerColor);
    ObjText_SetMaxWidth(power, 1259 - iconX);
    ObjText_SetHorizontalAlignment(power, ALIGNMENT_RIGHT);
    let lifeTap = ID_INVALID;
    let bombTap = ID_INVALID;
    if (!challenge) {
        lifeTap = CreateThadHudText(849, top + line + 3, size - 9, "", lifeColor);
        bombTap = CreateThadHudText(849, top + 2 * line + 3, size - 9, "", spellColor);
    }
    DrawThadHudSeparator(top + height - 2);

    let previous = [-1, -1, -1, -1, -1, 0, -1, -1, -1];
    loop {
        let stock = GetThadSeatStock(seat);
        if (previous[0] != stock[0] || previous[2] != stock[2]) {
            if (challenge) {
                ObjText_SetText(missCount, IntToString(stock[0]));
            } else {
                PaintThadStock(lifeRow, iconX, iconY, iconSize, stock[0], stock[2], 8, 1);
                if (twoPlayers) { ObjText_SetText(lifePieces, IntToString(stock[2]) ~ "/8"); }
            }
        }
        if (previous[1] != stock[1] || previous[3] != stock[3]) {
            PaintThadStock(spellRow, iconX, iconY + line, iconSize, stock[1], stock[3], 5, 33);
            if (twoPlayers && !challenge) { ObjText_SetText(spellPieces, IntToString(stock[3]) ~ "/5"); }
        }
        if (previous[4] != stock[4]) {
            let alpha = 255;
            if (stock[4] == 1) { alpha = 112; }
            ObjRender_SetAlpha(badge, alpha);
        }
        if (previous[6] != stock[6]) {
            ObjText_SetText(power, rtos("0.00", min(stock[6], 400) / 100) ~ " / 4.00");
        }
        if (!challenge) {
            if (previous[7] != stock[7]) { ShowThadTransfer(lifeTap, "L", stock[7]); }
            if (previous[8] != stock[8]) { ShowThadTransfer(bombTap, "B", stock[8]); }
        }
        if (seat == 0 && previous[0] != stock[0]) {
            let remainingLives = stock[0];
            if (challenge) { remainingLives = GetPlayerLife; }
            SetAreaCommonData("GetPlayer", "EndGPL", remainingLives);
        }
        previous = stock;
        yield;
    }
}

function ShowThadTransfer(id, label, taps) {
    let text = "";
    if (taps >= 3) { text = label ~ " " ~ IntToString(taps) ~ "/5"; }
    ObjText_SetText(id, text);
}

function CreateThadStockRow {
    let id = ObjPrim_Create(OBJ_SPRITE_LIST_2D);
    ObjPrim_SetTexture(id, "script/img/front/zanki.png");
    ObjRender_SetBlendType(id, BLEND_ALPHA);
    Obj_SetRenderPriorityI(id, 89);
    return id;
}

function PaintThadStock(id, x, y, size, full, pieces, limit, top) {
    ObjSpriteList2D_ClearVertexCount(id);
    let slots = 8;
    if (full >= 8 && pieces > 0) { slots++; }
    ascent(slot in 0 .. slots) {
        let frame = 0;
        if (slot < full) { frame = 8; }
        else if (slot == full) { frame = truncate(pieces * 8 / limit); }
        let alpha = 86;
        if (frame > 0) { alpha = 255; }
        let left = x + slot * 30;
        ObjRender_SetAlpha(id, alpha);
        ObjSpriteList2D_SetSourceRect(id, frame * 32, top, (frame + 1) * 32, top + 30);
        ObjSpriteList2D_SetDestRect(id, left, y, left + size, y + size - 2);
        ObjSpriteList2D_AddVertex(id);
    }
}
`;

export function prepareRoomScripts(fs) {
  const edit = editScript.bind(null, fs);
  edit('Package/Package_TitleScene.dnh', [[titleMenu, launchRoom]]);
  edit('Package/Package_ReplaySelectScene.dnh', [
    ['SetAreaCommonData("Replay", "Path", pathReplay);', `SetAreaCommonData("Replay", "Path", pathReplay);
            let recordedStages = GetReplayInfo(indexReplay, REPLAY_STAGE_INDEX_LIST);
            if (length(recordedStages) > 0) {
                SetAreaCommonData("Replay", "LastRecordedStage", recordedStages[length(recordedStages) - 1]);
            }`],
  ]);
  edit('Package/Package_StageScene.dnh', [
    ['if(indexStage ==GetCommonData("MyStgAmount",6))',
      'if(indexStage ==GetCommonData("MyStgAmount",6) || (IsReplay() && indexStage == GetAreaCommonData("Replay", "LastRecordedStage", 0)))'],
    ['SetCommonData("MyStageStart",1);',
      'SetCommonData("MyStageStart",1);\n\tif (IsThadCooperative) { SetCommonData("MySelect",0); }'],
    ['case(STAGE_RESULT_BREAK_OFF)\n{', 'case(STAGE_RESULT_BREAK_OFF)\n{\n    FinishThadRoom;'],
    ['task TReplaySaveScene()\n{', 'task TReplaySaveScene()\n{\n    FinishThadRoom;'],
    ['case(RESULT_END)\n\t{\n\n\t\tDefault();', 'case(RESULT_END)\n\t{\n        FinishThadRoom;\n\t\tDefault();'],
    [pause, pause.replace('\t\tyield;', `        if (IsThadRetryPressed) {
            CloseScript(idScript);
            PauseStageScene(false);
            return RESULT_RETRY;
        }
		yield;`)],
  ]);
  edit('default_system/Default_System.dnh', [
    ['if(GetPlayerLife==-1){', 'if(GetThadSeatCount < 2 && GetPlayerLife==-1){'],
    ['\tTPointBairitu;', '\tif (GetThadSeatCount > 1) { TPointBairitu(499); } else { TPointBairitu(410); }'],
    ['task TPointBairitu()', 'task TPointBairitu(posY)'],
    ['ObjRender_SetY(obj, 410);\n\n\twhile(true)\n\t{\n\t\t\n\t\tlet graze = GetAreaCommonData("GetPlayer","POINT",1);',
      'ObjRender_SetY(obj, posY);\n\n\twhile(true)\n\t{\n\t\t\n\t\tlet graze = GetAreaCommonData("GetPlayer","POINT",1);'],
    ['\tTPower();\n\tTMaxPower();\n\tTPlayerLife;\n\tTLifePiece();\n\tTPlayerSpell();\n\tTBombPiece();', `
    if (GetThadSeatCount > 1) {
        DrawThadRoomHud;
    } else {
        TPower();
        TMaxPower();
        TPlayerLife;
        TLifePiece();
        TPlayerSpell();
        TBombPiece();
    }`],
    ['task TPlayerLife', roomHud + '\ntask TPlayerLife'],
  ]);
  edit('default_system/System_Item.dnh', [
    ['ObjSound_Play(SE_ITEM);', `ObjSound_Play(SE_ITEM);
            if ((itemType == 1 || itemType == 10) && RegisterThadResourceItem(2, 8, 5)) { return; }
            if ((itemType == 2 || itemType == 6) && RegisterThadResourceItem(3, 8, 5)) { return; }`],
  ]);
  const pilots = [
    ['reimu/ReimuA', '11'], ['reimu/ReimuB', '12'], ['marisa/MarisaA', '21'],
    ['marisa/MarisaB', '22'], ['oslo/OsloA', '31'], ['oslo/OsloB', '32'],
  ];
  for (const [script, id] of pilots) {
    const setNum = 'SetAreaCommonData("GetPlayer", "Num", "' + id + '");';
    edit('player/' + script + '.dnh', [
      [setNum, 'if (GetThadSeatIndex == 0) { ' + setNum + ' }'],
      ['MyInitialize;', 'MyInitialize("' + id + '");'],
    ]);
  }
  edit('player/Player.dnh', [
    ['#include "script/se/se.dnh"',
      '#include "script/se/se.dnh"\n#include "script/default_system/Default_ShotConst.dnh"'],
    ['task MyInitialize{', 'task MyInitialize(pilot){'],
    ['\tpl = GetAreaCommonData("GetPlayer", "Num", "0");', '\tpl = pilot;'],
    ['ObjRender_SetPosition(objPlayer,GetAreaCommonData("GetPlayer", "X", 385 ),',
      'ObjRender_SetPosition(objPlayer,GetAreaCommonData("GetPlayer", "X", 385 ) + (2 * GetThadSeatIndex - GetThadSeatCount + 1) * 16,'],
    ['GetAreaCommonData("GetPlayer","HIT",0)', 'thadSeatHit', 8],
    ['SetAreaCommonData("GetPlayer","HIT",0);', 'thadSeatHit = 0; SetAreaCommonData("GetPlayer","HIT",0);', 3],
    ['SetAreaCommonData("GetPlayer","HIT",1);',
      'thadSeatHit = 1; if (!IsThadChallenge) { SetAreaCommonData("GetPlayer","HIT",1); }'],
    ['case(EV_PLAYER_REBIRTH)', `case(EV_PLAYER_SHOOTDOWN)
    {
        if (IsThadChallenge) {
            let px = GetPlayerX;
            let py = GetPlayerY;
            ascent(i in 0 .. 7) {
                let angle = 240 + i * 10;
                CreateItemU2(IT_POWER_S, px, py, px + cos(angle) * 300, py + sin(angle) * 300, 0);
            }
        }
    }
    case(EV_PLAYER_REBIRTH)`],
    ['let OnSpell=false;', 'let OnSpell=false;\nlet thadSeatHit=0;'],
    ['ObjSprite2D_SetDestCenter(objPlayer);', `ObjSprite2D_SetDestCenter(objPlayer);
        if (GetThadSeatCount > 1) {
            let alpha = 255;
            if (IsThadGhost) { alpha = 112; }
            ObjRender_SetAlpha(objPlayer, alpha);
        }`],
    ['if(spell >= 1 &&OnSpell==false)', 'if(spell >= 1 &&OnSpell==false && TryThadSpecial)'],
    ['\tOnSpell=false;', '\tOnSpell=false;\n\tReleaseThadSpecial;', 3],
  ]);
}
