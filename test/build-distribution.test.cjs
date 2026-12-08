const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const release=require('../release.json');
const {version}=release.futto;
const {parse}=require('acorn');
const {prepareFutto,sha256}=require('../build.cjs');
const file=path.join(__dirname,'../dist/FUTTO-smart-sbc.user.js');

test('exactly three complete installers match the release config',()=>{
    assert.deepEqual(fs.readdirSync(path.join(__dirname,'../dist')).sort(),['FUTTO-smart-sbc.user.js','Fodder.user.js','OAO.user.js']);
    for(const key of ['futto','fodder','oao']){
        const c=release[key],data=fs.readFileSync(path.join(__dirname,'..',c.file),'utf8');
        assert.equal(data.match(/^\/\/ @version[ \t]+([^\r\n]+)/m)?.[1],c.version);
        assert.doesNotThrow(()=>new vm.Script(data));
        assert.match(data,/==UserScript==/);assert.match(data,/==\/UserScript==/);
    }
    const source=fs.readFileSync(file,'utf8');
    const hosts = new Set([...source.matchAll(/^\/\/ @connect[ \t]+(\S+)/gm)].map(match => match[1]));
    for (const host of ['fut.to', 'futbin.org', 'futbin.com', 'easysbc.io', 'fut.gg']) assert.ok(hosts.has(host), host);
    assert.match(source,/\.smartSbcGroup=/);assert.match(source,/\.smartSbcMarketAdapter=/);
    assert.match(source,/\.highValueOpen=/);assert.match(source,/\.highValueBaselines=/);
    assert.match(source,/fsu-high-value-sync/);
    assert.doesNotMatch(source,/FsuAutoBid|FsuMarketCatalog|FsuFutbinSource|mountAutoBid/);
    assert.match(source,/^\/\/ @updateURL\s+none/m);
    assert.equal(source.trimEnd().split(/\r?\n/).at(-1),'// FUTTO_INSTALL_COMPLETE_'+version.replace(/\./g,'_'));
    assert.equal(sha256(fs.readFileSync(path.join(__dirname,'..',release.oao.file))),release.oao.sha256);
});
test('strict build markers catch incomplete or repeated installation modules',()=>{
    const loader=fs.readFileSync(path.join(__dirname,'..',release.futto.source),'utf8');
    for (const marker of ['// @build:shared','// @build:futbin','// @build:adapter']) {
        assert.throws(()=>prepareFutto(loader.replace(marker,'')),/exactly one/);
        assert.throws(()=>prepareFutto(loader+'\n'+marker),/exactly one/);
    }
    const adapter=fs.readFileSync(path.join(__dirname,'../src/futto-adapter.js'),'utf8');
    assert.throws(()=>prepareFutto(loader,adapter.replace('// @build:tools','')),/exactly one/);
});
test('compressed SBC solver exports in the installer keep their behavior',async()=>{
    const source=fs.readFileSync(file,'utf8');
    const found={};
    function walk(node){
        if(!node||typeof node!=='object')return;
        if(node.type==='VariableDeclarator'&&['FsuSbcSolver','FsuSbcComplex'].includes(node.id.name))found[node.id.name]=source.slice(node.init.start,node.init.end);
        for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value?.type)walk(value);
    }
    walk(parse(source,{ecmaVersion:'latest'}));
    assert.equal(Object.keys(found).length,2);
    const solver=vm.runInNewContext(found.FsuSbcSolver),complex=vm.runInNewContext(found.FsuSbcComplex);
    const p=(id,rating,db=id)=>({id,databaseId:db,rating});
    const allocated=solver.allocate([{players:[p(1,75),p(2,75)]},{players:[p(3,78,1)]}],[1,1]);
    assert.deepEqual(Array.from(allocated,card=>card.databaseId).sort(),[1,2]);
    const ratings=Array.from({length:11},(_,i)=>({rating:60+i*3}));
    assert.equal(complex.rating(ratings,true),require('../src/sbc-complex.js').rating(ratings,true));
    const req=(name,value,count=0)=>({label:name,scope:'GREATER',count,keys:[{name,value:[value]}]});
    const rules=complex.compile([req('CLUB_COUNT',4),req('PLAYER_LEVEL',2,3),
        req('PLAYER_QUALITY',1),req('CHEMISTRY_POINTS',14)],11);
    const players=[];
    for(const [tier,rating] of [[1,60],[2,65],[3,75]])for(let i=0;i<16;i++){
        const id=players.length+1;
        players.push({id:String(id),databaseId:id,rating,tier,clubId:i%4+1,positions:[14],owned:true});
    }
    const context={floatRating:true,chemistry:()=>({total:14,points:Array(11).fill(0)})};
    const result=await complex.search({players,positions:Array(11).fill(14),rules,context,
        seed:1,maxMs:1000,stopAtFirst:true,yieldFn:async()=>{}});
    assert.equal(result.status,'feasible');
    assert.deepEqual(Array.from(result.solution,card=>card.tier).sort(),[1,1,1,1,1,1,1,1,2,2,2]);
});
