package com.touhouonline.touhouonline;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.concurrent.atomic.AtomicInteger;

/** Platform-only diagnostic adapter. UIAutomator2 drives the real launcher.
 * Test dependencies are outside the minified production APK's class loader. */
public final class NativeGameDiagnostics extends Instrumentation {
    private static final String APP="com.touhouonline.touhouonline";
    private Bundle arguments;
    private final AtomicInteger launches=new AtomicInteger();
    private File evidence;

    @Override public void onCreate(Bundle args){
        super.onCreate(args);arguments=args==null?new Bundle():args;start();
    }
    private void status(String name,int session){
        Bundle result=new Bundle();result.putString("event",name);result.putInt("session",session);
        result.putString("evidence",evidence.getPath());sendStatus(0,result);
    }
    private void copy(File source,String name) throws Exception {
        File destination=new File(evidence,name);
        if(destination.exists()&&!destination.delete())throw new IllegalStateException("Cannot replace evidence file");
        if(!source.isFile())return;
        try(FileInputStream input=new FileInputStream(source);FileOutputStream output=new FileOutputStream(destination)){
            byte[] buffer=new byte[65536];int count;
            while((count=input.read(buffer))!=-1)output.write(buffer,0,count);
        }
    }
    private int gamePid(){
        ActivityManager manager=(ActivityManager)getTargetContext().getSystemService(Context.ACTIVITY_SERVICE);
        for(ActivityManager.RunningAppProcessInfo process:manager.getRunningAppProcesses())
            if((APP+":game").equals(process.processName))return process.pid;
        return 0;
    }
    @Override public void onStart(){
        ActivityMonitor monitor=null;
        try{
            Context target=getTargetContext();
            evidence=new File(target.getExternalFilesDir(null),"native-touch-tests");
            if(!evidence.isDirectory()&&!evidence.mkdirs())throw new IllegalStateException("Cannot create evidence directory");
            monitor=new ActivityMonitor(){
                @Override public ActivityResult onStartActivity(Intent intent){
                    if(intent.getComponent()!=null&&(APP+".GameActivity").equals(intent.getComponent().getClassName())){
                        try{
                            JSONObject snapshot=new JSONObject(intent.getStringExtra("launch"));
                            String limit60=arguments.getString("limit60");
                            if(limit60!=null)snapshot.getJSONObject("preferences").put("frameLimit60Enabled",Boolean.parseBoolean(limit60));
                            String replayName=arguments.getString("replayName");
                            if(replayName!=null){
                                if(!replayName.equals(new File(replayName).getName()))throw new IllegalArgumentException("Expected an imported replay filename");
                                File replay=new File(new File(snapshot.getString("userDataPath"),"replay"),replayName);
                                if(!replay.isFile())throw new IllegalArgumentException("Import the replay through the launcher first");
                                snapshot.put("replayPath",replay.getPath());
                            }
                            JSONObject diagnostics=new JSONObject().put("frameTimes",true)
                                .put("unpacedReplay",Boolean.parseBoolean(arguments.getString("unpacedReplay","false")));
                            String stage=arguments.getString("stage");
                            if(stage!=null)diagnostics.put("replayStage",Integer.parseInt(stage));
                            snapshot.put("diagnostics",diagnostics);
                            File frames=new File(getTargetContext().getFilesDir(),"th10-frame-times.csv");
                            if(frames.exists()&&!frames.delete())throw new IllegalStateException("Cannot replace previous frame capture");
                            File presentation=new File(frames.getPath()+".present.csv");
                            if(presentation.exists()&&!presentation.delete())throw new IllegalStateException("Cannot replace previous presentation capture");
                            intent.putExtra("launch",snapshot.toString());
                            int number=launches.incrementAndGet();
                            try(FileOutputStream out=new FileOutputStream(new File(evidence,"launch-"+number+".json"))){
                                out.write(snapshot.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                            }
                            copy(new File(snapshot.getString("touchConfig")),"touch-"+number+".json");
                            status("launch",number);
                        }catch(Exception error){throw new IllegalStateException("Invalid launch snapshot",error);}
                    }
                    return null;
                }
            };
            addMonitor(monitor);
            target.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("touhouonline://open/?game=th10"))
                .setPackage(APP).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            int expected=Integer.parseInt(arguments.getString("sessions","1")),finished=0,seen=0;boolean running=false;
            long deadline=SystemClock.elapsedRealtime()+Long.parseLong(arguments.getString("timeoutMs","1800000"));
            while(finished<expected&&SystemClock.elapsedRealtime()<deadline){
                int current=launches.get();
                if(current!=seen){seen=current;running=false;}
                if(seen>finished&&gamePid()>0)running=true;
                if(running&&gamePid()==0){
                    File root=new File(target.getFilesDir(),"native-runtime/shared");
                    File capture=new File(target.getFilesDir(),"th10-frame-times.csv");
                    if(!capture.isFile())throw new IllegalStateException("Game exited without a frame capture");
                    copy(capture,"frames-"+seen+".csv");
                    copy(new File(capture.getPath()+".present.csv"),"present-"+seen+".csv");
                    copy(new File(root,"touch-session.json"),"touch-"+seen+".json");
                    copy(new File(root,"touch-state.json"),"preferences-"+seen+".json");
                    finished=seen;running=false;status("exit",finished);
                }
                SystemClock.sleep(50);
            }
            Bundle result=new Bundle();result.putInt("sessions",finished);
            if(finished!=expected)throw new IllegalStateException("Timed out waiting for game exit");
            finish(Activity.RESULT_OK,result);
        }catch(Exception error){
            Bundle result=new Bundle();result.putString("error",error.toString());finish(Activity.RESULT_CANCELED,result);
        }finally{if(monitor!=null)removeMonitor(monitor);}
    }
}
