def main_mechanism_pass(row):
    v=row.get('validation',{})
    strict_gameplay = (row.get('phase') in ('PASS','FAIL') and v.get('capturedThrough')==36000
        and v.get('coverageOk') is True and not v.get('browserErrors') and not any(v.get(k) for k in
        ('cpuDifference','substantiveBulletDifferenceFrames')) and not
        v.get('substantivePrimaryRngDifference',v.get('primaryRngDifference')) and not
        v.get('substantivePlayerDifference', v.get('playerDifference')))
    if strict_gameplay:
        return (not v.get('bulletAudit',{}).get('differentFrames') or
                verified_departure_microdifference(row))
    if (row.get('phase') not in ('PASS','FAIL') or v.get('capturedThrough') != 36000
        or v.get('coverageOk') is not True or v.get('browserErrors')
        or v.get('bulletAudit',{}).get('differentFrames') != 0
        or v.get('primaryRngDifference')):return False
    return verified_steering_microdifference(row)


def verified_steering_microdifference(row):
    import json
    from pathlib import Path
    from steering_microdifference import assess
    try:
        web = Path(row['webCapture'])
        report = json.loads((web/'report.json').read_text(encoding='utf8'))
        if report.get('fixture',{}).get('characters') != [6,6]:
            return False
        audit = json.loads((web/'bullet-tolerance-audit.json').read_text(encoding='utf8'))['summary']
        first = report.get('firstDifferentPlayerControls') or report.get('firstDifferentPlayerPosition')
        if not first:return False
        stop = first['frame'] + 4
        bullets = []
        with (web/'web-bullet-positions.jsonl').open(encoding='utf8') as source:
            for line in source:
                item = json.loads(line)
                if item['frame'] > stop:break
                if item['frame'] >= first['frame'] - 1:bullets.append(item)
        proof = assess(report,audit,bullets)
        return proof.get('acceptedAsNonSubstantive') is True
    except (OSError,ValueError,KeyError,TypeError):
        return False


def first_substantive_player_difference(report, tolerance=0.05):
    import struct
    def positions(bits):
        return struct.unpack('<4f', struct.pack('<4I', *bits))
    for sample in report['samples']:
        if not sample.get('originalPositionBits') or not sample.get('positionBits'):
            continue  # Frame zero and native round-transition coverage are checked separately.
        web = positions(sample['positionBits'])
        original = positions(sample['originalPositionBits'])
        if any((web[i]-original[i])**2 + (web[i+1]-original[i+1])**2 > tolerance**2 for i in (0, 2)):
            return {'frame':sample['frame'], 'web':list(web), 'original':list(original)}
    return None


def first_substantive_primary_difference(report):
    """Keep strict first differences, but allow one tick only if the next tick recovers."""
    strict=report.get('firstDifferentRngByStream',{}).get('primary')
    if not strict:return None
    samples={x['frame']:x for x in report.get('samples',[])}
    def different(x):
        return (bool(x.get('originalRng')) and bool(x.get('animationRng')) and
                x['originalRng'][0]!=x['animationRng'][0])
    found=False
    for frame,x in sorted(samples.items()):
        if not different(x):continue
        found=True
        next_sample=samples.get(frame+1)
        if not next_sample or not next_sample.get('originalRng') or not next_sample.get('animationRng') or different(next_sample):
            return {'frame':frame,'web':x['animationRng'][0],'original':x['originalRng'][0]}
    return None if found else strict


from functools import lru_cache

@lru_cache(maxsize=64)
def _departure_native_path(report_path,report_stamp):
    import json
    from pathlib import Path
    return json.loads(Path(report_path).read_text(encoding='utf8'))['nativePath']

@lru_cache(maxsize=64)
def _departure_cached(web_path,source_stamps):
    import json
    from pathlib import Path
    from departure_microdifference import prove
    web=Path(web_path);report=json.loads((web/'report.json').read_text(encoding='utf8'))
    proof=prove(web)
    proof['rawGameplayCompatible']=(report.get('fixture',{}).get('characters')==[6,6]
        and report.get('capturedThrough')==36000 and not report.get('failure')
        and not report.get('browserErrors') and report.get('firstDifferentPlayerControls') is None
        and report.get('firstDifferentRngByStream',{}).get('primary') is None
        and first_substantive_player_difference(report) is None)
    proof['webCapture']=str(web);proof['sourceStamps']=source_stamps
    return proof

def departure_evidence(row):
    from pathlib import Path
    try:
        web=Path(row['webCapture']);report=web/'report.json'
        stamp=lambda path:(path.stat().st_size,path.stat().st_mtime_ns)
        native=Path(_departure_native_path(str(report),stamp(report)))
        paths=[report,web/'bullet-tolerance-audit.json',web/'web-bullet-positions.jsonl',native]
        return _departure_cached(str(web),tuple(stamp(path) for path in paths))
    except (OSError,ValueError,KeyError,IndexError,TypeError,OverflowError):
        return dict(acceptedAsNonSubstantiveBullet=False,rawGameplayCompatible=False)

def verified_departure_microdifference(row):
    proof=departure_evidence(row)
    return proof.get('acceptedAsNonSubstantiveBullet') is True and proof.get('rawGameplayCompatible') is True
