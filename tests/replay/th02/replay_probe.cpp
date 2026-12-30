#include "replay_session.hpp"
#include <iostream>
#include <memory>

int main(int argc, char **argv) {
    if (argc != 3) {
        std::cerr << "Usage: soew-replay-probe <content|--synthetic> <output.rep>\n";
        return 1;
    }
    const std::filesystem::path root = argv[1];
    try {
        soew::NativeReplayConfig config;
        config.seed = 0x54483032;
        soew::NativeReplayRecorder recorder(config);
        soew::ReplaySession session(config);
        const bool synthetic = root == "--synthetic";
        auto scene = synthetic ? soew::EncounterScene() : soew::load_replay_scene(root, config);
        if (synthetic) scene.script.map.resize(24);
        std::cout << "[\"" << soew::replay_state_digest(scene) << '"';
        for (unsigned tick = 0; tick < (synthetic ? 120u : 900u); ++tick) {
            unsigned input = tick % 16 < 7 ? soew::Shot : 0;
            switch ((tick / 50) % 4) {
                case 0: input |= soew::Left; break;
                case 2: input |= soew::Right; break;
            }
            if (tick % 120 < 60) input |= soew::Focus;
            if (tick == 480) input |= soew::Bomb;
            const auto step = session.tick(scene, soew::normalize_replay_tick(input, input & soew::Shot));
            if (step.status != soew::ReplayStepStatus::Running || !step.consumed_tick ||
                step.stage_advanced || !recorder.record(step.event))
                throw std::runtime_error("Stage 1 replay probe stopped at " + std::to_string(tick) + ": " + step.error);
            std::cout << ",\"" << soew::replay_state_digest(scene) << '"';
        }
        if (!recorder.finalize(session.stop(scene))) throw std::runtime_error("Cannot finalize replay");
        const auto bytes = soew::native_replay_detail::encode(recorder.replay());
        std::ofstream out(argv[2], std::ios::binary);
        out.write(reinterpret_cast<const char *>(bytes.data()), bytes.size());
        out.close();
        if (!out) throw std::runtime_error("Cannot write replay");
        if (synthetic) {
            const auto run = soew::load_native_replay(argv[2]);
            auto empty = std::make_unique<soew::EncounterScene>();
            empty->script.map.resize(scene.script.map.size());
            soew::ReplaySession playback(run);
            std::size_t cursor = 0;
            for (std::size_t i = 0; i < run.events.size(); ++i) {
                const auto step = playback.step_playback(*empty, run, cursor);
                using Status = soew::ReplayStepStatus;
                if (!step.consumed_tick || cursor != i + 1 ||
                    step.status != (cursor == run.events.size() ? Status::Finished : Status::Running))
                    throw std::runtime_error("Synthetic replay diverged: " + step.error);
            }
            if (playback.summary() != recorder.replay().summary)
                throw std::runtime_error("Synthetic replay ended with a different state");
        }
        std::cout << "]\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
