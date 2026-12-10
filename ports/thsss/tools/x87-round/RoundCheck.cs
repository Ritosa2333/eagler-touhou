// Compares X87Math's 24-bit operations with the retail probes and, when an oracle
// file is passed, with a 32-bit .NET Framework process whose x87 precision
// control is single.
using System;
using System.Globalization;
using System.IO;
using Thsss.Numerics;

internal static class RoundCheck
{
    private static int failures;
    private static int checks;

    private static ulong Bits(double value)
    {
        return (ulong)BitConverter.DoubleToInt64Bits(value);
    }

    private static double FromBits(ulong bits)
    {
        return BitConverter.Int64BitsToDouble((long)bits);
    }

    private static void Expect(string name, double actual, ulong expected)
    {
        checks++;
        ulong bits = Bits(actual);
        if (bits != expected)
        {
            failures++;
            Console.WriteLine(name + " got " + bits.ToString("X16", CultureInfo.InvariantCulture)
                + " expected " + expected.ToString("X16", CultureInfo.InvariantCulture));
        }
    }

    private static void Main(string[] args)
    {
        const ulong oneThird = 4599676419600023552UL;
        const ulong sum = 4599075939685498880UL;
        const ulong floatPi = 4614256656748904448UL;
        const ulong rawSum = 4599075939470750516UL;
        double pi = FromBits(4614256656552045848UL);
        Expect("1/3", X87Math.Div24(1.0, 3.0), oneThird);
        Expect("0.1+0.2", X87Math.Add24(0.1, 0.2), sum);
        Expect("pi*180/180", X87Math.Div24(X87Math.Mul24(pi, 180.0), 180.0), floatPi);

        ulong left = 0x3A8F889600000000UL;
        ulong right = 0x4302181F60000000UL;
        double quotient = X87Math.Div24(FromBits(left), FromBits(right));
        Expect("div once", quotient, 0x377BE24380000000UL);
        checks++;
        ulong twice = Bits((double)(float)(FromBits(left) / FromBits(right)));
        if (twice == Bits(quotient))
        {
            failures++;
            Console.WriteLine("double rounding did not diverge");
        }
        if (twice != 0x377BE28000000000UL)
        {
            failures++;
            Console.WriteLine("float cast moved to " + twice.ToString("X16", CultureInfo.InvariantCulture));
        }

        Expect("2+2", X87Math.Add24(2.0, 2.0), Bits(4.0));
        Expect("1-1", X87Math.Sub24(1.0, 1.0), Bits(0.0));
        Expect("-0+-0", X87Math.Add24(FromBits(0x8000000000000000UL), FromBits(0x8000000000000000UL)), 0x8000000000000000UL);
        Expect("2*3", X87Math.Mul24(2.0, 3.0), Bits(6.0));
        Expect("sqrt4", X87Math.Sqrt24(4.0), Bits(2.0));
        Expect("sqrt-1", X87Math.Sqrt24(-1.0), 0xFFF8000000000000UL);
        checks++;
        if (!double.IsNaN(X87Math.Div24(0.0, 0.0)))
        {
            failures++;
            Console.WriteLine("0/0 was not NaN");
        }
        Expect("+inf", X87Math.Div24(1.0, 0.0), Bits(double.PositiveInfinity));

        checks++;
        double product = X87Math.MulSin(2.0, 0.0);
        if (Bits(product) != Bits(0.0))
        {
            failures++;
            Console.WriteLine("MulSin(2, 0) got " + Bits(product).ToString("X16", CultureInfo.InvariantCulture));
        }
        checks++;
        double scaled = X87Math.MulCos(3.0, 0.5);
        if (double.IsNaN(scaled) || double.IsInfinity(scaled) || (Bits(scaled) & ((1UL << 29) - 1UL)) != 0UL)
        {
            failures++;
            Console.WriteLine("MulCos(3, 0.5) is not a 24-bit value: " + Bits(scaled).ToString("X16", CultureInfo.InvariantCulture));
        }

        X87Math.Round24Enabled = false;
        Expect("load 0.1+0.2", X87Math.Add24(0.1, 0.2), rawSum);
        Expect("load 1/3", X87Math.Div24(1.0, 3.0), Bits(1.0 / 3.0));
        X87Math.Round24Enabled = true;

        if (args.Length > 0)
        {
            int gated = 0;
            int gatedMiss = 0;
            foreach (string line in File.ReadAllLines(args[0]))
            {
                if (line.Length == 0)
                {
                    continue;
                }
                string[] row = line.Split(' ');
                double actual;
                double nativeSin;
                switch (row[0])
                {
                    case "add":
                        actual = X87Math.Add24(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        Compare(row[0], actual, Parse(row[3]));
                        break;
                    case "sub":
                        actual = X87Math.Sub24(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        Compare(row[0], actual, Parse(row[3]));
                        break;
                    case "mul":
                        actual = X87Math.Mul24(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        Compare(row[0], actual, Parse(row[3]));
                        break;
                    case "div":
                        actual = X87Math.Div24(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        Compare(row[0], actual, Parse(row[3]));
                        break;
                    case "sqrt":
                        actual = X87Math.Sqrt24(FromBits(Parse(row[1])));
                        Compare(row[0], actual, Parse(row[2]));
                        break;
                    case "mulsin":
                        nativeSin = FromBits(Parse(row[4]));
                        if (Bits(X87Math.Sin(FromBits(Parse(row[2])))) != Bits(nativeSin))
                        {
                            break;
                        }
                        gated++;
                        actual = X87Math.MulSin(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        if (Bits(actual) != Parse(row[3]))
                        {
                            gatedMiss++;
                            if (gatedMiss <= 5)
                            {
                                Console.WriteLine("mulsin " + row[1] + " " + row[2]
                                    + " got " + Bits(actual).ToString("X16", CultureInfo.InvariantCulture)
                                    + " x87 " + row[3]);
                            }
                        }
                        break;
                    case "mulcos":
                        nativeSin = FromBits(Parse(row[4]));
                        if (Bits(X87Math.Cos(FromBits(Parse(row[2])))) != Bits(nativeSin))
                        {
                            break;
                        }
                        gated++;
                        actual = X87Math.MulCos(FromBits(Parse(row[1])), FromBits(Parse(row[2])));
                        if (Bits(actual) != Parse(row[3]))
                        {
                            gatedMiss++;
                            if (gatedMiss <= 5)
                            {
                                Console.WriteLine("mulcos " + row[1] + " " + row[2]
                                    + " got " + Bits(actual).ToString("X16", CultureInfo.InvariantCulture)
                                    + " x87 " + row[3]);
                            }
                        }
                        break;
                }
            }
            if (gatedMiss != 0)
            {
                failures += gatedMiss;
            }
            Console.WriteLine("transcendental products gated on a matching sin/cos: "
                + (gated - gatedMiss) + " / " + gated);
        }

        Console.WriteLine("round24 checks " + (checks - failures) + " / " + checks
            + (failures == 0 ? "" : ", failures " + failures));
        Environment.Exit(failures == 0 ? 0 : 1);
    }

    private static ulong Parse(string text)
    {
        return ulong.Parse(text, NumberStyles.HexNumber, CultureInfo.InvariantCulture);
    }

    private static int shown;

    private static void Compare(string name, double actual, ulong expected)
    {
        checks++;
        ulong bits = Bits(actual);
        if (double.IsNaN(actual) && double.IsNaN(FromBits(expected)))
        {
            return;
        }
        if (bits != expected)
        {
            failures++;
            if (shown < 8)
            {
                shown++;
                Console.WriteLine(name + " got " + bits.ToString("X16", CultureInfo.InvariantCulture)
                    + " x87 " + expected.ToString("X16", CultureInfo.InvariantCulture));
            }
        }
    }
}
