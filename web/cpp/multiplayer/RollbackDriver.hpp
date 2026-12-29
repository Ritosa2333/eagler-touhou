#pragma once
#include "WorldJournal.hpp"
#include "TextureJournal.hpp"
#include "AudioEvents.hpp"
#include "FileEvents.hpp"
#include "NetworkConnection.hpp"
#include <array>
#include <memory>
#include <vector>

namespace th08::multiplayer {
// One production path for both real transport and deterministic fault-injection
// tests. It alone opens a speculative frame, corrects it and releases outputs.
class RollbackDriver final:private FileEventOutput {
public:
    explicit RollbackDriver(BrowserRuntime&);
    ~RollbackDriver(){Shutdown();}
    bool Step(bool render,double callback_start_ms=-1);
    bool FinishFrame();
    bool Pump(bool capture_follows=false);
    bool FlushInputs();
    bool Reconcile();
    bool Connect(const char*);
    bool ConnectSpectator(const char*,const char*);
    void Shutdown();
    bool Failed()const{return failed;}
    bool FrameOpen()const{return open;}
    bool CallbackYielded()const{return callback_yielded;}
    u32 CorrectionYields()const{return correction_yields;}
    bool CorrectedPresentationPending()const{return corrected_present_pending;}
    // The final history Draw is complete and all owners are closed. The SDL
    // host can submit that image without another whole-world readonly Draw.
    bool PresentCorrection();
    bool Initialized()const{return initialized;}
    bool HasPending()const{return (world&&world->HasHistory())||audio.PendingFrames()||files.IsOpen();}
    bool RollbackStorageAllocated()const{return bool(world)||bool(textures);}
    const char* Error()const;
    NetworkConnection& Network(){return network;}
    const NetworkConnection& Network()const{return network;}
    const u32* CalibrationStatus(){return network.CalibrationStatus();}
    double PacedElapsedSeconds(double elapsed){return network.PacedElapsedSeconds(elapsed);}
    const AudioEvents& Audio()const{return audio;}
    const FileEvents& Files()const{return files;}
    const std::vector<u8>* PendingFile(const std::string& path)const{return files.Pending(path);}
    bool Write(const std::string& path,const u8* bytes,u32 size){return files.Write(path,bytes,size);}
#if defined(EAGLER_WEB_ROOM_HUD) || defined(TH08_NATIVE_ROOM)
    u32 TakeRollbackDepth(){const auto depth=rollback_depth;rollback_depth=0;return depth;}
#endif
    u32 Corrections()const{return corrections;}
    u32 Resimulated()const{return resimulated;}
    u32 Predicted()const{return predicted;}
    u32 MaxBytes()const{return max_bytes;}
    u32 CheckpointSpan()const{return checkpoint_span;}
private:
    BrowserRuntime& runtime;
    std::unique_ptr<WorldJournal> world;
    std::unique_ptr<TextureJournal> textures;
    AudioEvents audio;FileEvents files;
    NetworkConnection network;
    bool bound=false,open=false,initialized=false,failed=false,correcting=false;
    // Historical pixels are presentation data; state, RNG and texture metadata
    // remain authoritative and are still replayed on every correction tick.
    bool skip_resim_visual=true,skip_resim_geometry=true;
    bool generation_transition_pending=false;
    bool corrected_present_pending=false;
    bool callback_yielded=false,correction_last_visual_suppressed=false;
    u32 correction_yields=0;
    bool checkpoint_open=false;
    // Three-tick intervals are unfinished experimental work. Keep the proven
    // per-tick policy until interval ownership/output tests and A/B pass.
    u32 checkpoint_span=1;
    std::size_t checkpoint_previous_bytes=0;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(TH08_NATIVE_ROOM)
    u32 rollback_depth=0;
#endif
    u32 generation=0,corrections=0,resimulated=0,predicted=0,max_bytes=0;
    u8 bootstrap_route=0xff;
    const char* error="";
    char native_error[256]{};
    char network_error[768]{};
    bool Fail(const char* text){failed=true;error=text;return false;}
    bool FailNetwork(const char* operation);
    bool FailNativeUpdate(u32 frame,bool updated);
    bool Stable()const;
    bool EnsureJournals();
    bool Commit();
    bool Admit();
    bool RunFrame(bool render);
    bool CaptureLocalInput();
    bool Correct(double callback_start_ms=-1);
    bool apply_file_event(const char*,const u8*,u32)override;
    struct SpectatorStageTag {u32 frame=Netplay::INVALID_FRAME,stage=0;};
    std::array<SpectatorStageTag,Netplay::INPUT_HISTORY_SIZE> spectator_stage_tags{};
    u32 pending_spectator_frame=Netplay::INVALID_FRAME,pending_spectator_stage=0;
    bool pending_spectator_checkpoint=false;
    std::vector<u8> pending_spectator_initializer;
    u8 pending_spectator_boss_slots=0;
    bool RunSpectatorPlayback(double callback_start_ms);
    bool RunSpectatorInput(const Netplay::SpectatorFramePacket&,bool historical);
};
}
