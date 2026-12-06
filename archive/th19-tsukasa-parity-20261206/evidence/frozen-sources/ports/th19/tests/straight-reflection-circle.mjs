import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
const root=resolve(import.meta.dirname,'..'),game=resolve(root,'web/cpp/game');
const temporary=mkdtempSync(join(tmpdir(),'th19-straight-reflection-circle-'));
try{
 const executable=resolve(temporary,process.platform==='win32'?'check.exe':'check');
 const compiler=process.env.CXX||'g++';
 const prefix=compiler.toLowerCase().endsWith('zig.exe')||compiler==='zig'?['c++']:[];
 execFileSync(compiler,[...prefix,'-std=c++17','-O1','-UNDEBUG',...(process.platform==='win32'?['-msse2','-mfpmath=sse']:[]),'-ffp-contract=off','-I'+game,resolve(import.meta.dirname,'straight-reflection-circle.cpp'),...['AnmResource','AnmVm','EclProgram','EclVm','GameObject','GameWorld'].map(name=>resolve(game,name+'.cpp')),'-o',executable],{stdio:'inherit',windowsHide:true});
 execFileSync(executable,process.argv.slice(2),{stdio:'inherit',windowsHide:true});
}finally{rmSync(temporary,{recursive:true,force:true});}
