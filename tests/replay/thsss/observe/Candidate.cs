using System.Runtime.InteropServices;
using THSSS.Observe;

namespace Thsss.Browser
{
	public static partial class GameHost
	{
		[UnmanagedCallersOnly(EntryPoint = "thsss_round_probe")]
		public static double RoundProbe(double value)
		{
			return Numerics.X87Math.Round24(value);
		}

		[UnmanagedCallersOnly(EntryPoint = "thsss_load_rng_tape")]
		public static void LoadRngTape()
		{
			RngTape.Load("RngTape.txt");
		}

		[UnmanagedCallersOnly(EntryPoint = "thsss_observe_state")]
		public static unsafe byte* ObserveState()
		{
			return WasmText.Alloc(VerifySnapshot.Build(game) ?? ReplayState());
		}
	}
}
