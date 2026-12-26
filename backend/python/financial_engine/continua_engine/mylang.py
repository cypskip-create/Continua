"""Clean-room Moomoo MyLang Formula Engine (inspired by F3CChart CIndexParser / IndicatorFunctions.json).

Safely parses and evaluates vectorized technical indicator scripts without eval() or exec().
Supports `:=` (hidden variable) and `:` (plotted output series), plus style tags ignored safely.
"""
import math
import re
from .numbers import finite, round4
from .moomoo_indicators import _extract_ohlcv, _sma_series, _ema_series, _wma_series, _std_series

MAX_SCRIPT_CHARS = 4096
MAX_STATEMENTS = 40
MAX_TOKENS = 1024
MAX_DEPTH = 32

STYLE_TOKENS = {
    "COLORRED", "COLORGREEN", "COLORBLUE", "COLORYELLOW", "COLORWHITE", "COLORBLACK",
    "COLORCYAN", "COLORMAGENTA", "COLORORANGE", "COLORGRAY", "COLORLIGRAY", "COLORLIBLUE",
    "COLORLIGREEN", "COLORLICYAN", "COLORLIRED", "COLORLIMAGENTA", "COLORBROWN",
    "STICK", "COLORSTICK", "VOLSTICK", "LINESTICK", "CROSSDOT", "CIRCLEDOT", "POINTDOT",
    "DOTLINE", "NODRAW",
}

TOKEN_RE = re.compile(
    r"\s*(?:"
    r"(?P<NUMBER>\d+(?:\.\d+)?)"
    r"|(?P<OP>:=|==|<=|>=|<>|!=|&&|\|\||[+\-*/<>=(),;:])"
    r"|(?P<IDENT>[A-Za-z_][A-Za-z0-9_]*)"
    r")"
)


def _tokenize(expr):
    tokens = []
    pos = 0
    n = len(expr)
    while pos < n:
        if expr[pos].isspace():
            pos += 1
            continue
        m = TOKEN_RE.match(expr, pos)
        if not m:
            raise ValueError(f"mylang_syntax_error_at:{pos}")
        kind = m.lastgroup
        val = m.group(kind)
        tokens.append((kind, val))
        if len(tokens) > MAX_TOKENS:
            raise ValueError("mylang_token_limit")
        pos = m.end()
    return tokens


def _to_series(val, n):
    if isinstance(val, list):
        return val
    return [val] * n


def _is_style_modifier(tok_val):
    up = tok_val.upper()
    return up in STYLE_TOKENS or up.startswith("COLOR") or up.startswith("LINETHICK")


def _strip_style_modifiers(expr_str):
    # Split trailing comma style directives outside parentheses: `MA(C,5),COLORRED,LINETHICK2`
    depth = 0
    parts = []
    start = 0
    for i, ch in enumerate(expr_str):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        elif ch == "," and depth == 0:
            parts.append(expr_str[start:i].strip())
            start = i + 1
    parts.append(expr_str[start:].strip())
    core = parts[0]
    styles = [p for p in parts[1:] if p and _is_style_modifier(p)]
    return core, styles


