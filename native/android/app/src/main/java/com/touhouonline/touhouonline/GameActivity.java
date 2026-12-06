package com.touhouonline.touhouonline;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.util.AtomicFile;
import androidx.annotation.Keep;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import android.os.Bundle;
import android.os.Process;
import org.json.JSONObject;
import org.libsdl.app.SDLActivity;
import java.util.ArrayList;
import java.util.Collections;

/** Each game runs in the App's dedicated :game process, with no Flutter engine. */
public final class GameActivity extends SDLActivity {
    private final ExecutorService preferenceWriter=Executors.newSingleThreadExecutor();
    private File preferenceFile;
    private JSONObject launch;
    @Keep public void touchPreferences(int music,int effects,boolean fire){
        final JSONObject values=new JSONObject();
        try { values.put("bgmVolume",music).put("sfxVolume",effects).put("fireEnabled",fire); }
        catch (Exception error) { throw new IllegalArgumentException(error); }
        final byte[] bytes=values.toString().getBytes(StandardCharsets.UTF_8);
        preferenceWriter.execute(()->{
            AtomicFile atomic=new AtomicFile(preferenceFile);FileOutputStream stream=null;
            try { stream=atomic.startWrite();stream.write(bytes);atomic.finishWrite(stream); }
            catch (Exception error) { if(stream!=null)atomic.failWrite(stream);android.util.Log.e("NativeGame","Cannot save touch preferences",error); }
        });
    }
    @Keep public void rotateTouch(){
        runOnUiThread(()->setRequestedOrientation(getResources().getConfiguration().orientation==Configuration.ORIENTATION_LANDSCAPE?
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT:ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE));
    }
    @Override public void onCreate(Bundle savedState) {
        setResult(RESULT_CANCELED, new Intent().putExtra("gamePid", Process.myPid()));
        try {
            launch=new JSONObject(getIntent().getStringExtra("launch"));
            if(!"th10".equals(launch.getString("game")))throw new IllegalArgumentException("Unsupported game");
            preferenceFile=new File(launch.getString("uiState"));
        }
        catch (Exception error) { throw new IllegalArgumentException("Missing session preferences",error); }
        super.onCreate(savedState);
    }

    @Override protected String[] getLibraries() { return new String[]{"SDL3",launch.optString("game")}; }

    @Override protected String[] getArguments() {
        try {
            JSONObject preferences = launch.getJSONObject("preferences");
            JSONObject diagnostics = launch.optJSONObject("diagnostics");
            boolean unpaced = !launch.isNull("replayPath") && diagnostics != null && diagnostics.optBoolean("unpacedReplay");
            ArrayList<String> args = new ArrayList<>();
            Collections.addAll(args, "--content", launch.getString("content"),
                "--archive", launch.getString("dataPath"), "--save", launch.getString("userDataPath"),
                "--touch-config", launch.getString("touchConfig"),
                "--thprac-locale", launch.optString("locale", "zh-CN").startsWith("ja") ? "ja" : launch.optString("locale").startsWith("en") ? "en" : "chs");
            if(preferences.optBoolean("alwaysHitbox",false))args.add("--always-hitbox");
            if(preferences.optBoolean("frameLimit60Enabled",true) && !unpaced)args.add("--limit-presentation-to-60");
            if (!preferences.optBoolean("thpracEnabled", true)) args.add("--no-thprac");
            if ("none".equals(preferences.optString("music"))) args.add("--no-music");
            if (!launch.isNull("replayPath")) {
                Collections.addAll(args, "--replay", launch.getString("replayPath"));
                if (diagnostics != null && diagnostics.has("replayStage")) {
                    int stage = diagnostics.getInt("replayStage");
                    if (stage < 1 || stage > 7) throw new IllegalArgumentException("Invalid replay stage");
                    Collections.addAll(args, "--stage", Integer.toString(stage));
                }
                if (!unpaced) args.add("--paced");
            }
            if (diagnostics != null && diagnostics.optBoolean("frameTimes")) {
                Collections.addAll(args, "--frame-times", new File(getFilesDir(), launch.getString("game")+"-frame-times.csv").getPath());
            }
            return args.toArray(new String[0]);
        } catch (Exception error) {
            throw new IllegalArgumentException("Invalid game launch snapshot", error);
        }
    }

    @Override protected void main() {
        int code = SDLActivity.nativeRunMain(getMainSharedObject(), getMainFunction(), getArguments());
        android.util.Log.i("NativeGame", "Game main returned " + code);
        preferenceWriter.shutdown();
        try { if(!preferenceWriter.awaitTermination(2,TimeUnit.SECONDS))android.util.Log.e("NativeGame","Preference writer did not finish"); }
        catch (InterruptedException error) { Thread.currentThread().interrupt(); }
        setResult(RESULT_OK, new Intent().putExtra("exitCode", code).putExtra("gamePid", Process.myPid()));
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        preferenceWriter.shutdown();
        // Destroy SDL first. A fresh process also resets the game's static state.
        Process.killProcess(Process.myPid());
    }
}
