#include <eagler/audio/SdlPlaybackQueue.hpp>
#include <cassert>

using Queue = eagler::audio::SdlPlaybackQueue;
using Status = Queue::Status;

int main() {
    const auto mix = [](float* pcm, int frames) { pcm[0] = float(frames); return true; };
    {
        Queue queue;
        init_ok = false;
        assert(!queue.open(44100) && opens == 0);
        init_ok = true;
        open_ok = false;
        assert(!queue.open(44100) && !queue.is_open());
        assert(queue.pump(mix).status == Status::idle && device.queries == 0);
        open_ok = true;
        assert(queue.open(44100) && device.paused);
        assert(queue.set_paused(false) && !device.paused);

        auto result = queue.pump(mix);
        assert(result.status == Status::filled && result.blocks == 3 && result.frames == 3072);
        assert(device.queries == 1 && device.writes == std::vector<int>({8192, 8192, 8192}));
        device.queued = 2048 * 8;
        assert(queue.pump(mix).status == Status::idle);
        device.queued -= 8;
        result = queue.pump(mix);
        assert(result.queued_before == 2047 && result.frames == 1025 && result.blocks == 2);
        assert(device.writes.back() == 8);

        // Failed submissions keep the refill active even above the low mark.
        device.queued = 1500 * 8;
        device.failed_write = int(device.writes.size()) + 2;
        result = queue.pump(mix);
        assert(result.status == Status::submit_failed && result.blocks == 1 && result.frames == 1024);
        device.queued = 2524 * 8;
        result = queue.pump([](float*, int) { return false; });
        assert(result.status == Status::mix_failed && result.frames == 0);
        assert(int(device.writes.size()) == device.failed_write);
        assert(queue.pump(mix).frames == 548);
        assert(queue.set_paused(true) && device.paused && queue.queued_frames() == 2524);
        queue.close();
        queue.close();
        assert(!queue.is_open() && closes == 1 && queue.queued_frames() == 0);
        assert(queue.open(44100));
        device.queued = 2300 * 8;
        assert(queue.pump(mix).frames == 772);
        device.queued = -1;
        assert(queue.pump(mix).frames == 3072);
    }
    assert(closes == 2);
}
