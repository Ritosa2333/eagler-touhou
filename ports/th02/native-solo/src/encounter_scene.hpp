#pragma once
#include "stage_sprites.hpp"
#include "stage_ambient.hpp"
#include "road_weather.hpp"
#include "enemy_path_runtime.hpp"
#include "bullet_core.hpp"
#include "player_shots.hpp"
#include "enemy_damage.hpp"
#include "player_life.hpp"
#include "practice/assist_state.hpp"
#include "spark_core.hpp"
#include "item_core.hpp"
#include "score_core.hpp"
#include "pickup_core.hpp"
#include "bomb_renderer.hpp"
#include "midboss1_core.hpp"
#include "midboss2_core.hpp"
#include "midboss3_core.hpp"
#include "midboss4_core.hpp"
#include "extra_midboss_core.hpp"
#include "marisa_core.hpp"
#include "sigma_core.hpp"
#include "mima_core.hpp"
#include "stones_core.hpp"
#include "meira_core.hpp"
#include "rika_core.hpp"
#include "laser_core.hpp"
#include "dialogue_renderer.hpp"
#include "locale.hpp"
#include "sound_effects.hpp"
#include "stage_transition.hpp"
#include "local_coop.hpp"
#include "local_coop_art.hpp"
#include <map>
namespace soew {
// Visible original-art development slice, NOT a playable original stage.
// Original shots, life, pickup/score/sparks and optional Bomb combat phases.
// No Continue/Boss/midboss; sound requests are still recorded only.
// Tile-changing paths stop explicitly until the real consumer is wired.
struct EncounterScene:StageScene {
    StageSprites bank;
    std::filesystem::path assets_root;
    Language language=Language::Japanese;
    StageDialogue load_dialogue(unsigned id) const {
        auto result=StageDialogue::decode(StageScene::read(locale_asset(assets_root,language,"STAGE"+std::to_string(id)+".TXT")));
        result.configure(id);
        return result;
    }
    EnemyPathRuntime runtime{0,1234};
    BulletCore bullet_core;
    std::uint64_t sound_requests=0,hit_checks=0;
    SoundEffects sound;
    std::function<void(unsigned)> sound_output;
    std::size_t consumed_shot_sounds=0,consumed_bomb_sounds=0,consumed_pickup_sounds=0;
    unsigned observed_extend_sounds=0;
    void request_sound(unsigned id){++sound_requests;sound.request(id);}
    void update_sound(){if(auto id=sound.update();id&&sound_output)sound_output(*id);}
    unsigned rendered_page=0;
    bool reduced_effects=false;
    bool stock_boss_timing=false;
    bool stock_battle=false;
    bool preboss_score_pending=false,mima_frame_suspended=false;
    CoopPointerMotion solo_pointer;
    bool always_focus_point=false;
    bool local_player_guide=false;
    static constexpr bool stage4_overlay_enabled(int id,bool map_end){
        return id==3&&!map_end;
    }
    bool combat_enabled=false,survival_enabled=false;
    bool preparation_only=false,practice_mode=false,practice_completed=false,practice_show_dialogue=false;
    PracticeAssistState practice_assist;
    bool preboss_ready=false;
    PlayerLife life;
    bool effects_enabled=false;
    bool bombing_for_spawn=false;
    SparkCore sparks;
    ItemCore items;
    ScoreCore score_core;
    PickupCore pickups;
    PointnumCore numbers;
    bool pickup_enabled=false;
    bool weapon_blocked=false,bomb_enabled=false;
    BombCore bomb;
    std::optional<BombRenderer> bomb_art;
    bool midboss_enabled=false;
    Midboss1Core midboss;
    bool midboss2_enabled=false;
    Midboss2Core midboss2;
    bool midboss3_enabled=false;
    Midboss3Core midboss3;
    Midboss4Core midboss4;
    bool extra_road_enabled=false;
    ExtraMidbossCore extra_midboss;
    StageTileRing extra_tiles;
    void enable_extra_road(){
        if(stage!=5||rank!=4||ticks||runtime.ticks||runtime.blocked||extra_road_enabled)
            throw std::runtime_error("Extra road requires a fresh rank-4 stage 5 scene");
        extra_tiles.reset(background);
        extra_road_enabled=true;
    }
    SigmaCore sigma;
    ExtraSettlement extra_settlement;
    std::optional<StageSprites> sigma_art;
    bool sigma_enabled=false,sigma_music=false;
    void enable_extra(){
        auto art=bank.extra_art(assets_root);
        auto text=load_dialogue(5);
        auto renderer=DialogueRenderer::load(assets_root);
        enable_extra_road();sigma_art=std::move(art);dialogue=std::move(text);dialogue_art=std::move(renderer);
        preboss_enabled=transitions_enabled=true;
    }
    MarisaCore marisa;
    bool marisa_enabled=false;
    std::optional<StageSprites> stage4_intro_art,stage4_boss_art;
    bool marisa_music=false,stage5_entry_only=false;
    bool stage5_preview=false,mima_enabled=false,mima_music=false,mima_music_stopped=false;
    MimaCore mima;
    std::optional<StageSprites> stage5_intro_art,stage5_winged_art,stage5_final_art;
    std::optional<MimaCore::Result> stage5_result;
    enum class MimaPaint { Dot, Line, Circle, Fill };
    struct MimaDraw { MimaPaint kind; int x,y,a,b; unsigned color; };
    std::vector<MimaDraw> mima_draws;
    unsigned mima_tone=100,mima_delay=0,mima_delay_frame=0;
    std::array<std::uint8_t,3> mima_palette0{};
    void bind_marisa_battle(){
        if(stage!=3||!runtime.scroll.done||runtime.blocked||!stage4_boss_art)
            throw std::runtime_error("Invalid Marisa battle handoff");
        marisa=MarisaCore{};marisa_enabled=true;
        marisa_stars_=MarisaStarfield{};
        marisa_story_stars_=MarisaStoryStarfield{};
        midboss4.active=midboss4.visible=false;
        clear_enemies();
        death_patterns.fill(std::nullopt);
    }
    bool stones_enabled=false;
    StonesCore stones;
    std::map<unsigned,unsigned> stones_stripe;
    void bind_stones_battle(){
        if(stage!=2||!runtime.scroll.done||stones_enabled)throw std::runtime_error("Invalid Stones test binding");
        stones.init();stones.stock_sweep_limit=stock_boss_timing;stones_stripe.clear();lasers=LaserCore{};
        clear_enemies();
        stones_enabled=true;
    }
    bool meira_enabled=false,meira_appearance=false;
    unsigned appearance_frame=0;
    MeiraCore meira;
    MeiraCore::Inherited meira_handoff;
    bool rika_enabled=false;
    RikaCore rika;
    bool transitions_enabled=false,stage2_preview_boundary=false,stage3_preview_boundary=false;
    StageTransition transition;
    unsigned run_start_lives=2,run_start_bombs=3;
    unsigned continues_used=0;
    std::uint32_t highest_run_score=0;
    enum class ContinueChoice { Inactive, Release, Choose, Declined };
    ContinueChoice continue_choice=ContinueChoice::Inactive;
    bool continue_yes=true;
    std::uint32_t resident_frame=0;
    std::optional<RoadWeather> story_weather;
    std::string transition_error;
    LaserCore lasers;
    std::uint32_t rika_stage_frame=0;
    bool preboss_enabled=false,preboss_started=false,normal_rika_handoff=false;
    StageDialogue dialogue;
    std::optional<DialogueRenderer> dialogue_art;
    RikaCore::Inherited rika_handoff_context{0,0,0,0,0,0};
    std::vector<std::uint32_t> dialogue_snapshot;
    std::map<unsigned,unsigned> track_tiles; // Virtual map row*24+column -> tile.
    std::size_t consumed_bomb_sparks=0;
    std::size_t consumed_life_effects=0;
    PlayerShots shots;
    std::optional<LocalCoopState> coop;
    std::array<std::optional<BombRenderer>,3> coop_bombs;
    unsigned seat_count()const{return coop?coop->config.count:1;}
    PlayerLife &seat_life(unsigned i){return i?coop->extra[i-1].life:life;}
    const PlayerLife &seat_life(unsigned i)const{return i?coop->extra[i-1].life:life;}
    PlayerMotion &seat_motion(unsigned i){return i?coop->extra[i-1].player:player;}
    const PlayerMotion &seat_motion(unsigned i)const{return i?coop->extra[i-1].player:player;}
    PickupCore &seat_pickups(unsigned i){return i?coop->extra[i-1].pickups:pickups;}
    const PickupCore &seat_pickups(unsigned i)const{return i?coop->extra[i-1].pickups:pickups;}
    PlayerShots &seat_shots(unsigned i){return i?coop->extra[i-1].shots:shots;}
    const PlayerShots &seat_shots(unsigned i)const{return i?coop->extra[i-1].shots:shots;}
    unsigned alive_count()const{
        unsigned count=0;for(unsigned i=0;i<seat_count();++i)count+=!seat_life(i).game_over;
        return count;
    }
    bool run_over()const{return coop?alive_count()==0:life.game_over;}
    void enable_coop(LocalCoopConfig config){
        coop.emplace();coop->config=config;
        for(unsigned i=0;i<seat_count();++i){
            auto &p=seat_motion(i);auto &l=seat_life(i);
            p.shot=config.shots[i];l=PlayerLife(config.lives,config.bombs);
            seat_shots(i).slots.resize(PlayerShots::coop_capacity);
            coop->spawn_at(p,l,i);
            const auto shot=unsigned(p.shot);
            if(shot!=unsigned(config.shots[0])&&!coop_bombs[shot])coop_bombs[shot]=BombRenderer::load(assets_root,shot);
        }
    }
    const BombRenderer *current_bomb_art()const{
        if(coop&&coop_bombs[bomb.shot_type])return &*coop_bombs[bomb.shot_type];
        return bomb_art?&*bomb_art:nullptr;
    }
    std::optional<unsigned> aim_seat(int x,int y)const{
        if(!coop)return 0;
        std::optional<unsigned> result;
        std::int64_t nearest=std::numeric_limits<std::int64_t>::max();
        // Rotate exact ties on the simulation clock, including during rollback.
        const unsigned count=seat_count(),first=(ticks/120)%count;
        for(unsigned n=0;n<count;++n){
            const unsigned i=(first+n)%count;
            const auto &l=seat_life(i);
            if(l.game_over||l.hit||l.miss_active)continue;
            const auto &p=seat_motion(i);
            const std::int64_t dx=p.x+16-x,dy=p.y+24-y,dist=dx*dx+dy*dy;
            if(dist<nearest){nearest=dist;result=i;}
        }
        return result;
    }
    // Keep scripted patterns running through a team wipe without tracking a ghost.
    static constexpr CollisionPoint neutral_target{208,336};
    CollisionPoint aim_player(int x,int y)const{
        const auto seat=aim_seat(x,y);
        if(!seat)return neutral_target;
        const auto &p=seat_motion(*seat);
        return {p.x,p.y};
    }
    std::optional<unsigned> boss_aim_seat(unsigned page)const{
        if(!coop)return 0;
        if(marisa_enabled)return aim_seat(marisa.left+40,marisa.top+40);
        if(mima_enabled)return aim_seat(mima.left+72,mima.top+56);
        if(sigma_enabled)return aim_seat(sigma.left[page^1]+60,sigma.top[page^1]+60);
        if(meira_enabled)return aim_seat(meira.left[page^1]+40,meira.top[page^1]+40);
        return aim_seat(224,48);
    }
    bool coop_hit(unsigned seat){
        auto &l=seat_life(seat);
        if(l.game_over||l.hit||l.miss_active||l.invincibility||l.bomb_invincible)return false;
        l.register_hit();
        if(!coop_keep_bullets)coop->hit_clear=true;
        return true;
    }
    void coop_life_award(){
        for(unsigned i=0;i<seat_count();++i){
            auto &l=seat_life(i);
            if(l.lives<5)LocalCoopState::give_life(l);
            else if(!l.game_over&&l.bombs<5)++l.bombs;
        }
    }
    unsigned item_spare_stock()const{
        if(!coop)return life.lives;
        unsigned stock=5;
        for(unsigned i=0;i<seat_count();++i)stock=std::min(stock,unsigned(seat_life(i).lives));
        return stock;
    }
    void dialogue_bonus(){
        unsigned stock=coop?0u:life.lives;const auto before=score_core.extends;
        score_core.grant_dialogue_bonus(stock);
        if(coop){if(before!=score_core.extends)coop_life_award();}
        else life.lives=std::uint8_t(stock);
        lives=life.lives;
    }
    void publish_gameplay_score(){
        unsigned stock=coop?0u:life.lives,bomb_stock=life.bombs;
        const auto before=score_core.extends;
        score_core.update(stock,bomb_stock,stock_battle&&reduced_effects);
        if(coop){if(before!=score_core.extends)coop_life_award();}
        else{life.lives=std::uint8_t(stock);life.bombs=std::uint8_t(bomb_stock);}
        lives=life.lives;bombs=life.bombs;if(run_over())score_core.commit();
    }
    void publish_extend_sounds(){
        while(observed_extend_sounds<score_core.sound8){++observed_extend_sounds;request_sound(8);}
    }
    bool coop_challenge=false,coop_keep_bullets=false;
    void coop_pickup(unsigned i,unsigned type,int x,int y){
        auto &p=seat_pickups(i);auto &l=seat_life(i);
        const unsigned previous=p.power;
        unsigned spare=type==ItemCore::OneUp?0u:l.lives,stock=l.bombs;
        p.item_skill=items.item_skill;p.collect(type,x,y,spare,stock,numbers);items.item_skill=p.item_skill;
        if(type==ItemCore::OneUp){
            if(coop_challenge)++l.lives;
            else coop_life_award();
        }else if(type==ItemCore::Bomb){
            if(coop_challenge)++l.bombs;
            else for(unsigned j=0;j<seat_count();++j){
                auto &other=seat_life(j);if(!other.game_over&&other.bombs<5)++other.bombs;
            }
        }else if(type==ItemCore::Power||type==ItemCore::BigPower){
            unsigned receiver=i;
            if(previous==80){
                unsigned power=80;int distance=std::numeric_limits<int>::max();
                for(unsigned j=0;j<seat_count();++j){
                    if(seat_life(j).game_over)continue;
                    const auto v=seat_pickups(j).power;const auto &other=seat_motion(j);
                    const int dx=other.x+16-x,dy=other.y+24-y,d=dx*dx+dy*dy;
                    if(v<80&&(v<power||(v==power&&d<distance))){receiver=j;power=v;distance=d;}
                }
            }
            auto &dest=seat_pickups(receiver);
            if(receiver!=i||previous<80){
                const unsigned base=receiver==i?previous:dest.power;
                auto &half=coop->half_power[receiver];
                const bool two=seat_count()==2;
                const unsigned gain=type==ItemCore::BigPower?(two?15:20):two?(half?2:1):2;
                if(two&&type==ItemCore::Power)half=!half;
                dest.power=std::min(80u,base+gain);dest.overflow=0;
                seat_life(receiver).power=std::uint8_t(dest.power);
            }
        }
        l.power=std::uint8_t(p.power);
    }
    void step_rescue(){
        auto &c=*coop;
        for(unsigned i=0;i<seat_count();++i){
            auto &l=seat_life(i);auto &progress=c.rescue[i];const auto input=c.input[i];
            if(l.game_over||l.hit||!l.lives||c.fire_held[i]||(input&Bomb)){progress={};continue;}
            if(progress.age&&!--progress.age)progress={};
            int target=-1,best=48*48;
            for(unsigned j=0;j<seat_count();++j){
                const auto &other=seat_life(j);
                if(i==j||other.hit||(!other.game_over&&other.lives>=5))continue;
                const auto position=other.game_over?c.spawn(j):seat_life(j).current;
                const int dx=seat_motion(i).x-position.x,dy=seat_motion(i).y-position.y;
                const int distance=dx*dx+dy*dy;
                if(distance<best){target=int(j);best=distance;}
            }
            if(progress.target!=target)progress={};
            if(target<0||!(input&Focus)||(c.previous[i]&Focus))continue;
            progress.target=target;progress.age=25;
            if(++progress.presses<5)continue;
            --l.lives;auto &other=seat_life(unsigned(target));
            if(other.game_over){
                l.bombs/=2;
                c.revive(seat_motion(unsigned(target)),other,unsigned(target));
                other.bomb_invincible=bomb.active;c.hit_clear=true;
            }else LocalCoopState::give_life(other);
            progress={};request_sound(8);
        }
        c.previous=c.input;
    }
    EnemyDamage damage;
    std::vector<EnemyKillRequest> kills_recorded;
    std::array<std::optional<unsigned>,25> death_patterns;
private:
    HitboxMode hitbox_mode_=HitboxMode::Off;
    CollisionFrame collision_frame_;
    SpriteDepartures departures_;
    StageAmbient ambient_;
    MarisaStarfield marisa_stars_;
    MarisaStoryStarfield marisa_story_stars_;
    struct EnemyDraw {unsigned pattern,generation;RenderPoint position;StageSprites::Paint paint;};
    std::array<std::optional<EnemyDraw>,25> enemy_draws_{};
    void clear_enemies(){
        for(auto &e:runtime.enemies.slots)if(e.raw[0xe]==1)e.raw[0xe]=2;
        enemy_draws_={};
        departures_.clear(MotionTrack::Enemy);
    }
    void clear_bullets(unsigned page){bullet_core.clear(page);departures_.clear(MotionTrack::Bullet);}
    bool hitbox_battle_visible()const{
        return survival_enabled&&!life.miss_active&&!preparation_only&&!practice_completed&&!stage2_preview_boundary&&!stage3_preview_boundary&&
            !stage5_entry_only&&!stage5_result&&!mima_delay&&!dialogue.active()&&!run_over()&&
            (!transitions_enabled||!transition.active())&&extra_settlement.phase==ExtraSettlement::Phase::Inactive&&
            !runtime.blocked&&!weapon_blocked&&!sigma.blocked&&!mima.blocked_reason()&&transition_error.empty();
    }
    const CollisionFrame *sampled_collision_frame()const{
        if(collision_frame_.scene!=this||collision_frame_.completed_tick!=ticks||
           collision_frame_.page!=rendered_page||!hitbox_battle_visible())return nullptr;
        return &collision_frame_;
    }
    bool sigma_view_shift()const{return sigma_enabled&&sigma.shake&&!reduced_effects;}
    unsigned stage3_opening_shift()const{return !stones_enabled&&battle_presentation()?ambient_.opening_shift(reduced_effects):0;}
    struct DeathPresentation {unsigned slowdown=1,tone=100,shift=0;};
    template<class Effects>
    DeathPresentation death_presentation(const Effects &effects,unsigned count)const{
        DeathPresentation out;
        for(unsigned i=0;i<count;++i){
            const auto frame=effects[i].frame;
            if(frame<32||frame>=58)continue;
            const auto age=frame-32;
            // sub_FFF8 writes each of these independently, in request order.
            out.slowdown=age<=20?3:age<24?2:1;
            if(!reduced_effects){
                if(age<=8)out.tone=100+70*(age&1);
                if(age<=20)out.shift=16*(age&1);
            }
        }
        return out;
    }
    bool battle_presentation()const{
        return !dialogue.active()&&(!transitions_enabled||transition.phase==StageTransition::Phase::Battle);
    }
    DeathPresentation boss_death_presentation()const{
        if(!battle_presentation())return {};
        if(marisa_enabled&&marisa.defeated)return death_presentation(marisa.death_effects,marisa.death_effect_count);
        if(stones_enabled)return death_presentation(stones.death_effects,stones.death_effect_count);
        return {};
    }
public:
    void seek_practice_ambient(unsigned progress){
        const StageScroll road(stage);
        ambient_.seek_practice(progress,8u*road.interval/road.speed,reduced_effects);
    }
    unsigned presentation_slowdown()const{
        if(sigma_enabled&&!sigma.done)return sigma.slowdown;
        if(!stones_enabled&&battle_presentation()&&ambient_.opening_shake())return 3;
        return boss_death_presentation().slowdown;
    }
    bool marisa_terminal_frame()const{
        return marisa_enabled&&marisa.terminal_death_frame()&&battle_presentation();
    }
    bool stones_terminal_frame()const{
        return stones_enabled&&stones.terminal_death_frame()&&battle_presentation();
    }
    bool boss_terminal_frame()const{return marisa_terminal_frame()||stones_terminal_frame();}
    void invalidate_hitboxes(){collision_frame_.scene=nullptr;}
    void set_hitbox_mode(HitboxMode mode){
        if(mode==hitbox_mode_)return;
        hitbox_mode_=mode;invalidate_hitboxes();
    }
    const CollisionFrame *collision_snapshot()const{
        return hitbox_mode_==HitboxMode::Off?nullptr:sampled_collision_frame();
    }
    void render_hitboxes(std::span<std::uint32_t> pixels)const{
        if(const auto *display=collision_snapshot())draw_collision_frame(pixels,*display,reduced_effects,-int(boss_death_presentation().shift+stage3_opening_shift()));
    }
    static EncounterScene load(const std::filesystem::path &root,int id,int shot,int selected_rank,int spare,int stock,Language language=Language::Japanese){
        EncounterScene out;out.language=language;static_cast<StageScene&>(out)=StageScene::load(root,id,shot,selected_rank,spare,stock);
        out.run_start_lives=unsigned(spare);out.run_start_bombs=unsigned(stock);
        out.assets_root=root;out.bank=StageSprites::load(root,id);out.runtime=EnemyPathRuntime(id,1234);out.bullet_core=BulletCore(selected_rank);
        out.ambient_=StageAmbient(id);
        out.life=PlayerLife(static_cast<unsigned>(spare),static_cast<unsigned>(stock));out.life.draw=out.life.current;out.life.pattern=0;out.bomb.stage_used=0;out.bombing_for_spawn=false;
        if(out.bank.next<=128)throw std::runtime_error("No original encounter sprites");
        // Original template auto-fire cadence scales at loader time. Preserve
        // original extraction; apply signed16 changes to scene-local copy only.
        for(auto &enemy:out.script.enemies){int cadence=enemy_s16(unsigned(enemy.raw[26])|(unsigned(enemy.raw[27])<<8));if(selected_rank==0)cadence=enemy_s16(unsigned(cadence*2));else if(selected_rank==2||selected_rank==3)cadence=cadence>=0?cadence/2:-((-cadence+1)/2);enemy.raw[26]=static_cast<std::uint8_t>(cadence);enemy.raw[27]=static_cast<std::uint8_t>(unsigned(cadence)>>8);}
        return out;
    }
    // Diagnostic battle binding ONLY; normal map-end dialogue is not skipped.
    void bind_rika_battle(const RikaCore::Inherited &old){
        if(stage!=0||unsigned(runtime.scroll.line)!=old.scroll_line)throw std::runtime_error("Rika context must match frozen scene scroll");
        rika.init(unsigned(rank),old);rika_stage_frame=0;rika_enabled=true;midboss_enabled=false;
        clear_enemies();
    }
    void bind_meira_battle(){if(stage!=1)throw std::runtime_error("Invalid Meira stage");meira.init(unsigned(rank),meira_handoff);meira_enabled=true;midboss2_enabled=false;bullet_core.special.u3=2;clear_enemies();}
    void clear_shots(){
        for(unsigned i=0;i<seat_count();++i){auto &pool=seat_shots(i).slots;std::fill(pool.begin(),pool.end(),PlayerShots::Slot{});}
        departures_.clear(MotionTrack::Shot);
    }
    bool continue_prompt()const{return continue_choice==ContinueChoice::Release||continue_choice==ContinueChoice::Choose;}
    void update_continue(std::uint16_t input,bool held){
        // th02_main.asm:800–815,1306–1328,2237–2345. Resume in the
        // existing scene; only a successfully accepted credit belongs to the run.
        if(continue_choice==ContinueChoice::Inactive){
            continue_yes=true;
            continue_choice=(rank<4&&continues_used<3)?ContinueChoice::Release:ContinueChoice::Declined;
            return;
        }
        if(continue_choice==ContinueChoice::Release){if(!input&&!held)continue_choice=ContinueChoice::Choose;return;}
        if(continue_choice!=ContinueChoice::Choose)return;
        if(input&Up)continue_yes=true;
        if(input&Down)continue_yes=false;
        if(input&Cancel){continue_choice=ContinueChoice::Declined;return;}
        if(!(input&(Shot|OK)))return;
        if(!continue_yes){continue_choice=ContinueChoice::Declined;return;}
        ++continues_used;
        highest_run_score=std::max(highest_run_score,score_core.score);
        score_core.score=score_core.delta=score_core.transferred=0;
        life.lives=std::uint8_t(run_start_lives);life.bombs=std::uint8_t(run_start_bombs);
        lives=life.lives;bombs=life.bombs;
        life.power=1;pickups.power=1;pickups.overflow=10;
        items.bigpower_override=unsigned(stage)%5+2;
        life.hit=life.miss_active=life.game_over=life.bomb_invincible=false;
        life.miss_frame=0;life.invincibility=200;
        life.positions={PlayerLife::Point{},PlayerLife::Point{}};
        life.current=life.draw=life.positions[0];life.pattern=0;
        player=PlayerMotion(player.shot);clear_bullets(runtime.page);
        if(stock_battle){life.stage_misses=0;clear_shots();}
        if(bomb.active)bomb.finish();
        if(coop){
            for(unsigned i=0;i<seat_count();++i){
                auto &l=seat_life(i);auto &p=seat_motion(i);
                coop->revive(p,l,i);
                l.lives=std::uint8_t(run_start_lives);l.bombs=std::uint8_t(run_start_bombs);l.invincibility=200;
                l.power=1;seat_pickups(i).power=1;
            }
            coop->previous=coop->input;coop->rescue={};coop->half_power={};clear_shots();
        }
        continue_choice=ContinueChoice::Inactive;
        transition.phase=StageTransition::Phase::Entry;transition.frame=0;
    }
    void start_postboss(){
        player.clear_focus();
        dialogue_snapshot.clear();dialogue_snapshot.resize(640*400);render(dialogue_snapshot,false);
        if(!practice_mode){
            dialogue_bonus();
        }
        dialogue.continues_used=continues_used;
        dialogue.start_postboss();transition.phase=StageTransition::Phase::Postboss;
    }
    void finish_postboss(bool key){
        unsigned misses=0,points=0;
        for(unsigned i=0;i<seat_count();++i){misses+=seat_life(i).stage_misses;points+=seat_pickups(i).points_collected;}
        transition.bonus=StageBonus::regular(rank,life.playperf,bomb.stage_used,misses,run_start_bombs,run_start_lives,points);
        score_core.add(transition.bonus.internal_bonus);dialogue_bonus();
        sound.current=255;sound.frame=0;transition.bonus_ready(key);
    }
    EncounterScene next_stage(bool strict_stage4=false)const{
        if(stage>3||(stage==3&&(!marisa_enabled||!marisa.cleared))||transition.phase!=StageTransition::Phase::Ready)throw std::runtime_error("Invalid stage transition request");
        auto next=load(assets_root,stage+1,player.shot,rank,life.lives,life.bombs,language);
        next.combat_enabled=combat_enabled;next.survival_enabled=survival_enabled;next.pickup_enabled=pickup_enabled;
        next.reduced_effects=reduced_effects;next.set_hitbox_mode(hitbox_mode_);next.always_focus_point=always_focus_point;
        next.local_player_guide=local_player_guide;
        next.stock_boss_timing=stock_boss_timing;
        next.stock_battle=stock_battle;
        if(stock_battle)next.bullet_core.easy_skip=bullet_core.easy_skip;
        next.continues_used=continues_used;next.highest_run_score=highest_run_score;
        next.run_start_lives=run_start_lives;next.run_start_bombs=run_start_bombs;next.resident_frame=resident_frame;
        if(story_weather){
            next.story_weather=story_weather;
            if(stage==0)next.story_weather->leave_stage1();
            next.runtime.random.cursor=runtime.random.cursor;
        }
        next.life.start_bombs=life.start_bombs;next.life.playperf=life.playperf;next.life.power=life.power;next.life.total_misses=life.total_misses;
        next.life.contacts=life.contacts;
        next.score_core=score_core;next.score_core.stage_extend_init();next.observed_extend_sounds=next.score_core.sound8;
        next.pickups.power=pickups.power;next.pickups.overflow=pickups.overflow;next.pickups.collect_skill=pickups.collect_skill;next.pickups.item_skill=pickups.item_skill;
        next.items.item_skill=items.item_skill;next.items.drop_cycle=items.drop_cycle;next.items.cycle=items.cycle;next.items.bigpower_override=items.bigpower_override;
        if(effects_enabled){IRand rng(resident_frame);next.sparks.initialize(rng,stock_battle&&reduced_effects);next.runtime.random.fill(rng);next.items.initialize(next.runtime.random);next.effects_enabled=true;}
        if(bomb_enabled){next.enable_bombing();next.bomb.total_used=bomb.total_used;next.bomb.activations=bomb.activations;}
        if(coop){
            next.enable_coop(coop->config);
            next.coop->half_power=coop->half_power;
            for(unsigned i=0;i<seat_count();++i){
                const auto &old=seat_life(i);auto &l=next.seat_life(i);
                l.lives=old.lives;l.bombs=old.bombs;l.power=old.power;l.playperf=old.playperf;l.total_misses=old.total_misses;
                next.seat_pickups(i).power=seat_pickups(i).power;next.seat_pickups(i).overflow=seat_pickups(i).overflow;
                if(old.game_over)next.coop->revive(next.seat_motion(i),l,i);
            }
        }
        next.sound.enabled=sound.enabled;next.sound_output=sound_output;
        if(next.stage==1){next.midboss2_enabled=true;next.enable_preboss();}
        if(next.stage==2){next.midboss3_enabled=true;next.enable_preboss();}
        if(next.stage==3&&!strict_stage4&&next.script.known_stage4_short_timeline)
            next.script.enable_stage4_compatibility();
        if(next.stage==4)next.stage5_entry_only=true;
        next.transitions_enabled=true;next.transition.phase=StageTransition::Phase::Entry;next.transition.frame=0;
        return next;
    }
    void enable_stage5_preview(){
        if(stage!=4||practice_mode)throw std::runtime_error("Invalid Stage 5 preview scene");
        if(stage5_preview)return;
        auto intro=bank.stage5_art(assets_root,StageSprites::Stage5Art::Intro);
        auto winged=bank.stage5_art(assets_root,StageSprites::Stage5Art::Winged);
        auto final=bank.stage5_art(assets_root,StageSprites::Stage5Art::Final);
        auto text=load_dialogue(4);
        auto portrait=DialogueRenderer::load(assets_root);
        stage5_intro_art=std::move(intro);stage5_winged_art=std::move(winged);stage5_final_art=std::move(final);
        dialogue=std::move(text);dialogue_art=std::move(portrait);
        mima_palette0=background.palette[0];mima_draws.reserve(820);
        preboss_enabled=stage5_preview=true;stage5_entry_only=false;
    }
    void bind_mima_battle(){
        if(stage!=4||!stage5_preview||!runtime.scroll.done||runtime.blocked||!dialogue.preboss_complete()||dialogue.active())
            throw std::runtime_error("Invalid Mima battle handoff");
        mima=MimaCore{};mima_enabled=true;
        clear_enemies();
        death_patterns.fill(std::nullopt);
        if(combat_enabled)clear_shots(); // sub_D376 clears live shot slots.
        transition.phase=StageTransition::Phase::Battle;
    }
    void start_mima_defeat(){
        const bool final=mima.event==MimaCore::Event::FinalDefeated;
        if(!final){
            if(combat_enabled)clear_shots();
            if(!practice_mode&&effects_enabled){
                dialogue_bonus();
            }
            mima_tone=100; // dialog_pre restores the normal palette tone.
        }else{mima_music=false;mima_music_stopped=true;}
        player.clear_focus();
        dialogue_snapshot.resize(640*400);render(dialogue_snapshot);
        dialogue.start_stage5_defeat(continues_used,final);
        transition.phase=StageTransition::Phase::Postboss;
    }
    void complete_mima_dialogue(){
        MimaCore::Hooks h;h.random8=[&]{return unsigned(runtime.random.next8());};
        const auto result=mima.event==MimaCore::Event::Form1Defeated?mima.resolve_form1(h,continues_used):mima.resolve_final(continues_used);
        const bool resume_frame=mima_frame_suspended&&result.enter_form2;
        mima_frame_suspended=false;
        if(result.ending&&practice_mode){
            practice_completed=true;
        }else if(result.ending){
            score_core.score+=result.bonus;
            if(score_core.score>score_core.hiscore)score_core.hiscore=score_core.score;
            highest_run_score=std::max(highest_run_score,score_core.score);
            stage5_result=result;
        }else if(result.enter_form2){
            mima_draws.clear();dialogue_snapshot.clear();transition.phase=StageTransition::Phase::Battle;
            if(resume_frame){
                CollisionFrame coop_hazards;
                commit_mima_gameplay_frame(nullptr,coop_hazards);
            }
        }
    }
    void force_mima_sound(unsigned id){++sound_requests;if(auto play=sound.force(id);play&&sound_output)sound_output(*play);}
    void tick_mima_delay(){
        update_sound();
        ++mima_delay_frame;
        if(mima.event==MimaCore::Event::FinalDefeated&&
            ((dialogue.current==54&&mima_delay_frame==1)||(dialogue.current==55&&mima_delay_frame==31)||
             (dialogue.current==57&&(mima_delay_frame==1||mima_delay_frame==21||mima_delay_frame==41))))force_mima_sound(5);
        if(mima_delay_frame>=mima_delay){mima_delay=mima_delay_frame=0;if(!dialogue.active())complete_mima_dialogue();}
    }
    void enable_preboss(){
        if(stage>3)throw std::runtime_error("Unsupported preboss stage");
        if(stage==3){
            stage4_intro_art=bank.stage4_art(assets_root,StageSprites::Stage4Art::MimaIntro);
            stage4_boss_art=bank.stage4_art(assets_root,StageSprites::Stage4Art::Marisa);
        }
        dialogue=load_dialogue(unsigned(stage));dialogue_art=DialogueRenderer::load(assets_root);preboss_enabled=true;
    }
    bool can_start_preboss()const{
        return preboss_enabled&&!preboss_started&&runtime.scroll.done&&!rika_enabled&&!meira_enabled&&
            !runtime.blocked&&!weapon_blocked&&!(survival_enabled&&run_over());
    }
    void start_preboss(){
        if(!can_start_preboss())return;
        player.clear_focus();
        // Capture existing sprites/bullets/terrain once; blocking source dialog
        // does not advance gameplay or re-render simulation underneath the box.
        if(!preparation_only){
            dialogue_snapshot.resize(640*400);
            if(stage==3||stage5_preview||sigma_art){
                // th02_main.asm:22396–22475 clears both pages and redraws the player.
                if(stage!=3)scroll.line=runtime.scroll.line=0;
                std::fill(dialogue_snapshot.begin(),dialogue_snapshot.end(),stage5_rgb(background.palette[0]));
                draw_mima_dialogue_player(dialogue_snapshot);
            }else render(dialogue_snapshot);
        }
        if(effects_enabled&&!(practice_mode&&practice_show_dialogue)){
            dialogue_bonus();
        }
        rika_handoff_context.phase_frame=midboss.phase_frame;rika_handoff_context.scroll_line=unsigned(runtime.scroll.line);
        meira_handoff.phase_frame=midboss2.phase_frame;
        dialogue.continues_used=continues_used;
        preboss_started=true;dialogue.start_preboss();
    }
    void enable_midboss(){if(stage!=0)throw std::runtime_error("Only stage1 midboss supported");midboss_enabled=true;}
    void enable_bombing(){bomb.init(static_cast<unsigned>(player.shot));bomb_art=BombRenderer::load(assets_root,static_cast<unsigned>(player.shot));bomb_enabled=true;}
    void enable_effects(std::uint32_t seed=1234){
        if(story_weather&&stage==0)resident_frame=seed;
        // Reproducible development init: IRand seeds64 spark defaults BEFORE
        // filling ring; item init then consumes one ring byte. Other original
        // initialization users/clock seed are NOT yet modeled, no parity claim.
        IRand rng(seed);sparks.initialize(rng,stock_battle&&reduced_effects);runtime.random.fill(rng);items.initialize(runtime.random);effects_enabled=true;
    }
    bool assist(PracticeTool tool)const{return !preparation_only&&practice_assist.enabled(tool);}
    bool start_solo_bomb(){
        if(!bomb_enabled||!bomb.start(life.bombs,unsigned(player.shot),assist(PracticeTool::Bombs)))return false;
        life.bomb_invincible=true;return true;
    }
    void handle_assisted_hit(){
        if(!life.hit||life.miss_active||(!assist(PracticeTool::Invincible)&&!assist(PracticeTool::AutoBomb)))return;
        life.negate();if(!life.hit)return;
        if(assist(PracticeTool::Invincible)){request_sound(2);life.invincibility=30;life.hit=false;}
        else if(start_solo_bomb())life.hit=false;
    }
    void clear_team_hit(unsigned page){
        if(coop&&coop->hit_clear){clear_bullets(page);lasers.slots={};coop->hit_clear=false;}
    }
    void tick(std::uint16_t input,bool dialogue_group_key=false,bool dialogue_fast_forward=false,std::uint64_t pointer=0){
        solo_pointer.sample(pointer,false,(input&Focus)!=0);
        if(paused)return;
        if(coop)coop->input[0]=input;
        if(!(input&Focus))player.clear_focus();
        const auto action_input=std::uint16_t(input&~Focus);
        invalidate_hitboxes();
        if(practice_completed)return;
        if(extra_settlement.terminal())return;
        if(extra_settlement.showing_bonus()||extra_settlement.phase==ExtraSettlement::Phase::GameOver){extra_settlement.tick(dialogue_group_key);return;}
        if(sigma_art&&run_over()&&!sigma.done){extra_settlement.lose(dialogue_group_key);return;}
        if(run_over()&&transitions_enabled&&!sigma_art&&survival_enabled&&!practice_mode){
            update_continue(action_input,dialogue_group_key);return;
        }
        if(practice_mode&&!practice_show_dialogue&&!preparation_only&&((rika_enabled&&rika.done)||(meira_enabled&&meira.done))){practice_completed=true;return;}
        if(transitions_enabled&&stage==2&&!midboss3_enabled&&runtime.scroll.progress>=0x67){stage3_preview_boundary=true;return;}
        if(transitions_enabled&&stage==1&&!midboss2_enabled&&!meira_enabled&&runtime.scroll.progress>=0x50){stage2_preview_boundary=true;return;}
        if(transitions_enabled&&transition.active()&&transition.phase!=StageTransition::Phase::Postboss){transition.tick(dialogue_group_key);return;}
        if(stage5_entry_only||stage5_result)return;
        if(mima_delay){tick_mima_delay();return;}
        if(stage==3&&runtime.scroll.done&&!runtime.blocked&&!preboss_enabled&&!practice_mode&&!weapon_blocked&&!run_over())enable_preboss();
        if(preboss_enabled&&dialogue.active()){
            if(dialogue.phase==StageDialogue::Phase::IntroAppearance){
                if(stage==3){
                    update_sound();
                    // The first interlude waits 10 updates, then runs the 150-step
                    // reveal and ten 3-update tone steps (ASM 22269–22389, 22494–22498).
                    const bool marisa_intro=dialogue.current==StageDialogue::stage4_generic_end;
                    if(++appearance_frame==11&&!marisa_intro)request_sound(9);
                    if(appearance_frame>=(marisa_intro?10u:190u)){
                        if(marisa_intro){marisa_music=true;request_sound(10);}
                        dialogue.continue_after_appearance();appearance_frame=0;
                    }
                }else if(stage==4){
                    update_sound();
                    const bool winged=dialogue.current==StageDialogue::stage5_winged;
                    ++appearance_frame;
                    if(!winged&&appearance_frame==11)request_sound(9);
                    if(winged&&appearance_frame==18){request_sound(10);update_sound();}
                    // White out: 1 + 17 VSYNCs. White in: 1 + 17*3 VSYNCs.
                    if(appearance_frame>=(winged?70u:190u)){
                        if(winged)mima_music=true;
                        dialogue.continue_after_appearance();appearance_frame=0;
                    }
                }else if(stage==5){
                    update_sound();
                    if(++appearance_frame==StageDialogue::extra_appearance_peak){
                        clear_bullets(runtime.page);clear_shots();sigma_music=true;
                    }
                    if(appearance_frame>=StageDialogue::extra_appearance_end){dialogue.continue_after_appearance();appearance_frame=0;}
                }else{++appearance_frame;if(appearance_frame==16)meira_appearance=true;if(appearance_frame>=32)dialogue.continue_after_appearance();}
                return;
            }
            if(stage==4){
                update_sound();const unsigned before=dialogue.current;
                const bool slide_out=stock_boss_timing&&mima.event==MimaCore::Event::Form1Defeated&&!continues_used;
                const bool complete=dialogue.tick(action_input!=0,dialogue_group_key,dialogue_fast_forward,slide_out);
                if(mima.event==MimaCore::Event::FinalDefeated&&dialogue.current!=before){
                    // dialog.cpp:551–587: five flashes, with 10/30/20/20/20/20/20 VSYNC delays.
                    constexpr std::array<unsigned,4> delays={12,52,20,118};
                    mima_delay=delays.at(dialogue.current-54);
                    mima_delay_frame=0;
                }else if(complete){
                    if(!dialogue.postboss)bind_mima_battle();
                    else if(mima.event==MimaCore::Event::Form1Defeated&&continues_used){mima_music=false;mima_music_stopped=true;mima_delay=221;mima_delay_frame=0;}
                    else complete_mima_dialogue();
                }
                return;
            }
            if(dialogue.tick(action_input!=0,dialogue_group_key,dialogue_fast_forward)){
                if(dialogue.postboss&&practice_mode){
                    practice_completed=true;
                }else if(stage==5){
                    if(dialogue.postboss){
                        const auto b=ExtraBonus::calculate(life.stage_misses,bomb.stage_used,sigma.sigma_frame,pickups.points_collected);
                        if(extra_settlement.begin(b,dialogue_group_key)){
                            // The EX overlay uses the same bonus grant as the original:
                            // add the pending delta, process an extend, then freeze scoring.
                            score_core.add(b.internal_bonus);
                            dialogue_bonus();
                        }
                    }else{sigma.init();sigma_enabled=true;clear_enemies();for(auto &e:runtime.enemies.slots)e.raw[0xe]=0;death_patterns.fill(std::nullopt);}
                }else if(dialogue.postboss)finish_postboss(dialogue_group_key);
                else if(stage==3)bind_marisa_battle();
                else if(stage==2)bind_stones_battle();
                else if(stage==1)bind_meira_battle();else{bind_rika_battle(rika_handoff_context);normal_rika_handoff=true;}
                if(preboss_score_pending){
                    preboss_score_pending=false;
                    publish_gameplay_score();
                    publish_extend_sounds();
                }
            }
            return;
        }
        if(transitions_enabled&&marisa_enabled&&marisa.cleared&&!run_over()&&transition.phase==StageTransition::Phase::Battle){start_postboss();return;}
        if(transitions_enabled&&stones_enabled&&stones.done()&&!run_over()&&transition.phase==StageTransition::Phase::Battle){start_postboss();return;}
        if(transitions_enabled&&meira_enabled&&meira.done&&!run_over()&&transition.phase==StageTransition::Phase::Battle){start_postboss();return;}
        if(transitions_enabled&&rika_enabled&&rika.done&&!run_over()&&transition.phase==StageTransition::Phase::Battle){start_postboss();return;}
        if(preboss_enabled&&runtime.scroll.done&&!rika_enabled&&!meira_enabled&&!preboss_started){start_preboss();return;}
        if(sigma_enabled&&sigma.done){if(practice_mode&&!practice_show_dialogue)practice_completed=true;else start_postboss();return;}
        if(paused||runtime.blocked||(runtime.scroll.done&&!rika_enabled&&!meira_enabled&&!stones_enabled&&!marisa_enabled&&!mima_enabled&&!sigma_enabled)|| (marisa_enabled&&marisa.cleared)||(stones_enabled&&stones.done())||(rika_enabled&&rika.done)||(meira_enabled&&meira.done)||(survival_enabled&&run_over())||weapon_blocked||mima.blocked_reason()||sigma.blocked)return;
        if(mima_enabled&&mima.event!=MimaCore::Event::None){start_mima_defeat();return;}
        update_sound();
        const std::uint32_t logic_frame=rika_enabled?rika_stage_frame:static_cast<std::uint32_t>(ticks);
        const auto page=runtime.page;
        const bool enemy_invincible=assist(PracticeTool::EnemyInvincible),lock_timeout=assist(PracticeTool::Timeout);
        const auto start_coop_bomb=[&](unsigned i){
            auto &l=seat_life(i);
            if(!bomb.start(l.bombs,unsigned(seat_motion(i).shot)))return;
            coop->bomb_owner=i;
            for(unsigned j=0;j<seat_count();++j)if(!seat_life(j).game_over)seat_life(j).bomb_invincible=true;
        };
        const auto damage_query=[&](int x,int y,int w,int h,std::uint32_t frame,unsigned mask=1){
            unsigned value=0;
            for(unsigned i=0;i<seat_count();++i)
                value+=seat_shots(i).damage(page,x,y,w,h,[&](const auto &p){if(effects_enabled)sparks.add(p.left,p.top,p.speed,p.count,p.as_sprite,page,true);});
            if(enemy_invincible)return 0u;
            if(bomb_enabled)value+=bomb.damage(frame,mask);
            if(effects_enabled)score_core.add_hit_lowword(std::uint16_t(value));
            return value;
        };
        auto *display=hitbox_mode_!=HitboxMode::Off&&hitbox_battle_visible()?&collision_frame_:nullptr;
        CollisionFrame coop_hazards;
        if(coop)coop_hazards.begin(HitboxMode::All,logic_frame,page);
        auto *boss_hazards=coop?&coop_hazards:display;
        if(display)display->begin(hitbox_mode_,logic_frame,page);
        departures_.advance();
        const bool ordered_mima=mima_enabled&&stock_boss_timing;
        if(!ordered_mima)rendered_page=page;
        bullet_core.begin_frame(page);
        if(midboss_enabled)midboss.begin_frame(page);
        if(midboss2_enabled)midboss2.begin_frame(page);
        if(midboss3_enabled)midboss3.begin_frame(page);
        if(meira_enabled)meira.begin_frame(page);
        if(rika_enabled)rika.begin_frame(page);
        if(sigma_enabled)sigma.begin_frame(page);
        if(rika_enabled||stones_enabled||stage==3||sigma_enabled)lasers.begin_frame(logic_frame);
        const bool suppress_midboss_formations=(midboss_enabled&&midboss.active)||(midboss2_enabled&&midboss2.active)||(midboss3_enabled&&midboss3.active);
        const unsigned midboss_progress=runtime.scroll.progress;
        if(stage==3)midboss4.begin_frame(page);
        const bool extra_road_frame=extra_road_enabled&&!runtime.scroll.done;
        const bool weather_frame=story_weather&&stage<=1;
        if(!marisa_enabled&&(midboss_enabled||midboss2_enabled||midboss3_enabled||stage==3||extra_road_frame)){runtime.prepare_frame(script,suppress_midboss_formations||midboss4.active||(extra_road_frame&&extra_midboss.active));if(runtime.blocked)return;}
        if(weather_frame)story_weather->tick(stage,page,reduced_effects,runtime.random);
        if(extra_road_frame)extra_midboss.trigger(midboss_progress);
        if(stage==3)midboss4.trigger(midboss_progress);
        // Source formation dispatch precedes the trigger equality check.
        if(midboss_enabled)midboss.trigger(runtime.scroll.progress);
        if(midboss2_enabled)midboss2.trigger(runtime.scroll.progress);
        if(midboss3_enabled)midboss3.trigger(runtime.scroll.progress);
        if(combat_enabled)for(unsigned i=0;i<seat_count();++i)seat_shots(i).begin_frame(page);
        if(effects_enabled){items.begin_frame(page);numbers.begin_frame(page);sparks.begin_frame(page);}
        if(stage==2){
            ambient_.tick(false,reduced_effects);
            if(ambient_.opening_explosion())request_sound(14);
        }
        for(auto &pattern:death_patterns)pattern.reset();
        enemy_draws_={};
        const auto paint_enemy=[&](unsigned slot,const EnemySlots::Slot &enemy,unsigned pattern,StageSprites::Paint paint){
            enemy_draws_[slot]=EnemyDraw{pattern,runtime.enemies.motion_generation[slot],enemy_motion(enemy),paint};
        };
        bullet_core.playperf=life.playperf;
        EnemyEffectSink sink;
        const auto spawn_bullet=[&](const EnemyBulletRequest &request,bool suppress){
            const auto target=aim_player(request.left,request.top);
            return bullet_core.add(request,page,target.x,target.y,runtime.random,suppress);
        };
        sink.bullet=[&](auto request){return spawn_bullet(request,bomb_enabled&&bomb.active);};
        sink.sound=[&](unsigned id){request_sound(id);return true;};
        const char *tile_error=nullptr;
        if(extra_road_frame)sink.tile=[&](const EnemyTileRequest &r){
            if((tile_error=extra_tiles.write_error(background,r.left,r.vram_y,r.image)))return false;
            extra_tiles.set_and_put_both(background,r.left,r.vram_y,r.image);return true;
        };
        // Original invalidation carries pages, but does NOT refresh cached
        // player_topleft while a miss blocks input. Preserve that phase lag.
        bool accepts_input=true;
        if(survival_enabled){life.begin_frame(page);handle_assisted_hit();accepts_input=life.input_allowed();if(accepts_input){player.x=life.positions[page].x;player.y=life.positions[page].y;}}
        player.back_page=page;
        if(accepts_input){player.tick(input,coop?&coop->pointer[0]:&solo_pointer);if(survival_enabled)life.moved(page,player.x,player.y);}
        else player.clear_focus();
        if(survival_enabled){player.x=life.current.x;player.y=life.current.y;}
        if(coop)for(unsigned i=1;i<seat_count();++i){
            auto &p=seat_motion(i);auto &l=seat_life(i);
            l.begin_frame(page);p.back_page=page;
            if(l.input_allowed()){p.x=l.positions[page].x;p.y=l.positions[page].y;p.tick(coop->input[i],&coop->pointer[i]);l.moved(page,p.x,p.y);}
            else p.clear_focus();
            p.x=l.current.x;p.y=l.current.y;
        }
        if(coop){
            step_rescue();
            sink.chase_target=[&](int x,int y){
                const auto p=aim_player(x+16,y+16);
                return std::pair{p.x,p.y};
            };
        }
        const auto boss_seat=boss_aim_seat(page);
        CollisionPoint boss_target=neutral_target,boss_target_front=neutral_target;
        if(boss_seat){
            const auto &p=seat_motion(*boss_seat);
            const auto front=seat_life(*boss_seat).positions[page^1];
            boss_target={p.x,p.y};
            boss_target_front={front.x,front.y};
        }
        clear_team_hit(page);
        EnemyPathRuntime::CombatHooks combat;
        if(combat_enabled){
            const auto fired_before=shots.fired;
            shots.random=&runtime.random;shots.shot_type=static_cast<unsigned>(player.shot);shots.level=pickup_enabled?pickups.level():0;
            if(accepts_input){shots.option_left=player.x-16-player.last_dx;shots.option_top=player.y+16-player.last_dy;shots.input((input&Shot)!=0,page,player.x,player.y,input);}
            shots.target_x=-1;shots.target_y=-1;
            shots.random=nullptr;
            if(coop)for(unsigned i=1;i<seat_count();++i){
                auto &state=coop->extra[i-1];auto &p=state.player;auto &s=state.shots;
                const auto fired=s.fired;
                s.random=&runtime.random;s.shot_type=unsigned(p.shot);s.level=state.pickups.level();
                if(state.life.input_allowed()){s.option_left=p.x-16-p.last_dx;s.option_top=p.y+16-p.last_dy;s.input((coop->input[i]&Shot)!=0,page,p.x,p.y,coop->input[i]);}
                s.random=nullptr;s.target_x=s.target_y=-1;
                if(sound.shot_cadence.requests(s.sound_requests-state.shot_sounds,s.fired!=fired))request_sound(1);
                state.shot_sounds=s.sound_requests;
            }
            if(bomb_enabled){
                if(coop){
                    for(unsigned i=0;i<seat_count()&&!bomb.active;++i)
                        if((coop->input[i]&Bomb)&&seat_life(i).input_allowed())start_coop_bomb(i);
                }else if(accepts_input&&(input&Bomb))start_solo_bomb();
                if(bomb.clear_requested){clear_bullets(page);bomb.clear_requested=false;}
                bombing_for_spawn=bomb.active;
                bomb.update(runtime.random);
                if(bomb.clear_requested){clear_bullets(page);bomb.clear_requested=false;}
                if(bomb.finished){
                    if(coop)for(unsigned i=0;i<seat_count();++i){
                        auto &l=seat_life(i);l.bomb_invincible=false;
                        if(!l.game_over)l.invincibility=std::max<std::uint8_t>(l.invincibility,70);
                    }else{life.bomb_invincible=false;life.invincibility=70;}
                    bombing_for_spawn=false;
                }
                if(effects_enabled)while(consumed_bomb_sparks<bomb.spark_requests.size()){const auto &r=bomb.spark_requests[consumed_bomb_sparks++];sparks.add(r.x,r.y,r.speed,r.count,r.sprite,page);}
            }
            const auto shot_sounds=sound.shot_cadence.requests(shots.sound_requests-consumed_shot_sounds,shots.fired!=fired_before);
            consumed_shot_sounds=shots.sound_requests;
            for(std::uint64_t i=0;i<shot_sounds;++i)request_sound(1);
            while(consumed_bomb_sounds<bomb.sounds.size())request_sound(bomb.sounds[consumed_bomb_sounds++]);
            combat.damage=[&](unsigned,auto &enemy,const auto &type){const int left=enemy_s16(enemy.word(page*4)),top=enemy_s16(enemy.word(page*4+2));const auto hp=unsigned(type.raw[22])|(unsigned(type.raw[23])<<8);if(hp==65535)return false;
                if(top<360&&top>shots.target_y-8&&top>0){shots.target_x=left+8;shots.target_y=top+8;}
                if(survival_enabled&&!type.raw[24]&&!enemy.raw[0x23]){
                    const auto bounds=CollisionBounds::open(left-16,top-16,left+16,top+16);
                    const CollisionPoint point{life.positions[page^1].x,player.y};
                    if(display)display->hazard(CollisionSource::Road,bounds,CollisionSample::FrontXCurrentY,point);
                    if(coop){
                        bool hit=false;
                        for(unsigned i=0;i<seat_count();++i)
                            if(bounds.contains({seat_life(i).positions[page^1].x,seat_motion(i).y}))hit|=coop_hit(i);
                        if(hit&&!enemy_invincible){enemy.word(0xa,0);enemy.raw[0x10]=1;}
                    }else if(bounds.contains(point)){if(!enemy_invincible){enemy.word(0xa,0);enemy.raw[0x10]=1;}life.register_hit();}
                }
                auto dealt=damage_query(left,top,32,32,std::uint32_t(ticks));if(enemy_invincible)return false;
                if(auto killed=damage.apply(enemy,type,dealt,page)){request_sound(3);kills_recorded.push_back(*killed);if(effects_enabled){if(killed->drop>1)items.add(left+12,top,killed->drop-2,item_spare_stock());else items.semirandom(left+12,top,runtime.random,item_spare_stock());score_core.add(killed->score);}if(rank==3){EnemyBulletRequest revenge;const auto &r=type.raw;revenge.left=enemy_s16(unsigned(left)+(unsigned(r[4])|(unsigned(r[5])<<8)));revenge.top=enemy_s16(unsigned(top)+(unsigned(r[6])|(unsigned(r[7])<<8)));revenge.group=0x19;revenge.speed=60;spawn_bullet(revenge,bombing_for_spawn);}}else if(dealt&&!enemy.raw[0x22])request_sound(4);return dealt>0&&hp!=65534;};
            combat.death=[&](unsigned slot,auto &enemy,const auto &type){const auto pattern=EnemyDamage::death_pattern(enemy,type);if(effects_enabled&&enemy.word(0xa)==0)sparks.add(enemy_s16(enemy.word(page*4))+16,enemy_s16(enemy.word(page*4+2))+16,20,8,false,page);EnemyDamage::death_tick(enemy);if(enemy.raw[0xe]==1){death_patterns[slot]=pattern;paint_enemy(slot,enemy,pattern,StageSprites::Paint::Artwork);}};
        }
        combat.suppress_formations=suppress_midboss_formations;
        const auto scroll_attempt_before=runtime.scroll.attempted_pixels;
        if(!rika_enabled&&!meira_enabled&&!stones_enabled&&!marisa_enabled&&!mima_enabled&&!sigma_enabled){
            runtime.tick(script,player.x,player.y,&sink,combat_enabled?&combat:nullptr,extra_road_frame,[&](const auto &s,int x,int y){
                if(const auto pat=enemy_pattern(s))depart_pattern(MotionTrack::Enemy,*pat,RenderPoint::pixels(x,y),enemy_motion(s));
            },[&](unsigned slot,const auto &s,bool hit){
                if(const auto pat=enemy_pattern(s,hit))paint_enemy(slot,s,*pat,hit?StageSprites::Paint::AllPlanesHit:StageSprites::Paint::Artwork);
            });
        }
        else if(!ordered_mima){runtime.page^=1;++runtime.ticks;}
        if(!extra_road_frame)scroll=runtime.scroll;
        encounter_observer=runtime.dispatch;observed_requests=runtime.spawns;
        if(runtime.blocked){if(tile_error)runtime.blocked->result.reason=tile_error;return;}
        if(extra_road_frame)extra_midboss.update(runtime.scroll.line,sink);
        const auto damage_divisor=std::max(1u,alive_count());
        if(midboss_enabled&&midboss.active){
            Midboss1Core::Hooks h;h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported midboss bullet");};
            h.damage=[&](int x,int y,int w,int height){return damage_query(x,y,w,height,static_cast<std::uint32_t>(ticks));};
            h.score=[&](unsigned value){if(effects_enabled)score_core.add(value);};h.sound=[&](unsigned id){request_sound(id);};
            h.spark=[&](const auto &s){if(effects_enabled)sparks.add(s.x,s.y,s.speed,s.count,s.sprite,page);};
            h.tile=[&](int x,int vram_y,unsigned image){if(image>=background.tiles.size())throw std::runtime_error("Midboss track tile out of range");const unsigned screen_y=unsigned((vram_y-int(scroll.line)+400)%400);const unsigned virtual_row=(383-screen_y+scroll.display_pixels)/16;track_tiles[virtual_row*24+unsigned((x-32)/16)]=image;};
            midboss.update(page,scroll.line,midboss_progress,h);shots.target_x=midboss.target_x;shots.target_y=midboss.target_y;
            if(weather_frame&&midboss.phase_frame==1)story_weather->start_stage1_weather();
        }
        if(midboss2_enabled&&midboss2.active){
            Midboss2Core::Hooks h;h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported midboss2 bullet");};
            h.damage=[&](int x,int y,int w,int height){return damage_query(x,y,w,height,logic_frame);};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};h.sound=[&](unsigned n){request_sound(n);};h.spark=[&](const auto&s){if(effects_enabled)sparks.add(s.x,s.y,s.speed,s.count,s.sprite,page);};
            midboss2.update(page,scroll.line,h);shots.target_x=midboss2.target_x;shots.target_y=midboss2.target_y;
            if(weather_frame&&midboss2.phase_frame==1)story_weather->start_lightning();
        }
        if(midboss3_enabled&&midboss3.active){
            Midboss3Core::Hooks h;h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported midboss3 bullet");};
            h.damage=[&](int x,int y,int w,int height){return damage_query(x,y,w,height,logic_frame);};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};h.sound=[&](unsigned n){request_sound(n);};h.spark=[&](const auto &p){if(effects_enabled)sparks.add(p.x,p.y,p.speed,p.count,p.sprite,page);};
            midboss3.update(page,scroll.line,runtime.scroll.attempted_pixels-scroll_attempt_before,unsigned(rank),h);shots.target_x=midboss3.target_x;shots.target_y=midboss3.target_y;
        }
        if(marisa_enabled){
            if(story_weather)marisa_story_stars_.tick(logic_frame,runtime.random);
            MarisaCore::Hooks h;h.collision_display=boss_hazards;h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported Marisa bullet");};
            h.damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame):0u;};
            h.orb_damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame,3):0u;};
            h.random8=[&]{return unsigned(runtime.random.next8());};
            h.random16=[&]{return unsigned(runtime.random.next16());};
            h.drift=[&](unsigned angle,unsigned speed,unsigned frames){bullet_core.special={int(angle),int(speed),int(frames)};};
            h.item=[&](int x,int y,unsigned type){if(effects_enabled)items.add(x,y,type,item_spare_stock());};
            h.sound=[&](unsigned n){request_sound(n);};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};
            h.spark=[&](const auto &p){if(effects_enabled)sparks.add(p.x,p.y,p.speed,p.count,p.sprite,page);};
            h.player_hit=[&]{if(survival_enabled&&!coop)life.register_hit();};
            h.invincibility=[&](unsigned n){for(unsigned i=0;i<seat_count();++i)if(!seat_life(i).game_over)seat_life(i).invincibility=std::uint8_t(n);};
            const unsigned power=boss_seat?seat_pickups(*boss_seat).power:0;
            marisa.update(h,{survival_enabled?boss_target_front.x:boss_target.x,survival_enabled?boss_target_front.y:boss_target.y,power,boss_target.x,unsigned(rank),stock_boss_timing});
            if(!story_weather)marisa_stars_.tick(logic_frame,reduced_effects);
            shots.target_x=marisa.target_x;shots.target_y=marisa.target_y;
        }
        if(sigma_enabled){
            SigmaCore::Hooks h;h.collision_display=boss_hazards;h.damage_divisor=damage_divisor;
            // Sigma transitions use damage thresholds, not an expiry deadline.
            h.bullet=[&](const auto &r){if(!sink.bullet(r))sigma.blocked="sigma: unsupported projectile";};
            h.damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame):0u;};
            h.score=[&](unsigned n){score_core.score+=n;};
            h.sound=[&](unsigned n){request_sound(n);};
            h.turns_max=[&](unsigned n){bullet_core.special.u3=int(n);};
            h.randring2_next=[&]{return unsigned(runtime.random.next8());};
            h.player_hit=[&]{if(survival_enabled&&!coop)life.register_hit();};
            h.laser=[&](int x,int y,int frames,unsigned pat,unsigned delay){lasers.initial_delay=delay;lasers.add(x,y,frames,pat,[&](unsigned id){request_sound(id);});};
            h.player_x=boss_target.x;h.player_y=boss_target.y;
            h.front_player_x=survival_enabled?boss_target_front.x:boss_target.x;h.front_player_y=survival_enabled?boss_target_front.y:boss_target.y;
            h.reduced=reduced_effects;
            sigma.update(page,logic_frame,h);
            shots.target_x=sigma.left[page]+60;shots.target_y=sigma.top[page]+60;
            if(sigma.done){
                // MAIN flips the final gameplay page before sigma_end, bypassing BF60.
                if(stock_boss_timing)finish_gameplay_frame(page,logic_frame,display,coop_hazards,false,true);
                if(practice_mode&&!practice_show_dialogue)practice_completed=true;else start_postboss();
                return;
            }
        }
        if(mima_enabled){
            MimaCore::Hooks h;h.collision_display=boss_hazards;
            h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported Mima bullet");};
            h.damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame):0u;};
            h.random8=[&]{return unsigned(runtime.random.next8());};
            h.item=[&](int x,int y,unsigned type){if(effects_enabled)items.add(x,y,type,item_spare_stock());};
            h.sound=[&](unsigned id){request_sound(id);};
            h.score=[&](unsigned n){score_core.score+=n;};
            h.player_hit=[&]{if(survival_enabled&&!coop)life.register_hit();};
            h.clear_bullets=[&]{clear_bullets(page);};
            h.invincibility=[&](unsigned n){for(unsigned i=0;i<seat_count();++i)if(!seat_life(i).game_over)seat_life(i).invincibility=std::uint8_t(n);};
            h.stack_multiplier=[&](unsigned n){bullet_core.stack=(rank==2||rank==3?1u:0u)*n;};
            h.turns_max=[&](unsigned n){bullet_core.special.u3=int(n);};
            h.dot=[&](int x,int y,unsigned size,unsigned c){mima_draws.push_back({MimaPaint::Dot,x,y,int(size),0,c});};
            h.line=[&](int x,int y,int x2,int y2,unsigned c){mima_draws.push_back({MimaPaint::Line,x,y,x2,y2,c});};
            h.circle=[&](int x,int y,unsigned r,unsigned c){mima_draws.push_back({MimaPaint::Circle,x,y,int(r),0,c});};
            h.fill_circle=[&](int x,int y,unsigned r,unsigned c){mima_draws.push_back({MimaPaint::Fill,x,y,int(r),0,c});};
            h.palette0=[&](unsigned r,unsigned g,unsigned b){mima_palette0={std::uint8_t(r),std::uint8_t(g),std::uint8_t(b)};};
            h.tone=[&](unsigned n){mima_tone=n;};
            mima_draws.clear();mima.render_background(h,reduced_effects);
            mima.update(h,{survival_enabled?boss_target_front.x:boss_target.x,survival_enabled?boss_target_front.y:boss_target.y,boss_target.x,boss_target.y,unsigned(rank),logic_frame,reduced_effects,page,stock_boss_timing});
            shots.target_x=mima.target_x;shots.target_y=mima.target_y;
        }
        if(stage==3&&!marisa_enabled&&midboss4.active){
            Midboss4Core::Hooks h;
            h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported midboss4 bullet");};
            h.damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame):0u;};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};
            h.sound=[&](unsigned n){request_sound(n);};
            h.spark=[&](const auto &p){if(effects_enabled)sparks.add(p.x,p.y,p.speed,p.count,p.sprite,page);};
            h.item=[&](int x,int y,unsigned type){if(effects_enabled)items.add(x,y,type,item_spare_stock());};
            h.random8=[&]{return unsigned(runtime.random.next8());};
            h.laser=[&](int x,int y,unsigned frames,unsigned pat,unsigned delay){lasers.initial_delay=delay;lasers.add(x,y,int(frames),pat,[&](unsigned id){request_sound(id);});};
            midboss4.update(page,scroll.line,unsigned(rank),h);
            shots.target_x=midboss4.target_x;shots.target_y=midboss4.target_y;
        }
        if(stones_enabled){
            StonesCore::Hooks h;
            h.lock_timeout=lock_timeout;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported Stones bullet");};
            h.damage=[&](int x,int y,int w,int height){return combat_enabled?damage_query(x,y,w,height,logic_frame):0u;};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};
            h.sound=[&](unsigned id){request_sound(id);};
            h.spark=[&](const auto &p){if(effects_enabled)sparks.add(p.x,p.y,p.speed,p.count,p.sprite,page);};
            h.item=[&](int x,int y,unsigned type){if(effects_enabled)items.add(x,y,type,item_spare_stock());};
            h.invincibility=[&](unsigned n){for(unsigned i=0;i<seat_count();++i)if(!seat_life(i).game_over)seat_life(i).invincibility=std::uint8_t(n);};
            h.random8=[&]{return unsigned(runtime.random.next8());};
            h.laser=[&](int x,int y,int frames,unsigned pat,unsigned delay){lasers.initial_delay=delay;lasers.add(x,y,frames,pat,[&](unsigned id){request_sound(id);});};
            h.bullet_stack_multiplier=[&](unsigned n){bullet_core.stack=(rank==2||rank==3?1u:0u)*n;};
            h.stripe_tile=[&](int x,int y,unsigned pat){
                if(x<32||x>=416||(x-32)%16||pat>=background.tiles.size())throw std::runtime_error("Invalid Stones stripe tile");
                const int row=((y+int(scroll.line))%400)/16;
                stones_stripe[unsigned(row*24+(x-32)/16)]=pat;
            };
            stones.update(unsigned(rank),boss_target.x,boss_target.y,h);
            shots.target_x=stones.target_x;shots.target_y=stones.target_y;
        }
        // Rika and Meira invoke the same original two-part explosion (sub_FFF8).
        const auto explosion_sound=[&](int,int,int frame){
            if(frame==1)request_sound(18);
            else if(frame==32)request_sound(14);
        };
        if(meira_enabled){
            MeiraCore::Hooks h;h.collision_display=boss_hazards;h.damage_divisor=damage_divisor;
            h.bullet=[&](const auto&r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported Meira bullet");};
            h.damage=[&](int x,int y,int w,int height){return damage_query(x,y,w,height,logic_frame);};
            h.explosion=explosion_sound;
            h.hit=[&](){if(survival_enabled&&!coop)life.register_hit();};h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};h.sound=[&](unsigned n){request_sound(n);};h.invincibility=[&](unsigned n){for(unsigned i=0;i<seat_count();++i)if(!seat_life(i).game_over)seat_life(i).invincibility=std::uint8_t(n);};
            h.spark=[&](int x,int y,int speed,int count,bool sprite){if(effects_enabled)sparks.add(x,y,speed,count,sprite,page);};
            h.random8=[&](){return unsigned(runtime.random.next8());};h.random16=[&](){return unsigned(runtime.random.next16());};h.special_turns=[&](unsigned n){bullet_core.special.u3=int(n);};
            meira.update(page,boss_target.x,boss_target.y,scroll.line,h);shots.target_x=meira.target_x;shots.target_y=meira.target_y;
        }
        if(rika_enabled){
            RikaCore::Hooks h;h.damage_divisor=damage_divisor;
            h.explosion=explosion_sound;
            h.bullet=[&](const auto &r){if(!spawn_bullet(r,bomb_enabled&&bomb.active))throw std::runtime_error("Unsupported Rika bullet");};
            h.damage=[&](int x,int y,int w,int height){return damage_query(x,y,w,height,logic_frame);};
            h.laser=[&](int x,int y,int frames,unsigned pat,unsigned delay){lasers.initial_delay=delay;lasers.add(x,y,frames,pat,[&](unsigned id){request_sound(id);});};
            h.score=[&](unsigned n){if(effects_enabled)score_core.add(n);};h.sound=[&](unsigned id){request_sound(id);};h.invincibility=[&](unsigned n){for(unsigned i=0;i<seat_count();++i)if(!seat_life(i).game_over)seat_life(i).invincibility=std::uint8_t(n);};
            h.spark=[&](int x,int y,int speed,int count,bool sprite){if(effects_enabled)sparks.add(x,y,speed,count,sprite,page);};
            rika.update(page,logic_frame,h);shots.target_x=rika.target_x;shots.target_y=rika.target_y;
        }
        if(ordered_mima){
            // MAIN blocks in boss_update, before the player, items and projectiles.
            if(mima.event!=MimaCore::Event::None){
                mima_frame_suspended=true;
                start_mima_defeat();
            }else commit_mima_gameplay_frame(display,coop_hazards);
            return;
        }
        finish_gameplay_frame(page,logic_frame,display,coop_hazards,extra_road_frame);
    }
    void commit_mima_gameplay_frame(CollisionFrame *display,CollisionFrame &coop_hazards){
        const auto page=runtime.page;
        rendered_page=page;runtime.page^=1;++runtime.ticks;
        finish_gameplay_frame(page,static_cast<std::uint32_t>(ticks),display,coop_hazards,false);
    }
    void finish_gameplay_frame(unsigned page,std::uint32_t logic_frame,CollisionFrame *display,CollisionFrame &coop_hazards,bool extra_road_frame,bool clearing_sigma=false){
        auto *boss_hazards=coop?&coop_hazards:display;
        const auto team_hazards=[&](unsigned first){
            for(unsigned k=first;k<coop_hazards.hazard_count;++k){
                const auto &hazard=coop_hazards.hazards[k];
                for(unsigned i=0;i<seat_count();++i){
                    const auto &l=seat_life(i);auto p=l.current;
                    if(hazard.sample==CollisionSample::Front)p=l.positions[page^1];
                    if(hazard.bounds.contains({p.x,p.y}))coop_hit(i);
                }
            }
        };
        if(coop)team_hazards(0);
        clear_team_hit(page);
        if(survival_enabled){handle_assisted_hit();life.player_phase_begin();}
        // The intro returns with the first Rika shot-update at local frame 1.
        const auto shot_frame=logic_frame+unsigned(stock_boss_timing&&rika_enabled&&normal_rika_handoff);
        if(combat_enabled)shots.update(page,shot_frame,[&](const auto &s,const auto &old){
            depart_pattern(MotionTrack::Shot,shots.pattern_for(s),motion_q4(old),motion_q4(s.position[page]));
        });
        if(survival_enabled){
            const unsigned normal=player.pose==PlayerMotion::LeanLeft?2:player.pose==PlayerMotion::LeanRight?3:0;
            life.player_phase_end(page,normal,assist(PracticeTool::Lives),assist(PracticeTool::Power),assist(PracticeTool::Rank),practice_assist.protect_last);player.x=life.current.x;player.y=life.current.y;
            lives=life.lives;bombs=life.bombs;bullet_core.playperf=life.playperf;
        }
        if(coop)for(unsigned i=1;i<seat_count();++i){
            auto &s=coop->extra[i-1];auto &p=s.player;auto &l=s.life;
            s.shots.target_x=shots.target_x;s.shots.target_y=shots.target_y;
            l.player_phase_begin();s.shots.update(page,logic_frame,{});
            const unsigned normal=p.pose==PlayerMotion::LeanLeft?2:p.pose==PlayerMotion::LeanRight?3:0;
            l.player_phase_end(page,normal);p.x=l.current.x;p.y=l.current.y;
        }
        if(effects_enabled){
            // Consume effects in original player-handler order before item step.
            while(consumed_life_effects<life.effects.size()){const auto &effect=life.effects[consumed_life_effects++];
                if(effect.kind==PlayerLife::Sound)request_sound(unsigned(effect.value));
                else if(effect.kind==PlayerLife::Sparks)sparks.add(effect.x,effect.y,effect.value,effect.count,effect.as_sprite,page);
                else if(effect.kind==PlayerLife::ScoreCommit)score_core.commit();
                else if(effect.kind==PlayerLife::MissItems)items.miss_add(effect.x,effect.y,life.current.x,effect.gameover,runtime.random);
                else if(effect.kind==PlayerLife::PowerChanged&&pickup_enabled){constexpr std::array<unsigned,10> reset={1,1,4,8,16,24,32,40,52,64};pickups.power=reset.at(pickups.level());life.power=static_cast<std::uint8_t>(pickups.power);}
            }
            pickups.begin_frame();pickups.item_skill=items.item_skill;numbers.rank=static_cast<unsigned>(rank);
            if(coop){
                for(unsigned i=1;i<seat_count();++i){
                    auto &s=coop->extra[i-1];
                    s.pickups.begin_frame();
                    while(s.life_effects<s.life.effects.size()){
                        const auto &e=s.life.effects[s.life_effects++];
                        if(e.kind==PlayerLife::Sound)request_sound(unsigned(e.value));
                        else if(e.kind==PlayerLife::ScoreCommit)score_core.commit();
                        else if(e.kind==PlayerLife::Sparks)sparks.add(e.x,e.y,e.value,e.count,e.as_sprite,page);
                        else if(e.kind==PlayerLife::MissItems)items.miss_add(e.x,e.y,s.life.current.x,e.gameover,runtime.random);
                        else if(e.kind==PlayerLife::PowerChanged){constexpr std::array<unsigned,10> reset={1,1,4,8,16,24,32,40,52,64};s.pickups.power=reset.at(s.pickups.level());s.life.power=std::uint8_t(s.pickups.power);}
                    }
                }
                for(unsigned i=0;i<seat_count();++i){
                    auto &l=seat_life(i);auto &p=seat_motion(i);
                    if(l.game_over&&l.pattern){l.pattern.reset();}
                    if(l.game_over){const auto spot=coop->spawn(i);p.x=spot.x;p.y=spot.y;}
                }
                items.update_shared(page,[&](unsigned type,int x,int y){
                    if(!pickup_enabled)return false;
                    for(unsigned i=0;i<seat_count();++i){
                        const auto &l=seat_life(i);const auto &p=seat_motion(i);
                        if(!l.game_over&&!l.hit&&ItemCore::touches(x,y,p.x,p.y)){
                            coop_pickup(i,type,x,y);return true;
                        }
                    }
                    return false;
                });
                for(unsigned i=1;i<seat_count();++i){
                    auto &s=coop->extra[i-1];
                    score_core.add(s.pickups.score_for_rank(unsigned(rank)));
                    for(const auto value:s.pickups.sounds)request_sound(value);
                    s.pickups.sounds.clear();
                }
            }else items.update(page,player.x,player.y,life.hit,[&](unsigned type,int left,int top){
                if(!pickup_enabled)return false;
                unsigned stock=life.lives,bomb_stock=life.bombs;
                pickups.item_skill=items.item_skill;
                pickups.collect(type,left,top,stock,bomb_stock,numbers);items.item_skill=pickups.item_skill;
                life.lives=static_cast<std::uint8_t>(stock);life.bombs=static_cast<std::uint8_t>(bomb_stock);life.power=static_cast<std::uint8_t>(pickups.power);
                return true;
            });
            // Missing upgraded weapons halt AFTER this tick's remaining phases,
            // before any next-frame emission at an unsupported firepower level.
            if(pickup_enabled){score_core.add(pickups.score_for_rank(static_cast<unsigned>(rank)));shots.level=pickups.level();if(!shots.supports_level())weapon_blocked=true;}
            numbers.update(page);
        }
        const auto previous_hazards=coop_hazards.hazard_count;
        if((rika_enabled||stones_enabled||stage==3||sigma_enabled)&&lasers.update(logic_frame,player.x,player.y,coop||life.hit,[&](unsigned id){request_sound(id);},boss_hazards)){++hit_checks;if(survival_enabled)life.register_hit();}
        if(coop)team_hazards(previous_hazards);
        if(!display&&(player.focused||always_focus_point&&(!coop||!life.game_over&&!life.hit))&&hitbox_battle_visible()){
            // Shift needs the shot check's player sample even with the debug overlay off.
            display=&collision_frame_;
            display->begin(HitboxMode::Self,logic_frame,page);
        }
        BulletCore::SharedHit shared_hit;
        BulletCore::SharedTarget shared_target;
        if(coop){
            shared_hit=[&](CollisionPoint point,bool pellet){
                bool hit=false;
                for(unsigned i=0;i<seat_count();++i){
                    const auto &p=seat_motion(i);
                    if(bullet_hit_window({p.x,p.y},pellet).contains(point))hit|=coop_hit(i);
                }
                return hit;
            };
            shared_target=[&](int x,int y){return aim_player(x,y);};
        }
        if(bullet_core.update(page,player.x,player.y,logic_frame,display,[&](const auto &b,const auto &old){
            const auto previous=motion_q4(old),current=motion_q4(b.position[page]);
            if(b.kind==EnemyBulletRequest::Bullet16)depart_pattern(MotionTrack::Bullet,b.pattern,previous,current);
            else departures_.leave(MotionTrack::Bullet,pellet_pattern,previous,current,8,8);
        },shared_hit,shared_target,!coop_keep_bullets)){++hit_checks;if(survival_enabled&&!coop)life.register_hit();}
        clear_team_hit(page);
        if(effects_enabled){
            sparks.update(page);
            if(!clearing_sigma){
                // The blocking Rika and Stones intros precede this road tick's score transfer.
                if(stock_boss_timing&&(stage==0||stage==2)&&can_start_preboss())preboss_score_pending=true;
                else publish_gameplay_score();
            }
        }
        while(consumed_pickup_sounds<pickups.sounds.size())request_sound(pickups.sounds[consumed_pickup_sounds++]);
        publish_extend_sounds();
        if(extra_road_frame){
            runtime.finish_deferred_scroll(static_cast<unsigned>(script.map.size()),[&](bool reload){
                const auto &s=runtime.scroll;
                extra_tiles.scroll_both(background,s.line,unsigned(s.tile_line),s.top_row,reload);
            });
            extra_tiles.flip(page);
            scroll=runtime.scroll;
        }
        if(stage!=2&&!(story_weather&&stage<=1))ambient_.tick((midboss_enabled&&midboss.phase_frame==1)||(midboss2_enabled&&midboss2.phase_frame==1),reduced_effects);
        ++resident_frame;++ticks;if(rika_enabled)++rika_stage_frame;
        if(survival_enabled&&!clearing_sigma){if(!assist(PracticeTool::Rank))life.advance_playperf(rika_enabled?rika_stage_frame:std::uint32_t(ticks),unsigned(rank));bullet_core.playperf=life.playperf;}
        if(preboss_enabled&&runtime.scroll.done&&!rika_enabled&&!meira_enabled&&!preboss_started)start_preboss();
        if(display&&hitbox_battle_visible())display->publish(this,ticks,sigma_enabled&&sigma.shake);
    }
    static void clear_marisa_playfield(std::span<std::uint32_t> pixels,int bottom){
        for(int y=16;y<bottom;++y)std::fill_n(pixels.begin()+y*640+32,384,0u);
    }
    // master.lib cutline.asm and grcg_line.asm: clip endpoints before using
    // the left-to-right 16-bit fractional line stepper, centered at 0x8000.
    template<class Put>
    static void marisa_orb_line(std::array<int,2> a,std::array<int,2> b,const Put &put){
        const auto outcode=[](const auto &p){return (p[0]<32?1:p[0]>416?2:0)|(p[1]<0?4:p[1]>399?8:0);};
        const auto cut=[&](auto &p,const auto &q){
            if(p[0]<32||p[0]>416){
                const int x=p[0]<32?32:416;
                p[1]=q[1]+(x-q[0])*(p[1]-q[1])/(p[0]-q[0]);p[0]=x;
            }
            if(p[1]<0||p[1]>399){
                const int y=p[1]<0?0:399;
                if(p[1]==q[1])return false;
                p[0]=q[0]+(y-q[1])*(p[0]-q[0])/(p[1]-q[1]);p[1]=y;
            }
            return !outcode(p);
        };
        if((outcode(a)&outcode(b))||!cut(a,b)||!cut(b,a))return;
        if(a[0]>b[0])std::swap(a,b);
        const int dx=b[0]-a[0],dy=std::abs(b[1]-a[1]),sy=b[1]<a[1]?-1:1;
        const int major=std::max(dx,dy),minor=std::min(dx,dy),step=major?(minor<<16)/major:0;
        for(int i=0,frac=0x8000;i<=major;++i){
            put(a[0]+(dx>=dy?i:frac>>16),a[1]+sy*(dy>=dx?i:frac>>16));frac+=step;
        }
    }
    template<class Effects,class Dot,class Tiny>
    static void draw_death_effects(const Effects &effects,unsigned count,std::span<const RenderDeathEffect> old,unsigned phase,const Dot &dot,const Tiny &tiny){
        // sub_FFF8 / sub_1C287. Each caller keeps its own ordered requests
        // and maps screen positions onto its own displayed VRAM page.
        constexpr std::array<unsigned,5> masks={0x00,0x80,0xC0,0xE0,0xF0}; // MAIN.EXE DS:08EE
        for(unsigned i=0;i<count;++i){
            const auto &e=effects[i];
            const auto prior=i<old.size()&&old[i].frame<=e.frame&&e.frame-old[i].frame<=2?old[i]:RenderDeathEffect{e.x,e.y,e.frame,e.angle};
            if(e.frame<30){
                const int radius=240-8*int(e.frame),size=(radius>>6)+1;
                for(unsigned a=0;a<256;a+=2){
                    const auto v=enemy_vector(a,radius);
                    const int x=e.x+7+v[0],y=e.y+v[1];
                    if(x<=24||x>=416||y<=8||y>=384)continue;
                    const auto w=enemy_vector(a,240-8*int(prior.frame));
                    const auto p=motion_lerp(RenderPoint::pixels(prior.x+7+w[0],prior.y+w[1]),RenderPoint::pixels(x,y),phase);
                    for(int dy=0;dy<size;++dy)for(int dx=0;dx<8;++dx)
                        if(masks[size]&(0x80u>>dx))dot(p.offset(dx,0),dy,e.frame&1?15u:4u);
                }
            }else if(e.frame>=32&&e.frame<56){
                const unsigned age=e.frame-32,prior_age=prior.frame>=32?prior.frame-32:age;
                const auto point=[](int x,int y,unsigned age,unsigned angle,unsigned a){
                    const int r=16*int(age);return RenderPoint::pixels(x+enemy_shift8(r*enemy_sin(a+age+64)),y+enemy_shift8(r*enemy_sin(a+age+angle)));
                };
                for(unsigned a=0;a<256;a+=4){
                    const auto p=point(e.x,e.y,age,e.angle,a);
                    if(p.x>16*256&&p.x<416*256&&p.y>0&&p.y<384*256)
                        tiny(88+age/6,motion_lerp(point(prior.x,prior.y,prior_age,prior.angle,a),p,phase));
                }
            }
        }
    }
    void draw_marisa(std::span<std::uint32_t> pixels,bool terminal=false,unsigned shift=0,const MotionSample &motion={})const{
        if(!stage4_boss_art||(marisa.cleared&&!terminal))return;
        const auto &art=*stage4_boss_art;
        const auto palette=BombRenderer::palette(background.palette,bomb,reduced_effects);
        const auto put=[&](int x,int y,std::uint32_t rgb){
            if(x>=32&&x<416+int(shift)&&y>=16&&y<384)pixels[y*640+x]=rgb;
        };
        using Paint=StageSprites::Paint;
        const auto sprite=[&](unsigned id,RenderPoint p,unsigned scale=1,bool tiny=false,Paint paint=Paint::Artwork){
            const SpriteClip clip{32,16,tiny?416+int(shift):std::min(417,416+int(shift)),384};
            art.put(pixels,palette,id,p,paint,scale,scale>1,clip);
            if(tiny)art.put(pixels,palette,id,p.offset(0,-400),paint,scale,false,clip);
        };
        // Fresh frame, not EGC erasure of the previous page.
        const auto *prev=motion.previous;
        const auto old=prev?std::span(prev->marisa_death).first(prev->marisa_death_count):std::span<const RenderDeathEffect>{};
        draw_death_effects(marisa.death_effects,marisa.death_effect_count,old,motion.phase,
            [&](RenderPoint p,int dy,unsigned index){
                const auto rgb=stage5_rgb(palette[index]);
                blit_motion_sprite(pixels,p.offset(0,dy),1,1,[&](int,int){return rgb;},{32,16,416+int(shift),384});
            },
            [&](unsigned id,RenderPoint p){sprite(id,p,1,true);});
        const auto body=motion.at(MotionTrack::Marisa,0,marisa.left,marisa.top,marisa.death_zoom);
        if(terminal||marisa.death_zoom)sprite(marisa.death_pattern,body,3);
        else{
            // Opening dialogue and defeat draw ordinary cels, not the live latch.
            const auto paint=marisa.body_flash&&!marisa.defeated&&!dialogue.active()?Paint::Color4Hit:Paint::Artwork;
            sprite(marisa.pattern,body,1,false,paint);
            sprite(marisa.pattern+1,body.offset(48,0),1,false,paint);
        }
        if(terminal)return;
        const auto orb=[&](unsigned i){const auto &o=marisa.orbs[i];return motion.at(MotionTrack::MarisaOrb,i,o.x,o.y,o.dying);};
        for(unsigned i=0;i<marisa.orbs.size();++i){const auto &o=marisa.orbs[i];if(o.active&&o.dying)sprite(o.death_pattern,orb(i));}
        std::array<std::array<int,2>,4> live{};unsigned count=0;
        for(unsigned i=0;i<marisa.orbs.size();++i)if(const auto &o=marisa.orbs[i];o.active&&!o.dying){
            const auto p=orb(i).nearest();live[count++]={p.x/256+16,p.y/256+16};
        }
        const auto line_rgb=stage5_rgb(palette[3]);
        for(unsigned i=0;i<count;++i)
            marisa_orb_line(live[i],live[(i+1)%count],[&](int x,int y){put(x,y,line_rgb);});
        for(unsigned i=0;i<marisa.orbs.size();++i){const auto &o=marisa.orbs[i];
            if(o.active&&!o.dying&&(!o.hit_flash||(o.x>0&&o.x<416&&o.y>=0&&o.y<=368)))
                sprite(138+i,orb(i),1,false,o.hit_flash?Paint::AllPlanesHit:Paint::Artwork);
        }
    }
    static std::uint32_t stage5_rgb(const std::array<std::uint8_t,3> &c){
        return (unsigned(c[0])<<16)|(unsigned(c[1])<<8)|c[2];
    }
    static void paint_mima(std::span<std::uint32_t> pixels,const MimaDraw &d,std::uint32_t color,int bottom=384){
        const auto put=[&](int x,int y){if(x>=32&&x<416&&y>=16&&y<bottom)pixels[y*640+x]=color;};
        if(d.kind==MimaPaint::Dot){
            for(int y=d.y;y<d.y+d.a;++y)for(int x=d.x;x<d.x+d.a;++x)put(x,y);
        }else if(d.kind==MimaPaint::Line){
            int x=d.x,y=d.y;const int dx=std::abs(d.a-x),dy=-std::abs(d.b-y),sx=x<d.a?1:-1,sy=y<d.b?1:-1;
            int error=dx+dy;
            for(;;){put(x,y);if(x==d.a&&y==d.b)break;const int e=error*2;if(e>=dy){error+=dy;x+=sx;}if(e<=dx){error+=dx;y+=sy;}}
        }else if(d.kind==MimaPaint::Circle){
            int x=d.a,y=0,error=1-x;
            while(x>=y){
                for(int i:{-1,1})for(int j:{-1,1}){put(d.x+i*x,d.y+j*y);put(d.x+i*y,d.y+j*x);}
                ++y;if(error<0)error+=2*y+1;else{--x;error+=2*(y-x)+1;}
            }
        }else{
            int x=d.a;
            for(int y=0;y<=d.a;++y){
                while(x*x+y*y>d.a*d.a)--x;
                for(int px=std::max(32,d.x-x);px<=std::min(415,d.x+x);++px){put(px,d.y-y);if(y)put(px,d.y+y);}
            }
        }
    }
    static void apply_mima_tone(std::span<std::uint32_t> pixels,unsigned tone){
        if(tone==100)return;
        tone=std::min(tone,200u);
        // master.lib palette_show writes four DAC bits per component.
        for(auto &rgb:pixels){
            std::uint32_t toned=0;
            for(unsigned shift:{0u,8u,16u}){
                const auto src=(rgb>>(shift+4))&15u;
                const unsigned out=tone>100?15-(15-src)*(200-tone)/100:src*tone/100;
                toned|=(out*17)<<shift;
            }
            rgb=toned;
        }
    }
    unsigned flash_tone(unsigned tone)const{return reduced_effects?std::min(tone,100u):tone;}
    void draw_mima(std::span<std::uint32_t> pixels,bool winged_hint=false,const MotionSample &motion={})const{
        const auto &art=*(mima.form2&&!winged_hint?stage5_final_art:stage5_winged_art);
        const auto palette=BombRenderer::palette(background.palette,bomb,reduced_effects);
        using Paint=StageSprites::Paint;
        // ASM 18408–18508: three battle put masks. Form 1 redraws ordinary
        // art for dialogue; the final defeat's back-page paint never flips.
        const auto paint=!winged_hint&&mima.body_flash&&mima.event==MimaCore::Event::None?Paint::Color4Hit:Paint::Artwork;
        // The Beam's long vertical stroke is deliberate, not a teleport.
        const auto body=mima.beam_from_y&&!winged_hint
            ?motion_lerp(RenderPoint::pixels(mima.left,*mima.beam_from_y),RenderPoint::pixels(mima.left,mima.top),motion.phase)
            :motion.at(MotionTrack::Mima,0,mima.left,mima.top,mima.form2);
        for(unsigned part=0;part<3;++part)art.put(pixels,palette,mima.pattern+part,body.offset(int(part)*48,0),paint);
        if(!winged_hint)for(unsigned i=0;i<mima.orbs.size();++i){
            const auto &o=mima.orbs[i];if(o.active)stage5_winged_art->put(pixels,palette,o.pattern,motion.at(MotionTrack::MimaOrb,i,o.x,o.y));
        }
    }
    void draw_mima_dialogue_player(std::span<std::uint32_t> pixels)const{
        bank.put(pixels,background,0,player.x,player.y);
        if(pickup_enabled&&pickups.power>=8){
            bank.put(pixels,background,72,player.x-16,player.y+16);
            bank.put(pixels,background,72,player.x+32,player.y+16);
        }
    }
    // Both Stage 4 and Stage 5 call the same original circular entrance
    // (sub_1A529). Rebuild it on a clean layer instead of erasing old VRAM.
    unsigned draw_mima_entrance(std::span<std::uint32_t> pixels,const StageSprites &art,bool revealing)const{
        if(revealing&&appearance_frame<160){
            if(appearance_frame<11)return 100;
            const int r=161-int(appearance_frame);
            paint_mima(pixels,{MimaPaint::Fill,224,144,r,0,10},stage5_rgb(background.palette[10]),320);
            paint_mima(pixels,{MimaPaint::Circle,224,144,(r%50)*4,0,13},stage5_rgb(background.palette[13]),320);
            paint_mima(pixels,{MimaPaint::Circle,224,144,(r%30)*7,0,15},stage5_rgb(background.palette[15]),320);
            return 100+unsigned((150-r)/3)*2;
        }
        for(int y=16;y<320;++y)std::fill_n(pixels.begin()+y*640+32,384,stage5_rgb(background.palette[0]));
        for(unsigned row=0;row<8;++row)for(unsigned col=0;col<8;++col)
            art.put(pixels,background,128+row*8+col,96+int(col)*32,int(row)*32);
        draw_mima_dialogue_player(pixels);
        return revealing?200-10*((appearance_frame-160)/3):100;
    }
    void draw_mima_dialogue(std::span<std::uint32_t> pixels)const{
        unsigned tone=100;
        if(!dialogue.postboss&&dialogue.current>=StageDialogue::stage5_intro_end){
            const bool winged=dialogue.current>=StageDialogue::stage5_winged;
            const bool revealing=dialogue.phase==StageDialogue::Phase::IntroAppearance;
            const bool show_winged=winged&&(!revealing||appearance_frame>=18);
            if(!show_winged){
                tone=draw_mima_entrance(pixels,*stage5_intro_art,!winged&&revealing);
            }else{
                for(int y=16;y<320;++y)std::fill_n(pixels.begin()+y*640+32,384,stage5_rgb(background.palette[0]));
                draw_mima(pixels,true);
                draw_mima_dialogue_player(pixels);
            }
            if(winged&&revealing)tone=appearance_frame<18?100+6*(appearance_frame?appearance_frame-1:0):200-6*((appearance_frame-18)/3);
        }
        if(dialogue_art)dialogue_art->render(pixels,background,bank,dialogue);
        if(mima_delay){
            const unsigned f=mima_delay_frame;
            if(mima.event==MimaCore::Event::Form1Defeated)tone=100+std::min(100u,(f?f-1:0)/10*6);
            else if((dialogue.current==54&&f==1)||(dialogue.current==55&&f==31)||(dialogue.current==57&&(f==1||f==21||f==41)))tone=200;
            else if(dialogue.current==57&&f>61)tone=100+std::min(100u,(f-61)/3*6);
        }
        // Rings, sprites and dialogue retain the cue without a global white wash.
        apply_mima_tone(pixels,flash_tone(tone));
    }
    void draw_preboss_dialogue(std::span<std::uint32_t> pixels)const{
        const bool appearing=dialogue.phase==StageDialogue::Phase::IntroAppearance;
        unsigned tone=100;
        if(!dialogue.postboss){
            if(stage==1&&meira_appearance)bank.put(pixels,background,141,192,48);
            else if(stage==3){
                const bool switching=appearing&&dialogue.current==StageDialogue::stage4_generic_end;
                if(marisa_music||(switching&&appearance_frame>=5)){
                    clear_marisa_playfield(pixels,320);
                    draw_mima_dialogue_player(pixels);
                    draw_marisa(pixels);
                }else if(dialogue.current>=StageDialogue::stage4_intro_end&&stage4_intro_art){
                    tone=draw_mima_entrance(pixels,*stage4_intro_art,appearing&&!switching);
                }
            }else if(stage==5&&sigma_music&&sigma_art){
                for(int y=16;y<384;++y)std::fill_n(pixels.begin()+y*640+32,384,stage5_rgb(background.palette[0]));
                sigma_art->put(pixels,background,128,160,48);
                sigma_art->put(pixels,background,129,224,48);
                draw_mima_dialogue_player(pixels);
            }
        }
        dialogue_art->render(pixels,background,bank,dialogue);
        apply_mima_tone(pixels,flash_tone(tone));
        if(appearing){
            const auto amount=StageDialogue::appearance_white_mix(unsigned(stage),dialogue.current,appearance_frame,reduced_effects);
            if(amount)for(int y=16;y<384;++y)for(int x=32;x<416;++x){
                auto &v=pixels[y*640+x];std::uint32_t rgb=0;
                for(unsigned shift:{0u,8u,16u})rgb|=((((v>>shift)&255)*(255-amount)+255*amount)/255)<<shift;
                v=rgb;
            }
        }
    }
    void draw_sigma(std::span<std::uint32_t> pixels,const MotionSample &motion)const{
        using P=SigmaCore::Paint;
        const auto &art=*sigma_art;
        const auto palette=BombRenderer::palette(background.palette,bomb,reduced_effects);
        constexpr std::uint32_t soft_fill=0x223344,soft_edge=0x88aacc;
        for(std::size_t i=0;i<=sigma.paints.size();++i){
            if(sigma.visible&&i==sigma.body_paint_index){
                const auto p=motion.at(MotionTrack::Sigma,0,sigma.left[rendered_page],sigma.top[rendered_page]);
                art.put(pixels,palette,sigma.draw_pattern,p);
                art.put(pixels,palette,sigma.draw_pattern+1,p.offset(64,0));
            }
            if(i==sigma.paints.size())break;
            const auto &p=sigma.paints[i];
            // Original burst fills belong to alternating VRAM pages. In reduced
            // mode reconstruct the active disc on every frame below instead.
            if(reduced_effects&&p.kind==P::Disc&&std::any_of(sigma.bursts.begin(),sigma.bursts.end(),[&](const auto &burst){
                return (burst.state==3||burst.state==4)&&burst.x==p.x&&burst.y==p.y;
            }))continue;
            const RenderEffect now{unsigned(p.kind),p.color,p.x,p.y,p.a,p.b};
            const auto &old=motion.previous?motion.effect(motion.previous->sigma_effects,sigma.paints.size(),i,now):now;
            const auto pos=motion_lerp(RenderPoint::pixels(old.x,old.y),RenderPoint::pixels(p.x,p.y),motion.phase);
            if(p.kind==P::Sprite){art.put(pixels,palette,unsigned(p.a),pos);continue;}
            const auto color=stage5_rgb(palette.at(p.color));
            const auto q=pos.nearest();const int x=q.x/256,y=q.y/256;
            const int a=motion_lerp(old.a*256,p.a*256,motion.phase),b=motion_lerp(old.b*256,p.b*256,motion.phase);
            if(p.kind==P::Box){
                const int right=RenderPoint::floor(a+128),bottom=RenderPoint::floor(b+128);
                for(int yy=std::max(16,y);yy<=std::min(383,bottom);++yy)
                    for(int xx=std::max(32,x);xx<=std::min(415,right);++xx)
                        pixels[yy*640+xx]=reduced_effects&&p.color==SigmaCore::white?
                            (xx==x||xx==right||yy==y||yy==bottom?soft_edge:soft_fill):color;
            }else if(p.kind==P::Dot)blit_motion_sprite(pixels,pos,p.a,p.a,[&](int,int){return color;});
            else{
                const int radius=RenderPoint::floor(a+128);
                const bool soft=reduced_effects&&p.color==SigmaCore::white;
                paint_mima(pixels,{p.kind==P::Circle?MimaPaint::Circle:MimaPaint::Fill,x,y,radius,0,p.color},
                    soft?(p.kind==P::Circle?soft_edge:soft_fill):color);
                if(soft&&p.kind==P::Disc)paint_mima(pixels,{MimaPaint::Circle,x,y,radius,0,p.color},soft_edge);
            }
        }
        if(reduced_effects)for(const auto &burst:sigma.bursts)if(burst.state==3||burst.state==4){
            const int radius=burst.state==3?burst.radius:burst.target_radius;
            paint_mima(pixels,{MimaPaint::Fill,burst.x,burst.y,radius,0,15},soft_fill);
            paint_mima(pixels,{MimaPaint::Circle,burst.x,burst.y,radius,0,15},soft_edge);
            if(burst.state==4){
                paint_mima(pixels,{MimaPaint::Fill,burst.x,burst.y,burst.radius,0,0},stage5_rgb(palette[0]));
                paint_mima(pixels,{MimaPaint::Circle,burst.x,burst.y,burst.radius,0,15},soft_edge);
            }
        }
    }
    bool motion_active()const{
        return !paused&&!run_over()&&!runtime.blocked&&!weapon_blocked&&!transition.active()&&!dialogue.active()&&
            !practice_completed&&!extra_settlement.showing_bonus()&&!extra_settlement.terminal()&&!stage5_entry_only&&!stage5_result&&!mima_delay;
    }
    void capture_motion(MotionFrame &frame)const{
        using T=MotionTrack;
        frame.anchors.fill({});frame.mima_effects.clear();frame.sigma_effects.clear();
        frame.stage=stage;frame.tick=ticks;
        frame.mima_background=mima_enabled;frame.mima_palette0=mima_palette0;
        const auto xy=[&](T track,unsigned i,int x,int y,unsigned kind=0,int age=-1){frame.record(track,i,RenderPoint::pixels(x,y),kind,age);};
        const auto pool=[&](T track,const auto &slots,auto pos,auto tag){
            for(unsigned i=0;i<slots.size();++i)if(slots[i].flag==1){
                const auto &s=slots[i];const auto [kind,age]=tag(s);frame.record(track,i,pos(s),kind,age);
            }
        };
        const auto fixed=[&](const auto &s){return motion_q4(s.position[rendered_page]);};
        if(!survival_enabled||life.pattern||player.focused){
            const auto p=survival_enabled&&life.pattern?life.draw:PlayerLife::Point{player.x,player.y};
            xy(T::Player,0,p.x,p.y,life.total_misses);
        }
        if(options_visible())xy(T::Option,0,shots.option_left,shots.option_top);
        for(unsigned i=0;i<enemy_draws_.size();++i)if(const auto &d=enemy_draws_[i])
            frame.record(T::Enemy,i,d->position,d->generation);
        if(combat_enabled)pool(T::Shot,shots.slots,fixed,[](const auto &s){return std::pair{s.motion_generation,-1};});
        pool(T::Bullet,bullet_core.bullets,fixed,[](const auto &b){return std::pair{b.motion_generation,-1};});
        if(effects_enabled){
            pool(T::Item,items.slots,[&](const auto &s){return item_motion(s);},[](const auto &s){return std::pair{s.type,s.age};});
            pool(T::Spark,sparks.slots,fixed,[](const auto &s){return std::pair{unsigned(s.sprite)+2u*s.shot_hit,int(s.age)};});
            pool(T::Number,numbers.slots,[&](const auto &s){return RenderPoint::pixels(s.left,s.top[rendered_page]);},[](const auto &s){return std::pair{unsigned(s.points),int(s.age)};});
        }
        for(unsigned i=0;i<lasers.slots.size();++i){const auto &s=lasers.slots[i];if(s.visible)xy(T::Laser,i,s.x,s.y,s.base_pattern);}
        const auto mid=[&](T track,unsigned i,const auto &s,unsigned kind){if(s.visible)xy(track,i,s.left[rendered_page],s.top[rendered_page],kind);};
        if(midboss_enabled)mid(T::Midboss1,0,midboss,midboss.dying);
        if(midboss2_enabled)mid(T::Midboss2,0,midboss2,midboss2.dying);
        if(midboss3_enabled)for(unsigned i=0;i<midboss3.actor.size();++i)mid(T::Midboss3,i,midboss3.actor[i],unsigned(midboss3.actor[i].flag));
        if(stage==3&&midboss4.visible)xy(T::Midboss4,0,midboss4.x,midboss4.y,midboss4.dying);
        if(rika_enabled&&rika.visible)xy(T::Rika,0,rika.cached_x,48,rika.death_zoom);
        if(meira_enabled){
            if(meira.visible)xy(T::Meira,0,meira.left[rendered_page],meira_screen_y(meira.render_y),meira.death_zoom);
            for(unsigned i=0;i<meira.clone_draw_count;++i)xy(T::MeiraClone,i,meira.clone_draws[i].left,meira_screen_y(meira.clone_draws[i].top),meira.clone_draw_count);
        }
        if(stones_enabled)for(unsigned i=0;i<stones.draw.size();++i){const auto &s=stones.draw[i];if(s.visible)xy(T::Stone,i,s.x,s.y,s.dying);}
        const auto death=[&](auto &out,const auto &effects,unsigned count){
            for(unsigned i=0;i<count;++i){const auto &e=effects[i];out[i]={e.x,e.y,e.frame,e.angle};}
            return count;
        };
        frame.stones_death_count=stones_enabled?death(frame.stones_death,stones.death_effects,stones.death_effect_count):0;
        frame.marisa_death_count=marisa_enabled?death(frame.marisa_death,marisa.death_effects,marisa.death_effect_count):0;
        if(marisa_enabled){
            xy(T::Marisa,0,marisa.left,marisa.top,marisa.death_zoom);
            for(unsigned i=0;i<marisa.orbs.size();++i){const auto &o=marisa.orbs[i];if(o.active)xy(T::MarisaOrb,i,o.x,o.y,o.dying);}
        }
        if(mima_enabled){
            xy(T::Mima,0,mima.left,mima.top,mima.form2);
            for(unsigned i=0;i<mima.orbs.size();++i){const auto &o=mima.orbs[i];if(o.active)xy(T::MimaOrb,i,o.x,o.y);}
            for(const auto &d:mima_draws)frame.mima_effects.push_back({unsigned(d.kind),d.color,d.x,d.y,d.a,d.b});
        }
        if(sigma_enabled){
            mid(T::Sigma,0,sigma,0);
            for(const auto &p:sigma.paints)frame.sigma_effects.push_back({unsigned(p.kind),p.color,p.x,p.y,p.a,p.b});
        }
    }
    void render(std::span<std::uint32_t> pixels,bool show_boss_terminal=true,bool smooth_background=false,
                unsigned subframe=scroll_subpixels,const MotionFrame *previous=nullptr,unsigned stride=1,
                std::optional<unsigned> view_seat=std::nullopt)const{
        const MotionSample motion{smooth_background&&previous&&previous->stage==stage&&previous->tick+stride==ticks?previous:nullptr,
                                  smooth_background?subframe:motion_subpixels};
        render_frame(pixels,show_boss_terminal,smooth_background,motion,view_seat);
    }
