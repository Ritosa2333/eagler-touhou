"""Load the four TH04 multiplayer code segments in a fresh real-mode CPU."""
import subprocess
from pathlib import Path

from unicorn import Uc, UC_ARCH_X86, UC_MODE_16
from unicorn.x86_const import UC_X86_REG_CS, UC_X86_REG_DS, UC_X86_REG_SS, UC_X86_REG_SP

CS, DS = 0x10000, 0x30000


def images():
    data = subprocess.check_output(['node', Path(__file__).with_name('coop-images.mjs')])
    assert len(data) == 4 * 65536
    for index in range(4):
        lang = 'CN' if index < 2 else 'JP'
        yield lang, bool(index % 2), data[index * 65536:(index + 1) * 65536]


def machine(code):
    cpu = Uc(UC_ARCH_X86, UC_MODE_16)
    cpu.mem_map(0, 0x100000)
    cpu.mem_write(CS, code)
    cpu.reg_write(UC_X86_REG_CS, CS // 16)
    cpu.reg_write(UC_X86_REG_DS, DS // 16)
    cpu.reg_write(UC_X86_REG_SS, 0x5000)
    cpu.reg_write(UC_X86_REG_SP, 0xff00)
    return cpu
