#!/usr/bin/env python3
"""Writes the c38 start screen into index.html, between its c38-splash markers.

The wordmark of c38's design system (media/status-stream/engine/design/c38.css in the c38 repo) as the sign-in
page deciphers it, once per start: random signs, a random three-letter word, then c38, which stays, with a soft
glow drifting slowly behind it (one layer, transform and opacity only). Only its roll, shiver, lock and glow: the noise, the beam and the power-on repaint on the main thread, which is busy while the page loads.

    python make_splash.py <path to the c38 repo>
"""
import base64
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
DESIGN = pathlib.Path(sys.argv[1]) / "media/status-stream/engine/design"
css = (DESIGN / "c38.css").read_text(encoding="utf-8")
PARTS = ("roll", "shiver", "lock", "glow")


def keyframes(name):
    start = css.index(f"@keyframes c38-{name} ")
    depth, i = 0, start
    while True:
        depth += {"{": 1, "}": -1}.get(css[i], 0)
        i += 1
        if depth == 0 and css[i - 1] == "}":
            break
    # Literal colours, so the glow can run off the main thread.
    return (css[start:i].replace("var(--flare-glow)", "#ffa630cc").replace("var(--glow)", "#ffa63052")
            .replace("var(--flare)", "#fff1d9"))


frames = "\n".join(keyframes(f"{p}{n}") for n in (1, 2, 3) for p in PARTS)
font = base64.b64encode((DESIGN / "fonts/IBMPlexMono-SemiBold-latin.woff2").read_bytes()).decode()
on = "\n".join(
    f"""      .wm-roll .wm-ch:nth-child({n}) {{ animation: c38-shiver{n} 2s 0.15s both, c38-glow{n} 2s 0.15s both, wm-show 0.01s 0.15s both; }}
      .wm-roll .wm-ch:nth-child({n}) .wm-strip {{ animation: c38-roll{n} 2s 0.15s both; }}
      .wm-roll .wm-ch:nth-child({n}) .wm-strip > span:last-child {{ animation: c38-lock{n} 2s 0.15s both; }}"""
    for n in (1, 2, 3))

STYLE = f"""      @font-face {{
        font-family: 'c38 mono';
        src: url('data:font/woff2;base64,{font}') format('woff2');
        font-weight: 600;
      }}
      .splash-logo {{ display: grid; place-items: center; }}
      .splash-logo > * {{ grid-area: 1 / 1; }}
      .wm-drift {{
        width: calc(var(--splash-size, 288px) * 0.9);
        height: calc(var(--splash-size, 288px) * 0.55);
        background: radial-gradient(closest-side, #ffa6302e, #ffa63012 55%, transparent);
        opacity: 0;
        will-change: transform, opacity;
      }}
      /* From the landing on: drifts from side to side, slowly. */
      .wm-roll + .wm-drift {{
        animation: wm-in 1.5s 1.65s ease-out forwards, wm-drift 9s 1.65s ease-in-out infinite alternate;
      }}
      /* Android's own start screen is the empty frame: so is the first moment here. */
      @keyframes wm-show {{ from {{ opacity: 0; }} to {{ opacity: 1; }} }}
      @keyframes wm-in {{ to {{ opacity: 1; }} }}
      @keyframes wm-drift {{ from {{ transform: translateX(-14%); }} to {{ transform: translateX(14%); }} }}
      /* Sized as res/drawable/splash_logo.xml draws it, so the first frame sits on Android's own. */
      .wm {{
        box-sizing: border-box;
        display: inline-flex;
        align-items: baseline;
        width: 2.16em;
        height: 1.242em;
        padding: calc((1.242em - 0.12em - 1em) / 2) 0 0 0.18em;
        border: 0.06em solid #ffa630;
        color: #ffa630;
        font: 600 calc(var(--splash-size, 288px) * 0.26667) / 1 'c38 mono', ui-monospace, monospace;
      }}
      .wm-ch {{
        display: inline-block;
        width: 0.56em;
        height: 1em;
        overflow: hidden;
        filter: drop-shadow(0 0 0.35em #ffa63052);
      }}
      .wm-strip {{ display: block; transform: translateY(-8em); }}
      .wm-strip > span {{ display: block; height: 1em; line-height: 1em; }}
      .wm-strip > span:not(:last-child) {{ color: #aba391; }}
      .wm-strip > span:nth-child(4) {{ color: #f0e8d6; }}
{on}
{frames}
"""

MARKUP = """        <span class="wm">
          <span class="wm-ch"><span class="wm-strip"><span>c</span></span></span>
          <span class="wm-ch"><span class="wm-strip"><span>3</span></span></span>
          <span class="wm-ch"><span class="wm-strip"><span>8</span></span></span>
        </span>
        <span class="wm-drift"></span>
"""

SCRIPT = """        // The wordmark once per start: the empty frame, new signs, a new word, then c38, which stays.
        (function () {
          var word = document.querySelector('#splash .wm');
          var POOL = '0123456789abcdefhkrxz#%&*+=<>?';
          var WORDS = 'lol wtf mfG omG brb afk btw hdl uPs tJa h\u00e4? 404 zzz'.split(' ');
          var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
          function fill() {
            var signs = WORDS[Math.floor(Math.random() * WORDS.length)];
            [].forEach.call(word.children, function (ch, i) {
              var strip = ch.firstElementChild;
              var letter = 'c38'.charAt(i);
              var row = [];
              var last = '';
              for (var k = 0; k < 8; k++) {
                if (k === 3) { row.push(signs.charAt(i)); last = signs.charAt(i); continue; }
                var x;
                do x = POOL.charAt(Math.floor(Math.random() * POOL.length));
                while (x === letter || x === last);
                row.push(x);
                last = x;
              }
              row.push(letter);
              strip.textContent = '';
              row.forEach(function (sign) {
                var span = document.createElement('span');
                span.textContent = sign;
                strip.appendChild(span);
              });
            });
          }
          if (still) {
            word.querySelectorAll('.wm-strip').forEach(function (s) { s.style.transform = 'none'; });
            return;
          }
          function roll() {
            if (!document.getElementById('splash')) return;
            fill();
            void word.offsetWidth;
            word.classList.add('wm-roll');
          }
          roll();
          // lib/splash.ts keeps the start screen until c38 has landed, counted from the first frame shown.
          window.c38Landed = new Promise(function (done) {
            setTimeout(done, 4000);
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                setTimeout(done, 1650);
              });
            });
          });
        })();
"""


def block(text, name, body):
    marks = f"<!-- c38-{name} -->", f"<!-- /c38-{name} -->"
    return re.sub(re.escape(marks[0]) + ".*?" + re.escape(marks[1]), lambda _: f"{marks[0]}\n{body}      {marks[1]}",
                  text, flags=re.S)


page = HERE.parent / "index.html"
text = page.read_text(encoding="utf-8")
assert "<!-- c38-markup -->" in text and "<!-- c38-style -->" in text and "/* c38-script */" in text
text = block(text, "style", "      <style>\n" + STYLE + "      </style>\n")
text = block(text, "markup", MARKUP)
text = re.sub(r"/\* c38-script \*/.*?/\* /c38-script \*/", lambda _: "/* c38-script */\n" + SCRIPT + "        /* /c38-script */",
              text, flags=re.S)
page.write_text(text, encoding="utf-8", newline="\n")
print("wrote", page, len(text), "bytes")
