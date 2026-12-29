"""The native damage remainder survives changes in the living player count."""
from unicorn.x86_const import UC_X86_REG_AX, UC_X86_REG_SI, UC_X86_REG_SP

from coop_guest import CS, images, machine


def check(code):
    cpu = machine(code)
    start, end, remainder = 0xad7c, 0xad9a, 0xad21

    def hit(multiplier):
        cpu.mem_write(CS + start + 1, bytes([multiplier]))
        cpu.reg_write(UC_X86_REG_AX, 1)
        cpu.reg_write(UC_X86_REG_SI, remainder)
        cpu.reg_write(UC_X86_REG_SP, 0xff00)
        cpu.mem_write(0x5ff00, b'\x00\x90')
        cpu.emu_start(CS + start, CS + end, count=100)
        return cpu.reg_read(UC_X86_REG_AX)

    for mult in (5, 3, 2):
        cpu.mem_write(CS + remainder, b'\0\0')
        assert sum(hit(mult) for _ in range(100)) == 20 * mult
    cpu.mem_write(CS + remainder, b'\0\0')
    sequence = [3, 2, 5, 3, 2] * 25
    assert sum(hit(mult) for mult in sequence) == sum(sequence) // 5

    # A restored checkpoint must reproduce both damage and the retained fraction.
    cpu.mem_write(CS + remainder, b'\0\0')
    hit(3)
    snapshot = bytes(cpu.mem_read(CS + remainder, 2))
    sequence = [2, 5, 3, 2, 3]
    expected = [hit(mult) for mult in sequence]
    ending = bytes(cpu.mem_read(CS + remainder, 2))
    cpu.mem_write(CS + remainder, snapshot)
    assert [hit(mult) for mult in sequence] == expected
    assert bytes(cpu.mem_read(CS + remainder, 2)) == ending


for lang, challenge, code in images():
    check(code)
    print('TH04', lang, 'challenge' if challenge else 'normal', 'native damage and changing living count passed')
