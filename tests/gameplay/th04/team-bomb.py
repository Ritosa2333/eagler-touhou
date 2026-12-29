"""Execute the TH04 cooperative hit updates in its retail guest code."""
from unicorn.x86_const import UC_X86_REG_IP

from coop_guest import CS, DS, images, machine


def run(variant, code, players, active, ghost, protected):
    cpu = machine(code)

    def write(address, value):
        cpu.mem_write(address, bytes([value]))

    def read(address):
        return cpu.mem_read(address, 1)[0]

    write(CS + 0x95a2, players)
    write(DS + 0x4368, active)
    banks = [DS + 0x4669, CS + 0x938b, CS + 0xa871]
    out, stride = CS + 0x95ab, 16
    for site in (0xb49f, 0x9c26, 0x8b79, 0x8bb5):
        write(CS + site, 0xc3)
    cpu.mem_write(CS + 0x6021, b'\x5e\xc9\xc3')
    start, end = 0x8817, 0x885a
    timers = [DS + 0x4662, CS + 0x9386, CS + 0xa86c]

    for seat, hit in enumerate(banks):
        write(out + seat * stride, int(seat == ghost))
        write(hit, 1)
        write(timers[seat], 10 if seat == protected else 0)
        write(hit + 1, 0)

    cpu.emu_start(CS + start, CS + end, count=10000)
    assert cpu.reg_read(UC_X86_REG_IP) == end
    for seat, hit in enumerate(banks):
        skipped = seat >= players or seat == ghost
        timer = 10 - int(not skipped) if seat == protected else 0
        assert read(out + seat * stride) == int(seat == ghost), (variant, seat, 'ghost changed')
        miss = not skipped and not active and not timer
        assert read(hit) == int(skipped), (variant, seat, active)
        assert read(hit + 1) == (0x28 if miss else 0), (variant, seat, active, 'miss')
        if miss:
            timer = 0xc0
        assert read(timers[seat]) == timer, (variant, seat, 'personal timer', timer)


for lang, challenge, code in images():
    for players in (2, 3):
        for active in (0, 1):
            for ghost in (None, *range(players)):
                for protected in (None, *range(players)):
                    run((lang, challenge), code, players, active, ghost, protected)
print('TH04 team Bomb, personal cooldown, and ghost invariants pass in CN/JP, normal/challenge')
