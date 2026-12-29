#include "Chain.hpp"
#include "BulletManager.hpp"
#include "netplay/Th07LanStageProbe.hpp"
#ifdef __EMSCRIPTEN__
#include "Th07LanCoreProbe.hpp"
#include <emscripten.h>

namespace Netplay::Th07LanStageProbe
{
void ObservePresentation(double driverMs, double drawMs)
{
    RecordPresentationCost(driverMs, drawMs);
    EM_ASM({ globalThis.__th07InputLatencyProbe?.present(globalThis.__eaglerNetplayLanFrame, $0); },
           g_BulletManager.bulletCount);
}
}
#define RecordPresentationCost ObservePresentation
#endif

#include "Th07DeterminismProbe.hpp"
#include "Th07RollbackProbe.hpp"

namespace
{
struct ObservedChain
{
    int RunCalcChain()
    {
        Netplay::Th07DeterminismProbe::BeforeSimulationTick();
        const auto result = Netplay::Th07RollbackProbe::RunCalcChain();
        Netplay::Th07DeterminismProbe::AfterSimulationTick(result);
#ifdef __EMSCRIPTEN__
        Netplay::Th07LanCoreProbe::OnSimulationTick();
#endif
        return result;
    }
    int RunDrawChain() { return g_Chain.RunDrawChain(); }
} observedChain;
}

#define g_Chain observedChain
#include "GameWindow.cpp"
