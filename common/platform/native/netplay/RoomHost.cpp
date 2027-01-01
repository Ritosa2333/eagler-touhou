#include <eagler/netplay/RoomHost.hpp>
#include <eagler/netplay/RoomRestart.hpp>
#include "RoomAbandon.hpp"

#include <SDL3/SDL.h>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <jni.h>
#else
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <poll.h>
#include <sys/stat.h>
#include <unistd.h>
#endif
#include <algorithm>
#include <array>
#include <cstdio>
#include <stdexcept>
#endif
#include <deque>
#include <mutex>

namespace eagler::netplay {
using Json = nlohmann::json;

#ifdef __ANDROID__
struct RoomHost::Port {};
namespace {
struct ActivityPort {
    JNIEnv* env = static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
    jobject object = env ? static_cast<jobject>(SDL_GetAndroidActivity()) : nullptr;
    jclass type = object ? env->GetObjectClass(object) : nullptr;
    ~ActivityPort() {
        if (type) env->DeleteLocalRef(type);
        if (object) env->DeleteLocalRef(object);
    }
    void Publish(const Json& frame) const {
        if (!type) return;
        const auto method = env->GetMethodID(type,"publishRoomFrame","(Ljava/lang/String;)V");
        const auto value = env->NewStringUTF(frame.dump(-1,' ',true).c_str());
        if (method && value) env->CallVoidMethod(object,method,value);
        if (value) env->DeleteLocalRef(value);
        if (env->ExceptionCheck()) env->ExceptionClear();
    }
    Json Take() const {
        if (!type) return {};
        const auto method = env->GetMethodID(type,"takeRoomFrame","()[B");
        const auto value = method ? static_cast<jbyteArray>(env->CallObjectMethod(object,method)) : nullptr;
        if (env->ExceptionCheck()) env->ExceptionClear();
        if (!value) return {};
        const auto size = env->GetArrayLength(value);
        std::string text(size, '\0');
        env->GetByteArrayRegion(value, 0, size, reinterpret_cast<jbyte*>(text.data()));
        env->DeleteLocalRef(value);
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
            return {};
        }
        return Json::parse(text,nullptr,false);
    }
};
}
#else
struct RoomHost::Port {
#ifdef _WIN32
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
#endif
    std::string buffered;
    static constexpr size_t maxFrame = 128 * 1024;
    void Publish(const Json& frame) const {
        const auto line = "EAGLER_ROOM " + frame.dump(-1, ' ', true) + "\n";
        if (line.size() > maxFrame) return;
        std::fwrite(line.data(), 1, line.size(), stdout);
        std::fflush(stdout);
    }
    Json Take() {
        if (buffered.find('\n') == std::string::npos) {
            std::array<char, 4096> chunk;
#ifdef _WIN32
            DWORD available = 0, read = 0;
            if (input && input != INVALID_HANDLE_VALUE &&
                PeekNamedPipe(input, nullptr, 0, nullptr, &available, nullptr) && available &&
                ReadFile(input, chunk.data(), (std::min)(available, DWORD(chunk.size())), &read, nullptr))
                buffered.append(chunk.data(), read);
#else
            pollfd input{STDIN_FILENO, POLLIN, 0};
            if (poll(&input, 1, 0) > 0 && (input.revents & POLLIN)) {
                const auto count = read(input.fd, chunk.data(), chunk.size());
                if (count > 0) buffered.append(chunk.data(), size_t(count));
            }
#endif
        }
        const auto end = buffered.find('\n');
        if (end == std::string::npos) {
            if (buffered.size() >= maxFrame) buffered.clear();
            return {};
        }
        auto frame = Json::parse(buffered.begin(), buffered.begin()+end, nullptr, false);
        buffered.erase(0,end+1);
        return frame;
    }
};

std::string RoomHost::ReadLaunch() {
#ifdef _WIN32
    if (GetFileType(GetStdHandle(STD_INPUT_HANDLE)) != FILE_TYPE_PIPE)
#else
    struct stat input{};
    if (fstat(STDIN_FILENO, &input) || !(S_ISFIFO(input.st_mode) || S_ISSOCK(input.st_mode)))
#endif
        throw std::runtime_error("The launcher must provide the room through its child process pipe");
    // Do not let fgets buffer a following control frame beyond the OS pipe.
    std::setvbuf(stdin, nullptr, _IONBF, 0);
    std::array<char, 32 * 1024 + 2> line{};
    if (!std::fgets(line.data(), int(line.size()), stdin))
        throw std::runtime_error("Missing launcher room parameters");
    std::string result(line.data());
    if (result.empty() || result.back() != '\n')
        throw std::runtime_error("Launcher room parameters exceed 32 KiB");
    return result;
}
#endif

struct RoomHost::Inbox {
    std::mutex mutex;
    std::deque<Json> frames;
    bool closed = false;
    // Only the game thread consumes receipts, after draining frames.
    RoomAbandon abandon;
};

RoomHost::RoomHost(std::string product, std::string gameplayUrl, std::string client, unsigned serial)
    : port_(std::make_unique<Port>()), inbox_(std::make_shared<Inbox>()), product_(std::move(product)), url_(std::move(gameplayUrl)),
      client_(std::move(client)), serial_(serial) {}

RoomHost::~RoomHost() = default;

void RoomHost::Pump(bool ready) { Pump(ready,nullptr); }

