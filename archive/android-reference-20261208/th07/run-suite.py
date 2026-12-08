from pathlib import Path
import subprocess,sys
W=Path(__file__).resolve().parent
cases=[['candidate60-a','--deadline'],['candidate60-b','--deadline'],['baseline60-b'],['baseline90','--rate','90'],['candidate90','--rate','90','--deadline'],['baseline60-trace','--trace'],['candidate60-trace','--deadline','--trace']]
for c in cases:subprocess.run([sys.executable,str(W/'run-case.py'),*c],cwd=W,check=True)
