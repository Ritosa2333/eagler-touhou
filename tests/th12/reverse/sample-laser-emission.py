"""Actual Curve80000 paired emitter construction before BulletManager dispatch.

Retail laser factory/update, embedded ANM, and optional clear execute.40b5e0
is a declared observation boundary: records the constructed emitter and returns
zero, without actual child bullets. This verifies emission ABI/parent lifetime,
not a complete gameplay or replay result.
"""
import json
from probe_paths import HERE, TESTS
from native_host import load_host

source=HERE / 'sample-laser-bounce.py'
scope=load_host(source)
records=[]
for kind in [0,1,2]:
 for name,cancel,first,angle,speed,layers,mode in [
  ('basic',False,0,0,2,1,2),('alternate',False,2,1.2,3,2,5),
  ('cancel',True,0,-1.1,1.5,1,2)]:
  packed=(mode<<24)|(9<<16)|(4<<8)|first|(0x80000000 if cancel else 0)
  if packed>=0x80000000:packed-=0x100000000
  program=[[speed,1,packed,3,0x80000,0],
    [angle,.2,layers,0,0x100000,0],[0,0,0,0,0,0]]
  row=scope['experiment'](kind,[20,128],.7,96,2,0,0,steps=2, program_records=program, capture_emission=True)
  row.update(name=f'kind{kind}-{name}',program=program)
  records.append(row)
out=TESTS / 'fixtures/laser-emission-original.json'
out.write_text(json.dumps({'schema':'th12-native-laser-emission/1','originalExeSha256':scope['EXE_SHA256'],
 'wholeGameOracle':False,'gpuExecuted':False,
 'boundary':'Actual laser CPU/ANM update. Synthetic literal extension records, passive far-away Player and host heap/audio.40b5e0 records the full retail emitter then returns0; no child bullet simulation. Parent cancellation remains real.',
 'records':records},indent=2)+'\n',encoding='utf8')
print(json.dumps({'output':str(out),'cases':len(records),
 'emissions':[{ 'name':r['name'],'count':sum(e['kind']=='emission' for e in r['events'])} for r in records]}))