void RoomHost::Pump(bool ready, RoomRestart* restarts) {
    const auto now = SDL_GetTicks();
    if ((!ready && !announced_) || now < nextPoll_) return;
    nextPoll_ = now + 16;
#ifdef __ANDROID__
    ActivityPort activity;
#else
    auto& activity = *port_;
#endif
    if (!announced_) {
        announced_ = true;
        activity.Publish({{"type","room-game-ready"},{"serial",serial_}});
    }
    for (unsigned index = 0; index < 8; ++index) {
        auto frame = activity.Take();
        if (!frame.is_object()) break;
        const auto type = frame.value("type",std::string{});
        if (type == "room-handoff-ready") {
            if (lobby_ || frame.value("owner","") != std::string_view("game") ||
                frame.value("serial",0u) != serial_) continue;
            try {
                lobby_ = Netplay::NativeLobby::AdoptGameRoom(product_,url_,client_,
                    frame.at("ticket").get<std::string>(),[inbox = inbox_](const Json& row) {
                        std::lock_guard lock(inbox->mutex);
                        if (row.is_null()) inbox->closed = true;
                        else if (inbox->frames.size() < 64) inbox->frames.push_back(row);
                    });
            } catch (const std::exception&) {
                activity.Publish({{"type","room-handoff-result"},{"ok",false},{"serial",serial_}});
            }
        } else if (lobby_ && ownsRoom_) {
            lobby_->Send(std::move(frame));
        }
    }
    if (!lobby_) return;
    std::deque<Json> frames;
    bool closed;
    {
        std::lock_guard lock(inbox_->mutex);
        frames.swap(inbox_->frames);
        closed = inbox_->closed;
        inbox_->closed = false;
    }
    for (auto& frame : frames) {
        const auto type=frame.value("type",std::string{});
        // This mark belongs to the game process, never to a server message.
        frame.erase("nativeRestart");
        if (type == "room-handoff-result" &&
            frame.value("ok",false) && frame.value("serial",0u)==serial_) {
            ownsRoom_ = frame.value("owner","") == std::string_view("game");
            returned_ = !ownsRoom_;
        }
        // The initial state is sent before the handoff acknowledgement.
        // Learn the current roster now but never advance until we own it.
        const bool initial=!returned_ && type=="state" && frame.contains("room") &&
            frame["room"].contains("startSerial") && frame["room"]["startSerial"]==serial_;
        if (restarts && (ownsRoom_ || initial) && restarts->ForClient(client_) && restarts->Serial()==serial_ &&
            restarts->ObserveLobby(frame,lobby_->Settings().adoptedInstance,now)) {
            serial_=restarts->Serial();
            // A reconnect can recover the same start through a starting state.
            frame["type"]="start";
            frame["serial"]=serial_;
            frame["nativeRestart"]=true;
        }
        if (ownsRoom_ || initial)
            inbox_->abandon.Observe(frame,lobby_->Settings().adoptedInstance,client_,serial_);
        activity.Publish(frame);
    }
    // Relay acknowledges a successful handback before closing the game
    // socket. Only unexpected loss needs a fresh ticket from the launcher.
    if (closed) {
        lobby_.reset();
        inbox_->abandon.Disconnect();
        if (restarts) restarts->Disconnect();
        if (ownsRoom_) {
            ownsRoom_ = false;
            activity.Publish({{"type","room-game-disconnected"},{"serial",serial_}});
        } else if (!returned_) {
            activity.Publish({{"type","room-handoff-result"},{"ok",false},{"serial",serial_}});
        }
        return;
    }
    if (const auto offer = lobby_->TakeRoomHandoffOffer()) {
        activity.Publish({{"type","room-handoff-ready"},{"ticket",offer->ticket},
            {"expiresAt",offer->expiresAt},{"owner","lobby"},{"serial",offer->serial}});
    }
}

bool RoomHost::AdoptRestart(RoomRestart& sequence) {
    if (!lobby_ || !ownsRoom_ || !sequence.ForClient(client_) || sequence.Serial()!=serial_) return false;
    if (!sequence.Observe(lobby_->TakeSnapshot())) return false;
    serial_=sequence.Serial();
    return true;
}

bool RoomHost::CanAbandon(unsigned serial) const {
    return serial == serial_ && ownsRoom_ && lobby_ && inbox_->abandon.CanAbandon(lobby_->Settings().adoptedInstance,serial_);
}

std::optional<bool> RoomHost::PollAbandon(bool requested) {
    const auto now = requested || inbox_->abandon.Pending() ? SDL_GetTicks() : 0;
    return inbox_->abandon.Poll(requested,serial_,lobby_ && ownsRoom_,now,
        [this](Json action) { lobby_->Send(std::move(action)); });
}

void RoomHost::Finish() {
    if (!lobby_ || !ownsRoom_) return;
#ifdef __ANDROID__
    // The launcher must reclaim the room before we close its current socket.
    // Allow the same six seconds as the launcher's handoff in the other direction.
    presentation::NotifyAndroidGameClosing();
    constexpr auto timeoutMs = 6000;
#else
    constexpr auto timeoutMs = 1500;
#endif
    lobby_->PrepareRoomHandoff(Netplay::NativeLobby::RoomOwner::Lobby,serial_);
    const auto deadline = SDL_GetTicks() + timeoutMs;
    while (!returned_ && SDL_GetTicks() < deadline) {
        Pump(true);
#ifdef __ANDROID__
        if (!ownsRoom_) break;
#endif
        SDL_Delay(10);
    }
}

}
