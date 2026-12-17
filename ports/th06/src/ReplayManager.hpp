#pragma once

#include "Chain.hpp"
#include "ChainPriorities.hpp"
#include "ReplayData.hpp"
#include "inttypes.hpp"

struct ReplayManager
{
    static ZunResult RegisterChain(i32 isDemo, const char *replayFile);
    static ChainCallbackResult OnUpdate(ReplayManager *mgr);
    static ChainCallbackResult OnUpdateDemoHighPrio(ReplayManager *mgr);
    static ChainCallbackResult OnUpdateDemoLowPrio(ReplayManager *mgr);
    static ChainCallbackResult OnDraw(ReplayManager *mgr);
    static ZunResult AddedCallback(ReplayManager *mgr);
    static ZunResult AddedCallbackDemo(ReplayManager *mgr);
    static ZunResult DeletedCallback(ReplayManager *mgr);
    static void StopRecording();
    static bool FinishReplayFile(const char* path, bool playback, bool keepRecording);
    static void SaveReplay(const char *replay_path, char *param_2, bool keepRecording=false);
    static void ShareSpectatorReplay();
    static bool SetSpectatorReplay(const u8* bytes,unsigned size);
    static ZunResult ValidateReplayData(ReplayHeader *data, i32 fileSize);

    ReplayManager()
    {
    }

    i32 IsDemo() const
    {
        return this->isDemo;
    }

    i32 frameId;
    ReplayData *replayData;
    i32 isDemo;
    const char *replayFile;
    u8 unk10[52];
    u16 unk44;
    ReplayDataInput *replayInputs;
    const ReplayDataInput *replayInputEnd;
    u32 replayFileSize;
    const ReplayDataInput *replayInputStageBookmarks[7];
    ChainElem *calcChain;
    ChainElem *drawChain;
    ChainElem *calcChainDemoHighPrio;
};

extern ReplayManager *g_ReplayManager;
