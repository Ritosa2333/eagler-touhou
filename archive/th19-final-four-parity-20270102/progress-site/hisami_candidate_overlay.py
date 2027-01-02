from regression_live import current_status as base_status
from pathlib import Path
from datetime import datetime,timezone
import json
W=Path(__file__).resolve().parent.parent
H=W/'hisami-tools-20261229'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def reviewed(row):
 if not row.get('coreAccepted'):return False
 d=Path(row['report']).parent.parent.parent
 p=d/'independent-review.log'
 return p.exists() and f"REGRESSION_REVIEW {row['seed']} True" in p.read_text(encoding='utf-8')
def current_status():
 s=base_status()
 try:
  if not read(W/'parity-progress/active-batch.json').get('folder','').startswith('hisami-'):return s
  t=read(H/'current-task.json');p=Path(t.get('candidateStatus',''))
  if not p.is_file():return s
  c=read(p);done={r['seed']:r for r in c.get('rows',[])}
  current=c.get('seed') if c.get('stage')=='running-candidate-regression' else None
  live=read(Path(c['directory'])/'live.json') if current and (Path(c['directory'])/'live.json').exists() else {}
  rows=[]
  for seed in [769049387,315235847,687138199,1292789428,381822429]:
   r=done.get(seed);ok=reviewed(r) if r else False
   frame=(r.get('through',0) if r else live.get('frame',0) if seed==current else 0)
   if ok:label='本构建36000帧独立回归通过'
   elif r and r.get('coreAccepted'):label='核心检查通过，独立审核中'
   elif r:
    diffs=[r[k].get('frame') for k in ['primary','cpu','position','roundClock','firstOverTolerance'] if isinstance(r.get(k),dict) and r[k].get('frame') is not None]
    label=f'本构建首差 {min(diffs)} 帧，继续修复' if diffs else '本构建回归未通过，检查报告'
   elif seed==current:label='本构建修复回归正在采集'
   else:label='等待本构建回归；历史成绩单独保留'
   rows.append(dict(seed=seed,sampled=frame,nativeSampled=36000,webSampled=frame,aligned=36000 if ok else 0,status=label,mainMechanismPass=ok,auditPending=not ok))
  passed=sum(x['mainMechanismPass'] for x in rows)
  history=read(H/'r151-combined-publication-regressions.json');historic=sum(reviewed(r) for r in history.get('rows',[]))
  revision=t.get('diagnosticCandidate','修复候选').split()[0]
  title=f'豫母都日狭美：{revision}旧五组修复回归 {passed}/5'
  if current:title+=f'；种子{current} {live.get("frame",0)}/36000帧'
  s.update(stage=title,detail=f'当前候选构建独立回归 {passed}/5。R151 历史构建已独立通过 {historic}/5，各36000帧；不把历史通过数计入当前构建。全新五组首跑验收尚未开始。',seeds=rows,totalSeeds=5,completedSeeds=len(done),passedSeeds=passed,strictPassCount=0,oneShotFreshBatch=False,updatedAt=datetime.now(timezone.utc).isoformat())
  if live.get('wasmSha256'):s['wasmSha256']=live['wasmSha256']
  elif done:s['wasmSha256']=read(Path(next(iter(done.values()))['report']))['wasmSha256']
  s['currentValidation']=dict(revision=revision,total=5,completed=len(done),passed=passed,strictPassed=0,rows=[dict(seed=x['seed'],status=x['status'],frames=x['sampled'],passed=x['mainMechanismPass']) for x in rows])
  s['events']=[t.get('progressNote',''),f'当前构建：{s.get("wasmSha256", "等待构建记录")}；旧五组修复回归，不计全新五组首跑。',f'历史R151构建独立回归 {historic}/5，通过记录保留。']
  try:
   import psutil,re
   liveState=read(Path(t.get('activeCaptureStatus',str(H/'active-capture-progress.json'))))
   proc=psutil.Process(liveState['pid'])
   if any('check-web.mjs' in x for x in proc.cmdline()) and not (current and liveState['directory']==c.get('directory')):
    d=Path(liveState['directory']);v=read(d/'live.json');limit=liveState['through']
    version=re.search(r'hisami-(r\d+)',d.name)
    label=version.group(1).upper() if version else '当前'
    s['events'].insert(0,f"诊断网页 {v.get('frame',0)} / {limit} 帧；{label}诊断复跑，不计五组回归通过")
    s['activeDiagnostic']=dict(revision=label,frames=v.get('frame',0),through=limit,wasmSha256=v.get('wasmSha256'),updatedAt=v.get('updatedAt'))
  except (OSError,ValueError,KeyError,TypeError,psutil.Error):pass
 except (OSError,ValueError,KeyError,TypeError):pass
 return s
