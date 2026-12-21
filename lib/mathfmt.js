// Turns the maths the AI writes in LaTeX (\frac{12}{60}, \text{V}, \times, ^{-6} ...) into something a student can read.
// html() gives stacked fractions, roots, powers and subscripts for the AI page; plain() gives ordinary text (12/60, √, ², π) for Telegram and the small panel.
// make() is also sent to the browser as source, so it must stay self-contained.
function make() {
  var SYM = { times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', approx: '≈', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', infty: '∞', pi: 'π', Omega: 'Ω', omega: 'ω', mu: 'μ', theta: 'θ', Theta: 'Θ', phi: 'φ', varphi: 'φ', Phi: 'Φ', psi: 'ψ', Psi: 'Ψ', alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', varepsilon: 'ε', lambda: 'λ', Lambda: 'Λ', sigma: 'σ', Sigma: 'Σ', rho: 'ρ', tau: 'τ', eta: 'η', kappa: 'κ', nu: 'ν', xi: 'ξ', zeta: 'ζ', chi: 'χ', Pi: 'Π', sum: 'Σ', prod: 'Π', int: '∫', partial: '∂', nabla: '∇', rightarrow: '→', to: '→', leftarrow: '←', Rightarrow: '⇒', Leftrightarrow: '⇔', leftrightarrow: '↔', implies: '⇒', degree: '°', circ: '°', therefore: '∴', because: '∵', ldots: '…', dots: '…', cdots: '⋯', angle: '∠', perp: '⊥', parallel: '∥', propto: '∝', in: '∈', cup: '∪', cap: '∩', subset: '⊂', forall: '∀', exists: '∃', equiv: '≡', sim: '∼', ll: '≪', gg: '≫', prime: '′', hbar: 'ħ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', emptyset: '∅', neg: '¬', land: '∧', lor: '∨', oplus: '⊕', otimes: '⊗', star: '⋆', ast: '*', quad: ' ', qquad: '  ', ',': '\u2009', ';': ' ', ':': ' ', '!': '', ' ': ' ', '%': '%', '$': '$', '&': '&', '_': '_', '{': '{', '}': '}', '#': '#', '|': '‖', '\\': '\n' };
  var FUNC = { sin: 1, cos: 1, tan: 1, cot: 1, sec: 1, csc: 1, arcsin: 1, arccos: 1, arctan: 1, sinh: 1, cosh: 1, tanh: 1, ln: 1, log: 1, exp: 1, lim: 1, max: 1, min: 1, det: 1, deg: 1, gcd: 1, mod: 1, arg: 1, dim: 1 };
  var KEEP = { text: 1, mathrm: 1, mathbf: 1, mathit: 1, mathcal: 1, operatorname: 1, textbf: 1, textit: 1, mbox: 1, boldsymbol: 1, bf: 1, rm: 1, displaystyle: 1, textstyle: 1 };
  var DROP = { left: 1, right: 1, big: 1, Big: 1, bigg: 1, Bigg: 1, limits: 1, nolimits: 1 };
  var SUPM = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
  var SUBM = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
  var ACC = { vec: '⃗', hat: '̂', bar: '̄', dot: '̇', ddot: '̈', tilde: '̃' };
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // ---- LaTeX text -> small tree ----
  function parse(s) {
    s = String(s).replace(/([\d}])\s*\\(text|mathrm)\s*\{/g, '$1\\,\\$2{').replace(/(\d)\s*\\(Omega|mu|degree)\b/g, '$1\\,\\$2');
    var i = 0;
    function group() { // after a "{"
      var out = seq('}'); if (s.charAt(i) === '}') i++; return out;
    }
    function arg() { // one argument: a {group} or a single character / command
      while (s.charAt(i) === ' ') i++;
      if (s.charAt(i) === '{') { i++; return group(); }
      if (s.charAt(i) === '\\') { var n = command(); return n ? [n] : []; }
      if (i < s.length) return [{ t: 'txt', v: s.charAt(i++) }];
      return [];
    }
    function command() {
      i++; var m = /^[A-Za-z]+/.exec(s.slice(i)), name;
      if (m) { name = m[0]; i += name.length; } else { name = s.charAt(i++); }
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { var a = arg(), b = arg(); return { t: 'frac', a: a, b: b }; }
      if (name === 'sqrt') { var idx = null; if (s.charAt(i) === '[') { var j = s.indexOf(']', i); if (j > 0) { idx = s.slice(i + 1, j); i = j + 1; } } return { t: 'sqrt', a: arg(), n: idx }; }
      if (name === 'overline') return { t: 'over', a: arg() };
      if (ACC[name]) return { t: 'acc', a: arg(), c: ACC[name] };
      if (name === 'binom') { var p = arg(), q = arg(); return { t: 'grp', a: [{ t: 'txt', v: '(' }, { t: 'frac', a: p, b: q, nobar: 1 }, { t: 'txt', v: ')' }] }; }
      if (KEEP[name]) return { t: 'up', a: arg() };
      if (DROP[name]) { if (s.charAt(i) === '.') i++; return { t: 'txt', v: '' }; }
      if (name === 'begin' || name === 'end') { arg(); return { t: 'txt', v: '' }; }
      if (FUNC[name]) return { t: 'fn', v: name };
      if (Object.prototype.hasOwnProperty.call(SYM, name)) return { t: 'txt', v: SYM[name] };
      return { t: 'txt', v: name };
    }
    function seq(stop) {
      var out = [];
      while (i < s.length && s.charAt(i) !== stop) {
        var c = s.charAt(i);
        if (c === '\\') { var n = command(); if (n) out.push(n); }
        else if (c === '{') { i++; out.push({ t: 'grp', a: group() }); }
        else if (c === '^' || c === '_') { i++; var a = arg(); var last = out[out.length - 1]; if (last && (last.t === 'sup' || last.t === 'sub') && last.k !== c) { last.k2 = c; last.b = a; } else out.push({ t: c === '^' ? 'sup' : 'sub', k: c, a: a }); }
        else if (c === '&') { i++; out.push({ t: 'txt', v: '  ' }); }
        else if (c === '~') { i++; out.push({ t: 'txt', v: ' ' }); }
        else { i++; out.push({ t: 'txt', v: c }); }
      }
      return out;
    }
    return seq(null);
  }

  // ---- tree -> HTML ----
  function h(nodes) { return nodes.map(hn).join(''); }
  function hn(n) {
    switch (n.t) {
      case 'txt': return n.v === '\n' ? '<br>' : esc(n.v);
      case 'grp': return h(n.a);
      case 'up': return '<span class="mup">' + h(n.a) + '</span>';
      case 'fn': return '<span class="mup">' + n.v + '</span>';
      case 'frac': return '<span class="mf"><span class="mn">' + h(n.a) + '</span><span class="md' + (n.nobar ? ' nb' : '') + '">' + h(n.b) + '</span></span>';
      case 'sqrt': return (n.n ? '<sup class="mrt">' + esc(n.n) + '</sup>' : '') + '<span class="msq">√<span class="mr">' + h(n.a) + '</span></span>';
      case 'over': return '<span class="mov">' + h(n.a) + '</span>';
      case 'acc': return h(n.a) + n.c;
      case 'sup': case 'sub': { var r = '<' + (n.t === 'sup' ? 'sup' : 'sub') + '>' + h(n.a) + '</' + (n.t === 'sup' ? 'sup' : 'sub') + '>'; if (n.b) { var t2 = n.k2 === '^' ? 'sup' : 'sub'; r += '<' + t2 + '>' + h(n.b) + '</' + t2 + '>'; } return r; }
    }
    return '';
  }

  // ---- tree -> plain text ----
  function flat(nodes) { return p(nodes); }
  function simple(str) { return /^[\w.,°%×·\-+−Ω-ωπ ]*$/.test(str) && !/ /.test(str.trim()) ; }
  function mapAll(str, M) { var o = ''; for (var k = 0; k < str.length; k++) { var ch = str.charAt(k); if (!M[ch]) return null; o += M[ch]; } return o; }
  function p(nodes) { return nodes.map(pn).join(''); }
  function pn(n) {
    switch (n.t) {
      case 'txt': return n.v;
      case 'grp': case 'up': return p(n.a);
      case 'fn': return n.v;
      case 'frac': { var a = p(n.a), b = p(n.b); return (simple(a) ? a : '(' + a + ')') + '/' + (simple(b) ? b : '(' + b + ')'); }
      case 'sqrt': { var x = p(n.a); return (n.n ? n.n : '') + '√' + (simple(x) ? x : '(' + x + ')'); }
      case 'over': return p(n.a) + '̅';
      case 'acc': return p(n.a) + n.c;
      case 'sup': case 'sub': {
        var one = function (kind, nodes) { var t = p(nodes), m = mapAll(t, kind === 'sup' ? SUPM : SUBM); return m !== null && t ? m : (kind === 'sup' ? '^' : '_') + (/^[\w.]+$/.test(t) ? t : '(' + t + ')'); };
        return one(n.t, n.a) + (n.b ? one(n.k2 === '^' ? 'sup' : 'sub', n.b) : '');
      }
    }
    return '';
  }

  // ---- find the maths inside a piece of ordinary text ----
  function looksMath(x) { return /[\\^_{}=]/.test(x) || /^\s*[A-Za-z]\s*$/.test(x); }
  // Replaces each formula with a marker and returns the text plus a function that puts the converted formulas back.
  function protect(text, mode) {
    var spans = [];
    var keep = function (tex) { spans.push(tex); return '\u0001' + (spans.length - 1) + '\u0002'; };
    var t = String(text)
      .replace(/\$\$([\s\S]+?)\$\$/g, function (_, x) { return '\n' + keep(x) + '\n'; })
      .replace(/\\\[([\s\S]+?)\\\]/g, function (_, x) { return '\n' + keep(x) + '\n'; })
      .replace(/\\\(([\s\S]+?)\\\)/g, function (_, x) { return keep(x); })
      .replace(/\$([^$\n]+?)\$/g, function (m, x) { return looksMath(x) ? keep(x) : m; })
      .replace(/\\[A-Za-z]+(?:\s*\{(?:[^{}]|\{[^{}]*\})*\})*(?:\s*[\^_](?:\{(?:[^{}]|\{[^{}]*\})*\}|[A-Za-z0-9]))*/g, function (m) { return keep(m); });
    return {
      text: t,
      back: function (s) {
        return String(s).replace(/\u0001(\d+)\u0002/g, function (_, k) {
          var tree = parse(spans[Number(k)]);
          return mode === 'plain' ? p(tree).replace(/\s+/g, ' ').trim() : '<span class="mx">' + h(tree) + '</span>';
        });
      }
    };
  }
  function plain(text) { var q = protect(text, 'plain'); return q.back(q.text); }
  function html(text) { var q = protect(text, 'html'); return q.back(esc(q.text)); }
  return { protect: protect, plain: plain, html: html };
}
module.exports = make();
module.exports.clientSrc = '(' + make.toString() + ')()';
module.exports.css = '.mx{font-family:"Cambria Math","STIX Two Math","Times New Roman",serif;font-size:1.06em}.mup{font-style:normal}.mf{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;margin:0 .18em;line-height:1.25}.mn{padding:0 .25em;border-bottom:1.5px solid currentColor}.md{padding:0 .25em}.md.nb{}.msq{white-space:nowrap}.msq .mr{border-top:1.5px solid currentColor;padding:0 .15em;margin-left:1px}.mrt{font-size:.7em}.mov{border-top:1.5px solid currentColor}.mx sup,.mx sub{font-size:.72em;line-height:0}';
