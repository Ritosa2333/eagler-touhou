// Rewrites the game sources so every double arithmetic result rounds once to a
// 24-bit significand, which is what the retail process does: its x87 control word
// has precision control set to single, so +, -, *, / and sqrt round every
// intermediate to 24 bits while the transcendental instructions keep full precision.
//
// The rewrite is type driven: only expressions whose semantic type is double are
// replaced, so float and integer arithmetic stay exactly as written. Each operation
// becomes X87Math.Add24/Sub24/Mul24/Div24 or Sqrt24, which round the exact
// significand once. Wrapping the IEEE double result in a float cast would round twice.
// A pi-ratio the decompiler spelled out of one literal (Math.PI * 2.0, Math.PI / 2.0,
// Math.PI / 18.0) stays as source, so the compiler emits that same literal.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Text;

internal static class Program
{
	private static int Main(string[] args)
	{
		string source = null;
		string dest = null;
		var refs = new List<string>();
		var extra = new List<string>();
		var defines = new List<string>();
		for (int i = 0; i < args.Length; i++)
		{
			switch (args[i])
			{
				case "--source": source = args[++i]; break;
				case "--dest": dest = args[++i]; break;
				case "--extra": extra.Add(args[++i]); break;
				case "--ref": refs.Add(args[++i]); break;
				case "--define": defines.Add(args[++i]); break;
				case "--reffile": foreach (var line in File.ReadAllLines(args[++i])) { if (line.Trim().Length > 0) refs.Add(line.Trim()); } break;
				case "--defines": defines.AddRange(args[++i].Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)); break;
			}
		}
		if (source == null || dest == null)
		{
			Console.Error.WriteLine("usage: --source <dir> --dest <dir> [--extra <dir>] [--ref <dll>] [--define <symbol>]");
			return 2;
		}

		var gameFiles = Directory.GetFiles(source, "*.cs", SearchOption.AllDirectories)
			.OrderBy(path => path, StringComparer.Ordinal).ToList();
		var trees = new List<SyntaxTree>();
		var map = new Dictionary<SyntaxTree, string>();
		foreach (var file in gameFiles)
		{
			var text = File.ReadAllText(file);
			var tree = CSharpSyntaxTree.ParseText(SourceText.From(text, Encoding.UTF8), ParseOptions(defines), file);
			trees.Add(tree);
			map[tree] = file;
		}
		foreach (var dir in extra)
		{
			foreach (var file in Directory.GetFiles(dir, "*.cs", SearchOption.AllDirectories))
			{
				if (file.Contains("obj") || file.Contains("bin"))
				{
					continue;
				}
				var text = File.ReadAllText(file);
				trees.Add(CSharpSyntaxTree.ParseText(SourceText.From(text, Encoding.UTF8), ParseOptions(defines), file));
			}
		}

