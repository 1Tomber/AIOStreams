#!/usr/bin/env python3
"""Writes the c38 start screen into index.html, between its c38-splash markers, and arrived.svg.

The wordmark of c38's design system: the empty frame, as Android's own start screen shows it, then letters drop in
one after the other as random signs and keep shuffling until the page is ready. Then c, 3, 8 lock, a soft glow comes
and the wordmark moves to the sign-in's logo (lib/splash.ts), where arrived.svg stands: the same wordmark, still.
While it loads only transform and opacity animate; the glow and the colour flash wait until then.

    python make_splash.py <path to the c38 repo>
"""
import base64
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
DESIGN = pathlib.Path(sys.argv[1]) / "media/status-stream/engine/design"
font = base64.b64encode((DESIGN / "fonts/IBMPlexMono-SemiBold-latin.woff2").read_bytes()).decode()

WM = """        box-sizing: border-box;
        display: inline-flex;
        align-items: baseline;
        width: 2.16em;
        height: 1.242em;
        padding: calc((1.242em - 0.12em - 1em) / 2) 0 0 0.18em;
        border: 0.06em solid #ffa630;
        color: #ffa630;
"""

STYLE = """      @font-face {
        font-family: 'c38 mono';
        src: url('data:font/woff2;base64,FONT') format('woff2');
        font-weight: 600;
      }
      .splash-logo { display: grid; place-items: center; }
      .splash-logo > * { grid-area: 1 / 1; }
      .wm-glow {
        width: calc(var(--splash-size, 288px) * 0.9);
        height: calc(var(--splash-size, 288px) * 0.55);
        background: radial-gradient(closest-side, #ffa6302e, #ffa63012 55%, transparent);
        opacity: 0;
        transition: opacity 0.5s ease-out;
      }
      .wm-done ~ .wm-glow { opacity: 1; }
      /* Sized as res/drawable/splash_logo.xml draws it, so the first frame sits on Android's own. */
      .wm {
WM        font: 600 calc(var(--splash-size, 288px) * 0.26667) / 1 'c38 mono', ui-monospace, monospace;
      }
      .wm-ch { display: inline-block; position: relative; width: 0.56em; height: 1em; overflow: hidden; }
      .wm-fall, .wm-strip { display: block; }
      /* One letter high, so that its drop moves a window, not the column of signs in it. */
      .wm-fall { height: 1em; overflow: hidden; }
      .wm-strip > span { display: block; height: 1em; line-height: 1em; color: #aba391; }
      .wm-run .wm-fall { animation: wm-drop 0.4s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
      .wm-run .wm-ch:nth-child(1) .wm-fall { animation-delay: 0.15s; }
      .wm-run .wm-ch:nth-child(2) .wm-fall { animation-delay: 0.4s; }
      .wm-run .wm-ch:nth-child(3) .wm-fall { animation-delay: 0.65s; }
      .wm-run .wm-strip { animation: wm-shuffle 1.1s steps(12) infinite; }
      .wm-run .wm-ch:nth-child(2) .wm-strip { animation-duration: 1.3s; }
      .wm-run .wm-ch:nth-child(3) .wm-strip { animation-duration: 1.2s; }
      /* The reveal: started once by c38Reveal, timed by the delays, so a busy page can't bunch the letters up.
         Only transform and opacity animate, which the graphics side runs by itself. */
      .wm-land { position: absolute; inset: 0; display: block; transform: translateY(-1.1em); }
      .wm-land b, .wm-land i { position: absolute; inset: 0; display: block; height: 1em; line-height: 1em; font: inherit; }
      .wm-land b { color: #ffa630; }
      .wm-land i { color: #fff1d9; opacity: 0; }
      .wm-reveal .wm-fall { animation: wm-out 0.18s ease-in var(--wm-at) both !important; }
      .wm-reveal .wm-land { animation: wm-land 0.18s ease-out var(--wm-at) both; }
      .wm-reveal .wm-land i { animation: wm-flash 0.5s ease-out calc(var(--wm-at) + 0.1s) both; }
      .wm .wm-ch { --wm-at: 0s; }
      .wm .wm-ch:nth-child(2) { --wm-at: 0.18s; }
      .wm .wm-ch:nth-child(3) { --wm-at: 0.36s; }
      .wm-still .wm-fall { display: none; }
      .wm-still .wm-land { transform: none; }
      @keyframes wm-drop { from { transform: translateY(-1.3em); } to { transform: none; } }
      @keyframes wm-out { from { transform: none; } to { transform: translateY(1.1em); } }
      @keyframes wm-land { from { transform: translateY(-1.1em); } to { transform: none; } }
      @keyframes wm-shuffle { to { transform: translateY(-12em); } }
      @keyframes wm-flash { from { opacity: 1; } to { opacity: 0; } }
""".replace("FONT", font).replace("WM        font", WM + "        font")

