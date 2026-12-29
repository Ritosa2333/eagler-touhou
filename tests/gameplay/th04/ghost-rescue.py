"""Native targeting and rescue must distinguish every ghost seat."""
import struct

from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_SI

from coop_guest import CS, images, machine


def key(code, target, ghost, distance):
    cpu = machine(code)
    cpu.mem_write(0x5ff00, b'\x00\x90')
    cpu.reg_write(UC_X86_REG_SI, 0x100)
    cpu.reg_write(UC_X86_REG_EAX, distance)
    cpu.mem_write(0x10106, bytes([ghost]))
    cpu.mem_write(0x19e86, struct.pack('<I', 0xffffffff))
    cpu.emu_start(CS + target, 0x19000, count=100)
    return cpu.reg_read(UC_X86_REG_EAX)


def aimed_seat(code, ghost):
    cpu = machine(code)
    cpu.mem_write(0x5ff00, bytes(16))
    cpu.mem_write(0x195a2, b'\x03')
    cpu.mem_write(0x3464e, struct.pack('<hh', 100, 100))
    positions = [100, 200, 300]
    for seat, base in enumerate([0, 0x9372, 0xa858]):
        cpu.mem_write(0x195ab + seat * 16, bytes([seat == ghost]))
        if seat:
            cpu.mem_write(CS + base, struct.pack('<hh', positions[seat], 100))
    # Aim from the selected ghost's position to put the ghost first by distance.
    cpu.mem_write(0x5ff04, struct.pack('<hh', positions[ghost], 100))
    cpu.emu_start(0x18ad3, 0x18b5f, count=1000)
    return cpu.mem_read(0x1ac0d, 1)[0]


for lang, challenge, code in images():
    offset = 0xb920 + 160 * challenge
    assert code[offset + 173] == 0xc3  # The third-player sprite routine is intact.
    target = offset + 192
    assert key(code, target, True, 100000) < key(code, target, False, 0)
    for ghost in (True, False):
        assert key(code, target, ghost, 10) < key(code, target, ghost, 20)
    for ghost in range(3):
        selected = aimed_seat(code, ghost)
        assert selected in range(3) and selected != ghost, (lang, challenge, ghost, selected)
print('TH04 ghost rescue priority and three-player code passed in CN/JP and challenge modes')
