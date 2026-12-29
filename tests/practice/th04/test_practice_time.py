"""Execute TH04's guest F5 timeout handling with native stage state."""
import argparse
import json
import os
import struct
import subprocess
import tempfile
from pathlib import Path

from unicorn import Uc, UC_ARCH_X86, UC_MODE_16
from unicorn.x86_const import UC_X86_REG_CS, UC_X86_REG_DS, UC_X86_REG_SP, UC_X86_REG_SS, UC_X86_REG_IP
from test_practice_guest import BASE, ROOT, guest

def shipped(spec):
    u,_=guest(spec)
    patch=spec['patch']
    entries=patch['practice']['entries']
    cs,ds=BASE+patch['code_segment'],BASE+patch['data_segment']
    # The shipped player hook applies the time lock before native input.
    return u,cs,ds,entries['assistFlags'],entries['player'],patch['entries'][1],0xfefe


def assemble():
    # Exercise a changed include before regenerating the two overlays.
    with tempfile.TemporaryDirectory() as tmp:
        src,out=Path(tmp)/'time.asm',Path(tmp)/'time.bin'
        src.write_text('bits 16\ndw practice_time_lock,practice_assists\npractice_assists: db 0\n'
                       f'%include "{(ROOT / "patches/practice-time.inc").as_posix()}"\n', encoding='ascii')
        subprocess.run([os.environ.get('NASM','nasm'),'-f','bin',str(src),'-o',str(out)],check=True)
        code=out.read_bytes()
    entry,flag=struct.unpack_from('<HH',code)
    def load():
        u=Uc(UC_ARCH_X86,UC_MODE_16)
        u.mem_map(0,0x100000)
        u.mem_write(0x1000,code)
        u.mem_write(0x8ff00,struct.pack('<H',0x2000))
        return u,0x100,0x4000,flag,entry,0x2000,0xff02
    return load


def run(load, stage, phase, *, boss=0x1234, mid=0, extra=None, character=0,
        counter=None, counter_value=0, timer=0, enabled=True, phase_mid=None, state=None):
    u,cs,ds,flag,entry,stop,expected_sp=load()
    data=ds*16
    def w8(at,value):u.mem_write(data+at,bytes([value]))
    def w16(at,value):u.mem_write(data+at,struct.pack('<H',value))
    u.mem_write(cs*16+flag,bytes([16 if enabled else 0]))
    w16(0xbcd0,extra if extra is not None else boss);w16(0x46b6,mid)
    w8(0x5394,stage);w8(0x53d9,phase);w8(0x5398,character)
    w8(0x53c5,phase if phase_mid is None else phase_mid);w16(0x53da,timer)
    if counter is not None:w8(counter,counter_value)
    for at,value in (state or {}).items():w8(at,value)
    for reg,value in ((UC_X86_REG_CS,cs),(UC_X86_REG_DS,ds),(UC_X86_REG_SS,0x8000),(UC_X86_REG_SP,0xff00)):
        u.reg_write(reg,value)
    u.emu_start(cs*16+entry,cs*16+stop,count=2000)
    assert u.reg_read(UC_X86_REG_IP)==stop
    assert u.reg_read(UC_X86_REG_SP)==expected_sp
    return (struct.unpack('<H',u.mem_read(data+0x53da,2))[0],
            u.mem_read(data+counter,1)[0] if counter is not None else None)

cases=[
    (dict(stage=0,phase=3,timer=1499), (0,None)),
    (dict(stage=0,phase=3,timer=1498), (1498,None)),
    (dict(stage=0,phase=2,counter=0xbced,counter_value=14), (0,0)),
    (dict(stage=0,phase=2,counter=0xbced,counter_value=13), (0,13)),
    (dict(stage=2,phase=3,counter=0x53df,counter_value=14,state={0x46e4:1}), (0,0)),
    (dict(stage=3,phase=11,character=1,timer=998), (0,None)),
    (dict(stage=6,phase=2,counter=0x46ae,counter_value=34), (0,0)),
    (dict(stage=6,phase=2,extra=0xc7da,counter=0x53df,counter_value=20), (0,0)),
    (dict(stage=1,phase=1,boss=0,mid=0x1234,counter=0x4274,counter_value=15), (0,0)),
    (dict(stage=0,phase=3,boss=0,mid=0x1234,counter=0x4277,counter_value=3), (0,2)),
    (dict(stage=0,phase=3,timer=1499,enabled=False), (1499,None)),
    (dict(stage=0,phase=3,timer=1499,boss=0), (1499,None)),
]
def check(name,load):
    for args,expected in cases:
        actual=run(load,**args)
        assert actual==expected,(name,args,actual,expected)
    print(f'TH04 {name} native time lock: {len(cases)} cases passed')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',action='store_true',help='Also assemble practice-time.inc using NASM')
    args=parser.parse_args()
    for lang,spec in json.loads((ROOT/'web/practice-assets.json').read_text())['languages'].items():
        check(lang,lambda spec=spec: shipped(spec))
    if args.source:
        check('source',assemble())
