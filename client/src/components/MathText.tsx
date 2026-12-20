import { memo } from "react";
import React from "react";

const COMMANDS: Record<string, string> = {
  alpha:"α",beta:"β",gamma:"γ",delta:"δ",Delta:"Δ",epsilon:"ε",theta:"θ",lambda:"λ",mu:"μ",pi:"π",sigma:"σ",Sigma:"Σ",phi:"φ",omega:"ω",Omega:"Ω",
  times:"×",div:"÷",cdot:"·",pm:"±",mp:"∓",leq:"≤",le:"≤",geq:"≥",ge:"≥",neq:"≠",ne:"≠",approx:"≈",equiv:"≡",propto:"∝",infty:"∞",
  rightarrow:"→",to:"→",leftarrow:"←",Rightarrow:"⇒",degree:"°",circ:"°",percent:"%",angle:"∠",triangle:"△",perp:"⊥",parallel:"∥",
  in:"∈",notin:"∉",subset:"⊂",cup:"∪",cap:"∩",emptyset:"∅",forall:"∀",exists:"∃",therefore:"∴",because:"∵",
  sin:"sin",cos:"cos",tan:"tan",log:"log",ln:"ln",lim:"lim",min:"min",max:"max",exp:"exp",
  left:"",right:"",bigl:"",bigr:"",Bigl:"",Bigr:"",displaystyle:"",limits:"",quad:" ",qquad:"  ",space:" ",
};

function readGroup(s: string, i: number): [string, number] {
  if (s[i] !== "{") return [s[i] ?? "", i + 1];
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return [s.slice(i + 1), s.length];
}

/** Render a LaTeX-ish fragment (no delimiters) as React nodes. */
function renderFragment(s: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let buf = "";
  let k = 0;
  const flush = () => { if (buf) { out.push(buf); buf = ""; } };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
      if (!m) continue;
      const cmd = m[1];
      i += m[0].length - 1;
      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
        flush();
        const [num, n1] = readGroup(s, i + 1);
        const [den, n2] = readGroup(s, n1);
        i = n2 - 1;
        out.push(
          <span key={`${keyPrefix}-${k++}`} className="math-frac" aria-label={`${num} over ${den}`}>
            <span className="math-frac-num">{renderFragment(num, `${keyPrefix}n${k}`)}</span>
            <span className="math-frac-den">{renderFragment(den, `${keyPrefix}d${k}`)}</span>
          </span>,
        );
      } else if (cmd === "sqrt") {
        flush();
        let idx = i + 1, root = "";
        if (s[idx] === "[") { const end = s.indexOf("]", idx); if (end > -1) { root = s.slice(idx + 1, end); idx = end + 1; } }
        const [body, next] = readGroup(s, idx);
        i = next - 1;
        out.push(<span key={`${keyPrefix}-${k++}`} className="math-sqrt">√{root && <sup>{renderFragment(root, `${keyPrefix}r${k}`)}</sup>}<span className="math-sqrt-body">{renderFragment(body, `${keyPrefix}s${k}`)}</span></span>);
      } else if (cmd === "text" || cmd === "mathrm" || cmd === "mathbf" || cmd === "mathit" || cmd === "operatorname") {
        const [body, next] = readGroup(s, i + 1);
        i = next - 1;
        buf += body;
      } else if (cmd === "overline" || cmd === "underline" || cmd === "hat" || cmd === "bar" || cmd === "vec") {
        flush();
        const [body, next] = readGroup(s, i + 1);
        i = next - 1;
        const deco = cmd === "underline" ? "underline" : "overline";
        out.push(<span key={`${keyPrefix}-${k++}`} style={{ textDecoration: deco }}>{renderFragment(body, `${keyPrefix}o${k}`)}</span>);
      } else if (cmd in COMMANDS) {
        buf += COMMANDS[cmd];
      } else if (cmd.length === 1) {
        buf += cmd === "," || cmd === ";" || cmd === ":" || cmd === "!" ? " " : cmd;
      } else {
        buf += cmd; // unknown command: show name, drop backslash
      }
    } else if (c === "^" || c === "_") {
      flush();
      const [body, next] = s[i + 1] === "{" ? readGroup(s, i + 1) : [s[i + 1] ?? "", i + 2] as [string, number];
      i = next - 1;
      const Tag = c === "^" ? "sup" : "sub";
      out.push(<Tag key={`${keyPrefix}-${k++}`} className="math-script">{renderFragment(body, `${keyPrefix}p${k}`)}</Tag>);
    } else if (c === "{" || c === "}") {
      // stray grouping braces: drop
    } else if (c === "*") {
      // markdown bold/italic markers from AI text
      if (s[i + 1] === "*") i++;
    } else if (c === "`") {
      // stray code ticks
    } else {
      buf += c;
    }
  }
  flush();
  return out;
}

/** Plain (non-delimited) text: still fix x^2, H_2O, sqrt(x), \commands, a/b stays. */
function renderPlain(s: string, keyPrefix: string): React.ReactNode[] {
  // Only run fragment parser if it contains math-ish markers, else raw.
  if (!/[\\^_]/.test(s) && !/\bsqrt\s*\(/.test(s)) return [s.replace(/\*\*/g, "")];
  const withSqrt = s.replace(/\bsqrt\s*\(([^()]*)\)/g, "\\sqrt{$1}");
  return renderFragment(withSqrt, keyPrefix);
}

/**
 * Renders AI-generated text with math: $...$, $$...$$, \(...\), \[...\],
 * \frac, \sqrt, super/subscripts, Greek/symbols; stray $ and ** stripped.
 */
function MathTextInner({ text, className }: { text?: string | null; className?: string }) {
  if (!text) return null;
  const s = String(text);
  const parts: React.ReactNode[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(s))) {
    const inner = m[1] ?? m[2] ?? m[3] ?? m[4] ?? "";
    const isDollar = m[4] !== undefined;
    // Currency guard: "$5 and $10" — require math signal inside single-$ spans
    if (isDollar && !/[\\^_=<>+\-*/()a-zA-Z]/.test(inner.replace(/^[\d.,\s]+$/, "")) && /^[\d.,\s]+$/.test(inner)) continue;
    if (m.index > last) parts.push(...renderPlain(s.slice(last, m.index), `t${k}`));
    const display = m[1] !== undefined || m[2] !== undefined;
    parts.push(
      <span key={`m${k++}`} className={display ? "math-display" : "math-inline"}>
        {renderFragment(inner, `m${k}`)}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push(...renderPlain(s.slice(last), `t${k}`));
  // Strip any stray unpaired $
  const cleaned = parts.map((p) => (typeof p === "string" ? p.replace(/\$/g, "") : p));
  return <span className={className}>{cleaned}</span>;
}

export const MathText = memo(MathTextInner);
