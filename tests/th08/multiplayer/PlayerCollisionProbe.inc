// Exercise the same private helpers as PlayerCollision.cpp.
bool fixture_collision_broadphase_probe() noexcept {
    constexpr float region_values[]{-8192.f,-448.f,-2.f,0.f,2.f,32.f,384.f,8192.f};
    for(float radius:{0.f,-64.f,.1f,64.f,8192.f})for(float angle:{0.f,-7.f,-1.5f,.2f,1.5f,7.f,100.f})
    for(float dimension:{-64.f,0.f,.1f,16.f,128.f,8192.f}){
        DamageRegion r{};r.position={192,224};r.radius=radius;r.angle=angle;r.dimensions={dimension,dimension*.5f};
        for(float x:region_values)for(float y:region_values){const Vec2 p{x,y};
            if(barrier_definitely_outside(p,r)&&barrier_hit(p,r))return false;
        }
        for(float edge:{-1.f,1.f})for(float delta:{-2.01f,-.001f,0.f,.001f,2.01f}){
            const Vec2 p{r.position.x+edge*(std::fabs(radius)+delta),r.position.y};
            if(barrier_definitely_outside(p,r)&&barrier_hit(p,r))return false;
        }
    }
    // Include far, near, touching, and representative maximum-domain values.
    constexpr float coordinates[]{-8192.f,-448.f,-32.f,-2.f,0.f,2.f,32.f,384.f,8192.f};
    constexpr float sizes[]{0.f,.1f,2.f,16.f,64.f,1024.f,8192.f};
    for(float px:coordinates)for(float py:coordinates)for(float sx:sizes)for(float sy:sizes){
        const Vec3 p{px,py,0},size{sx,sy,0};
        for(float margin:{0.f,20.f}){
            const Box exact=box({px,py},{sx,sy},margin);
            for(float bx:coordinates)for(float by:coordinates){
                const Vec3 lower{bx,by,0},upper{bx+4.f,by+4.f,0};
                if(definitely_outside(p,size,lower,upper,margin)&&
                   overlap({lower.x,lower.y},{upper.x,upper.y},exact))return false;
            }
        }
    }
    return true;
}
