// Independent file-count lower bound. No import of production chunk-policy.
// A legal box holds <=200 records. On small planar layouts, enumerate every
// tight spatial rectangle and find the EXACT maximum occupied points it can
// contain within the air-inclusive volume. This sharpens the lower bound for
// sparse lattices without assuming ceil(occupied/200) is attainable.
function maxBoxOccupancy(points,limit=200){
    if(!points.length)return 0;
    const axes=[0,1,2].map(j=>[...new Set(points.map(p=>p[j]))].sort((a,b)=>a-b));
    const active=[0,1,2].filter(j=>axes[j].length>1);
    if(active.length>2||axes.some(a=>a.length>24))return Math.min(limit,points.length);
    const ax=active[0]??0,ay=active[1]??[0,1,2].find(j=>j!==ax),xs=axes[ax],ys=axes[ay],stride=ys.length+1;
    const prefix=new Int32Array((xs.length+1)*stride);
    for(const p of points)prefix[(xs.indexOf(p[ax])+1)*stride+ys.indexOf(p[ay])+1]++;
    for(let x=1;x<=xs.length;x++)for(let y=1;y<=ys.length;y++)prefix[x*stride+y]+=prefix[(x-1)*stride+y]+prefix[x*stride+y-1]-prefix[(x-1)*stride+y-1];
    let maximum=0;
    for(let x0=0;x0<xs.length;x0++)for(let x1=x0;x1<xs.length;x1++)for(let y0=0;y0<ys.length;y0++)for(let y1=y0;y1<ys.length;y1++){
        if((xs[x1]-xs[x0]+1)*(ys[y1]-ys[y0]+1)>limit)continue;
        maximum=Math.max(maximum,prefix[(x1+1)*stride+y1+1]-prefix[x0*stride+y1+1]-prefix[(x1+1)*stride+y0]+prefix[x0*stride+y0]);
    }
    return maximum;
}
module.exports={maxBoxOccupancy};
