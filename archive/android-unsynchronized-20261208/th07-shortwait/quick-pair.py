from pathlib import Path
import subprocess,sys
W=Path(__file__).resolve().parent
for c in [['baseline60','--install'],['shortwait60','--shortwait']]:subprocess.run([sys.executable,str(W/'run-case.py'),*c],cwd=W,check=True)
