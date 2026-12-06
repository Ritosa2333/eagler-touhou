import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
const game=resolve(import.meta.dirname,'../web/cpp/game');
const temporary=mkdtempSync(join(tmpdir(),'th19-enemy-movement-angle-'));
try{
 const executable=resolve(temporary,process.platform==='win32'?'check.exe':'check');
 const compiler=process.env.CXX||'g++';
 const prefix=compiler.toLowerCase().endsWith('zig.exe')||compiler==='zig'?['c++']:[];
 execFileSync(compiler,[...prefix,'-std=c++17','-O1','-UNDEBUG','-ffp-contract=off','-I'+game,resolve(import.meta.dirname,'enemy-movement-angle.cpp'),'-o',executable],{stdio:'inherit',windowsHide:true});
 execFileSync(executable,[],{stdio:'inherit',windowsHide:true});
}finally{rmSync(temporary,{recursive:true,force:true});}
