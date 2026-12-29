"""Both 1UP and score extends preserve a ghost's stock until rescue."""
from unicorn.x86_const import UC_X86_REG_BX, UC_X86_REG_AH, UC_X86_REG_SP, UC_X86_REG_SI, UC_X86_REG_DX

from coop_guest import CS, images, machine


def check(code, players, item, ghost):
    cpu = machine(code)
    cpu.mem_write(0x18b79, b'\xc3')
    cpu.mem_write(0x18bb5, b'\xc3')
    cpu.mem_write(0x195a2, bytes([players]))
    cpu.mem_write(0x195e6, b'\x00')
    for seat in range(players):
        cpu.mem_write(0x195a9 + seat * 16, bytes([0 if seat == ghost else 3, 0, seat == ghost]))
    if item:
        cpu.reg_write(UC_X86_REG_BX, 4)
        cpu.reg_write(UC_X86_REG_AH, 100)
        start, end = 0x8d0d, 0x8d52
    else:
        cpu.mem_write(0x5ff00, b'\x00\x90')
        start, end = 0x8e92, 0x9000

    def verify(seat, reserves, is_ghost):
        state = cpu.mem_read(0x195a9 + seat * 16, 3)
        assert (state[0], state[2]) == (reserves, is_ghost), (players, item, ghost, seat, list(state))

    cpu.emu_start(CS + start, CS + end, count=3000)
    for seat in range(players):
        expected = 2 if seat == ghost else (3 if item and seat == 0 else 4)
        verify(seat, expected, seat == ghost)

    cpu.reg_write(UC_X86_REG_SP, 0xff00)
    cpu.mem_write(0x5ff00, b'\x00\x90')
    cpu.reg_write(UC_X86_REG_BX, 4)
    cpu.reg_write(UC_X86_REG_AH, 100)
    cpu.emu_start(CS + start, CS + end, count=3000)
    verify(ghost, 3, True)

    cpu.mem_write(0x187af, b'\xc3')
    cpu.mem_write(0x1ac4f, b'\xc3')
    cpu.reg_write(UC_X86_REG_SI, 0x95a5 + ghost * 16)
    cpu.reg_write(UC_X86_REG_DX, ghost)
    cpu.reg_write(UC_X86_REG_SP, 0xff00)
    cpu.mem_write(0x5ff00, b'\x00\x90')
    cpu.emu_start(0x18d55, 0x19000, count=3000)
    verify(ghost, 3, False)


for lang, challenge, code in images():
    for count in (2, 3):
        for seat in range(count):
            check(code, count, False, seat)
            if seat != 0:  # Seat zero must be alive to collect an item.
                check(code, count, True, seat)
    print('TH04', lang, 'challenge' if challenge else 'normal', 'extend and 1UP preserve ghosts')
