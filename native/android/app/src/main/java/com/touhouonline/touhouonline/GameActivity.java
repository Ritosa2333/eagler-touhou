package com.touhouonline.touhouonline;

import android.content.Context;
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
import java.util.concurrent.atomic.AtomicBoolean;
import android.os.Bundle;
import android.os.Process;
import android.os.ResultReceiver;
import android.os.Build;
import android.view.Display;
import android.view.Surface;
import android.view.MotionEvent;
import android.view.SurfaceHolder;
import android.view.View;
import android.view.WindowManager;
import org.json.JSONObject;
import org.libsdl.app.SDLActivity;
import org.libsdl.app.SDLSurface;
import java.util.ArrayList;
import java.util.Collections;

/** Each game runs in the App's dedicated :game process, with no Flutter engine. */
public final class GameActivity extends SDLActivity {
    private final ExecutorService preferenceWriter=Executors.newSingleThreadExecutor();
    private File preferenceFile;
    private String volumeRun;
    private JSONObject launch;
    private AndroidRuntimeCatalog.Runtime runtime;
    private String presentationRun;
    private ResultReceiver firstFrame;
    private boolean opened, presented;

    // Called on the SDL thread. Only a runtime speaking this protocol opens
    // the receipt. An older library still completes by exit code alone.
    @Keep public boolean launcherPresentationV1(String run, boolean first) {
        if (!run.equals(presentationRun) || firstFrame == null || exitReported.get()) return false;
        if (!first) {
            opened = true;
        } else if (opened && !presented) {
            presented = true;
            firstFrame.send(RESULT_OK, null);
        }
        return opened;
    }

    private GameProcessMonitor.Child processMonitor;
    @Keep public byte[] takeRoomFrame() {
        final String frame = processMonitor == null ? null : processMonitor.takeRoomFrame();
        return frame == null ? null : frame.getBytes(StandardCharsets.UTF_8);
    }
    @Keep public void publishRoomFrame(String frame) {
        if (processMonitor != null) processMonitor.publishRoomFrame(frame);
    }
    static final int USER_CANCELLED = RESULT_FIRST_USER;
    private final AtomicBoolean exitReported = new AtomicBoolean();
    private static final int COMMAND_GAME_CLOSING = COMMAND_USER + 1;
    private boolean exitRequested;
    private boolean gameClosing;
    private String inputLatency;
    private boolean playerFrontBuffer;
    private RefreshRateCompatibility refreshCompatibility;
    @Keep private static native void frontWindow(Surface surface);

    @Override protected SDLSurface createSDLSurface(Context context) {
        return new SDLSurface(context) {
            @Override public boolean onTouch(View view, MotionEvent event) {
                // Android can reject one finger while the others keep moving.
                // A normal up would let the rejected contact count as a tap.
                if (Build.VERSION.SDK_INT >= 33 && event.getActionMasked() == MotionEvent.ACTION_POINTER_UP
                        && (event.getFlags() & MotionEvent.FLAG_CANCELED) != 0) {
                    int index = event.getActionIndex();
                    int tool = event.getToolType(index);
                    if ((tool == MotionEvent.TOOL_TYPE_FINGER || tool == MotionEvent.TOOL_TYPE_UNKNOWN)
                            && nativeGetHintBoolean("EAGLER_ANDROID_CANCEL_POINTER", false)) {
                        // SDL cancels at the last position and ignores the following up
                        // for that finger. Let the scale detector see the original event.
                        onNativeTouch(event.getDeviceId(), event.getPointerId(index), MotionEvent.ACTION_CANCEL, 0, 0, 0);
                    }
                }
                return super.onTouch(view, event);
            }
        };
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (inputLatency != null && event.getActionMasked() == MotionEvent.ACTION_DOWN)
            getWindow().getDecorView().requestUnbufferedDispatch(event);
        return super.dispatchTouchEvent(event);
    }

