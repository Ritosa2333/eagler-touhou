from pathlib import Path
W=Path(__file__).resolve().parent
s=Path('D:/workspace/eagler/.codex-tmp/th07-deadline-20261208/run-case.py').read_text(encoding='utf-8-sig')
s=s.replace('--deadline','--shortwait').replace('args.deadline','args.shortwait').replace('th07-deadline-experiment.apk','th07-shortwait-experiment.apk').replace("'deadlinePacing'","'shortWait'")
s=s.replace("f'th07 pacing experiment: deadline={int(args.shortwait)};'","f'th07 short-wait experiment: active={int(args.shortwait)};'")
s=s.replace("if args.shortwait:assert 'Compositor deadline experiment: period_ns=' in log", "assert 'logic_hz=60; prediction=on' in log")
s=s.replace("'deadline':args.shortwait", "'shortWait':args.shortwait")
s=s.replace("[l for l in exitlog.splitlines() if 'Compositor deadline experiment:' in l]", "[l for l in exitlog.splitlines() if 'th07 short-wait experiment:' in l]")
s=s.replace("default=35", "default=20")
(W/'run-case.py').write_text(s,encoding='utf-8')
