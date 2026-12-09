"""Exercise shuffle, saved controls, and live layer cards in Guided."""
import functools
import http.server
import json
import pathlib
import tempfile
import threading

from playwright.sync_api import sync_playwright

from browser_studio import Handler, ROOT

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0),
    functools.partial(Handler, directory=str(ROOT / 'public')))
threading.Thread(target=server.serve_forever, daemon=True).start()

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
            args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader',
                  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        page = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
        errors, ai = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda req: ai.append(req.url) if '/api/ai' in req.url else None)
        initial = {'source':'visual','visual':{'effects':[{'id':'grain','strength':0.35}]},
                   'camera':{'effects':[{'id':'cam-bloom','strength':0.5}]}}
        page.add_init_script(f"""if (!localStorage.getItem('neuroflux.guided.looks.v1'))
            localStorage.setItem('neuroflux.guided.looks.v1', JSON.stringify({json.dumps(initial)}));""")
        page.goto(f'http://127.0.0.1:{server.server_port}/launch.html?mode=guided')
        shuffle = page.get_by_role('button',name='Shuffle chain',exact=True)
        layers = page.get_by_role('button',name='Layer view',exact=True)
        names = page.locator('#liteChainNames')
        shuffle.click()
        assert len(names.inner_text().split(' → ')) == 3
        page.get_by_role('combobox',name='Chain length').select_option('4')
        assert len(names.inner_text().split(' → ')) == 4
        page.get_by_role('button',name='Cancel',exact=True).click()
        assert page.get_by_role('switch').count() == 1
        assert page.evaluate("Math.abs(NFXRig.interfaceValue('grain') - 0.238) < 0.001")

        shuffle.click()
        layers.click()
        view = page.get_by_role('dialog',name='Layer view')
        assert view.is_visible()
        assert view.locator('#liteLayerTrack button').count() == 6
        view.get_by_role('button',name='Previous layer').click()
        page.wait_for_function("""() => {
            const visible = document.querySelector('#liteLayerDeck [data-position="0"] canvas');
            return visible?.dataset.live === 'true' && visible.getContext('2d').getImageData(0,0,240,150).data.some((v,i)=>i%4!==3&&v>10);
        }""")
        page.screenshot(path=str(pathlib.Path(tempfile.gettempdir()) / 'neuroflux-chain-layers.png'), animations='disabled')
        page.keyboard.press('ArrowLeft')
        page.keyboard.press('Escape')
        assert not view.is_visible()
        page.get_by_role('button',name='Keep chain',exact=True).click()
        page.reload()
        page.get_by_role('switch',name='Grain',exact=True).wait_for()
        assert page.evaluate("""JSON.parse(localStorage.getItem('neuroflux.guided.looks.v1')).visual.effects
            .filter(r=>r.enabled).length""") == 4

        page.get_by_role('button',name='Camera',exact=True).click()
        layers.click()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        view.get_by_role('button',name='Turn on camera',exact=True).click()
        view.locator('#liteLayerTrack').get_by_role('button',name='Glow',exact=True).click()
        page.wait_for_function("""NFXPerformance.renderer?.previews.has('fx-lite-bloom') &&
            document.querySelector('[data-layer="cam-bloom"] canvas').dataset.live === 'true'""")
        page.set_viewport_size({'width':844,'height':390})
        assert view.bounding_box()['height'] <= 390
        view.get_by_role('button',name='Close',exact=True).click()
        page.wait_for_function('NFXPerformance.renderer.previews.size === 0')
        assert not ai, ai
        assert not errors, errors
        print('PASS shuffle length, cancel, preserved controls, saved chain, live visual and camera stages, close and GPU cleanup')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
