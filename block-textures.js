/** Shared optional Bloxd atlas rendering. Geometry/worker/export semantics unchanged.
 * Uses Babylon 7 MaterialPluginBase; one atlas per scene, no per-block material.
 * Renderer metadata is local to the mesh (stable through transforms/clones).
 */
(function(global){
'use strict';
const MAP=typeof module!=='undefined'&&module.exports?require('./block-texture-map.js'):global.BloxdTextureMap;
// Babylon Geometry.copy preserves standard UV sets, but drops custom attributes.
// Reserve unused UV5/UV6 on our voxel meshes so recenter/makeGeometryUnique work.
const ATTRIBUTE='uv5',TILE_ATTRIBUTE='uv6',states=new WeakMap(),plugins=new WeakMap();
const scriptBase=typeof document!=='undefined'?new URL('.',document.currentScript?.src||location.href).href:'';
let enabled=true;
try{enabled=localStorage.getItem('bloxdTools.textures')!=='off';}catch{}
function faceTile(id,nx,ny,nz){const b=MAP.blocks[id];return b?b[Math.abs(ny)>=Math.max(Math.abs(nx),Math.abs(nz))?(ny>0?1:2):0]:0;}
function vertex(out,at,x,y,z,nx,ny,nz,id,r=1,g=1,b=1){
    const ax=Math.abs(nx),ay=Math.abs(ny),az=Math.abs(nz);
    if(ay>=ax&&ay>=az){out[at]=x;out[at+1]=ny>0?z:-z;}
    else if(ax>=az){out[at]=nx>0?-z:z;out[at+1]=-y;}
    else{out[at]=nz>0?x:-x;out[at+1]=-y;}
    out[at+2]=faceTile(id,nx,ny,nz);out[at+3]=Math.max(0.001,0.2126*r+0.7152*g+0.0722*b);
}
function coordinates(positions,normals,ids,colors){
    const count=positions.length/3,out=new Float32Array(count*4),stride=colors?colors.length/count:0;
    for(let i=0;i<count;i++)vertex(out,i*4,positions[i*3],positions[i*3+1],positions[i*3+2],normals[i*3],normals[i*3+1],normals[i*3+2],typeof ids==='function'?ids(i):ids[i],colors?.[i*stride]??1,colors?.[i*stride+1]??1,colors?.[i*stride+2]??1);
    return out;
}
function wake(state){
    for(const plugin of state.plugins){const m=plugin._material;const frozen=m.isFrozen;if(frozen)m.unfreeze();plugin.markAllDefinesAsDirty();if(frozen)m.freeze();}
    state.scene.activeCamera?.onViewMatrixChangedObservable.notifyObservers(state.scene.activeCamera);
    updateButton();
}
function stateFor(scene){
    let state=states.get(scene);if(state)return state;
    const B=global.BABYLON;
    state={scene,plugins:new Set(),texture:null,ready:false,failed:false};states.set(scene,state);
    scene.onDisposeObservable.addOnce(()=>{state.texture?.dispose();state.plugins.clear();});
    state.texture=new B.Texture(scriptBase+'assets/bloxd-textures/atlas.png?v='+MAP.atlas.sha256,scene,true,false,B.Texture.NEAREST_SAMPLINGMODE,()=>{state.ready=true;wake(state);},()=>{state.failed=true;state.ready=false;wake(state);});
    state.texture.wrapU=B.Texture.CLAMP_ADDRESSMODE;state.texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;
    updateButton();return state;
}
function install(material){
    const B=global.BABYLON;
    if(!material||!B?.MaterialPluginBase||!MAP)return null;
    if(plugins.has(material))return plugins.get(material);
    const state=stateFor(material.getScene()),a=MAP.atlas;
    class AtlasPlugin extends B.MaterialPluginBase{
        constructor(){super(material,'BloxdAtlas',200,{BLOXD_ATLAS:false},true,true);this.doNotSerialize=true;state.plugins.add(this);}
        getClassName(){return 'BloxdAtlasPlugin';}
        prepareDefines(defines,scene,mesh){defines.BLOXD_ATLAS=enabled&&state.ready&&mesh.isVerticesDataPresent(ATTRIBUTE);}
        getAttributes(attributes,scene,mesh){if(mesh.isVerticesDataPresent(ATTRIBUTE))for(const kind of [ATTRIBUTE,TILE_ATTRIBUTE])if(!attributes.includes(kind))attributes.push(kind);}
        getSamplers(samplers){samplers.push('bloxdAtlasSampler');}
        bindForSubMesh(buffer){if(state.ready)buffer.setTexture('bloxdAtlasSampler',state.texture);}
        dispose(){state.plugins.delete(this);plugins.delete(material);}
        getCustomCode(type){return type==='vertex'?{
            CUSTOM_VERTEX_DEFINITIONS:'#ifdef BLOXD_ATLAS\n#ifndef UV5\nattribute vec2 uv5;\n#endif\n#ifndef UV6\nattribute vec2 uv6;\n#endif\nvarying vec4 vBloxdUV;\n#endif',
            CUSTOM_VERTEX_MAIN_END:'#ifdef BLOXD_ATLAS\nvBloxdUV=vec4(uv5,uv6);\n#endif'
        }:{
            CUSTOM_FRAGMENT_DEFINITIONS:'#ifdef BLOXD_ATLAS\nvarying vec4 vBloxdUV; uniform sampler2D bloxdAtlasSampler;\n#endif',
            CUSTOM_FRAGMENT_UPDATE_DIFFUSE:`#ifdef BLOXD_ATLAS
                if(vBloxdUV.z>0.5){
                    float tile=floor(vBloxdUV.z+0.5)-1.0;
                    vec2 origin=vec2(mod(tile,${a.columns}.0),floor(tile/${a.columns}.0))*${a.stride}.0;
                    vec2 repeatUV=fract(vBloxdUV.xy);
                    vec2 atlasUV=(origin+vec2(${a.padding}.0)+repeatUV*${a.tile}.0)/vec2(${a.width}.0,${a.height}.0);
                    vec3 art=texture2D(bloxdAtlasSampler,atlasUV).rgb;
                    float highlight=dot(baseColor.rgb,vec3(0.2126,0.7152,0.0722))/max(0.001,vBloxdUV.w);
                    baseColor.rgb=art*highlight;
                }
                #endif`
        };}
    }
    const plugin=new AtlasPlugin();plugins.set(material,plugin);return plugin;
}
function apply(mesh,geometry,ids){
    const data=coordinates(geometry.positions,geometry.normals,ids,geometry.colors);
    const count=data.length/4,repeat=new Float32Array(count*2),tiles=new Float32Array(count*2);
    for(let i=0;i<count;i++){
        repeat[i*2]=data[i*4];repeat[i*2+1]=data[i*4+1];
        tiles[i*2]=data[i*4+2];tiles[i*2+1]=data[i*4+3];
    }
    mesh.setVerticesData(ATTRIBUTE,repeat,false,2);
    mesh.setVerticesData(TILE_ATTRIBUTE,tiles,false,2);return data;
}
function setEnabled(value){
    enabled=!!value;try{localStorage.setItem('bloxdTools.textures',enabled?'on':'off');}catch{}
    // Only active scene states are retained by their plugins; avoid global mesh
    // lists. The current Babylon engines' scenes provide disposal-safe traversal.
    for(const engine of global.BABYLON?.EngineStore?.Instances||[])for(const scene of engine.scenes){const state=states.get(scene);if(state)wake(state);}
    updateButton();
}
let button;
function updateButton(){
    if(!button)return;
    const active=[];
    for(const engine of global.BABYLON?.EngineStore?.Instances||[])for(const scene of engine.scenes){const state=states.get(scene);if(state)active.push(state);}
    const failed=active.length>0&&active.every(s=>s.failed),loading=active.some(s=>!s.ready&&!s.failed);
    button.textContent=!enabled?'▦ Textures : OFF':failed?'⚠ Textures indisponibles / unavailable':loading?'▦ Textures : chargement…':'▦ Textures : ON';
    button.dataset.state=!enabled?'off':failed?'failed':loading?'loading':'on';
    button.setAttribute('aria-pressed',String(enabled));
    button.title=failed?'Atlas non chargé : aperçu en couleurs. Vérifiez le réseau puis rechargez. / Atlas failed: colored fallback. Check network and reload.':'Textures Bloxd ON/OFF — blocs non couverts : couleurs. Artwork © Bloxd. Preview only.';
}
function mount(){
    button=document.createElement('button');button.id='bloxd-textures-toggle';button.type='button';button.title='Textures Bloxd / couleurs — blocs non couverts : couleurs. Artwork © Bloxd. Preview only.';
    button.style.cssText='position:fixed;bottom:10px;right:12px;z-index:1000;border:1px solid #40546b;border-radius:6px;padding:7px 10px;background:#152131;color:#dbeafe;font:12px system-ui;cursor:pointer;box-shadow:0 2px 8px #0005';
    button.addEventListener('click',()=>setEnabled(!enabled));document.body.appendChild(button);updateButton();
}
const api={ATTRIBUTE,TILE_ATTRIBUTE,coordinates,vertex,faceTile,install,apply,setEnabled,get enabled(){return enabled;},status(scene){const s=states.get(scene);return s?{ready:s.ready,failed:s.failed,plugins:s.plugins.size}:null;}};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else{global.BloxdTextures=api;if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();}
})(typeof window!=='undefined'?window:globalThis);
