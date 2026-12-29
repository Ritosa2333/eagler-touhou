#include "EaglerOptions.hpp"

namespace EaglerOptions
{
static bool enableFixtureTouch;
static bool TouchForScenario() { return enableFixtureTouch || TouchEnabled(); }
}
#define TouchEnabled TouchForScenario
#include "Touch.cpp"
#undef TouchEnabled

namespace Touch
{
static bool CheckEndingTouch()
{
    const auto saved = g_Supervisor.curState;
    g_Supervisor.curState = SUPERVISOR_STATE_ENDING;
    EaglerOptions::enableFixtureTouch = true;
    SDL_TouchFingerEvent finger{};
    finger.fingerID = 401;
    finger.x = 0.25f;
    finger.y = 0.50f;
    finger.type = SDL_EVENT_FINGER_DOWN;
    FingerDown(finger, true);
    const bool captured = g_DialogueHoldFinger.active && !g_MoveFinger.active;
    finger.type = SDL_EVENT_FINGER_UP;
    FingerUp(finger);
    const auto mask = TH_BUTTON_SHOOT | TH_BUTTON_SKIP;
    const bool tapped = (GetButtonBits() & mask) == TH_BUTTON_SHOOT && !(GetButtonBits() & mask);
    finger.type = SDL_EVENT_FINGER_DOWN;
    FingerDown(finger, true);
    g_DialogueHoldFinger.start -= 500;
    const bool held = (GetButtonBits() & mask) == TH_BUTTON_SKIP;
    finger.type = SDL_EVENT_FINGER_UP;
    FingerUp(finger);
    const bool released = !(GetButtonBits() & mask);
    EaglerOptions::enableFixtureTouch = false;
    g_Supervisor.curState = saved;
    return captured && tapped && held && released;
}

bool DebugStateSelfTest()
{
    Touch::CancelTouches();
    Touch::ResetReplayTouch();

    g_MoveFinger = {true, 101, 10.0f, 20.0f, 0, 0};
    g_FocusFinger = {true, 202, 30.0f, 40.0f, 0, 0};
    g_DialogueHoldFinger = {true, 303, 50.0f, 60.0f, 0, 0};
    g_ActiveGameplayFingerIds[0] = 101;
    g_ActiveGameplayFingerIds[1] = 202;
    g_ActiveGameplayFingerIds[2] = 303;
    g_NumActiveGameplayFingers = 3;
    g_AccumDx = 7.0f;
    g_AccumDy = -5.0f;

    ReleaseGameplayFingerState(202);
    const bool focusReleasedOnly =
        !g_FocusFinger.active && g_MoveFinger.active && g_DialogueHoldFinger.active &&
        g_NumActiveGameplayFingers == 2 && !HasGameplayFinger(202);

    ReleaseGameplayFingerState(101);
    const bool moveReleasedAndDeltaCleared =
        !g_MoveFinger.active && g_AccumDx == 0.0f && g_AccumDy == 0.0f &&
        g_NumActiveGameplayFingers == 1 && !HasGameplayFinger(101);

    ReleaseGameplayFingerState(303);
    const bool dialogueReleased =
        !g_DialogueHoldFinger.active && g_NumActiveGameplayFingers == 0;

    g_MenuGesture = {true, 401, 100.0f, 100.0f, 100.0f, 100.0f, 2, 0};
    const bool secondaryEndedTwoFingerMenuGesture =
        ReleaseMenuGestureFinger(402) && !g_MenuGesture.active &&
        g_MenuGesture.pendingButton == TH_BUTTON_RETURNMENU;

    g_MenuGesture = {true, 501, 120.0f, 120.0f, 120.0f, 120.0f, 1, 0};
    const bool unrelatedFingerDoesNotEndSingleFingerGesture =
        !ReleaseMenuGestureFinger(502) && g_MenuGesture.active && g_MenuGesture.pendingButton == 0;
    const bool primaryEndsSingleFingerGesture =
        ReleaseMenuGestureFinger(501) && !g_MenuGesture.active &&
        g_MenuGesture.pendingButton == TH_BUTTON_SELECTMENU;

    // Replay touch visualization owns a separate finger table. A Practice
    // restart must clear both fingers atomically, and stale MOTION/UP events
    // from the old attempt must not recreate either cross without a new DOWN.
    Touch::ApplyReplayTouchEvent(1, 0.25f, 0.30f,
                                 ReplayExtension::TOUCH_ACTION_DOWN,
                                 ReplayExtension::TOUCH_ROLE_MOVE, 0);
    Touch::ApplyReplayTouchEvent(2, 0.70f, 0.65f,
                                 ReplayExtension::TOUCH_ACTION_DOWN,
                                 ReplayExtension::TOUCH_ROLE_FOCUS, 0);
    ReplayTouchPoint replayPoints[4] = {};
    const bool twoReplayFingersVisible =
        Touch::GetReplayTouchPoints(replayPoints, 4) == 2;
    Touch::ResetReplayTouch();
    const bool replayRestartClearsBoth =
        Touch::GetReplayTouchPoints(replayPoints, 4) == 0;
    Touch::ApplyReplayTouchEvent(1, 0.30f, 0.35f,
                                 ReplayExtension::TOUCH_ACTION_MOTION,
                                 ReplayExtension::TOUCH_ROLE_MOVE, 0);
    Touch::ApplyReplayTouchEvent(2, 0.70f, 0.65f,
                                 ReplayExtension::TOUCH_ACTION_UP,
                                 ReplayExtension::TOUCH_ROLE_FOCUS, 0);
    const bool staleReplayEventsStayCleared =
        Touch::GetReplayTouchPoints(replayPoints, 4) == 0;

    Touch::CancelTouches();
    Touch::ResetReplayTouch();
    return CheckEndingTouch() && focusReleasedOnly && moveReleasedAndDeltaCleared && dialogueReleased &&
           secondaryEndedTwoFingerMenuGesture && unrelatedFingerDoesNotEndSingleFingerGesture &&
           primaryEndsSingleFingerGesture && twoReplayFingersVisible &&
           replayRestartClearsBoth && staleReplayEventsStayCleared;
}
} // namespace Touch
