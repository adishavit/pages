@lru_cache(None)
def route_norms(day,line):
    strict=reference(day)
    pairs={(a,b):v for (l,a,b),v in strict.items() if l==line}
    anchors=[]; aliases={}
    for p in sorted({p for pair in pairs for p in pair}):
        if not anchors or p-anchors[-1]>40:anchors.append(p)
        aliases[p]=anchors[-1]
    merged=collections.defaultdict(list)
    for (a,b),v in pairs.items():merged[aliases[a],aliases[b]].append(v)
    return anchors,{k:np.median(v) for k,v in merged.items()}

def make():
    """The retrospective crossing sets the scoring clock only. Hide its true station and crossing time from the model."""
    X=[];Y=[];base=[];ids=[]
    for (d,l,tr),rr in rides.items():
        stops,prior=route_norms(d if d<TEST else 'test',l)
        epochs=collections.defaultdict(list)
        for r in rr:
            if r['stop'] and r['at'] in stations[l] and r['at']<r['to']:epochs[r['T']].append(r)
        last=None;passed=[];ratios=[];seen=set()
        for T,targets in sorted(epochs.items()):
            r=targets[0];here=r['from'];fix=T-r['age']*1000
            ending=[]
            if last and 0<fix-last[0]<=180000 and 0<here-last[1]<=3000:
                for s in stops[bisect.bisect_right(stops,last[1]):bisect.bisect_right(stops,here)]:
                    if s in seen:continue
                    crossed=last[0]+(fix-last[0])*(s-last[1])/(here-last[1])
                    ending=[]
                    for a,at in passed:
                        norm=prior.get((a,s))
                        if norm and norm>.25:ending.append(np.clip((crossed-at)/60000/norm,.2,5))
                    passed.append((s,crossed));seen.add(s);ratios.extend(ending)
            if last is None or fix>last[0]:last=(fix,here)
            hist=[len(passed),(T-passed[0][1])/60000 if passed else np.nan,
                  (T-passed[-1][1])/60000 if passed else np.nan,
                  *stats(ratios),*stats(ending),ending[-1] if ending else np.nan]
            # Along-route progress and known destination are available from GPS + static stop geography.
            i=stops[max(0,bisect.bisect_right(stops,here)-1)]
            peers=peer_profile(d,l,int(T//120000))
            for r in targets:
                j=r['to']; nearest=min(stops,key=lambda p:abs(p-j)); expected=prior.get((i,nearest),np.nan) if abs(nearest-j)<=40 else np.nan
                eta=round((r['h']+r['err'])*12)/12
                span=peers[max(0,round(here/200)):max(round(here/200)+1,round(j/200)+1)]
                v=span[np.isfinite(span)]
                traffic=[len(v)/max(1,len(span)),np.mean(v) if len(v) else np.nan,
                         np.percentile(v,20) if len(v) else np.nan,np.mean(v<4) if len(v) else np.nan]
                X.append([int(l),i,j,j-here,r['hour'],here,r['age'],expected]+hist+
                         [eta,np.nan,np.nan,np.nan,np.nan]+traffic)
                base.append(eta);Y.append(r['h']);ids.append((d,l,tr))
    return np.array(X),np.array(Y),np.array(base),ids
