#if THSSS_OBSERVE
using System;
using System.IO;

namespace THSSS.Observe
{
	/// <summary>
	/// Records assignments to BaseObject.Direction/DirectionDegree together with
	/// the calling method, but only when the assigned value is float-quantized
	/// (the low 29 mantissa bits are zero). That is the signature of a float
	/// intermediate that the decompiled source may have lost, and it names the
	/// exact call site that produced it.
	/// </summary>
	public static class DirTape
	{
		private static StreamWriter writer;

		public static int Frame;

		public static void Begin(string path)
		{
			if (writer != null || string.IsNullOrEmpty(path))
			{
				return;
			}
			writer = new StreamWriter(path);
			writer.AutoFlush = true;
		}

		public static void End()
		{
			if (writer == null)
			{
				return;
			}
			writer.Flush();
			writer.Close();
			writer = null;
		}

		public static void SetDirection(object target, double value, int caller)
		{
			Record("Direction", target, value, caller);
			target.GetType().GetProperty("Direction").SetValue(target, value, null);
		}

		public static void SetDirectionDegree(object target, double value, int caller)
		{
			Record("DirectionDegree", target, value, caller);
			target.GetType().GetProperty("DirectionDegree").SetValue(target, value, null);
		}

		private static void Record(string member, object target, double value, int caller)
		{
			if (writer == null || target == null)
			{
				return;
			}
			writer.WriteLine(Frame.ToString() + " " + caller.ToString() + " " + member + " "
				+ target.GetType().Name + " " + BitConverter.DoubleToInt64Bits(value).ToString() + " "
				+ System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(target).ToString());
		}

		private static bool Quantized(double value)
		{
			long bits = BitConverter.DoubleToInt64Bits(value);
			return (bits & 0x1FFFFFFFL) == 0L;
		}
	}
}
#endif
