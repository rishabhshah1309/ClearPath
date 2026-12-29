// Match words in order, preserving every original character. Bound the matrix for long inputs.
export function changes(left,right) {
  const tokenize = text => text.match(/\s+|[\p{L}\p{N}]+(?:[.,][0-9]+)*|[^\s\p{L}\p{N}]/gu) || [];
  const a=tokenize(left), b=tokenize(right);
  let start=0, end=0;
  while(start<a.length && a[start]===b[start]) start++;
  while(end<Math.min(a.length,b.length)-start && a.at(-1-end)===b.at(-1-end)) end++;
  const x=a.slice(start,a.length-end), y=b.slice(start,b.length-end);
  const result=[[],[]];
  function add(side,text,changed) {
    if(!text) return;
    const last=result[side].at(-1);
    if(last && last.changed===changed) last.text+=text;
    else result[side].push({text,changed});
  }
  function both(value){add(0,value,false);add(1,value,false);}
  both(a.slice(0,start).join(''));
  const n=x.length, m=y.length;
  if(n*m>1500000 || !n || !m){
    add(0,x.join(''),true);add(1,y.join(''),true);
  } else {
    const lengths=Array.from({length:n+1},()=>new Uint16Array(m+1));
    for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--)
      lengths[i][j]=x[i]===y[j]?1+lengths[i+1][j+1]:Math.max(lengths[i+1][j],lengths[i][j+1]);
    let i=0,j=0;
    while(i<n || j<m){
      if(i<n && j<m && x[i]===y[j]) {both(x[i++]);j++;}
      else if(j===m || i<n && lengths[i+1][j]>=lengths[i][j+1]) add(0,x[i++],true);
      else add(1,y[j++],true);
    }
  }
  if(end) both(a.slice(-end).join(''));
  return result;
}
