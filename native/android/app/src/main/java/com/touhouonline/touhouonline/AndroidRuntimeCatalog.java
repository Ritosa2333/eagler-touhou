package com.touhouonline.touhouonline;

import android.content.res.AssetManager;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONException;
import org.json.JSONArray;
import org.json.JSONObject;

/** The same runtime declarations are read by the build and the App. */
final class AndroidRuntimeCatalog {
    record Runtime(String library, String game, String room, String roomIdentity,
                   String touchSession, JSONObject launch) {
        boolean supports(boolean multiplayer) {
            return room.equals("optional") || room.equals(multiplayer ? "required" : "none");
        }

        String roomGeneration(JSONObject manifest) {
            Object generation = manifest.opt("runtimeGeneration");
            if (!(generation instanceof String value) || !value.matches("[0-9a-f]{64}")) return null;
            if (roomIdentity.equals("hex96"))
                return manifest.opt("build") instanceof String build && build.matches("[0-9a-f]{24}") ? value : null;
            JSONArray words = manifest.optJSONArray("buildWords");
            if (!roomIdentity.equals("words128") || words == null || words.length() != 4) return null;
            for (int i = 0; i < words.length(); i++) {
                Object word = words.opt(i);
                if (!(word instanceof Integer || word instanceof Long)) return null;
                long number = ((Number) word).longValue();
                if (number < 0 || number > 0xffffffffL) return null;
            }
            return value;
        }

        // Reject a wrong title before starting the game process. The native
        // InputReplay decoder owns the full checksum, ABI and stage validation.
        boolean acceptsReplay(File file) throws IOException {
            if (!file.isFile() || file.length() == 0) return false;
            if (!launch.has("inputReplayGameId")) return true;
            int gameId = launch.optInt("inputReplayGameId", 0);
            long size = file.length();
            if (gameId <= 0 || size < 40 || size > 16 * 1024 * 1024) return false;
            // InputReplay::Inspect v1. Only read the fixed header here.
            ByteBuffer header = ByteBuffer.allocate(40);
            try (FileInputStream input = new FileInputStream(file)) {
                while (header.hasRemaining()) {
                    if (input.getChannel().read(header) <= 0) return false;
                }
            }
            if (header.getLong(0) != 0x4541474c52505931L) return false; // EAGLRPY1
            header.order(ByteOrder.LITTLE_ENDIAN);
            int seats = header.get(20) & 255, player = header.get(21) & 255;
            int description = header.getInt(24), chapters = header.getInt(28), frames = header.getInt(32);
            return header.getInt(8) == 1 && header.getInt(12) == gameId && header.getInt(16) != 0
                && seats >= 2 && seats <= 3 && player < seats && header.getShort(22) == 0
                && description >= 0 && description <= 16384 && chapters >= 1 && chapters <= 64
                && frames >= chapters && frames <= 250000
                && size == 40L + description + 8L * chapters + 12L * frames * seats;
        }
    }

    private final List<Runtime> runtimes;

    AndroidRuntimeCatalog(AssetManager assets) {
        this(readCatalog(assets));
    }

    private static JSONObject readCatalog(AssetManager assets) {
        try (InputStream stream = assets.open("android-runtimes.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int size; (size = stream.read(buffer)) != -1;) bytes.write(buffer, 0, size);
            return new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception error) {
            throw new IllegalStateException("Cannot read the packaged native runtime catalog", error);
        }
    }

    AndroidRuntimeCatalog(JSONObject catalog) {
        try {
            JSONObject entries = catalog.getJSONObject("runtimes");
            runtimes = new ArrayList<>(entries.length());
            for (Iterator<String> ids = entries.keys(); ids.hasNext();) {
                String library = ids.next();
                JSONObject entry = entries.getJSONObject(library);
                String game = entry.getString("game");
                runtimes.add(new Runtime(library, game, entry.getString("room"), entry.optString("roomIdentity", ""),
                    entry.optString("touchSession", game), entry.getJSONObject("launch")));
            }
        } catch (Exception error) {
            throw new IllegalStateException("Cannot read the packaged native runtime catalog", error);
        }
    }

    Runtime forLaunch(JSONObject launch) throws JSONException {
        if (!(launch.opt("multiplayer") instanceof Boolean multiplayer)
                || !(launch.opt("game") instanceof String game)) return null;
        boolean room = !launch.isNull("roomStart");
        boolean replay = !launch.isNull("replayPath");
        // A recorded multiplayer session uses the multiplayer library offline.
        if (replay ? room : room != multiplayer) return null;
        if (replay && (!(launch.opt("replayPath") instanceof String path) || path.trim().isEmpty())) return null;
        if (room) {
            JSONObject start = launch.optJSONObject("roomStart");
            JSONObject options = start == null ? null : start.optJSONObject("room");
            if (options == null || !(options.opt("runtimeGeneration") instanceof String generation)
                    || !generation.matches("[0-9a-f]{64}")) return null;
        }
        Runtime runtime = find(game, multiplayer);
        if (runtime == null || (launch.has("runtime") && !runtime.library().equals(launch.opt("runtime")))) return null;
        return runtime;
    }

    Runtime find(String game, boolean multiplayer) {
        for (Runtime runtime : runtimes) {
            if (runtime.game().equals(game) && runtime.supports(multiplayer)) return runtime;
        }
        return null;
    }
}