class _Parser:
    def __init__(self, tokens, env, n):
        self.tokens = tokens
        self.pos = 0
        self.env = env
        self.n = n
        self.depth = 0

    def peek(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else (None, None)

    def consume(self, expected=None):
        tok = self.peek()
        if expected is not None and tok[1] != expected:
            raise ValueError(f"mylang_expected:{expected}")
        self.pos += 1
        return tok

    def parse(self):
        res = self._parse_or()
        if self.pos != len(self.tokens):
            raise ValueError("mylang_unexpected_trailing_tokens")
        return _to_series(res, self.n)

    def _enter(self):
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise ValueError("mylang_depth_limit")

    def _exit(self):
        self.depth -= 1

    def _binop(self, left, right, fn):
        a = _to_series(left, self.n)
        b = _to_series(right, self.n)
        out = [None] * self.n
        for i in range(self.n):
            if a[i] is None or b[i] is None:
                continue
            v = fn(a[i], b[i])
            out[i] = v if v is not None and finite(v) else None
        return out

    def _parse_or(self):
        self._enter()
        left = self._parse_and()
        while self.peek()[1] is not None and (self.peek()[1] == "||" or self.peek()[1].upper() == "OR"):
            self.consume()
            right = self._parse_and()
            left = self._binop(left, right, lambda a, b: 1.0 if (a != 0 or b != 0) else 0.0)
        self._exit()
        return left

    def _parse_and(self):
        self._enter()
        left = self._parse_cmp()
        while self.peek()[1] is not None and (self.peek()[1] == "&&" or self.peek()[1].upper() == "AND"):
            self.consume()
            right = self._parse_cmp()
            left = self._binop(left, right, lambda a, b: 1.0 if (a != 0 and b != 0) else 0.0)
        self._exit()
        return left

    def _parse_cmp(self):
        self._enter()
        left = self._parse_add()
        while self.peek()[1] in ("<", ">", "<=", ">=", "=", "==", "!=", "<>"):
            op = self.consume()[1]
            right = self._parse_add()
            if op == "<": left = self._binop(left, right, lambda a, b: 1.0 if a < b else 0.0)
            elif op == ">": left = self._binop(left, right, lambda a, b: 1.0 if a > b else 0.0)
            elif op == "<=": left = self._binop(left, right, lambda a, b: 1.0 if a <= b else 0.0)
            elif op == ">=": left = self._binop(left, right, lambda a, b: 1.0 if a >= b else 0.0)
            elif op in ("=", "=="): left = self._binop(left, right, lambda a, b: 1.0 if a == b else 0.0)
            else: left = self._binop(left, right, lambda a, b: 1.0 if a != b else 0.0)
        self._exit()
        return left

    def _parse_add(self):
        self._enter()
        left = self._parse_mul()
        while self.peek()[1] in ("+", "-"):
            op = self.consume()[1]
            right = self._parse_mul()
            left = self._binop(left, right, (lambda a, b: a + b) if op == "+" else (lambda a, b: a - b))
        self._exit()
        return left

    def _parse_mul(self):
        self._enter()
        left = self._parse_unary()
        while self.peek()[1] in ("*", "/"):
            op = self.consume()[1]
            right = self._parse_unary()
            if op == "*":
                left = self._binop(left, right, lambda a, b: a * b)
            else:
                left = self._binop(left, right, lambda a, b: (a / b) if b != 0 else None)
        self._exit()
        return left

    def _parse_unary(self):
        self._enter()
        if self.peek()[1] in ("+", "-"):
            op = self.consume()[1]
            val = self._parse_unary()
            if op == "-":
                s = _to_series(val, self.n)
                res = [-x if x is not None else None for x in s]
            else:
                res = val
            self._exit()
            return res
        res = self._parse_primary()
        self._exit()
        return res

    def _parse_primary(self):
        kind, val = self.peek()
        if kind == "NUMBER":
            self.consume()
            return float(val)
        if val == "(":
            self.consume("(")
            res = self._parse_or()
            self.consume(")")
            return res
        if kind == "IDENT":
            self.consume()
            up = val.upper()
            if self.peek()[1] == "(":
                self.consume("(")
                args = []
                if self.peek()[1] != ")":
                    args.append(self._parse_or())
                    while self.peek()[1] == ",":
                        self.consume(",")
                        args.append(self._parse_or())
                self.consume(")")
                return self._call_func(up, args)
            if up in self.env:
                return self.env[up]
            raise ValueError(f"mylang_unknown_identifier:{up}")
        raise ValueError(f"mylang_unexpected_token:{val}")

    def _int_arg(self, arg, lo=1, hi=500):
        if isinstance(arg, list):
            vals = [x for x in arg if x is not None]
            if not vals:
                raise ValueError("mylang_invalid_period")
            v = int(round(vals[-1]))
        else:
            v = int(round(arg))
        if not lo <= v <= hi:
            raise ValueError("mylang_period_out_of_range")
        return v

    def _call_func(self, name, args):
        n = self.n
        if name == "MA" and len(args) == 2:
            return _sma_series(_to_series(args[0], n), self._int_arg(args[1]))
        if name == "EMA" and len(args) == 2:
            return _ema_series(_to_series(args[0], n), self._int_arg(args[1]))
        if name == "WMA" and len(args) == 2:
            return _wma_series(_to_series(args[0], n), self._int_arg(args[1]))
        if name == "SMA" and len(args) == 3:
            # MyLang SMA(X, N, M): Y = (M*X + (N-M)*Y')/N
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            m = self._int_arg(args[2], lo=1, hi=p)
            out = [None] * n
            prev = None
            for i, x in enumerate(s):
                if x is None:
                    continue
                prev = x if prev is None else (m * x + (p - m) * prev) / p
                out[i] = round4(prev)
            return out
        if name == "REF" and len(args) == 2:
            s = _to_series(args[0], n)
            shift = self._int_arg(args[1], lo=0, hi=500)
            return ([None] * min(shift, n) + s[: max(0, n - shift)]) if shift > 0 else list(s)
        if name in ("HHV", "LLV") and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            fn = max if name == "HHV" else min
            out = [None] * n
            for i in range(p - 1, n):
                win = [x for x in s[i - p + 1 : i + 1] if x is not None]
                if len(win) == p:
                    out[i] = round4(fn(win))
            return out
        if name in ("HHVBARS", "LLVBARS") and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            out = [None] * n
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if any(x is None for x in win):
                    continue
                idx = max(range(p), key=lambda k: (win[k], k)) if name == "HHVBARS" else min(range(p), key=lambda k: (win[k], -k))
                out[i] = float(p - 1 - idx)
            return out
        if name == "BARSLAST" and len(args) == 1:
            s = _to_series(args[0], n)
            out = [None] * n
            last_hit = None
            for i in range(n):
                if s[i] is not None and s[i] != 0:
                    last_hit = i
                if last_hit is not None:
                    out[i] = float(i - last_hit)
            return out
        if name in ("EXIST", "EVERY") and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            out = [None] * n
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if any(x is None for x in win):
                    continue
                ok = any(x != 0 for x in win) if name == "EXIST" else all(x != 0 for x in win)
                out[i] = 1.0 if ok else 0.0
            return out
        if name == "RSI" and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            gains = [None] * n
            losses = [None] * n
            for i in range(1, n):
                if s[i] is not None and s[i - 1] is not None:
                    d = s[i] - s[i - 1]
                    gains[i] = max(d, 0.0)
                    losses[i] = max(-d, 0.0)
            ag = _sma_series(gains, p)
            al = _sma_series(losses, p)
            out = [None] * n
            for i in range(n):
                if ag[i] is None or al[i] is None:
                    continue
                if al[i] == 0:
                    out[i] = 100.0 if ag[i] > 0 else 50.0
                else:
                    rs = ag[i] / al[i]
                    out[i] = round4(100.0 - 100.0 / (1.0 + rs))
            return out
        if name in ("BOLL_UP", "BOLL_LO") and len(args) == 2:
            p = self._int_arg(args[0])
            k = float(args[1]) if not isinstance(args[1], list) else float(next((x for x in args[1] if x is not None), 2.0))
            close_s = self.env["CLOSE"]
            mid = _sma_series(close_s, p)
            sd = _std_series(close_s, p, ddof=0)
            sign = 1.0 if name == "BOLL_UP" else -1.0
            return [round4(m + sign * k * s) if m is not None and s is not None else None for m, s in zip(mid, sd)]
        if name == "SUM" and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            out = [None] * n
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if all(x is not None for x in win):
                    out[i] = round4(sum(win))
            return out
        if name == "COUNT" and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            out = [None] * n
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if all(x is not None for x in win):
                    out[i] = float(sum(1 for x in win if x != 0))
            return out
        if name in ("STD", "STDP") and len(args) == 2:
            return _std_series(_to_series(args[0], n), self._int_arg(args[1]), ddof=1 if name == "STD" else 0)
        if name == "AVEDEV" and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1])
            out = [None] * n
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if all(x is not None for x in win):
                    mean = sum(win) / p
                    out[i] = round4(sum(abs(x - mean) for x in win) / p)
            return out
        if name in ("SLOPE", "FORCAST") and len(args) == 2:
            s = _to_series(args[0], n)
            p = self._int_arg(args[1], lo=2)
            out = [None] * n
            xm = (p - 1) / 2.0
            denom = sum((k - xm) ** 2 for k in range(p))
            for i in range(p - 1, n):
                win = s[i - p + 1 : i + 1]
                if any(x is None for x in win):
                    continue
                ym = sum(win) / p
                slope = sum((k - xm) * (win[k] - ym) for k in range(p)) / denom
                out[i] = round4(slope) if name == "SLOPE" else round4(ym + slope * (p - 1 - xm))
            return out
        if name == "CROSS" and len(args) == 2:
            a, b = _to_series(args[0], n), _to_series(args[1], n)
            out = [0.0] * n
            for i in range(1, n):
                if None not in (a[i - 1], a[i], b[i - 1], b[i]) and a[i - 1] <= b[i - 1] and a[i] > b[i]:
                    out[i] = 1.0
            return out
        if name in ("IF", "IFF") and len(args) == 3:
            cond, t, f = _to_series(args[0], n), _to_series(args[1], n), _to_series(args[2], n)
            return [t[i] if (cond[i] is not None and cond[i] != 0) else f[i] for i in range(n)]
        if name == "MAX" and len(args) == 2:
            return self._binop(args[0], args[1], max)
        if name == "MIN" and len(args) == 2:
            return self._binop(args[0], args[1], min)
        if name == "ABS" and len(args) == 1:
            return [round4(abs(x)) if x is not None else None for x in _to_series(args[0], n)]
        if name == "SQRT" and len(args) == 1:
            return [round4(math.sqrt(x)) if x is not None and x >= 0 else None for x in _to_series(args[0], n)]
        if name == "LN" and len(args) == 1:
            return [round4(math.log(x)) if x is not None and x > 0 else None for x in _to_series(args[0], n)]
        if name == "LOG" and len(args) == 1:
            return [round4(math.log10(x)) if x is not None and x > 0 else None for x in _to_series(args[0], n)]
        if name == "POW" and len(args) == 2:
            return self._binop(args[0], args[1], lambda a, b: math.pow(a, b) if a > 0 or (a == 0 and b >= 0) else None)
        if name == "SIGN" and len(args) == 1:
            return [(1.0 if x > 0 else -1.0 if x < 0 else 0.0) if x is not None else None for x in _to_series(args[0], n)]
        if name == "NOT" and len(args) == 1:
            return [(1.0 if x == 0 else 0.0) if x is not None else None for x in _to_series(args[0], n)]
        raise ValueError(f"mylang_unsupported_function:{name}")


