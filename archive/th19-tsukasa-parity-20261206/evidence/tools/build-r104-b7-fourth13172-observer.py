from pathlib import Path
import subprocess,os,json,hashlib
T=Path(r'D:\Codex\2026-11-10\https-github-com-ritosa2333-eagler-touhou\work\tsukasa-tools-20261203')
src=T.parent/'native-build/observe-seiran-original-readonly.cpp';s=src.read_text();a=s.index('bool detailedFrame(');b=s.index('\n}',a)+2
s=s[:a]+'''bool detailedFrame(unsigned frame,unsigned first,unsigned last) {
    if(hasTraceWindow&&frame==0)return true;
    if(generation==0)return frame>=13171&&frame<=13173;
    if(generation==1)return false;
    return false;
}'''+s[b:]
out=T/'observe-r104-b7-fourth13172.cpp';out.write_text(s);dll=T/'d3d9-r104-b7-fourth13172.dll'
env={**os.environ,'ZIG_GLOBAL_CACHE_DIR':str(T/'zig-cache')}
args=[r'D:\Codex-th19-parity-tools\toolchains\zig-x86_64-windows-0.15.2\zig.exe','c++','-target','x86-windows-gnu','-std=c++17','-O2','-shared','-fms-extensions','-fasm-blocks',str(out),str(T/'r95-input-first-round.def'),'-o',str(dll),'-luser32','-ld3d9','-ldxgi','-ld3d12']
q=subprocess.run(args,env=env,capture_output=True,text=True);print(q.stdout[-2000:],q.stderr[-2000:]);assert q.returncode==0
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
(T/'r104-b7-fourth13172-observer-provenance.json').write_text(json.dumps({'dll':str(dll),'dllSha256':sha(dll),'source':str(out),'sourceSha256':sha(out),'baseSource':str(src),'baseSourceSha256':sha(src),'onlyChange':'detailedFrame logging selection; only detailedFrame logging selection; generation0 13171..13173; frame0 baseline preserved; no game or rendering changes','readOnlyDiagnostic':True,'gameLogicModified':False},indent=2));print('READONLY_B5_OBSERVER_BUILT',sha(dll))