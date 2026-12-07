"""从当前网页仓库生成海惠堂联机网站、可携带 Relay 与源码包。"""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import zipfile

PORT = Path(__file__).resolve().parents[1]
ROOT = PORT.parents[1]
REPLAY_VERSION = '0.14'
spec = importlib.util.spec_from_file_location('thkkd_release_policy', PORT/'scripts/release-policy.py')
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)

def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def source_files():
    names = subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=ROOT).decode('utf-8').split('\0')
    for name in sorted(set(names)):
        if not name:
            continue
        path = Path(name)
        if path.parts[0] not in {'launcher','common','tools','docs','services','ports','archive'} and len(path.parts)>1:
            continue
        if path.parts[0]=='ports' and path.parts[1] not in {'thkkd', 'thkkd-mp'}:
            continue
        if path.parts[0]=='archive' and (len(path.parts)<3 or not path.parts[1].startswith('thkkd-multiplayer-') and path.parts[1] not in {'thkkd-web-20261126','thkkd-quality-mp-20261126','thkkd-rendering-20261126','thkkd-performance-20261126','thkkd-cpu-performance-20261126','thkkd-import-20261126','thkkd-original-import-20261126','thkkd-render-overhead-20261126','thkkd-web-only-20261126','thkkd-adaptation-20261127','thkkd-high-refresh-20261127','thkkd-replay-entry-20261127','thkkd-video-core-20261127','thkkd-numeric-20261207','thkkd-development-20261207','thkkdmp-development-20261207','thkkd-development-20261206','thkkdmp-development-20261206'} or path.name=='baseline.json'):
            continue
        if path.name in {'test-th09-spectator-continuity.mjs','test-th09-spectator-directory.mjs','test-th09-spectator-panel.mjs','test-th09-spectator-timeline.mjs'}:
            continue
        if len(path.parts) >= 3 and path.parts[0] == 'ports' and path.parts[1] in {'thkkd', 'thkkd-mp'} and path.parts[2] in {'runtime', 'assets', 'content'}:
            continue
        if any(part in policy.SKIP_DIRS|{'node_modules','toolchains','artifacts','test-results','.github'} for part in path.parts):
            continue
        if path.suffix.lower() in policy.SKIP_SUFFIXES|{'.thkkdmpr','.rep','.dmp'} or path.name in policy.SKIP_NAMES:
            continue
        if path.name.startswith('.env') and not path.name.endswith(('.example','.template')):
            continue
        if (ROOT/path).is_file():
            yield ROOT/path

def scan(path, relative):
    data=path.read_bytes()
    # 两项固定程序文本分别为 Emscripten 虚拟路径和 ImGui 导航键注释。
    scan_data=data.replace(b'/home/web_user',b'/virtual/web_user').replace(b'/Home/End',b'/Navigation/End')
    policy.check_bytes(scan_data,relative)
    for text in policy.png_compressed_text(data):
        policy.check_bytes(text,relative)
    return data

def inventory(folder):
    return [{'path':p.relative_to(folder).as_posix(),'bytes':p.stat().st_size,'sha256':digest(p),'mtimeNs':p.stat().st_mtime_ns}
            for p in sorted(folder.rglob('*')) if p.is_file() and p.name not in {'PACKAGE-MANIFEST.json','PRIVACY-CHECK.json'}]

