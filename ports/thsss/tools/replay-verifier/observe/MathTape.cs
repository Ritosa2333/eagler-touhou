#if THSSS_OBSERVE
using System;
using System.IO;

namespace THSSS.Observe
{
	/// <summary>
	/// Records every Math.Sin/Cos/Atan2/Atan the retail build performs, with the
	/// exact argument and result bits, so the browser build can replay the
	/// processor's answers instead of its own approximation.
	/// </summary>
	public static class MathTape
	{
		private static BinaryWriter writer;

		public static bool Enabled
		{
			get { return writer != null; }
		}

		public static void Begin(string path)
		{
			if (writer != null || string.IsNullOrEmpty(path))
			{
				return;
			}
			var dir = Path.GetDirectoryName(path);
			if (!string.IsNullOrEmpty(dir))
			{
				Directory.CreateDirectory(dir);
			}
			writer = new BinaryWriter(new BufferedStream(File.Create(path), 1 << 20));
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

		public static double Sin(double x)
		{
			double r = Math.Sin(x);
			Write(1, x, 0, r);
			return r;
		}

		public static double Cos(double x)
		{
			double r = Math.Cos(x);
			Write(2, x, 0, r);
			return r;
		}

		public static double Atan2(double y, double x)
		{
			double r = Math.Atan2(y, x);
			Write(3, y, x, r);
			return r;
		}

		public static double Atan(double x)
		{
			double r = Math.Atan(x);
			Write(4, x, 0, r);
			return r;
		}

		public static void Mark(int frame)
		{
			if (writer == null)
			{
				return;
			}
			writer.Write((byte)9);
			writer.Write(frame);
		}

		private static void Write(byte op, double a, double b, double result)
		{
			if (writer == null)
			{
				return;
			}
			writer.Write(op);
			writer.Write(a);
			if (op == 3)
			{
				writer.Write(b);
			}
			writer.Write(result);
		}
	}
}
#endif
