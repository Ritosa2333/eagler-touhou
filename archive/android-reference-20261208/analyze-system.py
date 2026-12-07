from pathlib import Path
import bisect,collections,csv,json,math,re,statistics
import argparse
parser=argparse.ArgumentParser();parser.add_argument('case',type=Path);root=parser.parse_args().case
surface='SurfaceView - com.touhouonline.touhouonline/com.touhouonline.touhouonline.GameActivity#0'
pattern=re.compile(r'^\s*(.*?)-(\d+)\s+\(\s*([\d-]+)\)\s+\[\d+\].*?\s(\d+\.\d+): tracing_mark_write: (.*)$')
stacks=collections.defaultdict(list);swaps=[];queues=[];acquires=[];flips=[];cycles=[]
for line in (root/'atrace.txt').open(errors='replace'):
    match=pattern.match(line)
    if not match:continue
    _,tid,_,stamp,event=match.groups();sec,frac=stamp.split('.');now=int(sec)*10**9+int(frac.ljust(9,'0'))
    fields=event.split('|');kind=fields[0];stack=stacks[tid]
    if kind=='B' and len(fields)>=3:
        name='|'.join(fields[2:]);node={'name':name,'begin':now,'pid':int(fields[1]),'surface':False,'replaced':False}
        if name.startswith(surface) or name=='onFrameReplaced':
            for parent in reversed(stack):
                if parent['name'] in ['queueBuffer','acquireBuffer']:
                    if name=='onFrameReplaced':parent['replaced']=True
                    else:parent['surface']=True
                    break
        stack.append(node)
    elif kind=='C' and len(fields)==4:
        name,value=fields[2:]
        if name=='VSYNC-sf':cycles.append(now)
        if name==surface:
            for parent in reversed(stack):
                if parent['name'] in ['queueBuffer','acquireBuffer']:
                    parent.update(surface=True,counterTime=now,counterValue=int(value));break
    elif kind=='E' and stack:
        node=stack.pop();node['end']=now
        name=node['name']
        if name=='eglSwapBuffers':swaps.append(node)
        elif name=='queueBuffer' and node['surface']:queues.append(node)
        elif name=='acquireBuffer' and node['surface']:acquires.append(node)
        elif name=='handlePageFlip':flips.append(node)
app=collections.Counter(x['pid'] for x in swaps).most_common(1)[0][0]
swaps=sorted((x for x in swaps if x['pid']==app),key=lambda x:x['begin'])
rows=list(csv.DictReader(line for line in (root/'present.csv').read_text().splitlines() if not line.startswith('#')))
durations=[int(row['swap_end_ns'])-int(row['swap_begin_ns']) for row in rows]
sample=[x['end']-x['begin'] for x in swaps[:48]]
costs=sorted((sum(abs(durations[i+j]-value) for j,value in enumerate(sample))/len(sample),i) for i in range(len(rows)-len(swaps)+1))
cost,index=costs[0]
offsets=[x['end']-int(rows[index+j]['swap_end_ns']) for j,x in enumerate(swaps)]
offset=int(statistics.median(offsets));residual=[abs(x-offset) for x in offsets]
assert max(residual)<200000,('Trace clock alignment failed',max(residual),costs[:3])
starts=[x['begin'] for x in swaps]
by_swap={int(row['swap_index']):row for row in rows}
mapped=0
for q in queues:
    point=q.get('counterTime',q['begin']);j=bisect.bisect_right(starts,point)-1
    if j>=0 and point<=swaps[j]['end']+200000:
        q['swap_index']=int(rows[index+j]['swap_index']);mapped+=1
assert mapped==len(queues),(mapped,len(queues))
pending=[];replaced=[];acquired=[];queue_time={}
events=sorted([(x.get('counterTime',x['begin']),'queue',x) for x in queues]+[(x.get('counterTime',x['begin']),'acquire',x) for x in acquires])
for point,kind,event in events:
    if kind=='queue':
        serial=event['swap_index'];queue_time[serial]=point
        if event['replaced'] and pending:replaced.append(pending.pop())
        pending.append(serial)
    elif pending:
        serial=pending.pop(0);acquired.append((serial,point))
replaced_presented=[serial for serial in replaced if int(by_swap[serial]['present_ns'])>0]
assert not replaced_presented,('Reconstructed replaced frames unexpectedly presented',replaced_presented[:10])
by_acquired=dict(acquired)
positive={int(row['present_ns']):row for row in rows if int(row['present_ns'])>0}
edges={}
for query in json.loads((root/'surface-latency.json').read_text()):
    previous=None
    for line in query['latency'].splitlines()[1:]:
        values=list(map(int,line.split()))
        if len(values)!=3 or not all(0<x<9223372036854775807 for x in values):previous=None;continue
        if previous and values[1]>previous[1]:edges[(previous[1],values[1])]=values[1]-previous[1]
        previous=values
examples=[]
for (a,b),duration in sorted(edges.items()):
    if duration<=1.25e9/60 or a not in positive or b not in positive:continue
    previous,current=positive[a],positive[b];sa,sb=int(previous['swap_index']),int(current['swap_index'])
    if sa not in by_acquired or sb not in by_acquired:continue
    acquired_a,acquired_b=by_acquired[sa],by_acquired[sb]
    flips_between=[x['begin'] for x in flips if acquired_a+500000<x['begin']<acquired_b-500000]
    examples.append({'stage':int(current['stage']),'stageFrame':int(current['stage_frame']),'previousSwap':sa,'currentSwap':sb,'displayGapMs':duration/1e6,'acquireGapMs':(acquired_b-acquired_a)/1e6,'currentQueuedAfterPreviousAcquireMs':(queue_time[sb]-acquired_a)/1e6,'currentGpuCompleteAfterPreviousAcquireMs':(int(current['render_complete_ns'])+offset-acquired_a)/1e6 if int(current['render_complete_ns'])>0 else None,'currentQueuedBeforeAcquireMs':(acquired_b-queue_time[sb])/1e6,'currentGpuCompleteBeforeAcquireMs':(acquired_b-int(current['render_complete_ns'])-offset)/1e6 if int(current['render_complete_ns'])>0 else None,'queuedFramesReplacedBetween':sum(sa<s<sb for s in replaced),'pageFlipOpportunitiesBetween':[(point-acquired_a)/1e6 for point in flips_between]})
result={'appPid':app,'traceSwapCalls':len(swaps),'matchedFirstSwapIndex':int(rows[index]['swap_index']),'durationFingerprintMeanAbsoluteErrorNs':cost,'secondBestFingerprintErrorNs':costs[1][0],'traceMinusMonotonicNs':offset,'clockAlignmentResidualMaxNs':max(residual),'surfaceQueueEvents':len(queues),'surfaceAcquireEvents':len(acquires),'reconstructedReplacedFrames':len(replaced),'replacedFramesWithPositivePresentTimestamp':len(replaced_presented),'matchedAcquiredFrames':len(acquired),'knownLongIntervalsInsideTrace':len(examples),'longIntervals':examples,'limits':'Ftrace and EGL timestamps use different clock domains; aligned by matching contiguous swap-call duration fingerprints and validating end-time residuals. Queue replacement reconstruction is checked against EGL present timestamps. No physical input latency measurement.'}
(root/'system-analysis.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({k:v for k,v in result.items() if k!='longIntervals'},indent=2));print(json.dumps(examples[:6],indent=2))
