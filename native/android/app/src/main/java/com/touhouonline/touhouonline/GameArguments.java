package com.touhouonline.touhouonline;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONException;
import org.json.JSONObject;

/** Shared command line for the packaged native hosts, independent of Activity lifecycle. */
final class GameArguments {
    private GameArguments() {}

    static String[] build(AndroidRuntimeCatalog.Runtime runtime, JSONObject launch, File filesDir,
                          String inputLatency, boolean playerFrontBuffer) throws JSONException {
        JSONObject capabilities = runtime.launch();
        JSONObject preferences = launch.getJSONObject("preferences");
        JSONObject diagnostics = launch.optJSONObject("diagnostics");
        JSONObject replay = capabilities.optJSONObject("replay");
        boolean playingReplay = !launch.isNull("replayPath");
        boolean unpaced = playingReplay && diagnostics != null && diagnostics.optBoolean("unpacedReplay");
        ArrayList<String> args = new ArrayList<>();
        Collections.addAll(args, "--content", launch.getString("content"),
            "--archive", launch.getString("dataPath"), "--save", launch.getString("userDataPath"));
        if (!launch.isNull("touchConfig"))
            Collections.addAll(args, "--touch-config", launch.getString("touchConfig"));
        if (!launch.isNull("roomStart"))
            Collections.addAll(args, "--room-json", launch.getJSONObject("roomStart").toString());
        if (capabilities.optBoolean("practice")) {
            String locale = launch.optString("locale", "zh-CN");
            Collections.addAll(args, "--thprac-locale", locale.startsWith("ja") ? "ja" : locale.startsWith("en") ? "en" : "chs");
            if (!preferences.optBoolean("thpracEnabled", true)) args.add("--no-thprac");
        }
        if (capabilities.optBoolean("hitbox") && preferences.optBoolean("alwaysHitbox")) args.add("--always-hitbox");
        if (capabilities.optBoolean("limit60") && !capabilities.optBoolean("highRefresh") && preferences.optBoolean("frameLimit60Enabled", true) && !unpaced)
            args.add("--limit-presentation-to-60");
        else if (capabilities.optBoolean("highRefresh") && !preferences.optBoolean("frameLimit60Enabled", true)) args.add("--high-refresh");
        if (!playingReplay && capabilities.optBoolean("adaptivePacing") && inputLatency == null
            && !preferences.optBoolean("frameLimit60Enabled", true) && preferences.optBoolean("adaptivePacing", true))
            args.add("--adaptive-pacing");
        if (capabilities.optBoolean("renderScale"))
            Collections.addAll(args, "--render-scale", preferences.optInt("renderScale", 1) == 2 ? "2" : "1");
        if (inputLatency != null) {
            Collections.addAll(args, "--input-latency", inputLatency);
            if (playerFrontBuffer) args.add("--player-front-buffer");
        } else if (capabilities.optBoolean("vsync") && !preferences.optBoolean("vsyncEnabled", true)) {
            args.add("--no-vsync");
        }
        String music = preferences.optString("music");
        if ("none".equals(music) || (capabilities.optBoolean("resourceComponents") && launch.isNull("musicPath")))
            args.add("--no-music");
        else if (capabilities.optBoolean("fullMusic") && "ogg-full".equals(music)) args.add("--full-music");
        else if (capabilities.optBoolean("oggFull") && "ogg-full".equals(music)) args.add("--ogg-full");
        if (playingReplay) {
            String path = launch.getString("replayPath");
            Collections.addAll(args, "--replay", capabilities.optBoolean("replayFileName") ? new File(path).getName() : path);
            if (replay != null && diagnostics != null && diagnostics.has("replayStage")) {
                if (!replay.has("firstStage")) throw new IllegalArgumentException("Replay stage not supported");
                int stage = diagnostics.getInt("replayStage");
                if (stage < replay.getInt("firstStage") || stage > replay.getInt("lastStage"))
                    throw new IllegalArgumentException("Invalid replay stage");
                Collections.addAll(args, "--stage", Integer.toString(stage));
            }
            if (replay != null) {
                boolean pacedByDefault = "paced".equals(replay.getString("timing"));
                if (unpaced && pacedByDefault) args.add("--uncapped");
                if (!unpaced && !pacedByDefault) args.add("--paced");
            }
        }
        if (replay != null && diagnostics != null && diagnostics.optBoolean("frameTimes")) {
            if ("replayFlag".equals(replay.optString("frameTimes"))) {
                if (playingReplay) args.add("--frame-times");
            } else {
                Collections.addAll(args, "--frame-times", new File(filesDir, launch.getString("game")+"-frame-times.csv").getPath());
            }
        }
        return args.toArray(new String[0]);
    }
}
