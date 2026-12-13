using System.Globalization;
using System.Text;

namespace BM2.Client.Components.Forms;

/// <summary>Parses amounts typed on phones, where the keyboard may offer "." or "," regardless of culture.</summary>
public static class AmountParser
{
    /// <param name="decimals">Digits typed after the decimal separator ("1.500" has 3), so trailing zeros still count.</param>
    public static bool TryParse(string? text, CultureInfo culture, out decimal? value, out int decimals)
    {
        value = null;
        decimals = 0;
        if (string.IsNullOrWhiteSpace(text))
        {
            return true;
        }

        var terms = Split(text);
        if (terms.Count == 1)
        {
            return TryParseNumber(text, culture, out value, out decimals);
        }

        // * and / before + and -.
        decimal total = 0, term = 0;
        try
        {
            foreach (var (o, number) in terms)
            {
                if (!TryParseNumber(number, culture, out var n, out var places) || n is not { } x)
                {
                    return false;
                }

                decimals = Math.Max(decimals, places);
                switch (o)
                {
                    case '+': total += term; term = x; break;
                    case '-': total += term; term = -x; break;
                    case '/' or '÷' when x == 0: return false;
                    case '/' or '÷': term /= x; break;
                    default: term *= x; break;
                }
            }

            value = total + term;
            return true;
        }
        catch (OverflowException)
        {
            return false;
        }
    }

    /// <summary>The typed arithmetic for display ("42x4" → "42 × 4"), or null for a plain number.</summary>
    public static string? Describe(string? text)
    {
        var terms = Split(text ?? "");
        return terms.Count == 1 ? null : string.Concat(terms.Select((t, i) => (i == 0 ? "" : $" {Symbol(t.Op)} ") + t.Number.Trim().Replace('-', '−')));
    }

    private static char Symbol(char op) => op switch
    {
        '-' => '−',
        '+' => '+',
        '/' or '÷' => '÷',
        _ => '×',
    };

    // Simple arithmetic (42x4, 1923-234): split at operators that follow a number; a leading minus stays a sign.
    private static List<(char Op, string Number)> Split(string text)
    {
        var terms = new List<(char Op, string Number)>();
        var op = '+';
        var token = new StringBuilder();
        foreach (var c in text)
        {
            if (c is '+' or '-' or '*' or '/' or 'x' or 'X' or '×' or '÷' && token.ToString().Any(char.IsAsciiDigit))
            {
                terms.Add((op, token.ToString()));
                op = c;
                token.Clear();
            }
            else
            {
                token.Append(c);
            }
        }

        terms.Add((op, token.ToString()));
        return terms;
    }

    private static bool TryParseNumber(string text, CultureInfo culture, out decimal? value, out int decimals)
    {
        value = null;
        decimals = 0;
        if (string.IsNullOrWhiteSpace(text))
        {
            return true;
        }

        var cleaned = new string(text.Where(c => char.IsAsciiDigit(c) || c is '.' or ',' or '-').ToArray());
        var separator = cleaned.LastIndexOfAny(['.', ',']);
        var hasDecimals = separator >= 0 && !IsGroupSeparator(cleaned, separator, culture);
        var normalized = !hasDecimals
            ? cleaned.Replace(".", "", StringComparison.Ordinal).Replace(",", "", StringComparison.Ordinal)
            : cleaned[..separator].Replace(".", "", StringComparison.Ordinal).Replace(",", "", StringComparison.Ordinal)
                + "." + cleaned[(separator + 1)..];
        decimals = hasDecimals ? cleaned.Length - separator - 1 : 0;

        if (!decimal.TryParse(normalized, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var parsed))
        {
            return false;
        }

        value = parsed;
        return true;
    }

    // "1,234" in en-US is a thousand; "12,50" is still read as 12.50 because it has only two digits after the comma.
    private static bool IsGroupSeparator(string text, int index, CultureInfo culture) =>
        culture.NumberFormat.NumberGroupSeparator == text[index].ToString()
        && culture.NumberFormat.NumberDecimalSeparator != text[index].ToString()
        && text.Length - index - 1 == 3;
}
