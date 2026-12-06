package com.touhouonline.touhouonline;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject;
import androidx.test.uiautomator.UiSelector;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import static org.junit.Assert.*;

/** Runs against the release APK through the actual launcher and SDL window.
 * Prepare th10.data and enable touch in the launcher before running this test.
 * Screenshots are evidence, not automatically accepted visual baselines. */
@RunWith(AndroidJUnit4.class)
@SdkSuppress(minSdkVersion=26)
public final class NativeTouchDeviceTest {
    private static final String APP="com.touhouonline.touhouonline";
    private final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();
    private final UiDevice device=UiDevice.getInstance(instrumentation);
    private final Context context=instrumentation.getTargetContext();
    private Activity launcher;
    private JSONObject config;
    private float density,width,height;
    private float safeRight,safeTop;
    private int gamePid;

    private void launch() throws Exception {
        device.wakeUp();device.executeShellCommand("wm dismiss-keyguard");
        Instrumentation.ActivityMonitor monitor=instrumentation.addMonitor(MainActivity.class.getName(),null,false);
        Intent intent=new Intent(Intent.ACTION_VIEW,Uri.parse("touhouonline://open/?game=th10"));
        intent.setPackage(APP).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
        launcher=monitor.waitForActivityWithTimeout(15000);instrumentation.removeMonitor(monitor);
        assertNotNull("Launcher Activity did not open",launcher);
        Instrumentation.ActivityMonitor diagnostics=new Instrumentation.ActivityMonitor(){
            @Override public Instrumentation.ActivityResult onStartActivity(Intent next){
                if(next.getComponent()!=null && GameActivity.class.getName().equals(next.getComponent().getClassName())){
                    try {
                        JSONObject snapshot=new JSONObject(next.getStringExtra("launch"));
                        snapshot.put("diagnostics",new JSONObject().put("frameTimes",true));
                        next.putExtra("launch",snapshot.toString());
                    }catch(Exception error){throw new AssertionError("Invalid game snapshot",error);}
                }
                return null;
            }
        };
        instrumentation.addMonitor(diagnostics);
        UiObject start=device.findObject(new UiSelector().description("开始游戏"));
        assertTrue("th10 detail is not ready",start.waitForExists(15000));start.click();
        long deadline=SystemClock.uptimeMillis()+15000;
        while(SystemClock.uptimeMillis()<deadline && (gamePid=findGamePid())==0)SystemClock.sleep(50);
        instrumentation.removeMonitor(diagnostics);
        assertTrue("Game process did not start",gamePid>0);
        File file=new File(context.getFilesDir(),"native-runtime/shared/touch-session.json");
        config=new JSONObject(new String(Files.readAllBytes(file.toPath()),StandardCharsets.UTF_8));
        assertTrue("Enable touch in launcher settings first",config.getBoolean("enabled"));
        waitGeometry(false);
        if(width<height){click(width-safeRight-26,safeTop+26);waitGeometry(true);}
        assertTrue("The device must have a landscape surface",width>height);
        assertFalse("Use the Web default layout for this check",config.getJSONObject("profiles").getJSONObject("landscape").getBoolean("custom"));
    }
    private int findGamePid(){
        ActivityManager manager=(ActivityManager)context.getSystemService(Context.ACTIVITY_SERVICE);
        for(ActivityManager.RunningAppProcessInfo process:manager.getRunningAppProcesses()){
            if(process.processName.equals(APP+":game"))return process.pid;
        }
        return 0;
    }
    private void waitGeometry(boolean landscape) throws Exception {
        Pattern pattern=Pattern.compile("Native touch viewport=(\\d+)x(\\d+) density=([0-9.]+) safe=(-?\\d+),(-?\\d+),(\\d+),(\\d+)");
        long deadline=SystemClock.uptimeMillis()+5000;
        while(SystemClock.uptimeMillis()<deadline){
            String logs=device.executeShellCommand("logcat -d --pid="+gamePid+" -s SDL/APP:I SDL:I");
            Matcher match=pattern.matcher(logs);boolean found=false;
            while(match.find()){
                density=Float.parseFloat(match.group(3));width=Float.parseFloat(match.group(1))/density;height=Float.parseFloat(match.group(2))/density;
                safeTop=Math.max(8,Float.parseFloat(match.group(5))/density);
                safeRight=Math.max(8,(Float.parseFloat(match.group(1))-Float.parseFloat(match.group(4))-Float.parseFloat(match.group(6)))/density);
                found=true;
            }
            if(found&&(!landscape||width>height))return;
            SystemClock.sleep(50);
        }
        fail("No SDL viewport diagnostic for the current game process");
    }
    private void click(float x,float y){assertTrue(device.click(Math.round(x*density),Math.round(y*density)));SystemClock.sleep(100);}
    private File screenshot(String name){
        File folder=new File(context.getFilesDir(),"touch-device-evidence");assertTrue(folder.isDirectory()||folder.mkdirs());
        File file=new File(folder,name+".png");assertTrue("Screenshot failed",device.takeScreenshot(file));return file;
    }
    private boolean purple(File screenshot,float x,float y){
        Bitmap image=BitmapFactory.decodeFile(screenshot.getPath());assertNotNull(image);
        try {int color=image.getPixel(Math.round(x*density),Math.round(y*density));
            return Math.abs(Color.red(color)-231)<=3&&Math.abs(Color.green(color)-214)<=3&&Math.abs(Color.blue(color)-239)<=3;
        } finally {image.recycle();}
    }
    private MotionEvent.PointerCoords[] path(float x,float y,float dx,float dy,int steps){
        MotionEvent.PointerCoords[] points=new MotionEvent.PointerCoords[steps];
        for(int i=0;i<steps;++i){MotionEvent.PointerCoords point=new MotionEvent.PointerCoords();
            point.x=(x+dx*i/(steps-1))*density;point.y=(y+dy*i/(steps-1))*density;point.pressure=point.size=1;points[i]=point;}
        return points;
    }
    private void cancelFocusOnHome() throws Exception {
        long time=SystemClock.uptimeMillis();
        MotionEvent down=MotionEvent.obtain(time,time,MotionEvent.ACTION_DOWN,124*density,(height/2)*density,0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        assertTrue(instrumentation.getUiAutomation().injectInputEvent(down,true));down.recycle();
        SystemClock.sleep(100);assertTrue(purple(screenshot("focus-before-home"),76,height/2-8));
        device.pressHome();
        MotionEvent up=MotionEvent.obtain(time,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,124*density,(height/2)*density,0);
        up.setSource(InputDevice.SOURCE_TOUCHSCREEN);instrumentation.getUiAutomation().injectInputEvent(up,true);up.recycle();
        SystemClock.sleep(250);
        instrumentation.runOnMainSync(()->launcher.startActivity(new Intent(launcher,GameActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)));
        SystemClock.sleep(400);assertEquals("Game process was replaced on resume",gamePid,findGamePid());
        assertFalse("Focus stuck after background cancellation",purple(screenshot("focus-after-home"),76,height/2-8));
    }
    @Test public void buttonOwnershipAndResume() throws Exception {
        launch();assertEquals("This sample requires hold-button focus","hold-button",config.getJSONObject("options").getString("touchFocusMode"));
        assertTrue("Initial fire should be on",purple(screenshot("fire-initial"),64,height/2-76));
        click(88,height/2-66);assertFalse("Fire did not toggle off",purple(screenshot("fire-off"),64,height/2-76));
        UiObject surface=device.findObject(new UiSelector().packageName(APP));
        var capture=Executors.newSingleThreadScheduledExecutor();
        try {
            var held=capture.schedule(()->screenshot("focus-with-movement"),350,TimeUnit.MILLISECONDS);
            assertTrue(surface.performMultiPointerGesture(path(width/2,height/2,60,20,240),path(124,height/2,0,0,240)));
            assertTrue("Second pointer did not own Focus",purple(held.get(5,TimeUnit.SECONDS),76,height/2-8));
        } finally {capture.shutdownNow();}
        assertFalse("Focus remained down after release",purple(screenshot("focus-released"),76,height/2-8));
        assertFalse("A body pointer toggled fire",purple(screenshot("fire-after-multitouch"),64,height/2-76));
        cancelFocusOnHome();
        assertFalse("Fire choice changed across background",purple(screenshot("fire-after-home"),64,height/2-76));
    }
}
