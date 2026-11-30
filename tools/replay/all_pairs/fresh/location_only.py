"""Run from ride-lab, after the previous all-pairs experiment prepared its local cache."""
from pathlib import Path
ns=globals()
original=Path('experiment.py').read_text()
exec(original.split('X,y,eta,ids=make()')[0],ns)
from sklearn.ensemble import HistGradientBoostingRegressor
from collections import Counter
exec(Path('fresh/gps_features.py').read_text(),ns)
X,y,eta,ids=make()
train=np.array([d<TEST for d,l,t in ids])
ct=Counter(ids);w=np.array([1/ct[k] for k in ids])[train];w/=w.mean()
cols=list(range(8))+[16,21,22,23,24]
model=HistGradientBoostingRegressor(max_iter=160,max_leaf_nodes=15,min_samples_leaf=35,l2_regularization=2,learning_rate=.07,early_stopping=False,random_state=33)
from sklearn.base import clone
gpscols={'route GPS history':list(range(8)), 'plus this ride':list(range(16)),
         'plus peers':list(range(8))+list(range(21,25)),
         'this ride and peers':list(range(16))+list(range(21,25))}
models={k:clone(model).fit(X[train][:,c],np.log1p(y[train]),sample_weight=w) for k,c in gpscols.items()}
model.fit(X[train][:,cols],np.log1p(y[train]),sample_weight=w)
print('fitted',sum(train),'training pairs',flush=True)
# Keep the fitted reference norms and geometry frozen.
reference('test')
os.chdir('fresh')
if Path('peer-new.pkl').exists():
    with open('peer-new.pkl','rb') as f:new_cong=pickle.load(f)
else:
    new_cong=traffic(geo)
    with open('peer-new.pkl','wb') as f:pickle.dump(new_cong,f)
cong.update(new_cong); peer_profile.cache_clear()
rides=collections.defaultdict(list)
import time
for attempt in range(150):
    if len(list(Path('.').glob('gps-*/*.jsonl.gz')))==8:break
    time.sleep(2)
paths=sorted(Path('.').glob('gps-*/*.jsonl.gz'))
assert len(paths)==8, 'Expected eight completed line/day replays'
for p in paths:
    for r in read(p):
        rides[r['day'],str(r['line']),r['trip']].append(r)
        if r['stop']:stations[str(r['line'])].add(r['to'])
        elif r['to'] not in stations[str(r['line'])]:mids[str(r['line'])].add(r['to'])
for (d,l,tr),rr in rides.items():
    stations[l].update(r['at'] for r in rr if r['at'] not in mids[l])
metadata=[]
for key,rr in rides.items():
    d,l,tr=key; epochs=collections.defaultdict(list)
    for r in rr:
        if r['stop'] and r['at'] in stations[l] and r['at']<r['to']:epochs[r['T']].append(r)
    for T,targs in sorted(epochs.items()):
        for r in targs:metadata.append((T,r['ranked']))
X,y,traffic_eta,ids=make()
assert len(metadata)==len(ids)
rank=np.array([s['minutes'] if s else np.nan for _,s in metadata])
src=np.array([s['src'] if s else 'none' for _,s in metadata])
time=np.array([T/3600000%24 for T,_ in metadata])
# Forecasts after 30 min of feed warmup and at least 90 min before the archive ends.
window=(time>=6)&(time<7.5)
sel=window&np.isfinite(rank)
print('eligible',sum(window),'ranked',sum(sel),'station-pair norm coverage',np.isfinite(X[sel,7]).mean())
def predict(inp):
    F=X.copy();F[:,16]=np.round(inp*12)/12
    return np.maximum(0,np.expm1(model.predict(F[:,cols])))
pred=predict(rank)
congpred=predict(traffic_eta)
ids=np.array(['/'.join(i) for i in ids])
def score(mask):
    keys,idx=np.unique(ids[mask],return_inverse=True);n=np.bincount(idx)
    def err(t):return np.bincount(idx,weights=np.abs(t[mask]-y[mask])*60)/n
    b,a=err(rank),err(pred); delta=b-a
    ci=np.percentile(np.random.default_rng(33).choice(delta,(4000,len(delta))).mean(axis=1),[2.5,97.5])
    return [len(keys),len(idx),*[round(x,1) for x in (b.mean(),a.mean(),delta.mean(),*ci,err(traffic_eta).mean(),err(congpred).mean())]]
print('rides forecasts base calibrated gain lower upper traffic calibrated_traffic')
print('overall',score(sel))
for tag in sorted(set(k.split('/')[0] for k in ids))+['19','480','484']:
    mask=np.array([tag in k.split('/')[:2] for k in ids])&sel
    if mask.any():print(tag,score(mask))
print('ranked sources',dict(Counter(src[sel])))

full={k:np.maximum(0,np.expm1(models[k].predict(X[:,c]))) for k,c in gpscols.items()}
def gps_scores(mask):
    keys,idx=np.unique(ids[mask],return_inverse=True);n=np.bincount(idx)
    def metric(p):return np.bincount(idx,weights=np.abs(p[mask]-y[mask])*60)/n
    methods=dict(full)
    if np.isfinite(rank[mask]).all():methods.update({'Pluribus own':rank,'calibrated own':pred})
    values={k:metric(p) for k,p in methods.items()}
    print(len(keys),len(idx),{k:round(v.mean(),1) for k,v in values.items()})
    for a,b in [('plus this ride','this ride and peers'),('plus peers','this ride and peers'),('Pluribus own','calibrated own')]:
        if a not in values:continue
        change=values[a]-values[b];ci=np.percentile(np.random.default_rng(23).choice(change,(4000,len(change))).mean(axis=1),[2.5,97.5])
        print('gain',a,'to',b, round(change.mean(),1),ci.round(1).tolist())
print('ALL GPS pairs');gps_scores(window)
print('matched Pluribus own');gps_scores(sel)
for l in ['19','480','484']:
    m=window&np.array([k.split('/')[1]==l for k in ids])
    if m.any():print('all GPS line',l);gps_scores(m)
