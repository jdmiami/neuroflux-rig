"""Exercise the cover, live rig, Lite effects, and permission boundary in Chromium."""
import functools
import http.server
import pathlib
import tempfile
import threading

from playwright.sync_api import sync_playwright

from browser_studio import Handler, ROOT

output = pathlib.Path(tempfile.gettempdir())
server = http.server.ThreadingHTTPServer(
    ('127.0.0.1', 0), functools.partial(Handler, directory=str(ROOT / 'public')))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'

try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path='/usr/bin/chromium', headless=True,
            args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True,
                                      has_touch=True, device_scale_factor=1)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('https://fonts.googleapis.com/**', lambda route: route.abort())
        page.route('https://fonts.gstatic.com/**', lambda route: route.abort())
        page.goto(origin)
        assert page.get_by_role('link', name='Open Lite').is_visible()
        assert page.evaluate('!window.NFXRig && !document.querySelector("#start")')
        page.wait_for_function('document.querySelector(".cover-image").naturalWidth > 0')
        page.screenshot(path=str(output / 'neuroflux-lite-cover.png'))
        page.get_by_role('link', name='Open Lite').click()
        page.wait_for_function('window.NFXRig?.ready() && window.NFXPerformance?.stack')
        assert page.get_by_role('heading', name='What do you want to make?').is_visible()
        assert page.locator('#liteStage canvas#gl').is_visible()
        assert not page.locator('#start, #sheet, #hud').filter(visible=True).count()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        page.screenshot(path=str(output / 'neuroflux-lite-workspace.png'))

        requests = []
        def ai_response(route):
            requests.append(route.request.post_data_json)
            route.fulfill(json={'ok': True, 'look': {
                'source': 'visual', 'mode': 7, 'palette': 3,
                'effects': [{'id': 'mono', 'strength': 1}, {'id': 'glow', 'strength': 0.5}]
            }, 'say': 'A crisp monochrome look.', 'model': 'gemini-3.5-flash', 'fallback': True})

        page.route('**/api/ai?action=lite', ai_response)
        page.get_by_role('textbox', name='Describe your look').fill('Give me a monochrome glow')
        page.get_by_role('button', name='Create look').click()
        page.get_by_role('button', name='Keep look').wait_for()
        assert requests[0]['look']['effects'] == []
        assert page.locator('#liteStatus').inner_text().endswith('Flash fallback · gemini-3.5-flash')
        assert page.evaluate("NFXRig.interfaceValue('sat')") == 0
        page.get_by_role('switch', name='Black & white').click()
        assert page.evaluate("NFXRig.interfaceValue('sat')") == 1
        glow = page.locator('[data-effect=glow]')
        glow.get_by_role('button', name='Glow').click()
        glow.get_by_role('slider', name='Strength').fill('80')
        assert page.evaluate("Math.abs(NFXRig.interfaceValue('bloom') - 1.08) < 0.001")
        page.screenshot(path=str(output / 'neuroflux-lite-editing.png'), full_page=True)
        page.get_by_role('button', name='Undo', exact=True).click()
        assert page.evaluate("NFXRig.interfaceValue('bloom')") == 0
        assert page.get_by_text('Ask for a look or add an effect.').is_visible()

        page.get_by_role('button', name='Slow color waves').click()
        page.get_by_role('button', name='Keep look').click()
        page.wait_for_function('navigator.serviceWorker.controller')
        page.reload()
        page.get_by_role('switch', name='Slow motion').wait_for()
        assert not page.locator('#liteReview').is_visible()
        page.get_by_role('button', name='Dreamy VHS').click()
        page.get_by_role('button', name='Turn on camera').wait_for()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        page.get_by_role('button', name='Turn on camera').click()
        page.wait_for_function('NFXRig.cameraSource().video?.readyState >= 2 && !!NFXPerformance.cameraFrame')
        assert page.evaluate('NFXPerformance.stack.nodes.length') == 3
        page.get_by_role('switch', name='Grain').click()
        assert page.evaluate("NFXPerformance.stack.nodes.find(n=>n.effect==='grain').bypass")
        page.get_by_role('button', name='Undo', exact=True).click()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        for width, height in [(320, 568), (844, 390), (1280, 800)]:
            page.set_viewport_size({'width': width, 'height': height})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.locator('#liteStage').bounding_box()['height'] >= 120

        context.set_offline(True)
        page.goto(origin)
        page.get_by_role('link', name='Open Lite').click()
        page.get_by_role('switch', name='Slow motion').wait_for()
        context.set_offline(False)
        page.get_by_role('link', name='Full Studio').click()
        page.locator('#start').wait_for()
        page.wait_for_function('window.NFXStudio?.storageReady')
        assert not errors, errors
        print('PASS cover, AI preview and fallback label, real shaders, switch and slider edits, '
              'Keep and Undo, camera gate and renderer, offline reopening, responsive layout, Full Studio')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
