#pragma once
#include "core/entities/ProjectilePool.hpp"
namespace kaikeidou::multiplayer {
class CollisionBatch {
    ProjectilePools& pools_;
    std::array<Projectile,3000> before_;
    std::array<bool,3000> removed_{};
public:
    explicit CollisionBatch(ProjectilePools& pools):pools_(pools),before_(pools.bullets){}
    template<class F>void player(F run){
        run();
        for(unsigned i=0;i<before_.size();++i)removed_[i]=removed_[i]||(before_[i].word(0)==1&&pools_.bullets[i].word(0)!=1);
        pools_.bullets=before_;
    }
    void finish(){for(unsigned i=0;i<removed_.size();++i)if(removed_[i])remove_projectile(pools_,i,0);}
};
}
