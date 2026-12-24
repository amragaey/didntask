"""Builds the README graphics. Needs Google Chrome. Run: python3 assets/src/build.py"""
import pathlib, subprocess, concurrent.futures as cf, os, tempfile
S = pathlib.Path(__file__).parent; A = S.parent
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
def cat(ink, paper, hot="#e8431f"):
    box = lambda x, fill, mark: f'<rect x="{x}" y="222" width="76" height="76" rx="9" fill="{fill}" stroke="{ink}" stroke-width="10"/><path d="M{x+38} 242 V278 M{x+20} 260 H{x+56}" stroke="{mark}" stroke-width="11"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 590 420" role="img" aria-label="A cat giving the side-eye while pushing a red box you did not ask for off the table">
<g transform="translate(84 4) scale(.86)"><g stroke="{ink}" stroke-linecap="round" stroke-linejoin="round">
<path fill="{paper}" stroke-width="13" d="M74 214 C66 160 62 92 71 34 C73 24 83 22 91 30 C112 50 132 72 150 95 C194 83 246 82 290 94 C308 70 329 47 351 28 C359 21 369 25 370 35 C377 92 374 158 366 212 C371 286 312 342 221 343 C128 344 70 288 74 214 Z"/>
<path fill="{ink}" stroke-width="5" d="M91 62 C104 76 115 90 126 104 C114 111 104 120 95 131 C91 108 90 84 91 62 Z M350 60 C338 74 327 88 316 103 C328 110 338 119 346 130 C350 107 351 83 350 60 Z"/>
<path fill="{paper}" stroke-width="10" d="M108 196 C132 191 164 192 194 199 C195 226 178 243 152 243 C126 243 107 224 108 196 Z M247 199 C277 191 309 190 334 195 C335 223 317 243 291 243 C265 243 247 226 247 199 Z"/>
<path stroke-width="17" fill="none" d="M99 193 C130 187 166 189 201 199 M240 199 C276 188 312 186 343 192"/>
<path stroke-width="14" fill="none" d="M112 160 C136 154 162 157 188 168 M252 147 C276 129 306 126 331 137"/>
<path fill="{ink}" stroke-width="4" d="M209 266 C217 263 226 263 233 266 C231 274 226 279 221 280 C215 279 211 274 209 266 Z"/>
<path fill="none" stroke-width="9" d="M184 304 C205 299 236 299 262 296"/>
<path fill="none" stroke-width="7" d="M92 262 L34 252 M94 281 L38 289 M349 262 L406 250 M347 281 L403 287"/>
</g><g fill="{ink}"><ellipse cx="176" cy="217" rx="15" ry="19"/><ellipse cx="316" cy="216" rx="15" ry="19"/></g>
<g fill="{paper}"><circle cx="181" cy="210" r="4.5"/><circle cx="321" cy="209" r="4.5"/></g></g>
<g stroke-linecap="round" stroke-linejoin="round" fill="none">
{box(16, paper, ink)}
<path fill="{paper}" stroke="{ink}" stroke-width="11" d="M302 302 C306 272 340 256 398 254 C424 253 440 262 440 279 C440 295 428 302 410 302 Z"/>
<path stroke="{ink}" stroke-width="7" d="M412 270 H424 M412 285 H424"/>
<g transform="rotate(27 458 298)">{box(447, hot, "#fffaf0")}</g>
<path stroke="{ink}" stroke-width="7" d="M550 196 C562 208 569 222 571 238 M518 356 V374 M546 350 V382"/>
<path stroke="{ink}" stroke-width="13" d="M8 305 H466 M52 311 V412 M422 311 V412"/>
</g></svg>'''
INK, PAPER, HOT, MUTE = "#17140f", "#f3ecdd", "#e8431f", "#756c5c"
(A/"logo.svg").write_text(cat(INK, "#ffffff")); (A/"logo-dark.svg").write_text(cat("#f3ecdd", "#17140f"))
CSS = f'''@import url("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,800&family=IBM+Plex+Mono:wght@400;600&display=block");
*{{box-sizing:border-box;margin:0}}html,body{{background:transparent}}body{{width:880px;color:{INK};font:400 15px/1.55 "IBM Plex Mono",monospace}}
.c{{background:{PAPER};border-radius:18px;padding:44px 48px;height:100vh;position:relative;overflow:hidden}}
h1{{font:800 58px/1 "Bricolage Grotesque";letter-spacing:-.035em}}h2{{font:800 38px/1.08 "Bricolage Grotesque";letter-spacing:-.03em;text-wrap:balance}}
.hot{{color:{HOT}}}.m{{color:{MUTE}}}.s{{font-size:13px}}.n{{font:800 64px/1 "Bricolage Grotesque";letter-spacing:-.04em}}pre{{font:inherit;white-space:pre}}b{{font-weight:600}}
.d{{background:{INK};color:{PAPER};border-radius:12px}}.d .m{{color:#a39a88}}.d .hot{{color:#ff7a55}}'''
P = {}
P["hero"] = (500, f'''<div class="c"><div style="width:470px"><h1>You asked for<br>one thing.</h1><h1 class="hot" style="margin-top:10px">It noticed<br>the other one.</h1>
<p style="margin-top:28px;font-size:16px">The request: add a currency to refunds.<br>The code: also stopped asking<br>for approval on refunds over $500.</p>
<p class="m s" style="margin-top:26px">didntask runs the old and new API side by side<br>and shows what changed that you never asked for.</p></div>
<div style="position:absolute;right:14px;bottom:-4px;width:425px">{cat(INK, "#fffaf0")}</div></div>''')
P["before-after"] = (665, '''<div class="c"><h2>The diff looks fine.<br>The refund <span class="hot">does not.</span></h2>
<p class="m s" style="margin:26px 0 8px">WHAT YOU REVIEW: 15 changed lines, these two among them</p>
<pre class="s" style="line-height:1.75">+ const APPROVAL_LIMITS = { EUR: 50000, GBP: 45000 };
+ const status = amountCents &gt; APPROVAL_LIMITS[currency] ? 'pending_approval' : 'approved';</pre>
<p class="m s" style="margin:28px 0 10px">WHAT DIDNTASK SHOWS (real output, shortened)</p>
<div class="d s" style="padding:24px 26px"><pre style="line-height:1.7"><span class="m">Task: "Add a currency field to refunds"</span>

<b class="hot">! 1 change your request doesn't mention</b>

  C1  3 requests      <b class="hot">status: pending_approval -&gt; approved</b>
                      also: new call to PAYMENTS_URL: POST
                      <span class="m">cause: src/server.ts:8, src/server.ts:23  [proven]</span>
  C2  7 requests      currency added (USD)
                      <span class="m">your request names this; the value was not judged</span>

  6 of 14 identical   <span class="m">for the requests that ran</span>
  5 areas not checked src/server.ts:23: 'pending_approval' never ran</pre></div>
<p class="m s" style="margin-top:18px">US dollars are missing from the table, so no dollar refund ever needs approval.</p></div>''')
P["evidence"] = (450, f'''<div class="c"><h2>Extra code usually <span class="hot">does something.</span></h2>
<div style="display:flex;gap:56px;margin-top:38px;align-items:flex-start"><div style="width:250px"><div class="n">11%</div><p style="margin-top:10px">of an AI agent's code was not needed for the task</p></div>
<div style="width:300px"><div class="n hot">89%</div><p style="margin-top:10px">of that unneeded code changed how the program behaves</p></div></div>
<div style="margin-top:36px;display:flex;height:30px;border-radius:6px;overflow:hidden;background:#d9cfba"><div style="width:9.8%;background:{HOT}"></div><div style="width:1.2%;background:{INK}"></div></div>
<p class="s" style="margin-top:10px"><span class="hot">&#9632;</span> not needed, changes behavior &nbsp; &#9632; not needed, no effect &nbsp; <span style="color:#b9ad94">&#9632;</span> needed</p>
<p class="m s" style="margin-top:22px">7,660 successful agent runs, 18 models; both figures from SWE-bench Verified. arXiv 2611.34875.<br>Developers' own patches were about as bad.</p></div>''')
rows = [("2 runs","18.5%",18.5),("3 runs","4.7%",4.7),("5 runs","0.2%",.2)]
P["noise"] = (468, f'''<div class="c"><h2>Compare naively and<br>it <span class="hot">cries wolf.</span></h2><p style="margin-top:16px">False alarms when nothing changed at all, by number of practice runs.</p>
<div style="margin-top:28px">''' + "".join(f'<div style="display:flex;align-items:center;height:42px"><span style="width:84px">{a}</span><div style="height:24px;width:{max(c*28,3):.0f}px;background:{HOT};border-radius:4px"></div><b style="margin-left:12px">{b}</b></div>' for a,b,c in rows) + f'''</div>
<p style="margin-top:24px;padding-top:22px;border-top:2px solid {INK}"><b>Match list items by ID instead: 0% at every setting.</b></p>
<p class="m s" style="margin-top:14px">Our refund test app. Resampled from 40 real runs. One small app, so expect other rates elsewhere.</p></div>''')
P["how"] = (470, f'''<div class="c"><h2>Run it. Don't guess.</h2><div style="margin-top:26px">''' + "".join(f'<div style="display:flex;gap:22px;padding:11px 0;border-top:1px solid #cfc4ad"><b class="hot" style="width:20px">{i}</b><b style="width:190px">{t}</b><span>{d}</span></div>' for i,(t,d) in enumerate([("Replay","Same requests, same starting data, old and new version."),("Compare","Responses, database writes, outgoing calls."),("Remove noise","Old against old first. What differs there is noise."),("Find the cause","Undo each edit alone. See which difference disappears."),("Match the request","Is the changed field named in your words? No model."),("Admit the gaps","List what never ran. Every time.")],1)) + '''</div><p class="m s" style="margin-top:18px">Whether something changed is decided by running code, never by a model.</p></div>''')
P["social-preview"] = (440, P["hero"][1].replace('class="c"', 'class="c" style="border-radius:0"').replace('<p class="m s" style="margin-top:26px">', '<p hidden>'))
def shot(k):
    h, body = P[k]; t = tempfile.mkdtemp(); f = pathlib.Path(t)/"p.html"; f.write_text(f"<!doctype html><meta charset=utf-8><style>{CSS}</style>{body}")
    subprocess.run([CHROME,"--headless=new","--disable-gpu","--hide-scrollbars",f"--user-data-dir={t}/u","--force-device-scale-factor=2","--default-background-color=00000000",f"--window-size=880,{h}","--virtual-time-budget=6000",f"--screenshot={A/k}.png",f.as_uri()],check=True,capture_output=True,timeout=50); return k
if __name__ == "__main__":
    with cf.ThreadPoolExecutor(3) as ex: print(*ex.map(shot, P))
