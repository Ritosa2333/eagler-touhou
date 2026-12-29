// Compares X87Math with the native x87 dump. Runs on the same runtime the
// browser build uses (strict IEEE doubles), which is where the results must
// hold: the library must not depend on the x87 extended registers that the
// 32-bit .NET Framework JIT happens to provide.
using System;
using System.Globalization;
using System.IO;
using Thsss.Numerics;

internal static class Check
{
    private static ulong Bits(double d)
    {
        return (ulong)BitConverter.DoubleToInt64Bits(d);
    }

    private static int Main(string[] args)
    {
        int n = 0;
        long sinBad = 0;
        long cosBad = 0;
        long atanBad = 0;
        long atan2Bad = 0;
        double worst = 0.0;
        int shown = 0;
        foreach (string line in File.ReadLines(args[0]))
        {
            string[] row = line.Split(' ');
            if (row.Length != 5)
            {
                throw new InvalidDataException("Invalid x87 reference row " + (n + 1));
            }
            double x = BitConverter.Int64BitsToDouble(long.Parse(row[0], NumberStyles.HexNumber));
            double y = Corpus.Y(n++);
            ulong sin = ulong.Parse(row[1], NumberStyles.HexNumber);
            ulong cos = ulong.Parse(row[2], NumberStyles.HexNumber);
            ulong atan = ulong.Parse(row[3], NumberStyles.HexNumber);
            ulong atan2 = ulong.Parse(row[4], NumberStyles.HexNumber);
            double ours = X87Math.Sin(x);
            if (Bits(ours) != sin)
            {
                sinBad++;
                double theirs = BitConverter.Int64BitsToDouble((long)sin);
                double ulps = Math.Abs(ours - theirs) / Math.Abs(theirs) * 4.503599627370496e15;
                if (ulps > worst)
                {
                    worst = ulps;
                }
                if (shown < 3)
                {
                    shown++;
                    Console.WriteLine(string.Format(CultureInfo.InvariantCulture,
                        "  sin x={0:R} native={1:X16} ours={2:X16}", x, sin, Bits(ours)));
                }
            }
            if (Bits(X87Math.Cos(x)) != cos)
            {
                cosBad++;
            }
            if (Bits(X87Math.Atan(x)) != atan)
            {
                atanBad++;
            }
            if (Bits(X87Math.Atan2(y, x)) != atan2)
            {
                atan2Bad++;
            }
        }
        if (n == 0) throw new InvalidDataException("Empty x87 reference");
        Console.WriteLine("native x87 reference, " + n + " samples, runtime=" + Environment.Version);
        Report("sin  ", sinBad, n, worst);
        Report("cos  ", cosBad, n, 0.0);
        Report("atan ", atanBad, n, 0.0);
        Report("atan2", atan2Bad, n, 0.0);
        return sinBad == 0 && cosBad == 0 && atanBad == 0 && atan2Bad == 0 ? 0 : 1;
    }

    private static void Report(string name, long bad, long total, double worst)
    {
        Console.WriteLine(string.Format(CultureInfo.InvariantCulture,
            "{0} mismatches {1} / {2}  ({3:F3}% agreement{4})",
            name, bad, total, 100.0 * (total - bad) / total,
            worst > 0.0 ? string.Format(CultureInfo.InvariantCulture, ", worst {0:F2} ulp", worst) : ""));
    }
}