    private float presentationRate;
    private void requestPresentationRate(SurfaceHolder holder) {
        if (Build.VERSION.SDK_INT >= 30 && holder.getSurface().isValid()) {
            holder.getSurface().setFrameRate(presentationRate, Surface.FRAME_RATE_COMPATIBILITY_DEFAULT);
        }
    }
    private void configurePresentationRate() {
        // Gameplay limits are passed to the runtime separately in getArguments().
        Display.Mode target = GameDisplayModes.highest(getWindowManager().getDefaultDisplay());
        presentationRate = target.getRefreshRate();
        WindowManager.LayoutParams attributes=getWindow().getAttributes();
        attributes.preferredRefreshRate=presentationRate;
        attributes.preferredDisplayModeId=target.getModeId();
        getWindow().setAttributes(attributes);
        android.util.Log.i("NativeGame","Requested presentation rate " + presentationRate + " display mode " + target.getModeId());
    }
    @Keep public float activePresentationRate() {
        Display display = Build.VERSION.SDK_INT >= 30 ? getDisplay() : getWindowManager().getDefaultDisplay();
        return display == null ? 0 : display.getRefreshRate();
    }
    @Keep public void touchPreferences(int music,int effects,boolean fire){
        final JSONObject values=new JSONObject();
        try {
            values.put("bgmVolume", music).put("sfxVolume", effects).put("fireEnabled", fire)
                .put("volumeRun", volumeRun);
        }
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
        processMonitor = GameProcessMonitor.connect(getIntent());
        try {
            launch=new JSONObject(getIntent().getStringExtra("launch"));
            runtime = new AndroidRuntimeCatalog(getAssets()).forLaunch(launch);
            if (runtime == null || !runtime.library().equals(launch.getString("runtime")))
                throw new IllegalArgumentException("Unsupported game runtime");
            if (!launch.isNull("presentationRun")) {
                presentationRun = launch.getString("presentationRun");
                firstFrame = getIntent().getParcelableExtra("firstFrame");
            }
            if (!launch.isNull("uiState")) {
                preferenceFile = new File(launch.getString("uiState"));
                volumeRun = launch.getJSONObject("touch").optString("volumeRun", null);
            }
            JSONObject capabilities = runtime.launch();
            if (launch.getJSONObject("preferences").optBoolean("refreshRateCompatibility"))
                refreshCompatibility = new RefreshRateCompatibility();
            if (capabilities.optBoolean("inputLatency") && launch.isNull("replayPath")) {
                JSONObject prefs = launch.getJSONObject("preferences");
                String mode = prefs.optString("inputLatency");
                inputLatency = "adaptive".equals(mode) || "front".equals(mode) ? mode : "stable";
                playerFrontBuffer = !"front".equals(inputLatency) && capabilities.optBoolean("playerFrontBuffer")
                    && prefs.optBoolean("playerFrontBuffer");
            }
            configurePresentationRate();
        }
        catch (Exception error) { throw new IllegalArgumentException("Missing session preferences",error); }
        super.onCreate(savedState);
        if (Build.VERSION.SDK_INT >= 33 && !mBrokenLibraries)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::requestGameExit);
        if (mSurface!=null) {
            mSurface.getHolder().addCallback(new SurfaceHolder.Callback() {
                @Override public void surfaceCreated(SurfaceHolder holder) { requestPresentationRate(holder); }
                @Override public void surfaceChanged(SurfaceHolder holder,int format,int width,int height) { requestPresentationRate(holder); }
                @Override public void surfaceDestroyed(SurfaceHolder holder) {}
            });
            requestPresentationRate(mSurface.getHolder());
            if (playerFrontBuffer) {
                android.view.SurfaceView overlay=new android.view.SurfaceView(this);
                overlay.setZOrderMediaOverlay(true);
                overlay.setFocusable(false);
                overlay.setClickable(false);
                overlay.getHolder().setFormat(android.graphics.PixelFormat.RGBA_8888);
                overlay.getHolder().addCallback(new SurfaceHolder.Callback() {
                    @Override public void surfaceCreated(SurfaceHolder h) {}
                    @Override public void surfaceChanged(SurfaceHolder h,int format,int w,int height) {
                        requestPresentationRate(h);
                        frontWindow(h.getSurface());
                    }
                    @Override public void surfaceDestroyed(SurfaceHolder h) { frontWindow(null); }
                });
                mLayout.addView(overlay, -1, -1);
            }
        }
    }

    @Override public void onBackPressed() {
        requestGameExit();
    }

    private void requestGameExit() {
        if (isFinishing() || exitRequested) return;
        if (mBrokenLibraries) {
            finish();
            return;
        }
        if (mSDLThread == null) {
            finishUserCancellation();
            return;
        }
        if (SDLActivity.nativeGetHintBoolean("SDL_ANDROID_TRAP_BACK_BUTTON", false)) return;
        // Finishing the activity here would deliver RESULT_CANCELED before
        // SDL main can flush the save and set the actual exit code.
        exitRequested = true;
        SDLActivity.nativeSendQuit();
        getWindow().getDecorView().postDelayed(this::checkExitDeadline, 5000);
    }

    @Override protected boolean onUnhandledMessage(int command, Object param) {
        if (command != COMMAND_GAME_CLOSING) return super.onUnhandledMessage(command, param);
        // SDL dispatches this message on the same UI thread as the deadline.
        if (!isFinishing() && !isDestroyed()) gameClosing = true;
        return true;
    }

    private void checkExitDeadline() {
        if (isFinishing() || isDestroyed() || exitReported.get()) return;
        // Only a game that has left its play loop can request one bounded
        // extension to finish writing saves. A stalled launch still gets 5 s.
        if (gameClosing) {
            getWindow().getDecorView().postDelayed(this::finishUserCancellation, 10000);
        } else {
            finishUserCancellation();
        }
    }

    // A slow startup may not pump SDL_QUIT before the Back deadline.
    // Only this explicit request can compete with SDL main for the result.
    private void finishUserCancellation() {
        if (isFinishing() || isDestroyed() || !exitReported.compareAndSet(false, true)) return;
        int pid = Process.myPid();
        android.util.Log.i("NativeGame", "User cancelled before game main returned");
        if (processMonitor != null) processMonitor.cancelled(pid);
        setResult(USER_CANCELLED, new Intent().putExtra("gamePid", pid));
        finish();
    }

    @Override protected void onResume() {
        super.onResume();
        if (refreshCompatibility != null && !isFinishing()) refreshCompatibility.start(this);
    }

    @Override protected void onPause() {
        if (refreshCompatibility != null) refreshCompatibility.stop();
        super.onPause();
    }

    @Override protected String[] getLibraries() {
        return new String[]{"SDL3", runtime.library()};
    }

    @Override protected String[] getArguments() {
        try {
            if (!launch.isNull("caBundle")) {
                android.system.Os.setenv("SSL_CERT_FILE", launch.getString("caBundle"), true);
            }
            JSONObject capabilities = runtime.launch();
            if (presentationRun != null)
                android.system.Os.setenv("EAGLER_PRESENT_RUN", presentationRun, true);
            android.system.Os.setenv("EAGLER_KEYBOARD", launch.optString("keyboard", ""), true);
            org.json.JSONArray pads = launch.optJSONArray("gamepads");
            if (pads != null && pads.length() == 2) {
                for (int seat = 0; seat < 2; ++seat) {
                    String binding = pads.getString(seat);
                    android.system.Os.setenv("EAGLER_PAD_" + seat, binding.isEmpty() ? "none" : binding, true);
                }
            }
            JSONObject preferences = launch.getJSONObject("preferences");
            if (capabilities.optBoolean("pixelPerfect")) {
                android.system.Os.setenv("EAGLER_PIXEL_PERFECT", preferences.optBoolean("pixelPerfectEnabled") ? "1" : "0", true);
            }

            JSONObject diagnostics = launch.optJSONObject("diagnostics");
            JSONObject replay = capabilities.optJSONObject("replay");
            boolean playingReplay = !launch.isNull("replayPath");
            boolean unpaced = playingReplay && diagnostics != null && diagnostics.optBoolean("unpacedReplay");
            ArrayList<String> args = new ArrayList<>();
            Collections.addAll(args, "--content", launch.getString("content"),
                "--archive", launch.getString("dataPath"));
            if (capabilities.optBoolean("pc98Disks"))
                Collections.addAll(args, "--language", "lang_zh-hans".equals(preferences.optString("language")) ? "zh-CN" : "ja");
            String saves = launch.getString("userDataPath");
            if (launch.optBoolean("languageScoped")) {
                // The executable appends this folder itself. Keep the full
                // path in the launch record for replay selection and recovery.
                File folder = new File(saves);
                String language = folder.getName();
                if (folder.getParent() == null || !("chs".equals(language) || "jp".equals(language)))
                    throw new IllegalArgumentException("Expected a language folder");
                Collections.addAll(args, "--save", folder.getParent(), "--save-language", language);
            } else Collections.addAll(args, "--save", saves);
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
            // A title can mount language packs separately while reading music from its archive.
            boolean components = capabilities.optBoolean("resourceComponents");
            if (components && !launch.isNull("languagePath")) {
                File language = new File(launch.getString("languagePath"), launch.getString("game"));
                Collections.addAll(args, "--language-pack", language.getPath());
            }
            if (components && !"none".equals(music) && !launch.isNull("musicPath"))
                Collections.addAll(args, "--music-dir", launch.getString("musicPath"));
            boolean needsMusicDirectory = components && !capabilities.optBoolean("embeddedMusic");
            if ("none".equals(music) || (needsMusicDirectory && launch.isNull("musicPath")))
                args.add("--no-music");
            else if (capabilities.optBoolean("fullMusic") && "ogg-full".equals(music)) args.add("--full-music");
            else if (capabilities.optBoolean("oggFull") && "ogg-full".equals(music)) args.add("--ogg-full");
            if (playingReplay) {
                String path = launch.getString("replayPath");
                Collections.addAll(args, "--replay", capabilities.optBoolean("replayFileName") ? new File(path).getName() : path);
                if (replay != null && diagnostics != null && diagnostics.has("replayStage")) {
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
                Collections.addAll(args, "--frame-times", new File(getFilesDir(), launch.getString("game")+"-frame-times.csv").getPath());
            }
            return args.toArray(new String[0]);
        } catch (Exception error) {
            throw new IllegalArgumentException("Invalid game launch snapshot", error);
        }
    }

    @Override protected void main() {
        int code = SDLActivity.nativeRunMain(getMainSharedObject(), getMainFunction(), getArguments());
        if (!exitReported.compareAndSet(false, true)) return;
        android.util.Log.i("NativeGame", "Game main returned " + code);
        preferenceWriter.shutdown();
        try { if(!preferenceWriter.awaitTermination(2,TimeUnit.SECONDS))android.util.Log.e("NativeGame","Preference writer did not finish"); }
        catch (InterruptedException error) { Thread.currentThread().interrupt(); }
        if (processMonitor != null) processMonitor.finished(code);
        Intent result = new Intent().putExtra("exitCode", code).putExtra("gamePid", Process.myPid());
        // The Activity result may overtake a final Binder notification.
        if (presentationRun != null) result.putExtra("presentationRun", presentationRun);
        if (opened) result.putExtra("presented", presented);
        setResult(RESULT_OK, result);
    }

    @Override protected void onDestroy() {
        super.onDestroy();
        preferenceWriter.shutdown();
        // Destroy SDL first. A fresh process also resets the game's static state.
        Process.killProcess(Process.myPid());
    }
}
