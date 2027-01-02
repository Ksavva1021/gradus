"""Drives the built app as an iPhone-sized browser against a stand-in server. Start `npm run preview` first."""
import base64, json, time
from playwright.sync_api import sync_playwright
store, clock = {}, [0]
def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
U = dict(id='00000000-0000-4000-8000-000000000001', email='me@example.com', aud='authenticated', role='authenticated', app_metadata={}, user_metadata={}, created_at='2027-01-01T00:00:00Z')
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
def rpc(name, args): return False
def server(route):
    r = route.request; path = r.url.split('.co')[1].split('?')[0]
    if r.method == 'OPTIONS': return route.fulfill(status=204, headers=H)
    if path.endswith('/token'):
        if 'wrong' in (r.post_data or ''): return route.fulfill(status=400, headers=H, json=dict(code='invalid_credentials', error_code='invalid_credentials', msg='Invalid login credentials'))
        exp = int(time.time()) + 3600
        return route.fulfill(headers=H, json=dict(access_token=f"{b64(dict(alg='HS256', typ='JWT'))}.{b64(dict(sub=U['id'], exp=exp))}.x", token_type='bearer', expires_in=3600, expires_at=exp, refresh_token='r', user=U))
    if path.endswith('/user'): return route.fulfill(headers=H, json=U)
    if '/rpc/' in path: return route.fulfill(headers=H, json=rpc(path.split('/')[-1], json.loads(r.post_data or '{}')))
    if '/rest/v1/' in path:
        t = store.setdefault(path.split('/')[-1], {})
        if r.method == 'POST':
            for x in json.loads(r.post_data):
                clock[0] += 1
                if x['id'] not in t or x['updated_at'] >= t[x['id']]['updated_at']: t[x['id']] = {**t.get(x['id'], {}), **x, 'synced_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
            return route.fulfill(status=201, headers=H)
        return route.fulfill(headers=H, json=list(t.values()))
    return route.fulfill(headers=H, json={})
URL = 'http://localhost:4173/gradus/'
def login(p, pw='right'):
    p.get_by_label('Email').fill('me@example.com'); p.get_by_label('Password', exact=True).fill(pw); p.get_by_role('button', name='Log in').click()
def goto(p, t): p.get_by_role('navigation').get_by_role('button', name=t, exact=True).click()
def plan(p, part='Workouts'): goto(p, 'Training'); p.get_by_role('button', name=part, exact=True).click()
def add(p, n, kind):
    p.get_by_label('Name').fill(n); p.get_by_role('button', name=kind, exact=True).click(); p.get_by_role('button', name='Add exercise').click(); p.get_by_text(n, exact=True).wait_for()
with sync_playwright() as pw:
    b = pw.chromium.launch(slow_mo=330, executable_path='/opt/pw-browsers/chromium', args=['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost'])
    def dev(w, h): c = b.new_context(viewport=dict(width=w, height=h), device_scale_factor=2); c.route('**/*.supabase.co/**', server); return c
    phone = dev(390, 844); p = phone.new_page(); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
    p.goto(URL); p.get_by_role('heading', name='Gradus').wait_for(); p.wait_for_timeout(500); p.screenshot(path='/tmp/s1.png')
    login(p, 'wrong'); p.get_by_text('don’t match').wait_for(); print('ok wrong password is refused clearly')
    login(p); p.get_by_role('heading', name='Let’s build your plan').wait_for(); p.get_by_role('button', name='Skip for now').click(); plan(p, 'Exercises'); add(p, 'Bench press', 'Weights'); p.get_by_text('Synced', exact=True).wait_for(); print('ok logs in and syncs')
    p.evaluate('navigator.serviceWorker.ready'); p.reload(); p.wait_for_timeout(1000)
    phone.set_offline(True); p.close(); p = phone.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); p.goto(URL); plan(p, 'Exercises')
    p.get_by_text('Bench press', exact=True).wait_for(); print('ok reopens with no signal')
    add(p, 'Chest fly machine', 'Machine'); add(p, 'Dips', 'Bodyweight'); add(p, 'Rowing', 'Cardio')
    p.get_by_text('Offline, 3 saved here').wait_for(); p.wait_for_timeout(300); p.screenshot(path='/tmp/s2.png'); assert len(store['exercises']) == 1
    p.reload(); p.get_by_text('Offline, 3 saved here').wait_for(); print('ok unsent changes survive a restart')
    phone.set_offline(False); p.get_by_text('Synced', exact=True).wait_for(timeout=15000); assert len(store['exercises']) == 4; print('ok sends everything when signal returns')
    pc = dev(1280, 800); q = pc.new_page(); q.goto(URL); q.wait_for_timeout(500); q.screenshot(path='/tmp/s3.png'); login(q); plan(q, 'Exercises'); q.get_by_text('Rowing', exact=True).wait_for(); q.wait_for_timeout(300); q.screenshot(path='/tmp/s4.png'); print('ok shows up on the PC')
    # Build a workout from nothing and log bodyweight and cardio in it
    p.on('dialog', lambda d: d.accept()); plan(p); p.get_by_role('button', name='New workout').click()
    p.get_by_text('Edit workout').wait_for(); p.get_by_role('textbox', name='Name').fill('Conditioning')
    for n in ('Dips', 'Rowing'): p.get_by_role('button', name='Add exercise').click(); p.get_by_role('button', name=n, exact=True).click(); p.get_by_role('button', name='Remove from this workout').wait_for(); p.wait_for_timeout(600)
    p.get_by_label('Set 1 minutes to').wait_for(); p.get_by_role('button', name='Back').click()
    p.get_by_role('button', name='Today', exact=True).click(); p.get_by_role('heading', name='Conditioning').wait_for(); p.get_by_role('button', name='Start workout').click()
    p.get_by_role('button', name='Dips').click(); p.get_by_role('button', name='Log set 1').dblclick(); p.wait_for_timeout(600); p.get_by_role('button', name='Log set 2').click()  # a double tap is one set
    p.wait_for_timeout(600); p.get_by_role('button', name='Next: Rowing').click()
    p.locator('.box input').nth(0).fill('10'); p.locator('.box input').nth(1).fill('2,3'); p.get_by_role('button', name='Log set 1').click(); p.get_by_text('10 min, 2.3 km').wait_for()
    p.get_by_role('button', name='Back to workout').click(); p.get_by_role('button', name='Finish workout').click(); p.get_by_role('heading', name='Workout done').wait_for(); p.wait_for_timeout(300); p.screenshot(path='/tmp/s5.png', full_page=True)
    p.get_by_role('button', name='Done', exact=True).click(); p.get_by_text('Synced', exact=True).wait_for(); rows = list(store['sets'].values())
    assert len(rows) == 3 and any(r['seconds'] == 600 and r['metres'] == 2300 for r in rows) and all(r['kg'] is None for r in rows), rows
    q.reload(); q.get_by_role('heading', name='Conditioning').wait_for(); q.wait_for_timeout(300); q.screenshot(path='/tmp/s4.png'); print('ok builds a workout, logs bodyweight and cardio, and the PC sees it')
    print('wide:', p.evaluate('document.documentElement.scrollWidth'), 'page errors:', errs)