private:
    static constexpr unsigned pellet_pattern=~0u; // Procedural 8x8 sprite, not a bank cel.
    void depart_pattern(MotionTrack track,unsigned pattern,RenderPoint previous,RenderPoint current){
        const auto &sprite=bank.sprites.at(pattern).value();
        departures_.leave(track,pattern,previous,current,int(sprite.width),int(sprite.height));
    }
    static RenderPoint motion_q4(const std::array<std::uint16_t,2> &position){return {enemy_s16(position[0])*16,enemy_s16(position[1])*16};}
    RenderPoint enemy_motion(const EnemySlots::Slot &s)const{
        return RenderPoint::pixels(enemy_s16(s.word(rendered_page*4)),enemy_s16(s.word(rendered_page*4+2)));
    }
    std::optional<unsigned> enemy_pattern(const EnemySlots::Slot &s,bool hit=false)const{
        const auto &raw=script.enemies.at(s.word(0xc)).raw;
        const unsigned base=unsigned(raw[8])|(unsigned(raw[9])<<8);
        if(!base&&!hit)return {};
        return !hit&&s.word(0x14)==2?s.word(0x12):base+s.word(0x12);
    }
    RenderPoint item_motion(const ItemCore::Item &s)const{return {s.left[rendered_page]*256,enemy_s16(s.top[rendered_page])*16};}
    bool options_visible()const{return pickup_enabled&&pickups.power>=8&&(!survival_enabled||(!life.hit&&!life.miss_active&&!life.game_over));}
    int meira_screen_y(int y)const{const int result=y-int(scroll.line);return result<0?result+400:result;}
    void draw_stones(std::span<std::uint32_t> pixels,bool show_effects,unsigned shift,const MotionSample &motion)const{
        using Paint=StageSprites::Paint;
        const int line=scroll.line;
        const auto palette=BombRenderer::palette(background.palette,bomb,reduced_effects);
        // Stage 3 keeps the frozen split-scroll origin and two clipping modes.
        const auto cel=[&](unsigned id,RenderPoint p,bool rolls,Paint paint=Paint::Artwork){
            const int vram_y=(p.y+line*256)%(400*256);
            p.y=vram_y-line*256;
            const int right=416+int(shift);
            bank.put(pixels,palette,id,p,paint,1,false,{32,16,right,rolls?384:std::min(384,400-line)});
            // The original modulo can wrap a cel into the top after a rolling blit.
            if(rolls)bank.put(pixels,palette,id,p.offset(0,-400),paint,1,false,{32,16,right,384});
            bank.put(pixels,palette,id,p.offset(0,400),paint,1,false,{32,std::max(16,400-line),right,384});
        };
        const auto pos=[&](unsigned i){const auto &d=stones.draw[i];return motion.at(MotionTrack::Stone,i,d.x,d.y,d.dying);};
        // stones_116EC draws living stones before the kill-animation pass.
        for(unsigned i=0;i<stones.draw.size();++i)if(const auto &d=stones.draw[i];d.visible&&!d.dying)
            cel(d.pattern,pos(i),true,d.flash?Paint::AllPlanesHit:Paint::Artwork);
        for(unsigned i=0;i<stones.draw.size()-1;++i){
            const auto &d=stones.draw[i];
            if(d.visible&&d.dying)cel(d.pattern,pos(i),false);
        }
        if(!show_effects)return;
        // The original invalidates the two-frame-old ring via EGC tile copies.
        // This surface already contains a freshly reconstructed terrain frame.
        const auto *prev=motion.previous;
        const auto old=prev?std::span(prev->stones_death).first(prev->stones_death_count):std::span<const RenderDeathEffect>{};
        draw_death_effects(stones.death_effects,stones.death_effect_count,old,motion.phase,
            [&](RenderPoint p,int dy,unsigned index){
                const int vram=(p.y+line*256)%(400*256)+dy*256;
                if(vram>=400*256)return;
                p.y=(vram-line*256+400*256)%(400*256);
                const auto rgb=stage5_rgb(palette[index]);
                blit_motion_sprite(pixels,p,1,1,[&](int,int){return rgb;},{32,16,416+int(shift),384});
            },
            [&](unsigned id,RenderPoint p){cel(id,p,true);});
        const auto &north=stones.draw.back();
        if(north.visible&&north.dying)cel(north.pattern,pos(unsigned(stones.draw.size()-1)),stones.death_effects.front().frame<32);
    }
    void render_frame(std::span<std::uint32_t> pixels,bool show_boss_terminal,bool smooth_background,const MotionSample &motion,
                      std::optional<unsigned> view_seat)const{
        using T=MotionTrack;
        using Paint=StageSprites::Paint;
        if(extra_settlement.showing_bonus()&&!dialogue_snapshot.empty()){
            std::copy(dialogue_snapshot.begin(),dialogue_snapshot.end(),pixels.begin());return;
        }
        if(stage5_result||(stage==4&&(dialogue.active()||mima_delay))){
            if(pixels.size()!=dialogue_snapshot.size())throw std::runtime_error("Invalid Stage 5 dialogue surface");
            std::copy(dialogue_snapshot.begin(),dialogue_snapshot.end(),pixels.begin());
            if(!stage5_result)draw_mima_dialogue(pixels);
            return;
        }
        if(transitions_enabled&&transition.phase!=StageTransition::Phase::Battle&&transition.phase!=StageTransition::Phase::Postboss&&transition.phase!=StageTransition::Phase::Entry&&!dialogue_snapshot.empty()){std::copy(dialogue_snapshot.begin(),dialogue_snapshot.end(),pixels.begin());return;}
        if(dialogue.active()&&dialogue_art){
            if(pixels.size()!=dialogue_snapshot.size())throw std::runtime_error("Invalid dialogue surface");
            std::copy(dialogue_snapshot.begin(),dialogue_snapshot.end(),pixels.begin());
            draw_preboss_dialogue(pixels);
            return;
        }
        const bool scroll_terrain=!marisa_enabled&&!sigma_enabled&&!mima_enabled;
        const bool filter_terrain=smooth_background&&scroll_terrain;
        const unsigned lag=filter_terrain?background_scroll_lag(scroll,motion.phase):0;
        const auto terrain_filter=filter_terrain?std::optional{StageBackgroundFilter(lag)}:std::nullopt;
        const int terrain_top=filter_terrain?15:16;
        const int terrain_bottom=filter_terrain?384+std::min(2+scroll_sample_rows(lag),int(scroll.display_pixels)):384;
        const unsigned anim_phase=motion.previous?motion.phase:motion_subpixels;
        const bool weather_frame=story_weather&&stage<=1;
        auto road_palette=ambient_.palette(background.palette,reduced_effects);
        if(weather_frame&&stage==0)story_weather->winter_palette(road_palette);
        const auto terrain_palette=BombRenderer::palette(road_palette,bomb,reduced_effects);
        const auto sprite_palette=scroll_terrain&&bomb.active?terrain_palette:BombRenderer::palette(background.palette,bomb,reduced_effects);
        if(extra_road_enabled)extra_tiles.render(pixels,terrain_palette,terrain_bottom,terrain_top);
        else render_terrain(pixels,terrain_palette,terrain_bottom,terrain_top);
        // Boss backgrounds replace the terrain before any battle sprites.
        if(marisa_enabled){
            clear_marisa_playfield(pixels,384);
            if(!marisa.cleared||show_boss_terminal){
                if(story_weather)marisa_story_stars_.render(pixels,sprite_palette,rendered_page,anim_phase,reduced_effects);
                else marisa_stars_.render(pixels,sprite_palette,anim_phase);
            }
        }
        if(sigma_enabled){
            for(int y=16;y<384;++y)std::fill_n(pixels.begin()+y*640+32,384,stage5_rgb(sprite_palette[0]));
            if(sigma.decor_visible){
                // Original rings advanced every other tick. Retain them between
                // updates and distribute each radius step across both ticks.
                int radius=int(sigma.decor_radius)*256;
                if(motion.previous)radius+=4*int(motion.phase)-(sigma.decor_advanced?8:4)*256;
                const auto color=stage5_rgb(background.palette[4]);
                for(int offset:{0,128}){
                    const int r=(radius+offset*256+65536)%65536;
                    const int size=r/(64*256)+1;
                    for(unsigned angle=0;angle<256;angle+=reduced_effects?16:2){
                        const auto d=enemy_vector(angle,r);
                        // sigma_update passes 00E000C8h as Pascal arguments: x=224, y=200.
                        auto at=RenderPoint::pixels(224,200);
                        at.x+=d[0];at.y+=d[1];
                        if(!motion.previous)at=at.snapped();
                        blit_motion_sprite(pixels,at,size,size,[&](int,int){return color;});
                    }
                }
            }
        }
        if(mima_enabled){
            auto tint=mima_palette0;
            if(motion.previous&&motion.previous->mima_background)
                for(unsigned i=0;i<tint.size();++i)
                    tint[i]=std::uint8_t(motion_lerp(motion.previous->mima_palette0[i],tint[i],motion.phase));
            const auto color=[&](unsigned c){return stage5_rgb(c?background.palette.at(c):tint);};
            std::fill(pixels.begin(),pixels.end(),color(0));
            for(int y=0;y<400;++y)std::fill_n(pixels.begin()+y*640+416,224,color(11));
            for(unsigned i=0;i<mima_draws.size();++i){
                const auto &d=mima_draws[i];const RenderEffect now{unsigned(d.kind),d.color,d.x,d.y,d.a,d.b};
                const auto &old=motion.previous?motion.effect(motion.previous->mima_effects,mima_draws.size(),i,now):now;
                const auto pos=motion_lerp(RenderPoint::pixels(old.x,old.y),RenderPoint::pixels(d.x,d.y),motion.phase);
                const auto rgb=color(d.color);
                if(d.kind==MimaPaint::Dot)blit_motion_sprite(pixels,pos,d.a,d.a,[&](int,int){return rgb;});
                else{
                    const auto p=pos.nearest();
                    const auto round=[&](int a,int b){return RenderPoint::floor(motion_lerp(a*256,b*256,motion.phase)+128);};
                    paint_mima(pixels,{d.kind,p.x/256,p.y/256,round(old.a,d.a),round(old.b,d.b),d.color},rgb);
                }
            }
        }
        if(stones_enabled)for(const auto &[key,pat]:stones_stripe){
            const int x=32+int(key%24)*16, vram_y=int(key/24)*16;
            for(int dy=0;dy<16;++dy){
                const int y=(vram_y+dy-int(scroll.line)+400)%400;
                if(y<terrain_top||y>=terrain_bottom)continue;
                for(int dx=0;dx<16;++dx){const auto c=terrain_palette[background.tiles[pat][dy*16+dx]];pixels[y*640+x+dx]=(unsigned(c[0])<<16)|(unsigned(c[1])<<8)|c[2];}
            }
        }
        if(!track_tiles.empty())for(const auto &[key,tile]:track_tiles){const unsigned virtual_row=key/24,col=key%24;const int top=368+int(scroll.display_pixels)-int(virtual_row*16);if(top>=terrain_bottom||top+16<=terrain_top)continue;for(int y=0;y<16;++y)for(unsigned x=0;x<16;++x){int py=top+y;if(py<terrain_top||py>=terrain_bottom)continue;const auto c=terrain_palette[background.tiles[tile][y*16+x]];pixels[py*640+32+col*16+x]=(unsigned(c[0])<<16)|(unsigned(c[1])<<8)|c[2];}}
        if(terrain_filter)terrain_filter->apply(pixels,terrain_bottom);
        if(scroll_terrain){
            if(stage4_overlay_enabled(stage,runtime.scroll.done)){
                // sub_19E2F paints at y=152 before the GDC scrolls the current frame.
                const int sun_top=152+(scroll.display_pixels?scroll.speed:0);
                render_stage4_sun(pixels,terrain_palette,sun_top,16,terrain_bottom,terrain_filter);
            }
            if(weather_frame)story_weather->render(pixels,rendered_page,anim_phase,stage5_rgb(terrain_palette[stage==0?8:3]));
            else ambient_.render(pixels,terrain_palette,anim_phase,reduced_effects);
        }
        std::array<unsigned,3> opacity{256,256,256};
        if(view_seat){
            const auto position=[&](unsigned seat){
                if(seat_life(seat).game_over)return coop->spawn(seat);
                const auto &p=seat_motion(seat);
                return PlayerLife::Point{p.x,p.y};
            };
            const auto local=position(*view_seat);
            for(unsigned i=0;i<seat_count();++i){
                const auto p=position(i);
                opacity[i]=coop_art::view_opacity(i==*view_seat,seat_life(i).game_over,p.x-local.x,p.y-local.y);
            }
        }
        if(coop)for(unsigned i=0;i<seat_count();++i)if(seat_life(i).game_over){
            const auto pos=coop->spawn(i);
            coop_art::ghost(pixels,i,RenderPoint::pixels(pos.x,pos.y),opacity[i]);
        }
        if(const auto *art=current_bomb_art();bomb_enabled&&art)art->render(pixels,sprite_palette,bomb,reduced_effects);
        // th02_main.asm:1655–1657 draws Bomb before the boss update and its paints.
        if(sigma_enabled)draw_sigma(pixels,motion);
        const auto put=[&](unsigned pat,RenderPoint p,Paint paint=Paint::Artwork,unsigned scale=1,bool zero_clear=false,unsigned alpha=256){
            bank.put(pixels,sprite_palette,pat,p,paint,scale,zero_clear,{},alpha);
        };
        const auto draw_departure=[&](unsigned pattern,RenderPoint p){put(pattern,p);};
        departures_.draw(T::Enemy,motion,draw_departure);
        // sub_1766E paints in slot order, and does not paint every active slot.
        for(unsigned i=0;i<enemy_draws_.size();++i)if(const auto &d=enemy_draws_[i])
            put(d->pattern,motion.at(T::Enemy,i,d->position,d->generation),d->paint);
        const auto flash=[](bool hit){return hit?Paint::AllPlanesHit:Paint::Artwork;};
        const auto mid=[&](T track,const auto &s,unsigned flash_pattern,unsigned scale,int death_x){
            const auto p=motion.at(track,0,s.left[rendered_page],s.top[rendered_page],s.dying);
            if(s.dying)put(s.death_pattern,p.offset(death_x,0),Paint::Artwork,scale,true);
            else put(s.hit_flash?flash_pattern:s.pattern,p,flash(s.hit_flash));
        };
        if(midboss_enabled&&midboss.visible)mid(T::Midboss1,midboss,148,3,-16);
        if(midboss2_enabled&&midboss2.visible)mid(T::Midboss2,midboss2,136,2,0);
        if(midboss3_enabled)for(unsigned i=0;i<midboss3.actor.size();++i){
            const auto &a=midboss3.actor[i];if(!a.visible)continue;
            const auto p=motion.at(T::Midboss3,i,a.left[rendered_page],a.top[rendered_page],unsigned(a.flag));
            if(a.flag==Midboss3Core::Flag::Dying){put(a.death_pattern,p);put(a.death_pattern,p.offset(32,0));}
            else put(midboss3.pattern,p,flash(a.hit_flash));
        }
        if(stage==3&&midboss4.visible){
            const int scale=midboss4.dying&&!midboss4.hit_flash?2:1;
            auto p=motion.at(T::Midboss4,0,midboss4.x,midboss4.y,midboss4.dying);
            p.y=(p.y+400*256)%(400*256);
            put(midboss4.pattern,p,flash(midboss4.hit_flash),scale);
            put(midboss4.pattern,p.offset(0,-400),flash(midboss4.hit_flash),scale);
        }
        const bool marisa_terminal=show_boss_terminal&&marisa_terminal_frame();
        const bool stones_effects=show_boss_terminal||!stones_terminal_frame();
        auto death_fx=(!marisa.cleared||marisa_terminal)&&stones_effects?boss_death_presentation():DeathPresentation{};
        if(scroll_terrain&&battle_presentation()&&ambient_.opening_shake()&&!stones_enabled){
            death_fx.shift=stage3_opening_shift();
            death_fx.tone=ambient_.opening_tone(reduced_effects,smooth_background);
        }
        if(marisa_enabled)draw_marisa(pixels,marisa_terminal,death_fx.shift,motion);
        if(mima_enabled)draw_mima(pixels,false,motion);
        if(stones_enabled)draw_stones(pixels,stones_effects,death_fx.shift,motion);
        if(meira_enabled){
            for(unsigned i=0;i<meira.clone_draw_count;++i)put(147,motion.at(T::MeiraClone,i,meira.clone_draws[i].left,meira_screen_y(meira.clone_draws[i].top),meira.clone_draw_count),Paint::AllPlanesHit);
            if(meira.visible)put(meira.death_zoom?meira.death_pattern:meira.draw_pattern,
                motion.at(T::Meira,0,meira.left[rendered_page],meira_screen_y(meira.render_y),meira.death_zoom),flash(meira.hit_flash),meira.death_zoom?2:1);
            for(unsigned i=0;i<meira.effect_draw_count;++i){const auto &e=meira.effect_draws[i];put(e.pattern,RenderPoint::pixels(e.left,meira_screen_y(e.top)));}
        }
        if(rika_enabled&&rika.visible){
            const auto p=motion.at(T::Rika,0,rika.cached_x,48,rika.death_zoom);
            if(rika.death_zoom)put(rika.death_pattern,p.offset(0,16),Paint::Artwork,2,true);
            else put(rika.draw_pattern,p,flash(rika.hit_flash));
        }
        if(combat_enabled){
            const auto primary_shot=[&](unsigned pat,RenderPoint p){put(pat,p,Paint::Artwork,1,false,opacity[0]);};
            departures_.draw(T::Shot,motion,primary_shot);
            for(unsigned i=0;i<shots.slots.size();++i){const auto &s=shots.slots[i];if(s.flag==1)primary_shot(shots.pattern_for(s),motion.at(T::Shot,i,motion_q4(s.position[rendered_page]),s.motion_generation));}
            if(coop)for(unsigned seat=1;seat<seat_count();++seat){
                const auto &s=seat_shots(seat);
                const auto palette=coop_art::shot_palette(sprite_palette,seat);
                for(const auto &shot:s.slots)if(shot.flag==1)
                    bank.put(pixels,palette,s.pattern_for(shot),motion_q4(shot.position[rendered_page]),Paint::Artwork,1,false,{},opacity[seat]);
            }
        }
        // Focus is a collision reference. Show the player and hostile bullets
        // from the checked frame, not the older interpolated pose of live slots.
        const auto &local_life=seat_life(view_seat.value_or(0));
        const bool local_focus=always_focus_point&&!paused&&hitbox_battle_visible()&&
            (!coop||(!local_life.hit&&!local_life.game_over));
        const auto *focus_frame=(player.focused||local_focus&&(!view_seat||*view_seat==0))&&!paused?sampled_collision_frame():nullptr;
        const auto focus=focus_frame?focus_frame->player[static_cast<unsigned>(CollisionSample::Projectile)]:std::nullopt;
        const auto draw_player=[&](unsigned i){
            const auto &l=seat_life(i);const auto &p=seat_motion(i);const auto &s=seat_shots(i);
            if(coop&&l.game_over)return;
            const auto alpha=view_seat&&i!=*view_seat&&l.miss_active?opacity[i]/4:opacity[i];
            if(!i&&!survival_enabled)
                put(p.pose==PlayerMotion::LeanLeft?2:p.pose==PlayerMotion::LeanRight?3:0,motion.at(T::Player,0,p.x,p.y,l.total_misses),Paint::Artwork,1,false,alpha);
            else if(l.pattern){
                const auto pos=i?RenderPoint::pixels(l.draw.x,l.draw.y):focus?RenderPoint::pixels(focus->x,focus->y):motion.at(T::Player,0,l.draw.x,l.draw.y,l.total_misses);
                coop_art::player(pixels,bank,sprite_palette,i,*l.pattern,pos,alpha);
            }
            if(i?(!l.hit&&!l.miss_active&&seat_pickups(i).power>=8):options_visible()){
                const auto pos=i?RenderPoint::pixels(s.option_left,s.option_top):motion.at(T::Option,0,s.option_left,s.option_top);
                const unsigned pat=StageSprites::option_base+unsigned(p.shot);
                put(pat,pos,Paint::Artwork,1,false,opacity[i]);put(pat,pos.offset(48,0),Paint::Artwork,1,false,opacity[i]);
            }
        };
        // Only the local view changes painter order; hostile projectiles still follow all seats.
        for(unsigned i=0;i<seat_count();++i)if(i!=view_seat)draw_player(i);
        if(view_seat)draw_player(*view_seat);
        if(effects_enabled){
            for(unsigned i=0;i<items.slots.size();++i){const auto &s=items.slots[i];if(s.flag==1)put(StageSprites::item_patterns.at(s.type),motion.at(T::Item,i,item_motion(s),s.type,s.age));}
        }
        if(effects_enabled){
            // Literal thirteen 8x8 cels from ReC98/th02/sprites/pointnum.bmp.
            constexpr std::array<std::array<unsigned,13>,8> rows={{{0,0,0,6,0,0,0,0,0,0,0,0,0},{56,0,12,126,126,126,24,32,4,16,0,24,0},{68,0,60,0,90,8,126,126,36,62,36,24,0},{130,6,0,6,126,16,0,32,34,36,24,0,0},{130,126,0,60,66,124,0,32,66,38,24,255,0},{130,0,6,0,66,36,36,60,65,74,36,0,0},{68,0,126,3,126,68,66,0,0,142,0,24,0},{56,0,0,255,0,255,0,0,0,0,0,24,0}}};
            const auto color=sprite_palette[15];const auto rgb=(unsigned(color[0])<<16)|(unsigned(color[1])<<8)|color[2];
            for(unsigned i=0;i<numbers.slots.size();++i){
                const auto &n=numbers.slots[i];if(n.flag!=1)continue;
                const auto p=motion.at(T::Number,i,n.left,n.top[rendered_page],n.points,n.age);
                const auto glyphs=numbers.glyphs(n.points);
                for(const auto glyph:glyphs)if(glyph>=13)throw std::runtime_error("Original point-number glyph out of range");
                blit_motion_sprite(pixels,p,56,8,[&](int x,int y){return rows[y][glyphs[x/8]]&(128>>(x%8))?rgb:render_clear;});
            }
        }
        if(rika_enabled||stones_enabled||stage==3||sigma_enabled)for(unsigned i=0;i<lasers.slots.size();++i){
            const auto &l=lasers.slots[i];if(!l.visible)continue;
            const auto p=motion.at(T::Laser,i,l.x,l.y,l.base_pattern);
            if(l.charging)put(l.draw_pattern,p.offset(-8,-8));
            else{if(l.draw_state<5)put(91+l.draw_state,p);for(int dy=8;p.y+dy*256<384*256;dy+=16)put(l.base_pattern+l.draw_state,p.offset(0,dy));}
        }
        constexpr std::array<unsigned,8> pellet={0x3c,0x7e,0xff,0xff,0xff,0xff,0x7e,0x3c}; // th02/sprites/pellet.bmp
        const auto pellet_color=stage5_rgb(sprite_palette[15]);
        const auto draw_bullet=[&](unsigned pattern,RenderPoint p){
            if(pattern!=pellet_pattern)put(pattern,p);
            else if(motion.previous&&!focus)blit_round_pellet(pixels,p,pellet_color);
            else blit_motion_sprite(pixels,p,8,8,[&](int x,int y){return pellet[y]&(128>>x)?pellet_color:render_clear;});
        };
        if(!focus)departures_.draw(T::Bullet,motion,draw_bullet);
        for(unsigned i=0;i<bullet_core.bullets.size();++i){
            // TH02 removes a colliding bullet before drawing that frame.
            const auto &b=bullet_core.bullets[i];if(b.flag!=1)continue;
            const auto current=motion_q4(b.position[rendered_page]);
            const auto p=focus?current.snapped():motion.at(T::Bullet,i,current,b.motion_generation);
            draw_bullet(b.kind==EnemyBulletRequest::Bullet16?b.pattern:pellet_pattern,p);
        }
        if(effects_enabled){
            // Exact eight cels from ReC98/th02/sprites/sparks.bmp (64x8,1bpp).
            constexpr std::array<std::array<unsigned,8>,8> rows={{{0x10,0x40,0,0,0x40,0,0,0x3c},{0x10,0x21,0x42,0,0x21,0x42,0,0x42},{0x10,0x12,0x24,0x24,0x12,0x24,0x24,0x81},{0x1f,0x1c,0x18,0x18,0x1c,0x18,0x18,0x99},{0xf8,0x38,0x18,0x18,0x38,0x18,0x18,0x99},{8,0x48,0x24,0x24,0x48,0x24,0x24,0x81},{8,0x84,0x42,0,0x84,0x42,0,0x42},{8,2,0,0,2,0,0,0x3c}}};
            auto color=(weather_frame&&stage==0?terrain_palette:sprite_palette)[14];const auto rgb=(unsigned(color[0])<<16)|(unsigned(color[1])<<8)|color[2];
            for(unsigned i=0;i<sparks.slots.size();++i){
                const auto &s=sparks.slots[i];if(s.flag!=1)continue;
                const auto p=motion.at(T::Spark,i,motion_q4(s.position[rendered_page]),unsigned(s.sprite)+2u*s.shot_hit,s.age);
                const int size=s.sprite?8:1;
                const auto texel=[&](int x,int y){return !s.sprite||(rows[y][s.age%8]&(128>>x))?rgb:render_clear;};
                blit_motion_sprite(pixels,p,size,size,texel,{},s.shot_hit?128:256);
            }
        }
        if(mima_enabled)apply_mima_tone(pixels,flash_tone(mima_tone));
        if(death_fx.shift)for(int y=16;y<384;++y){
            auto first=pixels.begin()+y*640+32;
            std::copy(first+death_fx.shift,first+384+death_fx.shift,first);
            std::fill_n(first+384,death_fx.shift,0u);
        }
        if(weather_frame&&death_fx.tone==100)death_fx.tone=story_weather->lightning_tone(reduced_effects,smooth_background);
        if(death_fx.tone!=100){
            if(weather_frame||(stage==2&&!stones_enabled)){
                for(int y=16;y<384;++y)apply_mima_tone(pixels.subspan(y*640+32,384),death_fx.tone);
            }else apply_mima_tone(pixels,death_fx.tone);
        }
        if(focus&&(!view_seat||*view_seat==0))draw_player_focus_point(pixels,*focus,-int(death_fx.shift));
        if(coop&&!paused)for(unsigned i=1;i<seat_count();++i){
            if(view_seat&&i!=*view_seat)continue;
            const auto &p=seat_motion(i);const auto &l=seat_life(i);
            if((p.focused||(local_focus&&view_seat&&i==*view_seat))&&!l.hit&&!l.game_over)
                draw_player_focus_point(pixels,{p.x,p.y},-int(death_fx.shift));
        }
        if(view_seat&&local_player_guide&&!local_life.hit&&!local_life.game_over){
            const auto &p=seat_motion(*view_seat);
            const auto origin=RenderPoint::pixels(p.x+9-int(death_fx.shift),p.y+14);
            blit_motion_sprite(pixels,origin,15,15,[](int x,int y){
                return (y==0||y==14)&&(x<4||x>10)?0xffffffu:render_clear;
            });
        }
        if(const auto *art=current_bomb_art();bomb_enabled&&art)art->render_tone(pixels,bomb,reduced_effects);
        // Approximate Sigma's one-word GDC offset without moving host HUD or collisions.
        if(sigma_view_shift())for(int y=16;y<384;++y){
            auto first=pixels.begin()+y*640+32;
            std::rotate(first,first+16,first+384);
        }
        // TRAM stays fixed even when Sigma shifts graphics VRAM.
        if(const auto *art=current_bomb_art();bomb_enabled&&art)art->render_overlay(pixels,bomb);
    }
};
}
