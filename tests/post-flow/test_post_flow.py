"""End-to-end test of /post/ against the local stand-in (tests/post-flow/server.mjs).
Makes 12 test photos (big JPEG, small JPEG, PNG with see-through parts, a GIF, a tall one...), then:
save draft -> test email -> preview -> schedule -> cancel -> send now -> week appears on the site.
  python3 tests/post-flow/test_post_flow.py
"""
import json, os, re, subprocess, sys, time, urllib.request, urllib.error, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORK, PORT = '/tmp/postflow', 4317
BASE = f'http://localhost:{PORT}'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
ok = fail = 0

def check(name, cond, extra=''):
    global ok, fail
    if cond: ok += 1; print('  ok  ', name)
    else: fail += 1; print('  FAIL', name, extra)

def get(path):
    with urllib.request.urlopen(BASE + path) as r: return json.loads(r.read())

def photos(d):
    d.mkdir(parents=True, exist_ok=True)
    sizes = [(3000, 2000), (1000, 1500), (2400, 3600), (800, 533), (1600, 1600), (4000, 3000),
             (1200, 900), (500, 700), (2048, 1365), (1080, 1350), (3500, 1000), (640, 640)]
    out = []
    for i, (w, h) in enumerate(sizes, 1):
        im = Image.new('RGB', (w, h), ((i * 40) % 255, (i * 90) % 255, (i * 150) % 255))
        dr = ImageDraw.Draw(im); dr.rectangle([w // 4, h // 4, w * 3 // 4, h * 3 // 4], outline='white', width=max(4, w // 100))
        dr.text((20, 20), str(i), fill='white')
        if i == 3:   # a PNG with see-through corners
            im = im.convert('RGBA'); im.putpixel((0, 0), (0, 0, 0, 0)); f = d / f'{i:02d}.png'; im.save(f)
        elif i == 8:  # a small GIF
            f = d / f'{i:02d}.gif'; im.convert('P').save(f)
        else:
            f = d / f'{i:02d}.jpg'; im.save(f, quality=92)
        out.append(str(f))
    return out

srv = subprocess.Popen(['node', '--preserve-symlinks', str(ROOT / 'tests/post-flow/server.mjs'), WORK, str(PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
try:
    for _ in range(60):   # wait for the stand-in to be listening
        try: get('/__built'); break
        except urllib.error.URLError: time.sleep(.5)
    files = photos(Path('/tmp/postflow-photos'))
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = br.new_page(viewport={'width': 1280, 'height': 900})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(BASE + '/post/')
        check('locked without the password', pg.locator('#pw').count() == 1)
        pg.fill('#pw', 'pw'); pg.click('button[type=submit]'); pg.wait_for_selector('#publish')

        print('defaults')
        pg.wait_for_timeout(600)
        check('week defaults to 1', pg.input_value('#week') == '1', pg.input_value('#week'))
        check('year defaults to 2027', pg.input_value('#year') == '2027', pg.input_value('#year'))
        check('subject placeholder', pg.get_attribute('#subject', 'placeholder') == 'Week 1 2027')

        print('save a draft')
        pg.set_input_files('#pick', files)
        check('12 photos in', pg.text_content('#count') == '12 of 12', pg.text_content('#count'))
        pg.fill('#text', 'Hello again.\n\nThis week: [a link](https://example.com/x?a=1&b=2) and more.')
        check('publish enabled', pg.is_enabled('#publish'))
        pg.click('#publish')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.includes('The proof went to')", timeout=120000)
        check('saving sends the proof right away', 'The proof went to' in pg.inner_text('#issueStatus'), pg.inner_text('#issueStatus'))
        log = get('/__log')
        check('one commit: the draft', log['commits'] == ['Draft: Week 1, 2027'], log['commits'])
        meta = json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text())
        check('status draft', meta['status'] == 'draft')
        check('12 images', len(meta['images']) == 12)
        im1 = meta['images'][0]
        check('big photo: 2000 wide desktop copy', im1['w'] == 2000 and im1['l']['file'] == '01.jpg' and im1['m']['w'] == 1200, im1)
        check('grid copies sized', im1['g']['w'] == 240 and im1['g2']['w'] == 480, im1)
        check('tall photo grid fits its height', meta['images'][2]['g']['h'] == 240, meta['images'][2]['g'])
        check('small photo has no phone copy', 'm' not in meta['images'][3] and meta['images'][3]['w'] == 800)
        check('GIF kept as GIF', meta['images'][7]['file'] == '08.gif' and 'l' not in meta['images'][7])
        files_on_disk = sorted(os.listdir(Path(WORK) / 'issues/2027-w01'))
        check('every named file saved', all(f in files_on_disk for im in meta['images'] for f in [im['file'], im['g']['file'], im['g2']['file']] + ([im['m']['file']] if 'm' in im else [])))
        check('text saved', 'Hello again.' in (Path(WORK) / 'issues/2027-w01/text.txt').read_text())
        q = json.loads((Path(WORK) / 'issues/queue.json').read_text())
        check('queue lists the draft', q and q[0]['slug'] == '2027-w01' and q[0]['status'] == 'draft', q)
        e = log['emails'][-1] if log['emails'] else {}
        check('test email went to one fixed address only', isinstance(e.get('to'), list) and len(e['to']) == 1 and e['to'][0].endswith('@gmail.com'), e.get('to'))
        check('proof subject names the send time', e.get('subject', '').startswith('[Proof] Week 1 2027 · goes out Sat') and '11:00' in e.get('subject', ''), e.get('subject'))
        check('proof header line', 'Scheduled to go out Saturday' in e.get('html', '') and 'Proof · only you get this' in e.get('html', ''))
        check('proof has the approve button', 'Approve and schedule' in e.get('html', '') and '/api/approve/?t=' in e.get('html', ''))
        approve1 = re.search(r'href="([^"]*/api/approve/\?t=[^"]+)"', e.get('html', '')).group(1).replace('&amp;', '&')
        approve1 = BASE + approve1[approve1.index('/api/approve/'):]
        check('plan saved on the draft', json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text()).get('plannedAt', '').endswith('T16:00:00.000Z'))
        check('test has 12 photos with rev', e.get('html', '').count('/2027/week-1/') >= 12 and '?v=' in e.get('html', ''))
        check('test footer address', '70 Forest Street' in e.get('html', ''))
        check('link kept, & decoded', 'href="https://example.com/x?a=1&amp;b=2"' in e.get('html', ''), e.get('html', '')[:0])
        check('no broadcast yet', log['broadcasts'] == [])
        home = (Path(WORK) / 'dist/index.html').read_text()
        check('draft not on the home page', '2027-1' not in home and 'week-1/' not in home.split('2027')[0][-50:])
        check('draft has no week page', not (Path(WORK) / 'dist/2027/week-1/index.html').exists())
        check('draft photos are in the site', (Path(WORK) / 'dist/2027/week-1/01-m.jpg').exists())
        check('preview frame loads', 'week 1' in pg.frame_locator('#preview').locator('body').inner_text().lower())
        check('queue row shown', 'Draft' in pg.inner_text('#queue'))

        print('schedule, then cancel')
        check('default send time is a Saturday 11:00', pg.input_value('#sendAt').endswith('T11:00'))
        check('form hidden while a week is open', pg.is_hidden('#compose'))
        check('date box tucked away until asked for', pg.is_hidden('#timeRow') and pg.is_visible('#changeTime'))
        check('nothing hidden shows (cancel, confirm)', pg.is_hidden('#queuedRow') and pg.is_hidden('#confirm'))
        check('schedule button names the time', 'SAT' in pg.inner_text('#goLater').upper() and '11:00' in pg.inner_text('#goLater'), pg.inner_text('#goLater'))
        pg.click('#goLater')
        check('asks in words before scheduling', pg.is_visible('#confirm') and 'only you' in pg.inner_text('#confirmText'))
        check('nothing sent on the first press', get('/__log')['broadcasts'] == [])
        pg.click('#no'); check('no, go back hides the question', pg.is_hidden('#confirm') and pg.is_visible('#goLater'))
        n_before = len(get('/__log')['emails'])
        pg.click('#goLater'); pg.click('#yes')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.startsWith('Done.')", timeout=30000)
        check('scheduling on the page sends no extra email', len(get('/__log')['emails']) == n_before)
        b = get('/__log')['broadcasts'][-1]
        check('broadcast to the list segment', b['segment_id'] == 'seg-test' and b['send'] is True)
        check('scheduled for 16:00 UTC (11 am Eastern)', b.get('scheduled_at', '').endswith('T16:00:00.000Z'), b.get('scheduled_at'))
        check('broadcast subject', b['subject'] == 'Week 1 2027')
        check('broadcast keeps the unsubscribe tag', '{{{RESEND_UNSUBSCRIBE_URL}}}' in b['html'])
        meta = json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text())
        check('issue scheduled', meta['status'] == 'scheduled' and meta['broadcast'] == b['id'])
        check('cancel button shown', pg.is_visible('#unschedule'))
        pg.click('#unschedule'); pg.click('#yes')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.startsWith('Cancelled')", timeout=30000)
        check('broadcast deleted in Resend', get('/__log')['deleted'] == [b['id']])
        meta = json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text())
        check('back to draft', meta['status'] == 'draft' and 'broadcast' not in meta)

        print('re-save the draft with a change')
        pg.click('#closeIssue')
        check('back to the writing', pg.is_visible('#compose'))
        pg.fill('#text', 'Changed words.')
        pg.click('#publish')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.includes('The proof went to')", timeout=120000)
        check('text replaced', 'Changed words.' in (Path(WORK) / 'issues/2027-w01/text.txt').read_text())
        check('still one queue entry', len(json.loads((Path(WORK) / 'issues/queue.json').read_text())) == 1)

        print('approve from the proof email')
        def http(url, data=None):
            req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data else None, headers={'Content-Type': 'application/x-www-form-urlencoded'} if data else {})
            try:
                with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
            except urllib.error.HTTPError as x: return x.code, x.read().decode()
        code, html = http(approve1)
        check('an older proof stops working after saving again', code == 409 and 'out of date' in html, code)
        e2 = get('/__log')['emails'][-1]
        approve2 = re.search(r'href="([^"]*/api/approve/\?t=[^"]+)"', e2['html']).group(1).replace('&amp;', '&')
        approve2 = BASE + approve2[approve2.index('/api/approve/'):]
        nb = len(get('/__log')['broadcasts'])
        code, html = http(approve2)
        n = lambda: len(get('/__log')['broadcasts'])
        state = lambda: json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text())
        check('fetching the link (a mail scanner) schedules nothing', code == 200 and n() == nb and state()['status'] == 'draft', code)
        check('without scripts there is a button, with who and when', 'Yes, schedule it' in html and 'only you' in html and 'Saturday' in html)
        code, html = http(approve2[:-3] + 'xyz')
        check('a tampered link is refused', code == 400, code)
        t = urllib.parse.parse_qs(urllib.parse.urlparse(approve2).query)['t'][0]
        P = BASE + '/api/approve/'
        ph = br.new_page(viewport={'width': 393, 'height': 852}); ph.on('pageerror', lambda e: errors.append(str(e)))
        ph.goto(approve2); ph.wait_for_selector('h2:text-is("Scheduled")', timeout=30000)
        ph.screenshot(path='/tmp/approve-scheduled.png')
        b = get('/__log')['broadcasts'][-1]
        check('one tap schedules it', n() == nb + 1 and state()['status'] == 'scheduled')
        check('scheduled for the picked time', b.get('scheduled_at', '').endswith('T16:00:00.000Z'), b.get('scheduled_at'))
        check('page says who and when', 'Saturday' in ph.inner_text('main') and 'only you' in ph.inner_text('main'))
        ph.goto(approve2); ph.wait_for_timeout(1500)
        check('opening it again does nothing more', n() == nb + 1 and ph.locator('h2:text-is("Scheduled")').count() == 1)
        ph.click('button.big'); ph.wait_for_selector('h2:text-is("Cancelled")', timeout=30000)
        ph.screenshot(path='/tmp/approve-cancelled.png')
        check('Cancel on that page calls it off', state()['status'] == 'draft' and b['id'] in get('/__log')['deleted'])
        ph.goto(approve2); ph.wait_for_timeout(2500)
        check('after a cancel, opening the link asks first', n() == nb + 1 and state()['status'] == 'draft' and 'Schedule it again' in ph.content())
        code, html = http(P, {'t': t, 'do': 'auto'})
        check('an old tab cannot put it back by itself', n() == nb + 1 and state()['status'] == 'draft')
        ph.close()
        (Path(WORK) / 'FAIL_SEND').write_text('')
        code, html = http(P, {'t': t, 'do': 'schedule'})
        (Path(WORK) / 'FAIL_SEND').unlink()
        check('if the send fails, it is a draft again', code == 502 and state()['status'] == 'draft' and n() == nb + 1, code)
        with ThreadPoolExecutor(6) as ex: rs = list(ex.map(lambda _: http(P, {'t': t, 'do': 'schedule'}), range(6)))
        check('six taps at once send one email', n() == nb + 2, n() - nb)
        check('every one of them says Scheduled', all(c == 200 and '>Scheduled<' in h for c, h in rs), [c for c, _ in rs])
        check('the recorded send is the real one', state()['broadcast'] == get('/__log')['broadcasts'][-1]['id'])
        pg.reload(); pg.wait_for_timeout(1200)
        pg.click('#queue .q-open')
        pg.click('#unschedule'); pg.click('#yes')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.startsWith('Cancelled')", timeout=30000)

        print('send now')
        pg.click('#goNow'); check('asks before sending now', 'right now' in pg.inner_text('#confirmText'))
        pg.click('#yes')
        pg.wait_for_function("document.getElementById('status').textContent.startsWith('Sent to the list')", timeout=30000)
        b = get('/__log')['broadcasts'][-1]
        check('sent now: no schedule', 'scheduled_at' not in b)
        meta = json.loads((Path(WORK) / 'issues/2027-w01/issue.json').read_text())
        check('issue sent', meta['status'] == 'sent')
        check('queue empty', json.loads((Path(WORK) / 'issues/queue.json').read_text()) == [])
        get('/__built')
        check('week page exists once sent', (Path(WORK) / 'dist/2027/week-1/index.html').exists())
        check('on the home page once sent', '2027-1' in (Path(WORK) / 'dist/index.html').read_text())
        pg.reload(); pg.wait_for_timeout(1200)
        check('next default is week 2', pg.input_value('#week') == '2', pg.input_value('#week'))
        code = pg.evaluate("fetch('/api/post/save/', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({year:2027, week:1, images: Array.from({length:12}, (_, i) => ({file: String(i+1).padStart(2,'0')+'.jpg', w:10, h:10, g:{file:String(i+1).padStart(2,'0')+'-g.jpg',w:1,h:1}, g2:{file:String(i+1).padStart(2,'0')+'-g2.jpg',w:1,h:1}})), blobs: Object.fromEntries(Array.from({length:12}, (_, i) => [[String(i+1).padStart(2,'0')+'.jpg','a'.repeat(40)],[String(i+1).padStart(2,'0')+'-g.jpg','a'.repeat(40)],[String(i+1).padStart(2,'0')+'-g2.jpg','a'.repeat(40)]]).flat())})}).then(r => r.status)")
        check('a sent week cannot be saved over', code == 409, code)
        code = pg.evaluate("fetch('/api/post/save/', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({year:2024, week:9, images: []})}).then(r => r.status)")
        check('bad saves refused', code == 400, code)
        check('cron release answers', urllib.request.urlopen(urllib.request.Request(BASE + '/api/release/', headers={'Authorization': 'Bearer cron'})).status == 200)
        req = urllib.request.Request(BASE + '/api/release/')
        try: urllib.request.urlopen(req); code = 200
        except urllib.error.HTTPError as x: code = x.code
        check('release locked without the secret', code == 401, code)
        print('a scheduled week reaches the site after its time')
        pg.set_input_files('#pick', files)
        pg.fill('#text', 'Week two.')
        pg.click('#publish')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.includes('The proof went to')", timeout=120000)
        pg.click('#goLater'); pg.click('#yes')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.startsWith('Done.')", timeout=30000)
        get('/__built')
        check('scheduled week not on the site yet', not (Path(WORK) / 'dist/2027/week-2/index.html').exists())
        # pretend the time has come
        was = json.loads((Path(WORK) / 'issues/2027-w02/issue.json').read_text())['sendAt']
        for f in ['issues/2027-w02/issue.json', 'issues/queue.json']:
            fp = Path(WORK) / f
            fp.write_text(fp.read_text().replace(was, '2026-01-01T16:00:00.000Z'))
        r = json.loads(urllib.request.urlopen(urllib.request.Request(BASE + '/api/release/', headers={'Authorization': 'Bearer cron'})).read())
        check('release marks it sent', r.get('released') == ['2027-w02'], r)
        get('/__built')
        check('released week is on the site', (Path(WORK) / 'dist/2027/week-2/index.html').exists())
        check('queue empty after release', json.loads((Path(WORK) / 'issues/queue.json').read_text()) == [])
        print('delete a draft from the list')
        pg.set_viewport_size({'width': 393, 'height': 852})
        pg.reload(); pg.wait_for_timeout(1200)
        pg.set_input_files('#pick', files); pg.fill('#text', 'Throw away.')
        pg.wait_for_function("!document.getElementById('publish').disabled"); pg.click('#publish')
        pg.wait_for_function("document.getElementById('issueStatus').textContent.includes('The proof went to')", timeout=120000)
        pg.click('#closeIssue'); pg.wait_for_timeout(300)
        d3 = Path(WORK) / 'issues/2027-w03/issue.json'
        pg.screenshot(path='/tmp/list.png')
        pg.click('.q-delete')
        check('delete asks first', pg.is_visible('#confirm') and 'Delete the draft' in pg.inner_text('#confirmText') and d3.exists())
        pg.wait_for_timeout(700); pg.screenshot(path='/tmp/delete.png')
        pg.click('#no'); check('no keeps it', d3.exists())
        pg.click('#closeIssue'); pg.click('.q-delete'); pg.click('#yes')
        pg.wait_for_function("document.getElementById('status').textContent === 'Draft deleted.'", timeout=30000)
        check('draft, photos and queue entry gone', not list((Path(WORK) / 'issues/2027-w03').glob('*')) and json.loads((Path(WORK) / 'issues/queue.json').read_text()) == [])
        check('a sent week cannot be deleted', pg.evaluate("fetch('/api/post/discard/', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({slug:'2027-w01'})}).then(r => r.status)") == 409)
        check('no page errors', not errors, errors)
        br.close()
finally:
    srv.terminate()
    out = srv.communicate(timeout=5)[0]
    if fail: print(out[-3000:])
print(f'\n{ok} passed, {fail} failed')
sys.exit(1 if fail else 0)
