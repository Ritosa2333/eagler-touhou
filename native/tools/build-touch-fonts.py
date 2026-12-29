"""Subset the Web Noto faces for the touch editor and native overlay.
Requires fonttools[woff]. Web dependencies must already be installed.
Outputs only into --output and --temp. Font licenses are copied alongside.
"""
import argparse
import json
import re
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.merge import Merger

parser=argparse.ArgumentParser()
parser.add_argument('--temp',type=Path,required=True)
parser.add_argument('--output',type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parents[2]
out=args.output or root/'native/assets/fonts'
out.mkdir(parents=True,exist_ok=True)
args.temp.mkdir(parents=True,exist_ok=True)
layout=json.loads((root/'native/assets/touch_layout_catalog.json').read_text(encoding='utf-8-sig'))
function_labels=''.join(action['label'] for action in layout['functionKeys'].values())
for lang,message,arb in [('sc','zh-CN','zh'),('jp','ja','ja')]:
    texts='Touch ESC R BOMB Fire Focus Cheats & settings Reset (hold) (toggle) 0123456789%?'
    texts+=function_labels
    web=json.loads((root/f'launcher/messages/{message}.json').read_text(encoding='utf-8-sig'))
    texts+=''.join(value for key,value in web.items() if key.startswith(('touch_','player_','settings_')))
    # Native-only panel labels share the overlay fonts, outside the Web catalog.
    panel=(root/'common/src/input/TouchPanels.cpp').read_text(encoding='utf-8')
    for values in re.findall(r'\{\s*"[^"]+"\s*,\s*\{([^}]+)\}',panel):
        texts+=json.loads('['+values+']')[0 if lang=='sc' else 2]
    for file in (root/'native/lib/l10n').glob('launcher_*.arb'):
        if arb not in file.stem and 'en' not in file.stem:continue
        for key,value in json.loads(file.read_text(encoding='utf-8-sig')).items():
            if isinstance(value,str) and ('touch' in key.lower() or key.startswith('common')):texts+=value
    wanted=set(map(ord,texts))|set(range(32,127))
    candidates=[]
    for file in (root/f'launcher/node_modules/@fontsource-variable/noto-sans-{lang}/files').glob('*-wght-normal.woff2'):
        font=TTFont(file);candidates.append((file,set(font.getBestCmap())&wanted));font.close()
    chosen=[];left=set(wanted)
    while left:
        file,chars=max(candidates,key=lambda item:len(item[1]&left))
        use=chars&left
        if not use:break
        chosen.append((file,use));left-=use
    missing=''.join(chr(char) for char in sorted(left) if not chr(char).isspace())
    if missing:raise ValueError(f'{lang}: missing glyphs {missing!r}')
    for weight in [400,600,700]:
        sources=[]
        for index,(file,chars) in enumerate(chosen):
            font=TTFont(file);instantiateVariableFont(font,{'wght':weight},inplace=True)
            options=subset.Options();options.drop_tables+=['GSUB','GPOS','GDEF','STAT','DSIG','BASE']
            sub=subset.Subsetter(options=options);sub.populate(unicodes=chars);sub.subset(font)
            font.flavor=None;target=args.temp/f'{lang}-{weight}-{index}.ttf';font.save(target);sources.append(str(target))
        font=Merger().merge(sources);font.recalcTimestamp=False
        font['head'].created=font['head'].modified=3800000000
        target=out/f'touch-{lang}-{weight}.ttf';font.save(target)
        print(target.name,target.stat().st_size,len(font.getBestCmap()),flush=True)
    (out/f'OFL-NotoSans{lang.upper()}.txt').write_bytes((root/f'launcher/public/assets/fonts/OFL-NotoSans{lang.upper()}.txt').read_bytes().replace(b'\r\n',b'\n'))
