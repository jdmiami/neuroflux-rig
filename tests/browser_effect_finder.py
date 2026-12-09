"""Find effects semantically and follow a custom answer into the next Wizard question."""
import functools
import http.server
import threading

from playwright.sync_api import sync_playwright

from browser_studio import Handler, ROOT

server = http.server.ThreadingHTTPServer(
    ('127.0.0.1', 0), functools.partial(Handler, directory=str(ROOT / 'public')))
threading.Thread(target=server.serve_forever, daemon=True).start()

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True,
            args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True)
        errors, requests = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))

        def reply(route):
            body = route.request.post_data_json
            requests.append(body)
            if body['mode'] == 'search':
                assert body['query'] == 'make my camera look like worn videotape'
                result = {'kind':'matches','source':'camera','complexity':'balanced',
                    'ids':['cam-grain','cam-scanlines'],'summary':'For old tape, try fine grain and scanlines.'}
            elif not body['answers']:
                result = {'kind':'question','topic':'look','question':'What movement do you want?',
                    'choices':['Soft and slow','Sharp and fast']}
            elif len(body['answers']) == 1:
                assert body['answers'][0]['answer'] == 'Like ripples after a stone hits water'
                assert body['answers'][0]['kind'] == 'custom'
                result = {'kind':'question','topic':'complexity','question':'How much control do you want over the ripples?',
                    'choices':['A few switches','More fine tuning']}
            else:
                assert body['answers'][1]['answer'] == 'More fine tuning'
                result = {'kind':'matches','source':'visual','complexity':'detailed',
                    'ids':['ripple','trails'],'summary':'Try bending the motion and adding a fading trail.'}
            route.fulfill(json={'ok':True,'model':'gemini-4-hydrogen','fallback':False,**result})

        page.route('**/api/ai?action=effect-finder', reply)
        page.goto(f'http://127.0.0.1:{server.server_port}/launch.html?mode=guided')
        page.get_by_role('button', name='Unlock an effect').click()
        search = page.get_by_role('searchbox', name='Filter effects')
        search.fill('make my camera look like worn videotape')
        assert not requests
        page.get_by_role('button', name='AI Search').click()
        page.get_by_role('button', name='Show camera matches').click()
        assert page.get_by_role('switch', name='Grain', exact=True).is_visible()
        assert not page.evaluate('!!NFXRig.cameraSource().video')
        page.get_by_role('button', name='Visuals', exact=True).click()

        page.get_by_role('button', name='Wizard', exact=True).click()
        page.get_by_role('radio', name='Write my own answer').check()
        page.get_by_role('textbox', name='Your answer').fill('Like ripples after a stone hits water')
        page.get_by_role('button', name='Continue').click()
        page.get_by_text('How much control do you want over the ripples?').wait_for()
        page.get_by_role('radio', name='More fine tuning').check()
        page.get_by_role('button', name='Continue').click()
        ripple = page.get_by_role('switch', name='Ripple', exact=True)
        ripple.click()
        assert page.evaluate("NFXRig.interfaceValue('ripple')") > 0
        page.get_by_role('button', name='Unlock Ripple').click()
        page.get_by_role('switch', name='Trails', exact=True).click()
        page.get_by_role('button', name='Unlock Trails').click()
        assert page.get_by_role('switch', name='Ripple').is_visible()
        assert page.get_by_role('switch', name='Trails').is_visible()
        assert page.evaluate("localStorage.getItem('neuroflux.guided.complexity.v1')") == 'detailed'
        assert len(requests) == 4
        assert not errors, errors
        print('PASS semantic search, explicit source switch, adaptive write-in, radio choices, complexity and multi-effect unlock')
        browser.close()
finally:
    server.shutdown()
    server.server_close()
