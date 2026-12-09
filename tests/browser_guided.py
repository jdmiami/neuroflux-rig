"""Unlock and edit live effects in the guided edition without an AI call."""
import functools
import http.server
import pathlib
import tempfile
import threading

from playwright.sync_api import sync_playwright

from browser_studio import Handler, ROOT

server = http.server.ThreadingHTTPServer(
    ('127.0.0.1', 0), functools.partial(Handler, directory=str(ROOT / 'public')))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'

try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
            args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        page = context.new_page()
        ai_requests = []
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        def capture_ai(route):
            ai_requests.append(route.request.url)
            route.abort()
        page.route('**/api/ai**', capture_ai)
        page.route('https://fonts.googleapis.com/**', lambda route: route.abort())
        page.route('https://fonts.gstatic.com/**', lambda route: route.abort())

        page.goto(origin)
        page.get_by_role('link', name='Build my menu').click()
        page.wait_for_function('window.NFXRig?.ready()')
        assert page.title() == 'Neuroflux Guided'
        assert not page.get_by_role('textbox', name='Describe your look').is_visible()
        assert not page.get_by_role('switch').count()
        add = page.get_by_role('button', name='Unlock an effect')
        add.click()
        page.get_by_role('heading', name='Try effects').wait_for()
        search = page.get_by_role('searchbox', name='Filter effects')
        search.fill('zzz')
        assert page.get_by_text('No matching effects.').is_visible()
        search.fill('')
        glow = page.get_by_role('switch', name='Glow', exact=True)
        monochrome = page.get_by_role('switch', name='Black & white', exact=True)
        glow.click()
        monochrome.click()
        assert glow.get_attribute('aria-checked') == 'false'
        assert page.evaluate("NFXRig.interfaceValue('bloom')") == 0
        assert page.evaluate("NFXRig.interfaceValue('sat')") < 1
        search.fill('glow')
        assert page.evaluate("NFXRig.interfaceValue('sat')") == 1
        power = page.get_by_role('switch', name='Glow', exact=True)
        assert power.get_attribute('aria-checked') == 'false'
        power.click()
        assert page.evaluate("NFXRig.interfaceValue('bloom')") > 0
        power.click()
        assert page.evaluate("NFXRig.interfaceValue('bloom')") == 0
        power.click()
        assert page.get_by_role('slider', name='Strength').is_visible()
        assert page.locator('.lite-walk-folder').count() == 0
        page.get_by_role('slider', name='Strength').fill('80')
        assert page.evaluate("Math.abs(NFXRig.interfaceValue('bloom') - 1.08) < 0.001")
        assert page.get_by_role('slider', name='Strength').input_value() == '80'
        page.screenshot(path=str(pathlib.Path(tempfile.gettempdir()) / 'neuroflux-guided.png'), animations='disabled')
        page.get_by_role('button', name='Unlock Glow', exact=True).click()
        page.get_by_role('heading', name='Your menu').wait_for()
        assert page.get_by_role('switch', name='Glow').is_visible()
        assert not page.evaluate("!!localStorage.getItem('neuroflux.lite.looks.v1')")

        add.click()
        page.get_by_role('switch', name='Black & white', exact=True).click()
        assert page.evaluate("NFXRig.interfaceValue('sat')") < 1
        page.get_by_role('button', name='Close guide').click()
        assert page.evaluate("NFXRig.interfaceValue('sat')") == 1
        assert page.get_by_role('switch').count() == 1

        page.get_by_role('button', name='Camera', exact=True).click()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        add.click()
        page.get_by_role('switch', name='Kaleidoscope', exact=True).click()
        page.get_by_role('button', name='Turn on camera').click()
        page.wait_for_function('NFXRig.cameraSource().video?.readyState >= 2 && NFXPerformance.cameraFrame')
        folder = page.locator('[data-guide-effect=cam-kaleidoscope] details')
        assert not page.get_by_role('slider', name='Splits').is_visible()
        folder.locator('summary').click()
        page.get_by_role('slider', name='Splits').fill('9')
        assert page.evaluate('NFXPerformance.stack.nodes[0].params.count') == 9
        page.get_by_role('button', name='Unlock Kaleidoscope', exact=True).click()
        assert page.get_by_role('switch', name='Kaleidoscope').is_visible()
        assert not page.get_by_role('switch', name='Glow').count()

        page.wait_for_function('navigator.serviceWorker.controller')
        context.set_offline(True)
        page.reload()
        page.get_by_role('switch', name='Kaleidoscope').wait_for()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        page.get_by_role('button', name='Visuals', exact=True).click()
        page.get_by_role('switch', name='Glow').wait_for()
        assert page.evaluate("Math.abs(NFXRig.interfaceValue('bloom') - 1.08) < 0.001")
        page.get_by_role('button', name='Glow', exact=True).click()
        page.get_by_role('button', name='Remove from menu').click()
        assert not page.get_by_role('switch', name='Glow').count()
        add.click()
        assert page.get_by_role('switch', name='Glow', exact=True).is_visible()
        for width, height in [(320, 568), (844, 390)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.get_by_role('heading', name='Try effects').is_visible()

        assert not ai_requests, ai_requests
        assert not errors, errors
        print('PASS direct switches, single setting inline, multi-setting folder, unlock, '
              'offline persistence, separate sources, removal, and zero AI requests')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
