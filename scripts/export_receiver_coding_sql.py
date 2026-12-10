#!/usr/bin/env python3
"""Build D1 import statements from the private normalized ZIP; never commit recipient data."""
import json, pathlib, sys, zipfile
p=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2])
cols=('_id','name','name_key','nature','province','city','university','status','replacement_code','type_id_candidate','source_row','eligible_reference')
def sql(v):
    if v is None: return 'NULL'
    if isinstance(v,(int,bool)): return str(int(v))
    return "'"+str(v).replace("'","''")+"'"
with zipfile.ZipFile(p) as z, out.open('w',encoding='utf-8') as f:
    f.write(z.read('schema.sql').decode()+'\n')
    for t in json.loads(z.read('distribution_types.json')):
        f.write('INSERT OR REPLACE INTO imed_distribution_types VALUES ('+sql(t['_id'])+','+sql(t['label'])+');\n')
    rows=[json.loads(l) for l in z.read('receiver_coding.jsonl').splitlines()]
    assert len(rows)==len({r['_id'] for r in rows})==88036
    batch=[]
    for r in rows:
        batch.append('('+','.join(sql(r[k]) for k in cols)+')')
        if len(batch)==100:
            f.write('INSERT OR REPLACE INTO imed_receiver_coding VALUES '+','.join(batch)+';\n');batch=[]
    if batch: f.write('INSERT OR REPLACE INTO imed_receiver_coding VALUES '+','.join(batch)+';\n')
