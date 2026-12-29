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
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;

/** Platform-only diagnostic adapter. UIAutomator2 drives the real launcher.
 * Test dependencies are outside the minified production APK's class loader. */
public final class NativeGameDiagnostics extends Instrumentation {
    private static final String APP="com.touhouonline.touhouonline";
    private Bundle arguments;
    private volatile int finished;
    private volatile File preferences;
    private volatile Exception launchFailure;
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
            int expected=Integer.parseInt(arguments.getString("sessions","1"));
            if(expected<1)throw new IllegalArgumentException("Expected at least one game session");
            String game=arguments.getString("game","th10");
            if(!game.matches("th[0-9]+"))throw new IllegalArgumentException("Invalid game");
            String latency=arguments.getString("inputLatency");
            if(latency!=null&&(!"th10".equals(game)||arguments.containsKey("replayName")
                    ||!("stable".equals(latency)||"adaptive".equals(latency)||"front".equals(latency))))
                throw new IllegalArgumentException("Expected a TH10 gameplay input latency mode");
            Context target=getTargetContext();
            File frames=new File(target.getFilesDir(),game+"-frame-times.csv");
            File presentation=new File(frames.getPath()+".present.csv");
            evidence=new File(target.getExternalFilesDir(null),"native-touch-tests");
            if(!evidence.isDirectory()&&!evidence.mkdirs())throw new IllegalStateException("Cannot create evidence directory");
            monitor=new ActivityMonitor(){
                @Override public ActivityResult onStartActivity(Intent intent){
                    if(intent.getComponent()!=null&&(APP+".GameActivity").equals(intent.getComponent().getClassName())){
                        try{
                            JSONObject snapshot=new JSONObject(intent.getStringExtra("launch"));
                            if(preferences!=null||finished>=expected)throw new IllegalStateException("Previous session has not been recorded");
                            if(!game.equals(snapshot.getString("game")))
                                throw new IllegalArgumentException("Expected "+game+", got "+snapshot.getString("game"));
                            String limit60=arguments.getString("limit60");
                            if(limit60!=null)snapshot.getJSONObject("preferences").put("frameLimit60Enabled",Boolean.parseBoolean(limit60));
                            if(latency!=null)snapshot.getJSONObject("preferences").put("inputLatency",latency);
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
                            if(frames.exists()&&!frames.delete())throw new IllegalStateException("Cannot replace previous frame capture");
                            if(presentation.exists()&&!presentation.delete())throw new IllegalStateException("Cannot replace previous presentation capture");
                            intent.putExtra("launch",snapshot.toString());
                            int number=finished+1;
                            try(FileOutputStream out=new FileOutputStream(new File(evidence,"launch-"+number+".json"))){
                                out.write(snapshot.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                            }
                            copy(new File(snapshot.getString("touchConfig")),"touch-"+number+".json");
                            preferences=new File(snapshot.getString("uiState"));
                            status("launch",number);
                        }catch(Exception error){
                            launchFailure=error;
                            return new ActivityResult(Activity.RESULT_CANCELED,null);
                        }
                    }
                    return null;
                }
            };
            addMonitor(monitor);
            Uri page=Uri.parse("touhouonline://open/").buildUpon().appendQueryParameter("game",game).build();
            target.startActivity(new Intent(Intent.ACTION_VIEW,page).setPackage(APP).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            boolean running=false;
            long deadline=SystemClock.elapsedRealtime()+Long.parseLong(arguments.getString("timeoutMs","1800000"));
            while(finished<expected&&SystemClock.elapsedRealtime()<deadline){
                if(launchFailure!=null)throw launchFailure;
                File session=preferences;
                if(session!=null){
                    if(gamePid()>0)running=true;
                    else if(running){
                        try(BufferedReader reader=new BufferedReader(new FileReader(frames))){
                            String header=reader.readLine(),row=reader.readLine();
                            if(header==null||row==null||row.trim().isEmpty())
                                throw new IllegalStateException("Game exited without any frame samples");
                        }
                        int number=finished+1;
                        copy(frames,"frames-"+number+".csv");
                        copy(presentation,"present-"+number+".csv");
                        copy(session,"preferences-"+number+".json");
                        finished=number;
                        running=false;
                        preferences=null;
                        status("exit",number);
                    }
                }
                SystemClock.sleep(50);
            }
            if(launchFailure!=null)throw launchFailure;
            Bundle result=new Bundle();result.putInt("sessions",finished);
            if(finished!=expected)throw new IllegalStateException("Timed out waiting for game exit");
            finish(Activity.RESULT_OK,result);
        }catch(Exception error){
            Bundle result=new Bundle();result.putString("error",error.toString());finish(Activity.RESULT_CANCELED,result);
        }finally{if(monitor!=null)removeMonitor(monitor);}
    }
}
