"""Convert USDA SR Legacy CSV ZIP into validated nutrient catalog batches."""
import csv, io, zipfile, json, sys, pathlib, math
source = pathlib.Path(sys.argv[1] if len(sys.argv)>1 else 'usda-sr.zip')
out = pathlib.Path(sys.argv[2] if len(sys.argv)>2 else 'usda-import')
out.mkdir(exist_ok=True)
with zipfile.ZipFile(source) as z:
    def rows(name):
        p = next(p for p in z.namelist() if p.endswith('/'+name+'.csv'))
        return csv.DictReader(io.TextIOWrapper(z.open(p), encoding='utf-8-sig', newline=''))
    categories={r['id']:r['description'] for r in rows('food_category')}
    ndb={r['fdc_id']:r['NDB_number'] for r in rows('sr_legacy_food')}
    foods={r['fdc_id']:{'fdc_id':int(r['fdc_id']),'description':r['description'],'data_type':r['data_type'],'food_category_id':int(r['food_category_id']) if r['food_category_id'] else None,'food_category':categories.get(r['food_category_id']),'publication_date':r['publication_date'],'ndb_number':ndb.get(r['fdc_id']),'nutrients':{}} for r in rows('food')}
    definitions={r['id']:{'id':r['id'],'name':r['name'],'unit':r['unit_name'].lower(),'rank':float(r['rank'] or 99999)} for r in rows('nutrient')}
    ids=set()
    for r in rows('food_nutrient'):
        if not r['amount'] or r['fdc_id'] not in foods: continue
        v=float(r['amount']); nid=r['nutrient_id']
        if not math.isfinite(v) or v<0: raise ValueError(r)
        ns=foods[r['fdc_id']]['nutrients']
        if nid in ns: raise ValueError('duplicate nutrient')
        ns[nid]=v; ids.add(nid)
    items=list(foods.values())
    assert len(items)==7793 and len(ids)==149
    for start in range(0,len(items),150):
        (out/f'batch-{start//150:03}.json').write_text(json.dumps({'foods':items[start:start+150]},separators=(',',':'),ensure_ascii=False))
    (out/'nutrients.json').write_text(json.dumps([definitions[n] for n in sorted(ids,key=lambda n:definitions[n]['rank'])],ensure_ascii=False,separators=(',',':')))
    print(f'{len(items)} foods, {len(ids)} nutrients, {len(list(out.glob("batch-*.json")))} batches')
