// 32-bit .NET Framework oracle. System.Math on this runtime is the x87, and the
// stubs below set precision control to single around each arithmetic instruction.
using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;

internal static class RoundOracle
{
    private const uint MemCommit = 0x1000;
    private const uint MemReserve = 0x2000;
    private const uint PageReadWrite = 0x04;
    private const uint PageExecuteRead = 0x20;

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate double Binary(double left, double right);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate double Unary(double value);

    [DllImport("kernel32.dll")]
    private static extern IntPtr VirtualAlloc(IntPtr address, UIntPtr size, uint type, uint protect);

    [DllImport("kernel32.dll")]
    private static extern bool VirtualProtect(IntPtr address, UIntPtr size, uint protect, out uint old);

    [DllImport("kernel32.dll")]
    private static extern bool FlushInstructionCache(IntPtr process, IntPtr address, UIntPtr size);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    private static Binary Add;
    private static Binary Sub;
    private static Binary Mul;
    private static Binary Div;
    private static Unary Sqrt;
    private static Binary MulSin;
    private static Binary MulCos;

    private static void Main(string[] args)
    {
        if (IntPtr.Size != 4)
        {
            Console.Error.WriteLine("the oracle must run as 32-bit .NET Framework");
            Environment.Exit(2);
        }
        int count = args.Length > 1 ? int.Parse(args[1], CultureInfo.InvariantCulture) : 4096;
        Install();
        using (var writer = new StreamWriter(args[0]))
        {
            WriteBinary(writer, "add", Add, 1.0, 3.0);
            WriteBinary(writer, "add", Add, 0.1, 0.2);
            WriteBinary(writer, "div", Div, 1.0, 3.0);
            double pi = BitConverter.Int64BitsToDouble(4614256656552045848L);
            double mid = Mul(pi, 180.0);
            WriteBinary(writer, "mul", Mul, pi, 180.0);
            writer.WriteLine("div {0} {1} {2}", Hex(mid), Hex(180.0), Hex(Div(mid, 180.0)));
            WriteBinary(writer, "div", Div, FromBits(0x3A8F889600000000UL), FromBits(0x4302181F60000000UL));
            WriteBinary(writer, "div", Div, 1.0, 0.0);
            WriteBinary(writer, "div", Div, 0.0, 0.0);
            WriteBinary(writer, "add", Add, FromBits(0x8000000000000000UL), FromBits(0x8000000000000000UL));
            WriteUnary(writer, "sqrt", Sqrt, 4.0);
            WriteUnary(writer, "sqrt", Sqrt, 2.0);
            ulong state = 0x123456789ABCDEFUL;
            for (int i = 0; i < count; i++)
            {
                double left = Finite(ref state);
                double right = Finite(ref state);
                WriteBinary(writer, "add", Add, left, right);
                WriteBinary(writer, "sub", Sub, left, right);
                WriteBinary(writer, "mul", Mul, left, right);
                if (right != 0.0)
                {
                    WriteBinary(writer, "div", Div, left, right);
                }
                WriteUnary(writer, "sqrt", Sqrt, Math.Abs(left));
                double angle = Angle(ref state);
                writer.WriteLine("mulsin {0} {1} {2} {3}", Hex(left), Hex(angle), Hex(MulSin(left, angle)), Hex(Math.Sin(angle)));
                writer.WriteLine("mulcos {0} {1} {2} {3}", Hex(left), Hex(angle), Hex(MulCos(left, angle)), Hex(Math.Cos(angle)));
            }
        }
    }

    private static void WriteBinary(StreamWriter writer, string name, Binary op, double left, double right)
    {
        writer.WriteLine("{0} {1} {2} {3}", name, Hex(left), Hex(right), Hex(op(left, right)));
    }

    private static void WriteUnary(StreamWriter writer, string name, Unary op, double value)
    {
        writer.WriteLine("{0} {1} {2}", name, Hex(value), Hex(op(value)));
    }

