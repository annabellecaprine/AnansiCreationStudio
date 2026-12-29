const assert=require('assert'),fs=require('fs');
const html=fs.readFileSync('dashboard/index.html','utf8');
for(const s of ['Stories','Projects / Assembly','Launchpad','Metrics','fountain-pen spider logo','optional-tools','anansi-dashboard-stories'])assert(html.includes(s),s);
console.log('dashboard frame ok');
