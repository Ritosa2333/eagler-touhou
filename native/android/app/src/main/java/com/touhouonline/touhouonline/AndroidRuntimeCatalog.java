package com.touhouonline.touhouonline;

import android.content.res.AssetManager;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** The same runtime declarations are read by the build and the App. */
final class AndroidRuntimeCatalog {
    record Runtime(String library, String game, String room, String touchSession, JSONObject launch) {
        boolean supports(boolean multiplayer) {
            return multiplayer ? !room.equals("none") : !room.equals("required");
        }
    }

    private final List<Runtime> runtimes;

    AndroidRuntimeCatalog(AssetManager assets) {
        try (InputStream stream = assets.open("android-runtimes.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int size; (size = stream.read(buffer)) != -1;) bytes.write(buffer, 0, size);
            JSONObject entries = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8))
                .getJSONObject("runtimes");
            runtimes = new ArrayList<>(entries.length());
            for (Iterator<String> ids = entries.keys(); ids.hasNext();) {
                String library = ids.next();
                JSONObject entry = entries.getJSONObject(library);
                String game = entry.getString("game");
                runtimes.add(new Runtime(library, game, entry.getString("room"),
                    entry.optString("touchSession", game), entry.getJSONObject("launch")));
            }
        } catch (Exception error) {
            throw new IllegalStateException("Cannot read the packaged native runtime catalog", error);
        }
    }

    Runtime forLaunch(JSONObject launch) throws JSONException {
        boolean multiplayer = launch.getBoolean("multiplayer");
        boolean room = !launch.isNull("roomStart");
        boolean replay = !launch.isNull("replayPath");
        // A recorded multiplayer session uses the multiplayer library offline.
        if (replay ? room : room != multiplayer) return null;
        Runtime runtime = find(launch.getString("game"), multiplayer);
        if (replay && runtime != null && Boolean.FALSE.equals(runtime.launch().opt("replay"))) return null;
        return runtime;
    }

    Runtime find(String game, boolean multiplayer) {
        for (Runtime runtime : runtimes) {
            if (runtime.game().equals(game) && runtime.supports(multiplayer)) return runtime;
        }
        return null;
    }
}