MARKUP = """        <span class="wm">
          <span class="wm-ch"><span class="wm-fall"><span class="wm-strip"></span></span><span class="wm-land"><b>c</b><i>c</i></span></span>
          <span class="wm-ch"><span class="wm-fall"><span class="wm-strip"></span></span><span class="wm-land"><b>3</b><i>3</i></span></span>
          <span class="wm-ch"><span class="wm-fall"><span class="wm-strip"></span></span><span class="wm-land"><b>8</b><i>8</i></span></span>
        </span>
        <span class="wm-glow"></span>
"""

SCRIPT = """        // The letters drop into the empty frame and shuffle until lib/splash.ts asks for the reveal.
        (function () {
          var word = document.querySelector('#splash .wm');
          var POOL = '0123456789abcdefhkrxz#%&*+=?';
          var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
          var started = Date.now();
          function set(ch, signs) {
            var strip = ch.querySelector('.wm-strip');
            strip.textContent = '';
            signs.forEach(function (sign) {
              var span = document.createElement('span');
              span.textContent = sign;
              strip.appendChild(span);
            });
          }
          [].forEach.call(word.children, function (ch) {
            var row = [];
            for (var k = 0; k < 12; k++) row.push(POOL.charAt(Math.floor(Math.random() * POOL.length)));
            row.push(row[0]);
            set(ch, row);
          });
          if (!still) word.classList.add('wm-run');
          window.c38Reveal = function () {
            // Not before the letters have dropped in.
            var wait = still ? 0 : Math.max(0, 1100 - (Date.now() - started));
            return new Promise(function (done) {
              setTimeout(function () {
                word.classList.add(still ? 'wm-still' : 'wm-reveal');
                setTimeout(function () {
                  word.classList.add('wm-done');
                  done();
                }, still ? 0 : 2 * 180 + 300);
              }, wait);
            });
          };
          if (still) window.c38Reveal();
        })();
"""

# The still wordmark for the sign-in's logo box (21rem x 15.5rem in the server's CSS): the same one, its frame 100 wide.
ARRIVED = """<svg xmlns="http://www.w3.org/2000/svg" width="216" height="160" viewBox="0 0 216 160"><title>c38</title><foreignObject x="0" y="0" width="216" height="160"><div xmlns="http://www.w3.org/1999/xhtml" style="width:216px;height:160px;display:grid;place-items:center"><style><![CDATA[
@font-face { font-family: 'c38 mono'; src: url('data:font/woff2;base64,FONT') format('woff2'); font-weight: 600; }
.wm {
WM        font: 600 46.296px / 1 'c38 mono', monospace;
}
.wm > span { display: inline-block; width: 0.56em; height: 1em; overflow: hidden; }
]]></style><span class="wm"><span>c</span><span>3</span><span>8</span></span></div></foreignObject></svg>
""".replace("FONT", font).replace("WM        font", WM + "        font")


def block(text, name, body):
    marks = f"<!-- c38-{name} -->", f"<!-- /c38-{name} -->"
    return re.sub(re.escape(marks[0]) + ".*?" + re.escape(marks[1]), lambda _: f"{marks[0]}\n{body}      {marks[1]}",
                  text, flags=re.S)


(HERE / "arrived.svg").write_text(ARRIVED, encoding="utf-8", newline="\n")
page = HERE.parent / "index.html"
text = page.read_text(encoding="utf-8")
assert "<!-- c38-markup -->" in text and "<!-- c38-style -->" in text and "/* c38-script */" in text
text = block(text, "style", "      <style>\n" + STYLE + "      </style>\n")
text = block(text, "markup", MARKUP)
text = re.sub(r"/\* c38-script \*/.*?/\* /c38-script \*/", lambda _: "/* c38-script */\n" + SCRIPT + "        /* /c38-script */",
              text, flags=re.S)
page.write_text(text, encoding="utf-8", newline="\n")
print("wrote", page, len(text), "bytes")
