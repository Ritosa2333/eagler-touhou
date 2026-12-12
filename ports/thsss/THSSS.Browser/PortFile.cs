using System;
using System.IO;
using System.Text;

namespace Thsss.Browser
{
	/// <summary>
	/// Windows file lookup, which is case-insensitive, for the game sources.
	/// The content archive is unpacked into a case-sensitive virtual filesystem,
	/// so a literal such as ".\Story\Ex-1A.csv" misses an entry stored as
	/// "EX-1A.csv" and the stage silently skips the dialogue it gates.
	/// </summary>
	public static class PortFile
	{
		public static string Resolve(string path)
		{
			if (string.IsNullOrEmpty(path))
			{
				return path;
			}
			if (File.Exists(path) || Directory.Exists(path))
			{
				return path;
			}
			var parts = path.Replace('\\', '/').Split('/');
			var current = ".";
			var matched = 0;
			foreach (var part in parts)
			{
				if (part.Length == 0 || part == ".")
				{
					continue;
				}
				var next = current == "." ? part : current + "/" + part;
				if (File.Exists(next) || Directory.Exists(next))
				{
					current = next;
					matched++;
					continue;
				}
				string match = null;
				try
				{
					foreach (var entry in Directory.GetFileSystemEntries(current))
					{
						if (string.Equals(Path.GetFileName(entry), part, StringComparison.OrdinalIgnoreCase))
						{
							match = entry;
							break;
						}
					}
				}
				catch
				{
					return path;
				}
				if (match == null)
				{
					return path;
				}
				current = match;
				matched++;
			}
			return matched == 0 ? path : current;
		}

		public static bool Exists(string path)
		{
			return File.Exists(Resolve(path));
		}

		public static string[] ReadAllLines(string path)
		{
			return File.ReadAllLines(Resolve(path));
		}

		public static string[] ReadAllLines(string path, Encoding encoding)
		{
			return File.ReadAllLines(Resolve(path), encoding);
		}

		public static string ReadAllText(string path)
		{
			return File.ReadAllText(Resolve(path));
		}

		public static string ReadAllText(string path, Encoding encoding)
		{
			return File.ReadAllText(Resolve(path), encoding);
		}

		public static byte[] ReadAllBytes(string path)
		{
			return File.ReadAllBytes(Resolve(path));
		}

		public static FileStream OpenRead(string path)
		{
			return File.OpenRead(Resolve(path));
		}

		public static string[] GetFiles(string path, string pattern)
		{
			return Directory.GetFiles(Resolve(path), pattern);
		}
	}
}
