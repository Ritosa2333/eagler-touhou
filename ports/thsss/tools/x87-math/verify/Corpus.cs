// The argument corpus shared by the oracle dump and the checker, so both see
// exactly the same values without shipping a data file.
internal static class Corpus
{
    private static double Unit(int i, ulong salt)
    {
        ulong h = (ulong)i + salt;
        h *= 0x9E3779B97F4A7C15UL;
        h ^= h >> 29;
        h *= 0xBF58476D1CE4E5B9UL;
        h ^= h >> 32;
        return (h >> 11) * (1.0 / 9007199254740992.0);
    }

    // Replay-shaped angles, multiples of pi/2, accumulated counters, tiny
    // values and the full exponent range the instructions accept.
    public static double X(int i)
    {
        double u = Unit(i, 1UL);
        switch (i % 8)
        {
            case 0:
                return (u * 2.0 - 1.0) * 3.141592653589793;
            case 1:
                return (u * 2.0 - 1.0) * 6.283185307179586;
            case 2:
                return (u * 2.0 - 1.0) * 180.0;
            case 3:
                return (u - 0.5) * 1000.0;
            case 4:
                return u * 2.0 - 1.0;
            case 5:
                return 1.5707963267948966 * (1.0 + ((i / 8) % 4096));
            case 6:
                return (u * 2.0 - 1.0) * 1e6;
            default:
                return (u < 0.5 ? -1.0 : 1.0) * System.Math.Pow(2.0, u * 62.0 - 6.0) * (0.5 + Unit(i, 7UL));
        }
    }

    public static double Y(int i)
    {
        double u = Unit(i, 3UL);
        return (u * 2.0 - 1.0) * 1000.0;
    }
}
