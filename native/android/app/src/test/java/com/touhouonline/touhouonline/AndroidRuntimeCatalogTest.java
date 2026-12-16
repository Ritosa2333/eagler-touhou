package com.touhouonline.touhouonline;

import static org.junit.Assert.*;
import java.io.File;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class AndroidRuntimeCatalogTest {
    private static final String GENERATION = "a".repeat(64);
    private AndroidRuntimeCatalog catalog;
    @Rule public TemporaryFolder files = new TemporaryFolder();

    @Before public void loadCatalog() throws Exception {
        try (InputStream input = getClass().getResourceAsStream("/android-runtimes.json")) {
            assertNotNull(input);
            catalog = new AndroidRuntimeCatalog(new JSONObject(new String(input.readAllBytes(), StandardCharsets.UTF_8)));
        }
    }

    private static JSONObject snapshot(String game, boolean multiplayer) throws Exception {
        return new JSONObject().put("game", game).put("multiplayer", multiplayer)
            .put("content", "data").put("dataPath", "archive").put("userDataPath", "save")
            .put("preferences", new JSONObject().put("thpracEnabled", false).put("renderScale", 2));
    }

    private static JSONObject room() throws Exception {
        return new JSONObject().put("room", new JSONObject().put("runtimeGeneration", GENERATION));
    }

    private List<String> arguments(JSONObject snapshot) throws Exception {
        var runtime = catalog.forLaunch(snapshot);
        assertNotNull(runtime);
        return Arrays.asList(GameArguments.build(runtime, snapshot, files.getRoot(), null, false));
    }

    @Test public void singleSharedAndDedicatedModes() throws Exception {
        for (String id : List.of("th08", "th09", "th10", "th11", "th12", "th15")) {
            assertEquals(id, catalog.forLaunch(snapshot(id, false)).library());
            assertNull(catalog.forLaunch(snapshot(id, false).put("roomStart", room())));
        }
        for (String id : List.of("th09", "th10")) {
            var live = snapshot(id, true).put("roomStart", room());
            assertEquals(id.equals("th09") ? "th09" : "th10mp", catalog.forLaunch(live).library());
            assertTrue(arguments(live).contains("--room-json"));
            assertNull(catalog.forLaunch(live.put("replayPath", "record.rpy")));
            var playback = snapshot(id, true).put("replayPath", "record.rpy");
            assertTrue(arguments(playback).contains("--replay"));
            assertFalse(arguments(playback).contains("--room-json"));
        }
    }

    @Test public void rejectInvalidSelectionsBeforeStartingActivity() throws Exception {
        assertNull(catalog.forLaunch(snapshot("unknown", false)));
        assertNull(catalog.forLaunch(snapshot("th11", true).put("roomStart", room())));
        assertNull(catalog.forLaunch(snapshot("th10", true)));
        assertNull(catalog.forLaunch(snapshot("th10", false).put("runtime", "th10mp")));
        assertNull(catalog.forLaunch(snapshot("th10", false).put("multiplayer", "false")));
        for (Object value : List.of("", "  ", 123, false, new JSONObject())) {
            assertNull(catalog.forLaunch(snapshot("th10", true).put("replayPath", value)));
            assertNull(catalog.forLaunch(snapshot("th10", true).put("roomStart", value)));
        }
    }

    @Test public void roomIdentitiesCannotBeSwapped() throws Exception {
        var shared = catalog.find("th09", true);
        var dedicated = catalog.find("th10", true);
        var legacy = new JSONObject().put("runtimeGeneration", GENERATION).put("build", "b".repeat(24));
        var modern = new JSONObject().put("runtimeGeneration", GENERATION)
            .put("buildWords", new JSONArray("[0,1,2,4294967295]"));
        assertEquals(GENERATION, shared.roomGeneration(legacy));
        assertEquals(GENERATION, dedicated.roomGeneration(modern));
        assertNull(shared.roomGeneration(modern));
        assertNull(dedicated.roomGeneration(legacy));
        for (String words : List.of("[1]", "[0,1,2,-1]", "[0,1,2,4294967296]", "[0,1,2,1.5]", "[0,1,2,\"3\"]"))
            assertNull(dedicated.roomGeneration(modern.put("buildWords", new JSONArray(words))));
    }

    @Test public void replayHeaderChecksTitleAndVersion() throws Exception {
        File file = files.newFile("test.rpy");
        var runtime = catalog.find("th10", true);
        assertFalse(runtime.acceptsReplay(file));
        ByteBuffer header = ByteBuffer.allocate(40 + 8 + 2 * 12).order(ByteOrder.LITTLE_ENDIAN);
        header.put("EAGLRPY1".getBytes(StandardCharsets.US_ASCII)).putInt(1).putInt(10);
        header.putInt(1).putInt(2).putInt(0).putInt(1).putInt(1);
        header.putInt(40, 1);
        Files.write(file.toPath(), Arrays.copyOf(header.array(), 40));
        assertFalse(runtime.acceptsReplay(file));
        Files.write(file.toPath(), header.array());
        assertTrue(runtime.acceptsReplay(file));
        for (int offset : new int[]{0,8,12,20,22,24,28,32}) {
            byte[] bad = header.array().clone();
            bad[offset]++;
            Files.write(file.toPath(), bad);
            assertFalse(runtime.acceptsReplay(file));
        }
    }

    @Test public void multiplayerReplayDiagnosticsMatchTheHostParser() throws Exception {
        var diagnostics = new JSONObject().put("unpacedReplay", true).put("frameTimes", true);
        var shared = snapshot("th09", true).put("diagnostics", diagnostics);
        assertFalse(arguments(shared.put("roomStart", room())).contains("--frame-times"));
        shared.remove("roomStart");
        var flags = arguments(shared.put("replayPath", "record.rpy"));
        assertTrue(flags.contains("--uncapped"));
        assertEquals("--frame-times", flags.get(flags.size() - 1));
        diagnostics.put("replayStage", 7);
        assertThrows(IllegalArgumentException.class, () -> arguments(shared));
        var dedicated = snapshot("th10", true).put("replayPath", "record.rpy").put("diagnostics", diagnostics);
        var args = arguments(dedicated);
        assertTrue(args.contains("--uncapped"));
        assertFalse(args.contains("--limit-presentation-to-60"));
        assertEquals("7", args.get(args.indexOf("--stage") + 1));
        assertTrue(args.get(args.indexOf("--frame-times") + 1).endsWith("th10-frame-times.csv"));
        diagnostics.put("replayStage", 8);
        assertThrows(IllegalArgumentException.class, () -> arguments(dedicated));
    }

    @Test public void launchFlagsFollowTheSelectedHost() throws Exception {
        for (String id : List.of("th11", "th12", "th15")) {
            var launch = snapshot(id, false).put("replayPath", "replay/test.rpy");
            List<String> args = arguments(launch);
            assertEquals(id.equals("th12") ? "test.rpy" : "replay/test.rpy", args.get(args.indexOf("--replay") + 1));
            assertEquals(id.equals("th11"), args.contains("--paced"));
            assertEquals(!id.equals("th11"), args.contains("--render-scale"));
            if (!id.equals("th11")) assertEquals("2", args.get(args.indexOf("--render-scale") + 1));
            assertTrue(args.contains("--no-thprac"));
            var diagnostics = new JSONObject().put("unpacedReplay", true).put("replayStage", 7);
            args = arguments(launch.put("diagnostics", diagnostics));
            assertEquals(!id.equals("th11"), args.contains("--uncapped"));
            assertFalse(args.contains("--paced"));
            diagnostics.put("replayStage", 8);
            assertThrows(IllegalArgumentException.class, () -> arguments(launch));
        }
        assertFalse(arguments(snapshot("th09", false)).contains("--no-thprac"));
    }
}
