from pathlib import Path
import argparse,csv,json,statistics,math
def dist(a):
 a=sorted(a)
 return {'count':len(a),'p50Ms':statistics.median(a)/1e6,'p95Ms':a[math.ceil(.95*len(a))-1]/1e6,'maxMs':max(a)/1e6} if a else None

def analyze(out):
 metadata=json.loads((out/'summary.json').read_text())
 assert 'INSTRUMENTATION_CODE: -1' in (out/'instrumentation.txt').read_text()
 assert 'Game main returned 0' in (out/'exit-logcat.txt').read_text()+((out/'live-logcat.txt').read_text() if (out/'live-logcat.txt').exists() else '')
 raw=json.loads((out/'surface-latency.json').read_text())
 sf_times=set()
 for q in raw:
  for line in q['latency'].splitlines()[1:]:
   a=line.split()
   if len(a)==3 and 0<int(a[1])<9223372036854775807:sf_times.add(int(a[1]))
 rows=list(csv.DictReader(x for x in (out/'present.csv').read_text().splitlines() if not x.startswith('#')))
 valid=sorted([r for r in rows if r['player_draw_valid']=='1' and int(r['present_ns'])>0],key=lambda r:int(r['present_ns']))
 events={}
 for r in rows:
  if int(r['input_serial']):events.setdefault(int(r['input_serial']),r)
 samples=[];missing=[];prev_touch=1200
 for serial,r in sorted(events.items()):
  event=int(r['input_event_ns']);prior=[x for x in valid if int(x['present_ns'])<event]
  if not prior:missing.append(serial);continue
  base=float(prior[-1]['player_draw_x']);direction=1 if float(r['input_x'])>prev_touch else -1;prev_touch=float(r['input_x'])
  response=next((x for x in valid if int(x['input_serial'])==serial and int(x['present_ns'])>=event and 0<int(x['input_consumed_ns'])<=int(x['player_draw_ns']) and direction*(float(x['player_draw_x'])-base)>.75),None)
  if not response:missing.append({'serial':serial,'reason':'no direction response'});continue
  settled=[x for x in valid if int(x['input_serial'])==serial]
  displacement=float(settled[-1]['player_draw_x'])-base
  if abs(displacement-direction*32)>1:
   missing.append({'serial':serial,'reason':'settled displacement differs from injected 32 game units','displacement':displacement});continue
  stamps=[event,int(response['input_arrival_ns']),int(response['input_consumed_ns']),int(response['player_draw_ns']),int(response['present_ns'])]
  assert stamps==sorted(stamps),('Clock/order mismatch',serial,stamps)
  samples.append({'serial':serial,'eventNs':event,'arrivalNs':int(response['input_arrival_ns']),'consumedNs':int(response['input_consumed_ns']),'drawNs':int(response['player_draw_ns']),'presentNs':int(response['present_ns']),'baselineX':base,'responseX':float(response['player_draw_x']),'touchX':float(r['input_x']),'settledDisplacement':displacement,'swapIndex':int(response['swap_index'])})
 assert len(events)==metadata['inputMarkers'],('Missing input markers',len(events))
 assert len(samples)>=20,('Insufficient first-response samples',len(samples),missing)
 intervals={}
 start=min(s['eventNs'] for s in samples);end=max(s['presentNs'] for s in samples)
 for q in raw:
  last=None
  for line in q['latency'].splitlines()[1:]:
   a=list(map(int,line.split()))
   if len(a)!=3 or not all(0<t<9223372036854775807 for t in a):last=None;continue
   if last and start<=last<a[1]<=end:intervals[(last,a[1])]=a[1]-last
   last=a[1]
 sleeps=[int(r['pacer_wake_ns'])-int(r['pacer_target_ns']) for r in rows if int(r['pacer_target_ns'])>int(r['pacer_now_ns'])>0 and int(r['frame_begin_ns'])>=start and int(r['frame_begin_ns'])<=end]
 report={**metadata,'inputSamples':len(samples),'inputMarkers':len(events),'unmatchedSamples':missing,'inputToFirstResponsePresent':dist([s['presentNs']-s['eventNs'] for s in samples]),'dispatch':dist([s['arrivalNs']-s['eventNs'] for s in samples]),'inputToConsumed':dist([s['consumedNs']-s['eventNs'] for s in samples]),'inputToResponseDraw':dist([s['drawNs']-s['eventNs'] for s in samples]),'drawToPresent':dist([s['presentNs']-s['drawNs'] for s in samples]),'sleepWakeLateness':dist(sleeps),'displayIntervals':dist(list(intervals.values())),'knownLongIntervals':sum(v>1.25e9/metadata['rate'] for v in intervals.values()),'normalExit':True,'hostSeconds':metadata['hostSeconds'],'clock':'CLOCK_MONOTONIC / MotionEvent uptimeMillis; event timestamp resolution 1 ms','measurement':'Injected Android MotionEvent to first positively presented frame whose actual player draw position responds in the requested direction. Excludes physical touch-controller and panel pixel response.'}
 report['surfaceFlingerMatchedResponses']=sum(s['presentNs'] in sf_times for s in samples)
 assert report['surfaceFlingerMatchedResponses']==len(samples),'Response timestamp mismatch'
 return report
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('records',type=Path);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
 reports=[analyze(s.parent) for s in sorted(a.records.glob('*/summary.json'))]
 a.output.write_text(json.dumps(reports,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
 print('Recomputed',len(reports),'cases')
