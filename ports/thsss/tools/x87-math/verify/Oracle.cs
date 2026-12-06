// Dumps the native x87 reference: 32-bit .NET Framework's System.Math.Sin/Cos/
// Atan/Atan2 are the processor's FSIN/FCOS/FPATAN instructions.
using System;
using System.Globalization;
using System.IO;

internal static class Oracle
{
    private static ulong Bits(double d)
    {
        return (ulong)BitConverter.DoubleToInt64Bits(d);
    }

    private static void Main(string[] args)
    {
        if (IntPtr.Size != 4)
        {
            Console.Error.WriteLine("the oracle must run as 32-bit .NET Framework");
            Environment.Exit(2);
        }
        int count = args.Length > 1 ? int.Parse(args[1], CultureInfo.InvariantCulture) : 2000000;
        using (var w = new StreamWriter(args[0]))
        {
            for (int i = 0; i < count; i++)
            {
                double x = Corpus.X(i);
                double y = Corpus.Y(i);
                w.WriteLine(
                    "{0:X16} {1:X16} {2:X16} {3:X16} {4:X16}",
                    Bits(x), Bits(Math.Sin(x)), Bits(Math.Cos(x)),
                    Bits(Math.Atan(x)), Bits(Math.Atan2(y, x)));
            }
        }
    }
}
