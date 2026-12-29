"""Actual Enemy18 countdown writes and clock tail, using controlled SCPT."""
import json,sys
from probe_paths import TESTS
from native_host import PROVIDER, load_host
from native_scpt import ins, scpt, word, unpadded_string as string

rows=[]
for kind,limit in [('short-timeout',2),('normal-timeout',60),('remove-timer',60)]:
 saved=sys.argv;sys.argv=[str(PROVIDER),'--frames','1','--seed','1234']
 try:ns = load_host(PROVIDER)
 finally:sys.argv=saved
 v,put,get,call=(ns[n] for n in ['v','put','get','call'])
 from unicorn.x86_const import UC_X86_REG_EDI
 setup=[ins(414,[word(0),word(0),word(limit),string('End')])]
 if kind=='remove-timer':setup+=[ins(414,[word(0),word(-1),word(0),string('End')],time=1)]
 setup+=[ins(83,[word(100000)])]
 raw,entries=scpt([('main',setup),('End',[ins(83,[word(100000)])])]);base=0x4300000;v.mem_write(base,raw)
 for name,(text,header) in entries.items():ns['routines'][name]=(base+text,base+header)
 put(ns['PROGRAM']+8,'I',len(ns['routines']))
 for i,(_, (text,routine)) in enumerate(sorted(ns['routines'].items())):put(ns['PROGRAM']+0x100+i*8,'II',text,routine)
 put(ns['STAGE']+0x6d38,'2i',-1,0)
 req=0x2070000;put(req,'fffiiiII',25,100,0,0,0,10000,0,0)
 enemy=call(0x412990,base+entries['main'][0],req)
 def snapshot(tick):return {'inputTick':tick,'phaseAge':get(enemy+0x12b0,'i')[0],'flags':get(enemy+0x26f8,'I')[0],'timer':get(ns['STAGE']+0x6d38,'2i')}
 frames=[snapshot(-1)]
 for tick in range((4 if limit==2 else 63)):
  ns['frame']=tick;call(0x413190,ns['MANAGER']);frames.append(snapshot(tick))
 rows.append({'kind':kind,'syntheticEclHex':raw.hex(),'frames':frames})
out=TESTS / 'fixtures/boss-timer-order-original.json'
out.write_text(json.dumps({'schema':'th12-original-boss-timer-order/1','originalExeSha256':ns['SHA'],'wholeGameOracle':False,'gpuExecuted':False,
 'scope':'Original412990 birth,413190 Enemy18 update,41a6f0 interrupt/countdown and414a65 phase-clock tail. Controlled SCPT and synthetic valid HUD fields; no Player, whole application scheduling, HUD25 or GPU execution.',
 'records':rows},indent=2)+'\n',encoding='utf8')
print(json.dumps({'output':str(out),'initial':[(r['kind'],r['frames'][:4]) for r in rows],'tail':[(r['kind'],r['frames'][-4:]) for r in rows]}))
