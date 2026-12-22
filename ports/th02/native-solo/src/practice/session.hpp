#pragma once
#include "contract.hpp"
#include <exception>
#include <optional>
#include <utility>

namespace soew {
// Resolve an attempt once before dispatching scene preparation. The stored
// recipe remains unchanged so a retry can select again using the same mode.
template<class Generator>
std::uint32_t choose_practice_seed(const PracticeSpec &recipe,std::optional<std::uint32_t> prior_seed,Generator &&generate){
    if(recipe.seed_mode!=PracticeSeedMode::Random)return recipe.seed;
    const auto candidate=static_cast<std::uint32_t>(std::forward<Generator>(generate)());
    // Scene seeding uses the low byte of IRand's output (state bits 16..23).
    // Seeds differing only in the high byte would repeat the same random ring.
    constexpr std::uint32_t effective_mask=0x00ffffffu;
    return prior_seed&&((candidate^*prior_seed)&effective_mask)==0?candidate^1u:candidate;
}
class PracticeSession {
public:
    enum class Result { Running, Success, Failure };
    PracticeSpec recipe;
    explicit PracticeSession(PracticeSpec spec,std::optional<std::uint32_t> concrete_seed=std::nullopt)
        :recipe(spec),seed_(spec.seed_mode==PracticeSeedMode::Random?concrete_seed.value_or(spec.seed):spec.seed){}
    std::uint32_t seed()const{return seed_;}
    std::uint32_t samples()const{return samples_;}
    Result result()const{return result_;}
    const std::string &error()const{return error_;}
    bool simulation_error()const{return result_==Result::Failure&&!normal_loss_;}
    // The host binds a scene to its adapter by overload; no scene types enter this module.
    template<class Scene>
    void tick(Scene &scene,std::uint16_t input,bool group_key=false,bool dialogue_fast_forward=false,std::uint64_t pointer=0){
        auto game=practice_adapter(scene);
        if(result_!=Result::Running||game.paused())return;
        ++samples_;
        game.begin_frame(recipe.dialogue);
        const auto finish=[&](Result result){result_=result;game.finish();};
        const auto resolved=[&]{
            if(game.failed(error_,normal_loss_))finish(Result::Failure);
            else if(game.completed())finish(Result::Success);
            return result_!=Result::Running;
        };
        if(resolved())return;
        try{
            if(!game.advance(input,group_key,dialogue_fast_forward,pointer))return;
        }catch(const std::exception &e){
            error_=e.what();
            finish(Result::Failure);
            return;
        }
        resolved();
    }
private:
    std::uint32_t seed_,samples_=0;
    Result result_=Result::Running;
    bool normal_loss_=false;
    std::string error_;
};
}