    private static string Hex(double value)
    {
        return ((ulong)BitConverter.DoubleToInt64Bits(value)).ToString("X16", CultureInfo.InvariantCulture);
    }

    private static double FromBits(ulong bits)
    {
        return BitConverter.Int64BitsToDouble((long)bits);
    }

    private static ulong Next(ref ulong state)
    {
        ulong x = state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        state = x;
        return x * 0x2545F4914F6CDD1DUL;
    }

    private static double Finite(ref ulong state)
    {
        for (;;)
        {
            ulong bits = Next(ref state);
            int field = (int)((bits >> 52) & 0x7FFUL);
            if (field != 0x7FF)
            {
                return FromBits(bits);
            }
        }
    }

    private static double Angle(ref ulong state)
    {
        ulong bits = Next(ref state);
        int exponent = (int)(bits % 80UL) + 980;
        ulong packed = (bits & 0xFFFFFFFFFFFFFUL) | ((ulong)exponent << 52);
        return FromBits(packed);
    }

    private static void Install()
    {
        Add = Stub(BinaryCode(0xDC, 0x45, 0x10));
        Sub = Stub(BinaryCode(0xDC, 0x65, 0x10));
        Mul = Stub(BinaryCode(0xDC, 0x4D, 0x10));
        Div = Stub(BinaryCode(0xDC, 0x75, 0x10));
        Sqrt = UnaryStub(new byte[] {
            0x55, 0x8B, 0xEC, 0x83, 0xEC, 0x10, 0xDB, 0xE3,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x00, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0x08, 0xD9, 0xFA, 0xDD, 0x5D, 0xF0,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x02, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0xF0, 0x8B, 0xE5, 0x5D, 0xC3
        });
        MulSin = Stub(ProductCode(0xFE));
        MulCos = Stub(ProductCode(0xFF));
    }

    private static byte[] BinaryCode(byte opcode, byte modrm, byte displacement)
    {
        return new byte[] {
            0x55, 0x8B, 0xEC, 0x83, 0xEC, 0x10, 0xDB, 0xE3,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x00, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0x08, opcode, modrm, displacement, 0xDD, 0x5D, 0xF0,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x02, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0xF0, 0x8B, 0xE5, 0x5D, 0xC3
        };
    }

    private static byte[] ProductCode(byte trig)
    {
        return new byte[] {
            0x55, 0x8B, 0xEC, 0x83, 0xEC, 0x10, 0xDB, 0xE3,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x00, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0x08, 0xDD, 0x45, 0x10, 0xD9, trig, 0xDE, 0xC9, 0xDD, 0x5D, 0xF0,
            0x66, 0xC7, 0x45, 0xFE, 0x7F, 0x02, 0xD9, 0x6D, 0xFE,
            0xDD, 0x45, 0xF0, 0x8B, 0xE5, 0x5D, 0xC3
        };
    }

    private static Binary Stub(byte[] code)
    {
        return (Binary)Marshal.GetDelegateForFunctionPointer(Allocate(code), typeof(Binary));
    }

    private static Unary UnaryStub(byte[] code)
    {
        return (Unary)Marshal.GetDelegateForFunctionPointer(Allocate(code), typeof(Unary));
    }

    private static IntPtr Allocate(byte[] code)
    {
        IntPtr memory = VirtualAlloc(IntPtr.Zero, (UIntPtr)code.Length, MemCommit | MemReserve, PageReadWrite);
        if (memory == IntPtr.Zero)
        {
            Console.Error.WriteLine("VirtualAlloc failed");
            Environment.Exit(2);
        }
        Marshal.Copy(code, 0, memory, code.Length);
        uint old;
        if (!VirtualProtect(memory, (UIntPtr)code.Length, PageExecuteRead, out old))
        {
            Console.Error.WriteLine("VirtualProtect failed");
            Environment.Exit(2);
        }
        FlushInstructionCache(GetCurrentProcess(), memory, (UIntPtr)code.Length);
        return memory;
    }
}