		var references = refs.Where(path => File.Exists(path))
			.Select(path => (MetadataReference)MetadataReference.CreateFromFile(path)).ToList();
		var compilation = CSharpCompilation.Create("RoundProbe", trees, references,
			new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, allowUnsafe: true));

		long rewritten = 0;
		foreach (var tree in trees)
		{
			string file;
			if (!map.TryGetValue(tree, out file))
			{
				continue;
			}
			var model = compilation.GetSemanticModel(tree);
			var rewriter = new RoundingRewriter(model);
			var newRoot = rewriter.Visit(tree.GetRoot());
			rewritten += rewriter.Count;
			var relative = Path.GetRelativePath(source, file);
			var target = Path.Combine(dest, relative);
			Directory.CreateDirectory(Path.GetDirectoryName(target));
			File.WriteAllText(target, newRoot.ToFullString(), new UTF8Encoding(false));
		}
		Console.WriteLine("rounded " + rewritten + " double operations in " + gameFiles.Count + " files");
		return 0;
	}

	private static CSharpParseOptions ParseOptions(List<string> defines)
	{
		return new CSharpParseOptions(LanguageVersion.Latest, preprocessorSymbols: defines);
	}

	private sealed class RoundingRewriter : CSharpSyntaxRewriter
	{
		private readonly SemanticModel model;

		public long Count;

		public RoundingRewriter(SemanticModel model)
		{
			this.model = model;
		}

		public override SyntaxNode VisitBinaryExpression(BinaryExpressionSyntax node)
		{
			bool isDouble = false;
			bool isMultiply = node.Kind() == SyntaxKind.MultiplyExpression;
			switch (node.Kind())
			{
				case SyntaxKind.AddExpression:
				case SyntaxKind.SubtractExpression:
				case SyntaxKind.MultiplyExpression:
				case SyntaxKind.DivideExpression:
					// Ask the original node: the rewritten one is detached from the tree.
					isDouble = IsDouble(node);
					break;
			}
			if (isDouble && isMultiply)
			{
				// a * cos(x): the retail multiplies by the 64-bit transcendental result
				// that is still in the x87 register, not by its 53-bit double.
				ExpressionSyntax other;
				InvocationExpressionSyntax call;
				if (TryGetTranscendental(node.Right, out call))
				{
					other = node.Left;
				}
				else if (TryGetTranscendental(node.Left, out call))
				{
					other = node.Right;
				}
				else
				{
					call = null;
					other = null;
				}
				// Velocity and scale are float. A float loaded into the x87 register is exact,
				// and the multiply still sees the 64-bit transcendental.
				if (call != null && IsReal(other))
				{
					var name = ((MemberAccessExpressionSyntax)call.Expression).Name.Identifier.Text;
					var visitedOther = (ExpressionSyntax)Visit(other);
					var visitedArg = (ExpressionSyntax)Visit(call.ArgumentList.Arguments[0].Expression);
					Count++;
					return SyntaxFactory.InvocationExpression(
						SyntaxFactory.MemberAccessExpression(
							SyntaxKind.SimpleMemberAccessExpression,
							SyntaxFactory.IdentifierName("Thsss.Numerics.X87Math"),
							SyntaxFactory.IdentifierName(name == "Cos" ? "MulCos" : "MulSin")),
						SyntaxFactory.ArgumentList(SyntaxFactory.SeparatedList(new[]
						{
							SyntaxFactory.Argument(visitedOther),
							SyntaxFactory.Argument(visitedArg)
						})));
				}
			}
			if (!isDouble)
			{
				return base.VisitBinaryExpression(node);
			}
			// ILSpy prints a pi-ratio literal (2π, π/2, 2π/3, π/18) as Math.PI * n / m.
			// The retail IL is one IEEE double, not a 24-bit multiply. Leave the
			// expression so the compiler emits that literal. A real multiply, such as
			// 120.0 * Math.PI / 180.0 or x * Math.PI * 2.0, is not this shape.
			if (IsPiRatioLiteral(node))
			{
				return node;
			}
			var left = (ExpressionSyntax)Visit(node.Left);
			var right = (ExpressionSyntax)Visit(node.Right);
			Count++;
			return Call(OpName(node.Kind()), left, right);
		}

		private static bool TryGetTranscendental(ExpressionSyntax node, out InvocationExpressionSyntax call)
		{
			call = node as InvocationExpressionSyntax;
			if (call == null)
			{
				return false;
			}
			var member = call.Expression as MemberAccessExpressionSyntax;
			if (member == null || member.Expression.ToString() != "Thsss.Numerics.X87Math")
			{
				return false;
			}
			var name = member.Name.Identifier.Text;
			if ((name != "Cos" && name != "Sin") || call.ArgumentList.Arguments.Count != 1)
			{
				call = null;
				return false;
			}
			return true;
		}

		// Compound assignments compile to the same x87 operations, so `x += y` on a
		// double rounds exactly like `x = x + y` does.
		public override SyntaxNode VisitAssignmentExpression(AssignmentExpressionSyntax node)
		{
			SyntaxKind op;
			switch (node.Kind())
			{
				case SyntaxKind.AddAssignmentExpression: op = SyntaxKind.AddExpression; break;
				case SyntaxKind.SubtractAssignmentExpression: op = SyntaxKind.SubtractExpression; break;
				case SyntaxKind.MultiplyAssignmentExpression: op = SyntaxKind.MultiplyExpression; break;
				case SyntaxKind.DivideAssignmentExpression: op = SyntaxKind.DivideExpression; break;
				default: return base.VisitAssignmentExpression(node);
			}
			bool isDouble = IsSimpleTarget(node.Left) && IsDouble(node.Left);
			var visited = (AssignmentExpressionSyntax)base.VisitAssignmentExpression(node);
			if (!isDouble)
			{
				return visited;
			}
			Count++;
			return SyntaxFactory.AssignmentExpression(
				SyntaxKind.SimpleAssignmentExpression,
				visited.Left,
				Call(OpName(op), visited.Left, visited.Right));
		}

		private static bool IsSimpleTarget(ExpressionSyntax node)
		{
			switch (node.Kind())
			{
				case SyntaxKind.IdentifierName:
				case SyntaxKind.SimpleMemberAccessExpression:
				case SyntaxKind.ThisExpression:
				case SyntaxKind.ElementAccessExpression:
					return node.DescendantNodes().All(child =>
						(child is ExpressionSyntax) && child.Kind() != SyntaxKind.InvocationExpression
						&& child.Kind() != SyntaxKind.PostIncrementExpression
						&& child.Kind() != SyntaxKind.PreIncrementExpression
						&& child.Kind() != SyntaxKind.PostDecrementExpression
						&& child.Kind() != SyntaxKind.PreDecrementExpression
						&& child.Kind() != SyntaxKind.SimpleAssignmentExpression);
				default:
					return false;
			}
		}

		public override SyntaxNode VisitInvocationExpression(InvocationExpressionSyntax node)
		{
			var symbol = model.GetSymbolInfo(node).Symbol as IMethodSymbol;
			var visited = (InvocationExpressionSyntax)base.VisitInvocationExpression(node);
			if (symbol == null || symbol.Name != "Sqrt" || symbol.ContainingType == null
				|| symbol.ContainingType.ToDisplayString() != "System.Math"
				|| symbol.Parameters.Length != 1
				|| symbol.Parameters[0].Type.SpecialType != SpecialType.System_Double)
			{
				return visited;
			}
			Count++;
			return Call("Sqrt24", visited.ArgumentList.Arguments[0].Expression);
		}

		private bool IsDouble(ExpressionSyntax node)
		{
			var type = model.GetTypeInfo(node).Type;
			return type != null && type.SpecialType == SpecialType.System_Double;
		}

		private bool IsReal(ExpressionSyntax node)
		{
			var type = model.GetTypeInfo(node).Type;
			return type != null && (type.SpecialType == SpecialType.System_Double
				|| type.SpecialType == SpecialType.System_Single);
		}

		// True when every leaf is Math.PI or an integer factor of at most 18.
		// 24 and 180 stay outside this set: those factors are real x87 operations.
		private static bool IsPiRatioLiteral(ExpressionSyntax node)
		{
			switch (node.Kind())
			{
				case SyntaxKind.MultiplyExpression:
				case SyntaxKind.DivideExpression:
					var binary = (BinaryExpressionSyntax)node;
					return IsPiRatioLiteral(binary.Left) && IsPiRatioLiteral(binary.Right);
				case SyntaxKind.UnaryMinusExpression:
				case SyntaxKind.UnaryPlusExpression:
					return IsPiRatioLiteral(((PrefixUnaryExpressionSyntax)node).Operand);
				case SyntaxKind.ParenthesizedExpression:
					return IsPiRatioLiteral(((ParenthesizedExpressionSyntax)node).Expression);
				case SyntaxKind.SimpleMemberAccessExpression:
					return ((MemberAccessExpressionSyntax)node).Name.Identifier.Text == "PI";
				case SyntaxKind.NumericLiteralExpression:
					return IsSmallInteger(((LiteralExpressionSyntax)node).Token.Value);
				default:
					return false;
			}
		}

		private static bool IsSmallInteger(object value)
		{
			double number;
			if (value is int integer) number = integer;
			else if (value is long longer) number = longer;
			else if (value is double real) number = real;
			else if (value is float single) number = single;
			else return false;
			return number != 0.0 && Math.Abs(number) <= 18.0 && number == Math.Truncate(number);
		}

		private static string OpName(SyntaxKind kind)
		{
			switch (kind)
			{
				case SyntaxKind.AddExpression: return "Add24";
				case SyntaxKind.SubtractExpression: return "Sub24";
				case SyntaxKind.MultiplyExpression: return "Mul24";
				case SyntaxKind.DivideExpression: return "Div24";
				default: return null;
			}
		}

		private static ExpressionSyntax Call(string name, params ExpressionSyntax[] args)
		{
			var arguments = new List<ArgumentSyntax>(args.Length);
			foreach (var arg in args)
			{
				arguments.Add(SyntaxFactory.Argument(arg));
			}
			return SyntaxFactory.InvocationExpression(
				SyntaxFactory.MemberAccessExpression(
					SyntaxKind.SimpleMemberAccessExpression,
					SyntaxFactory.IdentifierName("Thsss.Numerics.X87Math"),
					SyntaxFactory.IdentifierName(name)),
				SyntaxFactory.ArgumentList(SyntaxFactory.SeparatedList(arguments)));
		}
	}
}
