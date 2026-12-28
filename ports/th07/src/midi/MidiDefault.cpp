#include "MidiDefault.hpp"
#include "GameErrorContext.hpp"

MidiDevice::MidiDevice()
{
    printedWarning = false;
}

MidiDevice::~MidiDevice()
{
}

bool MidiDevice::OpenDevice(u32 uDeviceId)
{
    (void)uDeviceId;

    if (!printedWarning)
    {
        g_GameErrorContext.Log("This build has no system MIDI output.\n");
        printedWarning = true;
    }

    return true;
}

ZunResult MidiDevice::Close()
{
    return ZUN_SUCCESS;
}

bool MidiDevice::SendLongMsg(const u8 *buf, u32 len)
{
    (void)buf;
    (void)len;

    return true;
}

bool MidiDevice::SendShortMsg(u8 midiStatus, u8 firstByte, u8 secondByte)
{
    (void)midiStatus;
    (void)firstByte;
    (void)secondByte;

    return true;
}