def evaluate_mylang(candles, formula, params=None):
    if not isinstance(formula, str) or not formula.strip():
        raise ValueError("mylang_empty_formula")
    if len(formula) > MAX_SCRIPT_CHARS:
        raise ValueError("mylang_formula_too_long")
    o, h, l, c, v = _extract_ohlcv(candles)
    n = len(c)
    amt = [cl * vol for cl, vol in zip(c, v)]
    env = {
        "OPEN": o, "O": o,
        "HIGH": h, "H": h,
        "LOW": l, "L": l,
        "CLOSE": c, "C": c,
        "VOL": v, "V": v, "VOLA": v, "VOLUME": v,
        "AMOUNT": amt,
    }
    if isinstance(params, dict):
        for k, val in params.items():
            if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}", str(k)) and finite(val):
                env[str(k).upper()] = float(val)

    # Strip line comments (`// ...` or `{ ... }`)
    cleaned = re.sub(r"//[^\n]*", "", formula)
    cleaned = re.sub(r"\{[^}]*\}", "", cleaned)
    raw_stmts = [s.strip() for s in cleaned.split(";") if s.strip()]
    if not raw_stmts or len(raw_stmts) > MAX_STATEMENTS:
        raise ValueError("mylang_statement_count_invalid")

    outputs = []
    for idx, stmt in enumerate(raw_stmts):
        # Detect `NAME := expr` (hidden) vs `NAME : expr` (plotted) vs anonymous `expr`
        m_hidden = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:=\s*(.+)$", stmt, re.S)
        m_plot = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$", stmt, re.S) if not m_hidden else None
        if m_hidden:
            name = m_hidden.group(1).upper()
            core, styles = _strip_style_modifiers(m_hidden.group(2))
            series = _Parser(_tokenize(core), env, n).parse()
            env[name] = series
        elif m_plot:
            name = m_plot.group(1).upper()
            core, styles = _strip_style_modifiers(m_plot.group(2))
            series = _Parser(_tokenize(core), env, n).parse()
            rounded = [round4(x) if x is not None and finite(x) else None for x in series]
            env[name] = rounded
            latest = next((x for x in reversed(rounded) if x is not None), None)
            outputs.append({"name": name, "values": rounded, "latest": latest, "styles": styles})
        else:
            core, styles = _strip_style_modifiers(stmt)
            series = _Parser(_tokenize(core), env, n).parse()
            rounded = [round4(x) if x is not None and finite(x) else None for x in series]
            latest = next((x for x in reversed(rounded) if x is not None), None)
            outputs.append({"name": f"OUT{idx + 1}", "values": rounded, "latest": latest, "styles": styles})

    return {
        "timestamps": [bar.get("timestamp") for bar in candles],
        "outputs": outputs,
        "engine": "continua-mylang-v1",
    }
