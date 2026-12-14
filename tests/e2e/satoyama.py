"""Run with Python Playwright and CHROME pointing at Chromium. No live requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
import os

root=Path(__file__).resolve().parents[2]
animal=dict(label='TGC-08-T001',species='イノシシ',capture_date='2026-12-01')
data=dict(month='2026-12',mm=0,months=[dict(month='2026-12',mm=12,total=9,measured=5)],
          records=[dict(scope='市内',habitat='水田',species_name='<img src=x>',source_name='調査',observed_on='2026-01-01')],
          projects=[dict(title='水辺',activity='草刈り',report_date='2026-12-01',reserve=200,linked=50,received=100,spent=10,participation_url='javascript:alert(1)')])
def route(r):
    url=urlsplit(r.request.url)
    name=url.path.split('/')[-1]
    if url.hostname=='demo.test' and name in ('index.html','s.html','dishes.html','satoyama.js','order.html','order-admin.html'):
        return r.fulfill(path=root/name)
    payload=[]
    if name=='story_get_individual':payload=dict(individual=animal,voices=[],parts=[])
    if name=='story_get':payload=dict(product=dict(name='加工品'),blend=[animal,dict(animal,label='TGC-08-T002')])
    if name=='satoyama_summary':payload=data
    if name=='public_dish_gallery':payload=[dict(dish_name='猪鍋',individuals=[dict(label_id=animal['label'])]),dict(dish_name='鹿料理',individuals=[])]
    if name=='individuals':
        payload=[dict(id='1',species='イノシシ',label_id=animal['label'],backfat_mm=None)]
        if r.request.method=='PATCH':patches.append(r.request.post_data_json)
    r.fulfill(json=payload,headers={'Access-Control-Allow-Origin':'*'})
patches=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
    page=b.new_page(locale='ja-JP',viewport={'width':375,'height':800},service_workers='block')
    page.set_default_timeout(3000)
    page.route('**/*',route)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def visit(path):
        page.goto('https://demo.test/'+path)
        assert not errors,errors
    visit('s.html?i=TGC-08-T001')
    page.get_by_text('この猪の背脂厚',exact=False).first.wait_for()
    t=page.locator('#satoyama').inner_text()
    assert '0 mm' in t and '12.0 mm' in t and '50円' in t,t
    assert not page.locator('#satoyama img,#satoyama a[href^="javascript"]').count()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.get_by_text('この一頭を使った料理を探す',exact=False).click()
    page.get_by_text('猪鍋').wait_for()
    assert '鹿料理' not in page.locator('#grid').inner_text()
    page.get_by_text('全ての料理を見る').click()
    assert '鹿料理' in page.locator('#grid').inner_text()
    page.locator('.lid a').click()
    page.locator('#meal-voice').wait_for()
    visit('s.html?c=12345678')
    page.locator('#meal-voice').wait_for()
    assert not page.locator('[data-animal]').count()
    visit('s.html?i=TGC-08-T001&lang=en')
    assert not page.locator('#satoyama').count()
    print('story, width, links, blend, language OK')
    visit('order.html')
    page.evaluate("document.querySelector('#consult-text').value='入力中';askSeason()")
    assert page.locator('#consult-text').input_value()=='入力中'
    page.evaluate("document.getElementById('season-box').parentElement.open=true")
    page.wait_for_function("document.getElementById('season-box').textContent.includes('12.0 mm')")
    visit('order-admin.html')
    visit('index.html')
    page.evaluate("findingsOpen('TGC-08-T001')")
    page.evaluate("document.getElementById('fat-mm').value='12.5';findingsSave()")
    page.wait_for_timeout(300)
    assert patches and patches[-1]['backfat_mm']==12.5,(patches,errors)
    page.evaluate("findingsOpen('TGC-08-T001')")
    page.evaluate("document.getElementById('fat-mm').value='';findingsSave()")
    page.wait_for_timeout(250)
    assert len(patches)==2 and 'backfat_mm' not in patches[1]
    assert not errors,errors
    print('inquiry, season, backfat PATCH OK')
    b.close()
