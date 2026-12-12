"""Start a read-only VS replica from the native round-start checkpoint."""
from pathlib import Path
import sys

root=Path(sys.argv[1])
def replace(path,before,after):
    file=root/path
    source=file.read_text(encoding='utf-8')
    if source.count(before)!=1:
        raise SystemExit(f'Unexpected match initializer source: {path}: {before[:70]}')
    file.write_text(source.replace(before,after),encoding='utf-8',newline='\n')

replace('include/th03/app/classic/classic_runner.hpp',
        '\tbool th03_direct_versus = false;',
        '\tbool th03_direct_versus = false;\n\tstd::optional<GameInit> th03_initial_match{};')
backend='src/app/classic/op/classic_op_session_backend.cpp'
replace(backend,'\t[[nodiscard]] std::expected<void, ClassicOpSessionError> start_vs_main()',r'''
    [[nodiscard]] std::expected<void, ClassicOpSessionError> start_vs_checkpoint(const GameInit& checkpoint)
    {
        const auto one=main_player_selection_from_paletted(checkpoint.paletted_character[0]);
        const auto two=main_player_selection_from_paletted(checkpoint.paletted_character[1]);
        if(!one||!two||!font||checkpoint.game_mode!=game_mode::vs_1p_2p)
            return std::unexpected(detail::session_error(ClassicOpSessionErrorCode::invalid_config));
        if(auto prepared=ensure_static_content();!prepared)return std::unexpected(std::move(prepared.error()));
        auto resources=loader->load_direct_vs(*one,*two);
        if(!resources)return std::unexpected(resource_error(std::move(resources.error())));
        auto created=MainProcess::create_checkpoint({.checkpoint=checkpoint,
            .game_options={.input_protocol=InputProtocol::live,.three_digit_combos=true},
            .initialize_fresh=true,.kotohime_compatibility=kotohime_compatibility},
            *resources,language_content.static_content()->compiled(),font_rom);
        if(!created)return std::unexpected(main_error(std::move(created.error())));
        if(!drain_audio(**created))return std::unexpected(detail::session_error(ClassicOpSessionErrorCode::audio_command_pending));
        auto driver=MainProcessDriver::create(process_operations(**created));
        if(!driver)return std::unexpected(detail::session_error(ClassicOpSessionErrorCode::backend_contract_failed));
        vs_process=std::move(*created);vs_driver=std::move(*driver);
        current_main_resident=vs_process->round_start_observation().start;
        th03_active_vs_backend=this;return {};
    }

\t[[nodiscard]] std::expected<void, ClassicOpSessionError> start_vs_main()'''.replace('\\t','\t'))
replace(backend,'\tif(initial_replay) {',
        '\tif(runner_request && runner_request->th03_initial_match) {\n'
        '\t\tstarted=backend->start_vs_checkpoint(*runner_request->th03_initial_match);\n'
        '\t} else if(initial_replay) {')
replace(backend,'\tif(backend->direct_vs_selection) {',
        '\tif(runner_request && runner_request->th03_initial_match) {\n'
        '\t\tresult.initial_scene=ClassicOpSessionScene::vs_main;\n'
        '\t} else if(backend->direct_vs_selection) {')
replace(backend,'std::expected<detail::ClassicOpSessionProductionBackend, ClassicOpSessionError>\n'
        'detail::create_classic_op_session_production_backend(',r'''
extern "C" const formats::ReplayDocument* th03_semantic_match_recording()
{
    auto* backend=th03_active_vs_backend;
    return backend&&backend->replay_recorder?backend->replay_recorder->document():nullptr;
}
std::expected<detail::ClassicOpSessionProductionBackend, ClassicOpSessionError>
detail::create_classic_op_session_production_backend(''')

# Native checkpoint construction supports live input as well as file playback.
declaration='''\t> create_replay(
\t\tconst MainReplayConfig &config,
\t\tstd::span<const LoadedMainResource> resources,
\t\tMainCompiledContent compiled_content,
\t\tstd::span<const std::byte> font_rom
\t);'''
replace('include/th03/app/main/main_process.hpp',declaration,
        declaration+'''\n\t[[nodiscard]] static std::expected<std::unique_ptr<MainProcess>, MainProcessError>
\tcreate_checkpoint(const MainReplayConfig&,std::span<const LoadedMainResource>,MainCompiledContent,std::span<const std::byte>);''')
replace('src/app/main/main_process.cpp','''MainProcess::create_replay(
\tconst MainReplayConfig &config,
\tstd::span<const LoadedMainResource> resources,
\tMainCompiledContent compiled_content,
\tstd::span<const std::byte> font_rom
)
{''','''MainProcess::create_replay(
\tconst MainReplayConfig &config,
\tstd::span<const LoadedMainResource> resources,
\tMainCompiledContent compiled_content,
\tstd::span<const std::byte> font_rom
)
{
    if(!valid_main_replay_config(config))return std::unexpected(process_error(MainProcessErrorCode::invalid_config));
    return create_checkpoint(config,resources,std::move(compiled_content),font_rom);
}

std::expected<std::unique_ptr<MainProcess>, MainProcessError>
MainProcess::create_checkpoint(const MainReplayConfig& config,std::span<const LoadedMainResource> resources,
    MainCompiledContent compiled_content,std::span<const std::byte> font_rom)
{''')
replace('src/app/main/main_process.cpp','''\tif(!valid_main_replay_config(config)) {
\t\treturn std::unexpected(process_error(''','''    auto validated=config;validated.game_options.input_protocol=InputProtocol::recorded_replay;
\tif((config.game_options.input_protocol!=InputProtocol::live && config.game_options.input_protocol!=InputProtocol::recorded_replay) || !valid_main_replay_config(validated)) {
\t\treturn std::unexpected(process_error(''')
replace('src/app/main/main_process.cpp','''\t\tcontinues_used,
\t\tsong
\t);''','''\t\tcontinues_used,
\t\tsong,
        config.game_options.input_protocol==InputProtocol::live
\t);''')
