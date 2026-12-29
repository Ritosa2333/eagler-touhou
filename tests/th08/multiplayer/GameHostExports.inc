// GameHost.cpp owns the active runtime and frame schedule.
EX("mp_fixture_full_hidden_draw") void mp_fixture_full_hidden_draw(u32 enabled){fixture_full_hidden_draw=enabled!=0;}
EX("mp_fixture_motion_sample") const double* mp_fixture_motion_sample(){return multiplayer::motion_probe::Data();}
EX("mp_fixture_cadence_sample") const double* mp_fixture_cadence_sample(){return fixture_cadence;}
EX("mp_fixture_pacing") const double* mp_fixture_pacing(){
    static double out[3]{};out[0]=1;out[1]=0;out[2]=network_schedule.debt_seconds();
    if(runtime&&runtime->network_driver()){
        const auto& network=runtime->network_driver()->Network();
        out[0]=network.IntervalScale();out[1]=network.Channel().FrameLead();
    }
    return out;
}
EX("mp_fixture_audio_service_calls") u32 mp_fixture_audio_service_calls(){return audio_service_calls;}
