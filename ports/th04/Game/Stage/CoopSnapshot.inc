// Included after the concrete actor types in Stage.cpp.
#include <optional>
#include <variant>

namespace th5w {
namespace {
// Midbosses can spawn or disappear inside a prediction window. Each stage
// has one concrete type per role, and the actor always points at the live stage.
template<class Base, class... Types>
struct ActorState {
    std::variant<std::monostate, Types...> value;

    template<class T> bool capture(Base* actor) {
        auto* p=dynamic_cast<T*>(actor);
        if (p) value.template emplace<T>(*p);
        return p!=nullptr;
    }
    explicit ActorState(Base* actor) {
        if (actor) (capture<Types>(actor) || ...);
    }
    void restore(Base*& actor) const {
        std::visit([&](const auto& saved) {
            using T=std::decay_t<decltype(saved)>;
            if constexpr (std::is_same_v<T,std::monostate>) {
                delete actor;
                actor=nullptr;
            } else if (actor) *static_cast<T*>(actor)=saved;
            else actor=new T(saved);
        },value);
    }
};
}

struct CStage::CoopHistory {
    struct Snapshot {
        unsigned frame;
        StageState stage;
        ScrollState scroll;
        original::RunStats stats=original::Stats();
        unsigned tramVSync=original::TramVSync();
        original::DemoState rng=original::Demo();
        unsigned char explodeAngle=CGame::GVar().m_midbossExplodeAngle;
        std::array<unsigned char,48> palette;
        bool holdPalette;
        // Both characters implement attacks virtually; all mutable fields
        // are in CChara. Keep the live character type and display pose.
        struct PlayerState : CChara {
            explicit PlayerState(const CChara& p) : CChara(p) {}
        };
        std::optional<PlayerState> players[3];
        std::optional<CCharaBullet> shots[3];
        ActorState<CMidBoss,CMidBossStage1,CMidBossStage2,CMidBossStage3,CMidBossStage4,CMidBossStageEx> mid;
        ActorState<CBoss,CBossStage1,CBossStage2,CBossStage3,CBossStage4,CBossStage5,CBossStage6,CBossStageEx> boss;
        CEnemy enemies;
        CEnemyBullet bullets;
        CGatherEffect gathers;
        CSparkEffect sparks;
        CPopupNumber popups;
        CCircle circles;
        CItem items;
        CFloatingText text;
        CTextOverlay overlay;
        CLaser lasers;
        CSummary summary;

        Snapshot(CStage& s,unsigned at)
            : frame(at),stage(s),scroll(*s.m_pBackground),holdPalette(s.m_pStageRes->m_holdDialoguePalette),
              mid(s.m_pMidBoss),boss(s.m_pBoss),enemies(*s.m_pEnemy),bullets(*s.m_pEnemyBullet),
              gathers(*s.m_pGatherEffect),sparks(*s.m_pSparkEffect),popups(*s.m_pPopupNumber),
              circles(*s.m_pCircle),items(*s.m_pItem),text(*s.m_pFloatingText),
              overlay(*s.m_pTextOverlay),lasers(*s.m_pLaser),summary(*s.m_pSummary) {
            std::copy_n(s.m_pStageRes->m_palette,palette.size(),palette.begin());
            for (int i=0;i<s.PlayerCount();++i) {
                players[i].emplace(*s.Player(i));
                shots[i].emplace(*s.m_seats[i].shots);
            }
        }
        void restore(CStage& s) const {
            static_cast<StageState&>(s)=stage;
            static_cast<ScrollState&>(*s.m_pBackground)=scroll;
            original::Stats()=stats;
            original::TramVSync()=tramVSync;
            original::Demo()=rng;
            CGame::GVar().m_midbossExplodeAngle=explodeAngle;
            auto& res=*s.m_pStageRes;
            res.SetGlobalPalette0(palette[0],palette[1],palette[2]);
            std::copy(palette.begin(),palette.end(),res.m_palette);
            res.m_holdDialoguePalette=holdPalette;
            for (int i=0;i<s.PlayerCount();++i) {
                auto& seat=s.m_seats[i];
                const auto sprite=seat.player->sprite;
                *seat.player=*players[i];
                seat.player->sprite=sprite;
                *seat.shots=*shots[i];
            }
            mid.restore(s.m_pMidBoss);
            boss.restore(s.m_pBoss);
            *s.m_pEnemy=enemies;
            *s.m_pEnemyBullet=bullets;
            *s.m_pGatherEffect=gathers;
            *s.m_pSparkEffect=sparks;
            *s.m_pPopupNumber=popups;
            *s.m_pCircle=circles;
            *s.m_pItem=items;
            *s.m_pFloatingText=text;
            *s.m_pTextOverlay=overlay;
            *s.m_pLaser=lasers;
            *s.m_pSummary=summary;
        }
    };
    std::array<std::optional<Snapshot>,6> slots;
};

bool CStage::CanPredict() const {
    // Dialogue scripts replace sprite banks and stage transitions destroy the
    // scene. Run these boundary ticks only after their inputs are confirmed.
    if (SwitchingScheme() || BrowserDialogue()) return false;
    if (m_bContinueScr) return m_continueScrCurPart!=5;
    if (m_pBoss) return m_pBoss->GetCurPhase()!=0xff || m_pBoss->GetCurPhaseFrame()!=0;
    return m_pBackground->GetCurScrollSpeed()!=0 || m_bomber->BombScrollFrozen();
}
void CStage::SaveCoop(unsigned frame) {
    if (!m_coopHistory) m_coopHistory=std::make_unique<CoopHistory>();
    auto& slots=m_coopHistory->slots;
    slots[frame%slots.size()].emplace(*this,frame);
}
bool CStage::RestoreCoop(unsigned frame) {
    auto& slots=m_coopHistory->slots;
    const auto& slot=slots[frame%slots.size()];
    if (!slot || slot->frame!=frame) return false;
    slot->restore(*this);
    return true;
}
}
