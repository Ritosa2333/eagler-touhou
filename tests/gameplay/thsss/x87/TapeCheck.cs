// Compares the recorded retail x87 answers against the software reproduction.
//
// The retail build's rewritten Math.Sin/Cos/Atan2/Atan record (op, argument,
// result) to a tape; this walks it and reports where the port's model disagrees,
// with the frame each call happened on.
using System;
using System.IO;
using Thsss.Numerics;

internal static class TapeCheck
{
    private static long Bits(double d)
    {
        return BitConverter.DoubleToInt64Bits(d);
    }

    private static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("usage: TapeCheck <tape> [argumentBits]");
            return 2;
        }
        long watch = args.Length > 1 ? unchecked((long)Convert.ToUInt64(args[1], 16)) : 0;
        using (var reader = new BinaryReader(new BufferedStream(File.OpenRead(args[0]), 1 << 20)))
        {
            long length = reader.BaseStream.Length;
            long frame = 0;
            long[] calls = new long[5];
            long[] bad = new long[5];
            long firstBadFrame = -1;
            string firstBad = "";
            while (reader.BaseStream.Position < length)
            {
                byte op = reader.ReadByte();
                if (op == 9)
                {
                    frame = reader.ReadInt32();
                    continue;
                }
                double a = reader.ReadDouble();
                double b = op == 3 ? reader.ReadDouble() : 0.0;
                double want = reader.ReadDouble();
                double got;
                switch (op)
                {
                    case 1: got = X87Math.Sin(a); break;
                    case 2: got = X87Math.Cos(a); break;
                    case 3: got = X87Math.Atan2(a, b); break;
                    case 4: got = X87Math.Atan(a); break;
                    default: throw new InvalidDataException("Invalid tape operation " + op);
                }
                calls[op]++;
                if (watch != 0 && op == 2 && Bits(a) == watch)
                {
                    Console.WriteLine(string.Format("watch cos arg={0:X16} want={1:X16} got={2:X16} match={3}",
                        Bits(a), Bits(want), Bits(X87Math.Cos(a)), Bits(X87Math.Cos(a)) == Bits(want)));
                }
                if (Bits(got) != Bits(want))
                {
                    bad[op]++;
                    if (firstBadFrame < 0)
                    {
                        firstBadFrame = frame;
                        firstBad = string.Format("op={0} arg={1:R} ({2:X16}) want={3:X16} got={4:X16}",
                            op, a, Bits(a), Bits(want), Bits(got));
                    }
                }
            }
            string[] names = { "", "sin", "cos", "atan2", "atan" };
            for (int op = 1; op <= 4; op++)
            {
                Console.WriteLine(string.Format("{0,-6} calls {1,10} mismatches {2,8}  ({3:F5}%)",
                    names[op], calls[op], bad[op], calls[op] == 0 ? 0.0 : 100.0 * bad[op] / calls[op]));
            }
            if (calls[1] + calls[2] + calls[3] + calls[4] == 0)
                throw new InvalidDataException("Tape contains no math calls");
            if (firstBadFrame >= 0)
            {
                Console.Error.WriteLine("first mismatch frame " + firstBadFrame + "  " + firstBad);
                return 1;
            }
        }
        return 0;
    }
}
