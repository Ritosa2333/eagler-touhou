import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8').replaceAll('\r\n', '\n');

const supervisor = read('src/Supervisor.cpp');
const replay = read('src/ReplayManager.cpp');
const practice = read('../../common/third_party/thprac/thprac/src/thprac/thprac_th06.cpp');
function requireContract(value, message) {
    if (!value) throw new Error(message);
}

const reinit = supervisor.indexOf('case SUPERVISOR_STATE_GAMEMANAGER_REINIT:');
const restart = supervisor.indexOf('case SUPERVISOR_STATE_GAMEMANAGER_RESTART:', reinit);
requireContract(reinit >= 0 && restart > reinit, 'Missing stage/restart transitions');
requireContract(!supervisor.slice(reinit, restart).includes('ReplayManager::SaveReplay('),
    'Ordinary stage transitions must keep the current recorder');
const attempt = supervisor.slice(restart, supervisor.indexOf('case SUPERVISOR_STATE_MAINMENU_REPLAY:', restart));
const cut = attempt.indexOf('GameManager::CutChain()');
const discard = attempt.indexOf('ReplayManager::SaveReplay(NULL, NULL)');
const register = attempt.indexOf('GameManager::RegisterChain()');
requireContract(cut >= 0 && discard > cut && register > discard,
    'Drop the old recorder between game teardown and the new attempt');
const pause = practice.slice(practice.indexOf('std::optional<i32> th06_pause_menu()'));
requireContract(/case THPauseMenu::SIGNAL_RESTART:[^}]*?SUPERVISOR_STATE_GAMEMANAGER_RESTART/.test(pause),
    'Practice retry must go through the fresh-attempt lifecycle');

const registerStart = replay.indexOf('ZunResult ReplayManager::RegisterChain');
const registerEnd = replay.indexOf('ChainCallbackResult ReplayManager::OnUpdate', registerStart);
const registerChain = replay.slice(registerStart, registerEnd);
requireContract(registerChain.includes('if (g_ReplayManager == NULL)'),
    'ReplayManager no longer distinguishes fresh recorder creation from reuse');
requireContract(registerChain.includes('AddedCallback(g_ReplayManager);'),
    'test premise drifted: reused ordinary ReplayManager no longer takes AddedCallback stage-progression path');

const addedStart = replay.indexOf('ZunResult ReplayManager::AddedCallback(');
const addedEnd = replay.indexOf('ZunResult ReplayManager::AddedCallbackDemo', addedStart);
const added = replay.slice(addedStart, addedEnd);
requireContract(added.includes('mgr->replayData->stageReplayData[g_GameManager.currentStage - 2]'),
    'test premise drifted: ReplayManager reuse no longer assumes previous-stage progression');

console.log('TH06 thprac Replay restart contract: PASS fresh-attempt recorder reset is isolated from stage progression');
