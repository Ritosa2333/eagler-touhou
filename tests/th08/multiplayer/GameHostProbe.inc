// Included beside the anonymous host state. Never advance the runtime from a sample.
bool fixture_full_hidden_draw=false;
double fixture_cadence[8]{};
u32 audio_service_calls=0;

void record_cadence(u32 completed,bool high,bool interpolate,double presentation_alpha){
    fixture_cadence[0]=runtime&&runtime->network_driver()?runtime->network_driver()->Network().IntervalScale():1.;
    fixture_cadence[1]=runtime?runtime->app.session.netplay.MissingRemoteInputs():0;
    fixture_cadence[2]=network_schedule.retry_pending();fixture_cadence[3]=network_schedule.debt_seconds();
    fixture_cadence[4]=completed;fixture_cadence[5]=high;fixture_cadence[6]=interpolate;fixture_cadence[7]=presentation_alpha;
}
