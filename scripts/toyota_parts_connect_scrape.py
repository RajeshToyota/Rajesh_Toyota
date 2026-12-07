# Scrapes the Accessories category of toyotapartsconnect.in (part no, name, price, picture URL)
# and which car models each part is listed for. Usage: python3 scripts/toyota_parts_connect_scrape.py out.json
# Resumable: re-running with the same file skips models already fetched. Used for migration 20261208000004.
import re, sys, json, time, html, urllib.request, urllib.parse, http.cookiejar
BASE='https://www.toyotapartsconnect.in'
CAT='/product-catalog?category-id=qql%2fwt2H2ZZvTqoauouarA%3d%3d&hash=1594FDEB985F661B3626DD3714EF64117DF576D4F4CF188DDA275BC650CF6AB6'
UA='Mozilla/5.0 (X11; Linux x86_64)'
def opener():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def req(op, data=None):
    time.sleep(0.8)
    body = urllib.parse.urlencode(data).encode() if data else None
    r = urllib.request.Request(BASE+CAT, data=body, headers={'User-Agent':UA,'Referer':BASE+CAT})
    for a in range(6):
        try: return op.open(r, timeout=90).read().decode('utf-8','replace')
        except Exception as e:
            print('retry',a,e,file=sys.stderr,flush=True); time.sleep(3*(a+1))
    raise RuntimeError('gave up')
def fields(s):
    # Serialise the form the way a browser would (hidden, checked checkboxes, selects).
    f={}
    for t in re.findall(r'<input[^>]*>',s):
        a=dict(re.findall(r'(\w+)="([^"]*)"',t)); n=a.get('name')
        if not n: continue
        ty=a.get('type','text')
        if ty in ('hidden','text') or (ty=='checkbox' and 'checked' in a):
            f[n]=html.unescape(a.get('value','on' if ty=='checkbox' else ''))
    for n,body in re.findall(r'<select[^>]*name="([^"]+)"(.*?)</select>',s,re.S):
        sel=re.findall(r'<option selected="selected" value="([^"]*)"',body); f[n]=sel[0] if sel else ''
    for k in [k for k in f if k.endswith('chkWish')]: del f[k]
    return f
def items(s):
    out=[]
    for m in re.finditer(r'rpProductCatalog_imgProduct_(\d+)" class="[^"]*" src="([^"]+)".*?divPartNo_\1"[^>]*>([^<]*)<.*?divProductName_\1"[^>]*title="([^"]*)".*?divPrice_\1">([^<]*)<',s,re.S):
        _,img,pn,name,price=m.groups()
        out.append({'part_no':pn.strip(),'name':html.unescape(name).strip(),
          'price':float(re.sub(r'[^\d.]','',price) or 0),'image_url':urllib.parse.urljoin(BASE+'/',img)})
    return out
def crawl(model_ctl=None):
    op=opener(); s=req(op); res=items(s) if model_ctl is None else []
    extra={}
    if model_ctl is not None:
        name=f'ctl00$MainContentHolder$rpModel$ctl{model_ctl:02d}$chkModel'
        val=re.search(re.escape(name)+r'"[^>]*value="([^"]+)"',s).group(1)
        extra={name:val,'ctl00$MainContentHolder$hdModel':val}
        d=fields(s); d.update({'__EVENTTARGET':name,'__EVENTARGUMENT':''}); d.update(extra)
        s=req(op,d); res=items(s)
    total=re.search(r'(\d+) Product\(s\) found',s)
    n=2
    while f'cmdPage_{n}' in s:
        d=fields(s); d.update({'__EVENTTARGET':f'ctl00$MainContentHolder$cmdPage_{n}','__EVENTARGUMENT':''}); d.update(extra)
        s=req(op,d); res+=items(s); n+=1
    return (int(total.group(1)) if total else None), res
if __name__=='__main__':
    models=['Camry','Camry Hybrid','Corolla','Corolla Altis','Etios','Etios Cross','Etios Liva','Fortuner','Fortuner Legender','Glanza','Hilux','Innova','Innova Crysta','Innova Hycross','LC200','Prado','Prius','Qualis','Rumion','Urban Cruiser','Urban Cruiser Hyryder','Vellfire','Yaris']
    import os
    out=json.load(open(sys.argv[1])) if os.path.exists(sys.argv[1]) else {'all':None,'totals':{},'by_model':{}}
    save=lambda: json.dump(out,open(sys.argv[1],'w'),indent=1)
    if not out['all']:
        t,r=crawl(); out['all']=r; out['totals']['all']=t; save(); print('all',t,len(r),len({x['part_no'] for x in r}),flush=True)
    for i,m in enumerate(models):
        if m in out['by_model']: continue
        t,r=crawl(i); out['by_model'][m]=r; out['totals'][m]=t; save(); print(m,t,len(r),flush=True)
