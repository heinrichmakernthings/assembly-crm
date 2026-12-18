from playwright.sync_api import sync_playwright
import os, json, base64
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 for width in [1440,390]:
  page=b.new_page(viewport={'width':width,'height':920})
  errors=[];posts=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  signature='<div style="font-family:Arial"><b>Fixture Sam</b><br><a href="https://example.test">Independent culture</a></div>'
  def gmail(route):
   req=route.request
   cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
   if req.method=='OPTIONS':
    route.fulfill(status=204,headers=cors)
   elif 'settings/sendAs/' in req.url:
    route.fulfill(json={'sendAsEmail':'sam@assemblytickets.com','isPrimary':True,'signature':signature},headers=cors)
   elif req.url.endswith('/drafts') and req.method=='POST':
    posts.append(req.post_data_json)
    route.fulfill(json={'id':'fixture-draft'},headers=cors)
   else:
    route.abort()
  page.route('https://gmail.googleapis.com/**',gmail)
  page.route('https://accounts.google.com/**',lambda r:r.abort())
  page.goto('http://127.0.0.1:8197')
  page.get_by_text('Needs approval (3)',exact=True).wait_for()
  page.get_by_role('button',name='Review draft').first.click()
  page.get_by_role('button',name='Connect Gmail',exact=True).wait_for()
  assert page.get_by_role('button',name='Create Gmail draft').is_disabled()
  assert page.get_by_role('button',name='Approve & send').is_disabled()
  page.keyboard.press('Escape')
  page.evaluate("""() => {
   config.googleClient='fixture.apps.googleusercontent.com';
   access='fixture-read-token';expiry=Date.now()+60000;
   window.google={accounts:{oauth2:{initTokenClient(opts){return {requestAccessToken(){opts.callback({access_token:'fixture-compose-token'})}}}}}};
  }""")
  page.get_by_role('button',name='Review draft').first.click()
  page.get_by_text('Loaded from your Gmail settings.',exact=False).wait_for()
  page.frame_locator('#signaturePreview').get_by_text('Fixture Sam').wait_for()
  assert not page.get_by_role('button',name='Create Gmail draft').is_disabled()
  assert page.get_by_role('button',name='Approve & send').is_disabled()
  assert page.evaluate('document.documentElement.scrollWidth')<=width
  page.locator('#signaturePreview').scroll_into_view_if_needed()
  page.screenshot(path=f'/tmp/gmail-signature-{width}.png')
  page.get_by_role('button',name='Create Gmail draft').click()
  page.get_by_text('Gmail draft created.',exact=False).wait_for()
  assert len(posts)==1
  raw=posts[0]['message']['raw'];mime=base64.urlsafe_b64decode(raw+'='*(-len(raw)%4)).decode()
  html=base64.b64decode(mime.split('\r\n\r\n')[1]).decode()
  assert signature in html
  assert page.get_by_role('button',name='Create Gmail draft').is_disabled()
  assert not errors,errors
  page.close()
 b.close()