def archive(folder,target,prefix):
    manifest=inventory(folder)
    for row in manifest:
        scan(folder/row['path'],row['path'])
    (folder/'PACKAGE-MANIFEST.json').write_text(json.dumps({'files':manifest},ensure_ascii=False,indent=2)+'\n','utf-8')
    with zipfile.ZipFile(target,'x',zipfile.ZIP_DEFLATED,compresslevel=1,allowZip64=True) as output:
        for path in sorted(folder.rglob('*')):
            if not path.is_file() or path.name == 'PRIVACY-CHECK.json':
                continue
            item=zipfile.ZipInfo(prefix+'/'+path.relative_to(folder).as_posix(),policy.zip_date(path.stat().st_mtime))
            item.create_system=0;item.external_attr=0x20
            item.compress_type=zipfile.ZIP_STORED if path.suffix.lower() in {'.png','.webp','.jpg','.ogg','.webm','.wmv','.mp3','.zip','.woff2'} else zipfile.ZIP_DEFLATED
            output.writestr(item,path.read_bytes(),compresslevel=1)
    return {'path':target.name,'bytes':target.stat().st_size,'sha256':digest(target),'files':len(manifest)}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--check-source',action='store_true')
    parser.add_argument('--site',type=Path,default=PORT/'build/site')
    parser.add_argument('--work-dir',type=Path)
    parser.add_argument('--replay',type=Path,action='append',default=[],help='随包提供的当前构建多人录像，可重复指定')
    parser.add_argument('--node-dir',type=Path,default=Path(os.environ.get('EMSDK',ROOT/'toolchains/emsdk'))/'node/24.19.0_64bit')
    parser.add_argument('--validation',type=Path,default=ROOT/'archive/thkkd-multiplayer-playability-20261127/README.md')
    args=parser.parse_args()
    files=list(source_files())
    failures=[]
    for path in files:
        try:scan(path,path.relative_to(ROOT).as_posix())
        except ValueError as error:failures.append(str(error))
    if failures:
        print(json.dumps({'result':'failed','findings':failures},ensure_ascii=False,indent=2));raise SystemExit(1)
    if args.check_source:
        print(json.dumps({'result':'passed','files':len(files)}));return
    output=args.output.resolve()
    if output.exists() and any(output.iterdir()):
        raise FileExistsError('交付目录已有内容，请使用新的版本目录')
    output.mkdir(parents=True,exist_ok=True)
    site=args.site.resolve()
    host=json.loads((site/'host-manifest.json').read_text('utf-8'))
    from urllib.parse import urlsplit
    runtime_directory=(site/urlsplit(host['games']['thkkd']['multiplayerRuntime']).path.lstrip('/')).parent.resolve()
    if not runtime_directory.is_relative_to(site):
        raise ValueError('Runtime 路径超出站点目录')
    runtime_identity=json.loads((runtime_directory/'manifest.json').read_text('utf-8'))
    current_runtime=json.loads((PORT/'runtime/manifest.json').read_text('utf-8'))
    if runtime_identity['variant']!='multiplayer' or runtime_identity['buildId']!=current_runtime['buildId']:
        raise ValueError('站点没有使用当前多人 Runtime')
    build=json.loads((PORT/'build/web/build.json').read_text('utf-8'))
    for name,expected in build['inputs'].items():
        if digest(PORT/name)!=expected:
            raise ValueError('WASM 源码输入已变化，请先重新构建：'+name)
    if digest(runtime_directory/'thkkd.wasm')!=build['files']['thkkd.wasm']['sha256']:
        raise ValueError('站点 WASM 与当前构建记录不符')
    for name,record in json.loads((PORT/'runtime/runtime-files.json').read_text('utf-8'))['files'].items():
        if digest(runtime_directory/name)!=record['sha256']:
            raise ValueError('站点 Runtime 文件与当前版本不符：'+name)
    single_directory=(site/urlsplit(host['games']['thkkd']['runtime']).path.lstrip('/')).parent.resolve()
    if not single_directory.is_relative_to(site):
        raise ValueError('单机 Runtime 路径超出站点目录')
    single_identity=json.loads((single_directory/'manifest.json').read_text('utf-8'))
    current_single=json.loads((ROOT/'ports/thkkd/runtime/manifest.json').read_text('utf-8'))
    if single_identity.get('variant')!='normal' or single_identity.get('buildId')!=current_single.get('buildId'):
        raise ValueError('站点没有使用当前单机 Runtime，请先重新构建单机 Runtime')
    for name,record in json.loads((ROOT/'ports/thkkd/runtime/runtime-files.json').read_text('utf-8'))['files'].items():
        if digest(single_directory/name)!=record['sha256']:
            raise ValueError('站点单机 Runtime 文件与当前版本不符：'+name)
    source=(args.work_dir.resolve() if args.work_dir else PORT/'build/release-work'/output.name)/'source'
    if source.exists():
        raise FileExistsError('源码打包工作目录已有内容，请先归档或使用新的工作目录')
    source.mkdir(parents=True)
    for path in files:
        target=source/path.relative_to(ROOT);target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(path,target)
    original=(source/'README.md').read_text('utf-8-sig')
    (source/'README.md').write_text('本源码包包含 eagler-touhou 启动器、公共模块、构建工具及海惠堂源码，原版资源由使用者本地提供。网页构建入口为 ports/thkkd-mp/scripts/build-site.ps1，其他作品源码沿网页仓库独立维护。\n\n'+original,'utf-8')
    game=output/'thkkd-multiplayer-local'
    shutil.copytree(site,game/'site',copy_function=shutil.copy2)
    shutil.copy2(ROOT/'launcher/src/launcher/thkkd-original-assets.json',game/'RESOURCE-TIMES.json')
    shutil.copy2(PORT/'THIRD_PARTY.md',game/'THIRD_PARTY.md')
    for name in ['scripts/serve-static.mjs','server/static-content-policy.mjs','lib/pc98-wasm-compression.mjs']:
        target=game/'launcher'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(ROOT/'launcher'/name,target)
    node=args.node_dir.resolve()
    (game/'server').mkdir();shutil.copy2(node/'node.exe',game/'server/node.exe');shutil.copy2(node/'LICENSE',game/'server/NODE-LICENSE.txt')
    (game/'package.json').write_text('{"type":"module","private":true}\n','utf-8')
    (game/'启动海惠堂联机.cmd').write_bytes(('@echo off\r\ncd /d "%~dp0"\r\n"server\\node.exe" "launch.mjs" %*\r\npause\r\n').encode('utf-8'))
    shutil.copy2(PORT/'scripts/local-launch.mjs',game/'launch.mjs')
    shutil.copy2(PORT/'docs/LOCAL_RUN.md',game/'README.md')
    subprocess.run(['node',str(ROOT/'services/relay/scripts/package.mjs'),str(game/'relay')],cwd=ROOT,check=True)
    relay_package=json.loads((ROOT/'services/relay/package.json').read_text('utf-8'))
    ws=ROOT/'services/relay/node_modules/ws'
    if json.loads((ws/'package.json').read_text('utf-8'))['version']!=relay_package['dependencies']['ws']:
        raise ValueError('本机 ws 依赖与 Relay 声明不同')
    shutil.copytree(ws,game/'relay/node_modules/ws',copy_function=shutil.copy2)
    replay_examples=[]
    for recording in args.replay:
        data=recording.read_bytes()
        if data[:8]!=b'THKKDMP1' or len(data)<48 or hashlib.sha256(data[:-32]).digest()!=data[-32:]:
            raise ValueError('多人录像样例格式或校验无效')
        header_size=int.from_bytes(data[8:12],'little');header=json.loads(data[16:16+header_size].decode('utf-8'))
        if header.get('version') != REPLAY_VERSION:
            raise ValueError('多人录像样例需要使用当前联机版本重新生成')
        session=header['session'];difficulty=['Easy','Normal','Hard','Lunatic','EX'][session['difficulty']]
        name=f"{session['count']}P-{difficulty}.thkkdmpr"
        target=game/'replays'/name
        if target.exists():raise ValueError('多人录像样例名称重复：'+name)
        target.parent.mkdir(exist_ok=True);shutil.copy2(recording,target)
        replay_examples.append({'file':'replays/'+name,'frames':int.from_bytes(data[12:16],'little'),'players':session['count'],'difficulty':session['difficulty'],'sha256':digest(target)})
    (game/'REPLAYS.json').write_text(json.dumps(replay_examples,ensure_ascii=False,indent=2)+'\n','utf-8')
    commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    association={'schema':'thkkd/multiplayer-local-delivery/1','product':'thkkdmp','sourceCommit':commit,'sourceTree':subprocess.check_output(['git','rev-parse','HEAD:ports/thkkd-mp'],cwd=ROOT,text=True).strip(),'singleplayerBase':'74d23342a623ab8591e1945e96dc5e6b5d1fd75d','singleplayerRuntime':json.loads((ROOT/'ports/thkkd/runtime/manifest.json').read_text('utf-8')),'singleplayerFiles':json.loads((ROOT/'ports/thkkd/runtime/runtime-files.json').read_text('utf-8')),'relay':{'entry':'relay/server/netplay-relay.mjs','ws':relay_package['dependencies']['ws'],'fallbackDefault':False},'toolchain':'Emscripten 6.0.9','node':'24.19.0','build':build,'runtime':json.loads((PORT/'runtime/runtime-files.json').read_text('utf-8')),'resourceImport':{'files':['dat.dxa','bgm.dxa'],'formats':['original-dxa-pair','original-zip'],'resourcesBundled':False,'resourceExport':False}}
    for folder in [source,game]:
        (folder/'SOURCE.json').write_text(json.dumps(association,ensure_ascii=False,indent=2)+'\n','utf-8')
    shutil.copy2(args.validation,game/'VALIDATION.md')
    validation_details=args.validation.with_name('validation.json')
    if validation_details.is_file():shutil.copy2(validation_details,game/'validation.json')
    hud_prompt=args.validation.with_name('HUD_PROMPT.txt')
    if hud_prompt.is_file():shutil.copy2(hud_prompt,game/'HUD_PROMPT.txt')
    packages=[archive(source,output/'thkkd-multiplayer-source.zip','eagler-touhou'),archive(game,output/'thkkd-multiplayer-local.zip','thkkd-multiplayer-local')]
    (output/'RELEASE.json').write_text(json.dumps({'product':'thkkdmp','sourceCommit':commit,'runtimeBuildId':runtime_identity['buildId'],'singleplayerBuildId':association['singleplayerRuntime']['buildId'],'relay':association['relay'],'replays':replay_examples,'packages':packages},ensure_ascii=False,indent=2)+'\n','utf-8')
    (output/'SHA256SUMS.txt').write_text(''.join(p['sha256']+'  '+p['path']+'\n' for p in packages),'utf-8')
    print(json.dumps({'result':'passed','sourceCommit':commit,'packages':[{k:p[k] for k in ['path','bytes','sha256']} for p in packages]},ensure_ascii=False))

if __name__=='__main__':main()
