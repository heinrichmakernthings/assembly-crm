from playwright.sync_api import sync_playwright
import json, os
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 for w in [1440,390]:
  pg=b.new_page(viewport={'width':w,'height':950})
  pg.on('pageerror',lambda e:print('PAGE ERROR',e))
  pg.goto('http://127.0.0.1:8197');pg.get_by_text('Needs approval (3)',exact=True).wait_for()
  base='docs/outreach/'+str(w)+'-'
  pg.screenshot(path=base+'today.png');assert pg.evaluate('document.documentElement.scrollWidth')<=w
  pg.get_by_role('button',name='Review draft').first.click()
  pg.get_by_role('heading',name='Review outreach · Copper Room').wait_for();assert pg.get_by_role('button',name='Approve & send').is_disabled()
  pg.screenshot(path=base+'review.png');pg.keyboard.press('Escape')
  pg.get_by_role('button',name='Import prospects').click()
  pg.get_by_label('Prospects',exact=True).fill(json.dumps([dict(name='Orchard Sessions',city='Bath',website='orchard.example',sector='Promoter',source='orchard.example/contact',contactPage='orchard.example/contact',offer='Ticketing',reason='Monthly shows')]))
  pg.get_by_role('button',name='Preview batch').click();pg.get_by_text('Orchard Sessions · Ready').wait_for();pg.screenshot(path=base+'batch.png')
  pg.keyboard.press('Escape');pg.goto('http://127.0.0.1:8197/#companies');pg.get_by_label('Search companies').fill('Copper');pg.get_by_role('button',name='Copper Room',exact=True).click();pg.get_by_role('button',name='Email',exact=True).click();pg.keyboard.press('Escape')
  pg.get_by_role('button',name='Draft outreach').click();pg.get_by_role('button',name='Edit',exact=True).click();pg.get_by_label('Subject',exact=True).fill('Revised subject');pg.get_by_role('button',name='Save draft for review').click();pg.get_by_text('Revised subject',exact=False).first.wait_for();pg.keyboard.press('Escape')
  pg.goto('http://127.0.0.1:8197/#deals');pg.get_by_role('heading',name='Sales pipeline').wait_for()
  pg.goto('http://127.0.0.1:8197/#targets');pg.get_by_role('heading',name='£500,000').wait_for()
  pg.close()
