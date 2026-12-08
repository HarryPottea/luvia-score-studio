import json, shutil
from pathlib import Path
import sys
html=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).with_name('J-WOO_UX_Prototype_v1_1.html')).read_text()
from playwright.sync_api import sync_playwright
import math
# Additional checks against the SHA-pinned fixture; real mouse and keyboard actions.
extra=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which("chromium"),headless=True,args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1366,"height":768})
    errors=[]; req=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:req.append(r.url))
    page.set_content(html)
    page.wait_for_timeout(200)
    svg=page.locator("#timeline")
    def a(k): return svg.get_attribute("data-"+k)
    def ns(kind="audio"): return json.loads(a(kind))
    def ck(name,cond):
        extra.append((name,bool(cond))); print(("PASS" if cond else "FAIL"),name)
    def pos(nid="n5",hit="body"):
        b=svg.locator(f'[data-note-id="{nid}"] [data-hit="{hit}"]').bounding_box()
        return b["x"]+b["width"]*.55,b["y"]+b["height"]/2
    def drag(x,y,xx,yy):
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(xx,yy,steps=12);page.mouse.up()
    b=svg.bounding_box(); sc=float(a("scale")); row=float(a("row"))
    # Regression: note edge at the exact playhead position has priority.
    n=next(n for n in ns() if n["id"]=="n5")
    page.mouse.click(b["x"]+74+sc*n["start"],b["y"]+8)
    c0=float(a("cursor"))
    ed=svg.locator('[data-note-id="n5"] [data-hit="left"]').bounding_box()
    xx=ed["x"]+1; yy=ed["y"]+ed["height"]/2
    drag(xx,yy,xx+sc*.2,yy)
    nn=next(n for n in ns() if n["id"]=="n5")
    ck("note edge wins hit test when overlapping playhead",abs(nn["start"]-n["start"]-.2)<.011 and abs(nn["len"]-n["len"]+.2)<.011 and abs(float(a("cursor"))-c0)<.001)
    page.locator("#undo").click()
    # The visible line remains draggable from a blank pitch lane.
    yblank=b["y"]+38+row*1.5
    xx=b["x"]+74+sc*float(a("cursor"))
    drag(xx,yblank,xx+sc*.5,yblank)
    ck("playhead line remains draggable outside blocks",abs(float(a("cursor"))-c0-.5)<.04)
    page.locator("#home").click()
    original=a("audio")
    x,y=pos(); drag(x,y,x,y-row)
    edited=a("audio")
    page.locator("#ab").click()
    ck("original A/B shows read-only original",a("audio")==edited and "읽기 전용" in page.locator("#status").inner_text())
    x,y=pos(); drag(x,y,x,y-row)
    ck("A/B original protected during drag",a("audio")==edited)
    page.locator("#ab").click()
    ck("A/B returns edited state",a("audio")==edited and edited!=original)
    page.locator("#undo").click()
    # Move playhead away: its intentional full-height hit zone was the initial drag origin.
    page.locator("#home").click()
    # Marquee from empty area over a bounded pair.
    x1,y1=pos("n5");x2,y2=pos("n6")
    n5=next(n for n in ns() if n["id"]=="n5");n6=next(n for n in ns() if n["id"]=="n6")
    l=b["x"]+74+sc*n5["start"]-3; r=b["x"]+74+sc*(n6["start"]+n6["len"])+3
    drag(l,min(y1,y2)-row*.75,r,max(y1,y2)+row*.75)
    ck("marquee selects two adjacent notes",set(a("selected").split(","))=={"n5","n6"})
    before={n["id"]:n["pitch"] for n in ns()}
    x,y=pos();drag(x,y,x,y-row)
    after={n["id"]:n["pitch"] for n in ns()}
    ck("multi-note drag applies equal pitch delta",all(abs(after[k]-before[k]-1)<.11 for k in ["n5","n6"]) and all(after[k]==before[k] for k in before if k not in ["n5","n6"]))
    page.locator("button[data-target=plan]").click();page.locator("[data-tool=input]").click()
    prev=len(ns("plan"))
    # Create a note in an unused higher pitch lane.
    drag(b["x"]+74+sc*1,b["y"]+38+row*1.5,b["x"]+74+sc*1.6,b["y"]+38+row*1.5)
    ck("new input note creation",len(ns("plan"))==prev+1 and a("status")=="STALE")
    page.locator("#undo").click()
    ck("new note undo",len(ns("plan"))==prev)
    # Simulated clock keyboard transport.
    page.locator("#fit").click();svg.focus()
    page.keyboard.press("Home");ck("Home resets playhead",float(a("cursor"))==0)
    page.keyboard.press("Space");page.wait_for_timeout(300)
    ck("Space starts simulated playback",a("playing")=="true" and float(a("cursor"))>.1)
    page.keyboard.press("Space");ck("Space pauses simulated playback",a("playing")=="false")
    page.locator("#loop").click()
    b=svg.bounding_box();sc=float(a("scale"));page.mouse.click(b["x"]+74+sc*14.85,b["y"]+8);svg.focus()
    page.keyboard.press("Space");page.wait_for_timeout(420);page.keyboard.press("Space")
    ck("simulated clock wraps within loop",5<=float(a("cursor"))<6)
    page.locator("#loop").click()
    page.locator("#wave").click();ck("waveform collapse control",page.locator("#wave").get_attribute("aria-pressed")=="false")
    page.locator("#wave").click()
    # actual wheel pan independent of zoom.
    page.locator("#zxPlus").click();page.locator("#zxPlus").click()
    x,y=pos();page.mouse.move(x,y);scale0=a("scale");pan0=float(a("pan"))
    page.keyboard.down("Shift");page.mouse.wheel(0,320);page.keyboard.up("Shift");page.wait_for_timeout(150)
    ck("Shift-wheel pans without changing scale",float(a("pan"))>pan0 and a("scale")==scale0)
    ck("no external requests or JS errors",not errors and not req)
    browser.close()
print("RESULT:",sum(ok for _,ok in extra),"/",len(extra))
assert all(ok for _,ok in extra), "Supplementary regression failed"
