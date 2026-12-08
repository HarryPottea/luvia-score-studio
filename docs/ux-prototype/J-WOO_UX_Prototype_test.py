from playwright.sync_api import sync_playwright
from pathlib import Path
import json,math,hashlib,os,sys
P=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).with_name('J-WOO_UX_Prototype_v1.html')).resolve()
OUT=Path(sys.argv[2] if len(sys.argv)>2 else P.parent);OUT.mkdir(parents=True,exist_ok=True)
print('SOURCE_SHA256',hashlib.sha256(P.read_bytes()).hexdigest())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('J_WOO_CHROMIUM') or None,headless=True,args=['--no-sandbox'])
 p=b.new_page(viewport={'width':1366,'height':768});errors=[];network=[];p.on('pageerror',lambda e:errors.append(str(e)));p.on('request',lambda r:network.append(r.url));p.set_content(P.read_text());p.wait_for_timeout(200)
 s=p.locator('#timeline'); print('start',s.get_attribute('data-scale'),s.get_attribute('data-row'),s.get_attribute('data-cursor'),errors)
 def attr(k):return s.get_attribute('data-'+k)
 def notes(kind='audio'):return json.loads(attr(kind))
 def note(id='n5',kind='audio'):return next(x for x in notes(kind) if x['id']==id)
 def pos(id='n5',hit='body',frac=.55):
  box=s.locator(f'[data-note-id="{id}"] [data-hit="{hit}"]').bounding_box(); assert box, (id,hit);return box['x']+box['width']*frac,box['y']+box['height']/2
 def drag(a,b,steps=5):p.mouse.move(*a);p.mouse.down();p.mouse.move(*b,steps=steps);p.mouse.up()
 def ck(label,c):assert c,label;print('PASS',label,flush=True)
 p.screenshot(path=str(OUT/'J-WOO_UX_Prototype_v1_1366.png'))
 init=s.evaluate('(e)=>{window.originalCanvas=e;return true}')
 v=(attr('pan'),attr('top-pitch'),attr('cursor'),attr('selected'))
 p.locator('button[data-target=plan]').click();p.locator('#details').click();p.wait_for_timeout(100);p.locator('#closePanel').click();p.locator('button[data-target=audio]').click();ck('P01 persistent canvas and state',s.evaluate('(e)=>e===window.originalCanvas') and v==(attr('pan'),attr('top-pitch'),attr('cursor'),attr('selected')))
 n=note();r=float(attr('row'));a=pos();p.mouse.move(*a);p.mouse.down();p.mouse.move(a[0],a[1]-r*2,steps=4);ck('P02 visible drag preview before commit',attr('preview')=='true' and note()==n and abs(float(s.locator('[data-note-id=n5]').get_attribute('data-pitch'))-n['pitch']-2)<.11);p.mouse.up();ck('P02 pitch drag',abs(note()['pitch']-n['pitch']-2)<.11)
 p.locator('#undo').click();ck('P02 undo',note()==n);p.locator('#redo').click();ck('P02 redo',abs(note()['pitch']-n['pitch']-2)<.11);p.locator('#undo').click()
 a=pos();sc=float(attr('scale'));drag(a,(a[0]+sc*.4,a[1]));ck('P02 horizontal drag',abs(note()['start']-n['start']-.4)<.011)
 p.locator('#undo').click();a=pos(hit='right');drag(a,(a[0]+sc*.3,a[1]));ck('P02 right edge',abs(note()['len']-n['len']-.3)<.011);p.locator('#undo').click();a=pos(hit='left');drag(a,(a[0]+sc*.2,a[1]));ck('P02 left edge',abs(note()['start']-n['start']-.2)<.011 and abs(note()['len']-n['len']+.2)<.011);p.locator('#undo').click()
 a=pos();p.mouse.move(*a);p.mouse.down();p.mouse.move(a[0],a[1]-r,steps=4);p.keyboard.press('Escape');p.mouse.up();ck('P02 Escape cancel',note()==n and attr('preview')=='false')
 # zoom pointer anchor at central note (within bounds)
 a=pos();bb=s.bounding_box();px=a[0]-bb['x'];py=a[1]-bb['y'];t0=float(attr('pan'))+(px-74)/float(attr('scale'));p0=float(attr('top-pitch'))-(py-38)/float(attr('row'));w0=float(s.locator('[data-note-id=n5]').get_attribute('data-width'));h0=float(s.locator('[data-note-id=n5]').get_attribute('data-height'));cursor0=attr('cursor');p.mouse.move(*a);p.keyboard.down('Control');p.mouse.wheel(0,-720);p.keyboard.up('Control');p.wait_for_timeout(150);p.mouse.move(*a);p.keyboard.down('Alt');p.mouse.wheel(0,-380);p.keyboard.up('Alt');p.wait_for_timeout(150)
 w1=float(s.locator('[data-note-id=n5]').get_attribute('data-width'));h1=float(s.locator('[data-note-id=n5]').get_attribute('data-height'));t1=float(attr('pan'))+(px-74)/float(attr('scale'));p1=float(attr('top-pitch'))-(py-38)/float(attr('row'));ck('P03 zoom ratios',w1/w0>=4 and h1/h0>=2);ck('P03 pointer anchor and cursor',abs(t1-t0)*float(attr('scale'))<=2 and abs(p1-p0)*float(attr('row'))<=2 and attr('cursor')==cursor0);print('ratios',w1/w0,h1/h0)
 p.screenshot(path=str(OUT/'J-WOO_UX_Prototype_v1_zoom.png'))
 p.locator('#fit').click();p.locator('#fitSel').click();ck('P03 fit selection',float(attr('scale'))>sc and s.locator('[data-note-id=n5]').count()==1);p.locator('#fit').click()
 bb=s.bounding_box();sc=float(attr('scale'));start=(bb['x']+74+sc*4,bb['y']+9);end=(bb['x']+74+sc*9,bb['y']+bb['height']-25);p.mouse.move(*start);p.mouse.down();p.mouse.move(bb['x']+74+sc*6,bb['y']+70,steps=4);ck('P04 continuous scrub',abs(float(attr('cursor'))-6)*sc<=2);p.mouse.move(*end,steps=5);p.mouse.up();ck('P04 captured seek release',abs(float(attr('cursor'))-9)*sc<=2)
 p.locator('#play').click();p.wait_for_timeout(150);drag((bb['x']+74+sc*11,bb['y']+8),(bb['x']+74+sc*13,bb['y']+90));ck('P04 resume after seek',attr('playing')=='true' and abs(float(attr('cursor'))-13)<.2);p.locator('#play').click()
 # stale and re-generation; edit PLAN via inspector
 old=attr('audio');p.locator('button[data-target=plan]').click();p.locator('#details').click();p.locator('#lyric').fill('별빛');p.locator('#lyric').press('Tab');ck('P05 stale and preservation',attr('status')=='STALE' and attr('audio')==old);p.locator('#closePanel').click();p.locator('button[data-target=audio]').click();a=pos();drag(a,(a[0],a[1]-r));ck('P05 stale edit guard',attr('audio')==old);p.on('dialog',lambda d:d.accept());p.locator('#generate').click();ck('P05 regenerate and archive',attr('status')=='READY' and attr('archives')=='1' and note()['lyric']=='별빛')
 # split / merge actual simulated editing
 n=note();bb=s.bounding_box();sc=float(attr('scale'));p.mouse.click(bb['x']+74+sc*(n['start']+n['len']/2),bb['y']+9);p.locator('#split').click();ck('split',len(notes())==12 and len(attr('selected').split(','))==2);p.locator('#merge').click();ck('merge',len(notes())==11 and abs(note()['len']-n['len'])<.002)
 # actual dblclick
 a=pos();p.mouse.dblclick(*a);p.wait_for_timeout(100);ck('double click lyric',attr('target')=='plan' and p.locator('#details').get_attribute('aria-expanded')=='true' and p.locator('#lyric').evaluate('(e)=>document.activeElement===e'))
 p.locator('#closePanel').click();p.locator('button[data-target=audio]').click()
 # fixture curve, selection and viewport
 p.locator('[data-tool=curve]').click();a=pos();drag(a,(a[0]+20,a[1]-8));ck('fixture pitch target curve',len(note()['curve'])>1);p.locator('[data-tool=smart]').click();p.locator('#undo').click()
 p.keyboard.down('Shift');p.mouse.click(*pos('n6'));p.keyboard.up('Shift');ck('shift multi selection',set(attr('selected').split(','))=={'n5','n6'})
 p.locator('#fit').click();p.locator('#zxPlus').click();p.locator('#zxPlus').click();ov=p.locator('#overview').bounding_box();drag((ov['x']+ov['width']*.4,ov['y']+10),(ov['x']+ov['width']*.8,ov['y']+10));ck('overview pan',float(attr('pan'))>0);p.locator('#fit').click()
 p.locator('#loop').click();l=s.locator('[data-hit=loopA]').bounding_box();drag((l['x']+l['width']/2,l['y']+l['height']/2),(l['x']+l['width']/2+sc*.5,l['y']+l['height']/2));ck('loop handle independent of playhead',abs(float(attr('loop-a'))-5.5)*sc<2);p.locator('#loop').click()
 # Real playhead handle drag, not only ruler clicks
 bb=s.bounding_box();sc=float(attr('scale'));head=s.locator('path[data-hit=seek]').bounding_box();drag((head['x']+head['width']/2,head['y']+5),(bb['x']+74+sc*8.5,bb['y']+95));ck('P04 direct playhead handle',abs(float(attr('cursor'))-8.5)*sc<=2)
 # Real slider input and independent zoom axes
 p.locator('#zx').focus();r0=float(attr('row'));p.keyboard.press('End');ck('P03 time slider keyboard',float(attr('scale'))/sc>=7.9 and abs(float(attr('row'))-r0)<.001);p.locator('#fit').click();p.locator('#zy').focus();sc0=float(attr('scale'));p.keyboard.press('End');ck('P03 pitch slider keyboard',float(attr('row'))/r0>=3.99 and abs(float(attr('scale'))-sc0)<.001);p.locator('#fit').click()
 # Edit then change plan, preserve edited audio on regen and archive
 p.locator('button[data-target=audio]').click();p.locator('[data-tool=smart]').click();a=pos();drag(a,(a[0],a[1]-r));ck('P05 edited audio fixture',attr('audio-edited')=='true');edited=attr('audio');p.locator('button[data-target=plan]').click();a=pos();drag(a,(a[0],a[1]-r));ck('P05 preserve edited audio after plan edit',attr('status')=='STALE' and attr('audio')==edited);archives=int(attr('archives'));p.locator('#generate').click();ck('P05 explicit edited fixture archive',int(attr('archives'))==archives+1 and attr('audio-edited')=='false' and attr('status')=='READY')
 p.locator('#newPlan').click();ck('P05 before generation plan only',attr('status')=='NONE' and attr('target')=='plan' and notes()==[] and p.locator('button[data-target=audio]').is_disabled());view=(attr('pan'),attr('top-pitch'),attr('cursor'),attr('selected'));p.locator('#generate').click();ck('P01 same canvas through generation',s.evaluate('(e)=>e===window.originalCanvas') and view==(attr('pan'),attr('top-pitch'),attr('cursor'),attr('selected')) and attr('status')=='READY')
 # layout
 for w,h in [(1366,768),(1920,1080)]:
  p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(100)
  p.locator('#fit').click();p.locator('#details').click() if p.locator('#details').get_attribute('aria-expanded')=='true' else None
  dim=p.evaluate('''()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,buttons:[...document.querySelectorAll('.transport button,.tools button,.footer button')].map(e=>{let r=e.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom]})})''');ck(f'P06 {w}x{h} closed',dim['w']==w and dim['h']==h and all(0<=a<=b<=w and 0<=c<=d<=h for a,b,c,d in dim['buttons']));p.screenshot(path=str(OUT/f'J-WOO_UX_Prototype_v1_{w}.png'));p.locator('#details').click();p.wait_for_timeout(100);ck(f'P06 {w}x{h} open',p.locator('#inspector').is_visible() and p.evaluate('document.documentElement.scrollHeight')==h);p.screenshot(path=str(OUT/f'J-WOO_UX_Prototype_v1_{w}_panel.png'));p.locator('#closePanel').click()
 ck('P07 no external network / errors',not errors and all(u.startswith('file:') for u in network));b.close()
