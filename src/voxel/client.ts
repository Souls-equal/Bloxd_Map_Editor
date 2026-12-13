import {createHalo,type ChunkMap,type Vec3} from './chunks';
import {meshChunk,type SurfaceGeometry} from './mesher';
export interface MesherProfile {key:string;worker:boolean;haloMs:number;roundTripMs:number;computeMs:number;inputBytes:number;outputBytes:number}
interface Pending {id:number;chunks:ChunkMap;key:string;done:(geometry:SurfaceGeometry)=>void;timer:ReturnType<typeof setTimeout>;haloMs:number;postedAt:number}
/** At most one 34³ input and one result in flight; no full-scene clone, SAB, or COOP/COEP.
 * A failed/missing/blocked worker permanently falls back to the identical TS core.
 */
export class MesherClient {
  private worker: Worker|null=null;
  private pending: Pending|null=null;
  private serial=0;
  /** Opt-in observer; no history retained by the client. */
  onProfile:((sample:MesherProfile)=>void)|null=null;
  constructor(private readonly url:string|URL|null) {this.openWorker();}
  private openWorker():void {
    const url=this.url;
    if(url && typeof Worker!=='undefined') try {
      this.worker=new Worker(url);
      this.worker.onmessage=(event:MessageEvent<{id:number;geometry:SurfaceGeometry;computeMs?:number;error?:string}>)=>{
        const p=this.pending;if(!p || p.id!==event.data.id) return;
        if(event.data.error) {this.fail();return;}
        clearTimeout(p.timer);this.pending=null;
        this.onProfile?.({key:p.key,worker:true,haloMs:p.haloMs,roundTripMs:performance.now()-p.postedAt,computeMs:event.data.computeMs??0,inputBytes:34**3*4,outputBytes:this.bytes(event.data.geometry)});
        p.done(event.data.geometry);
      };
      this.worker.onerror=(event)=>{event.preventDefault();this.fail();};
      this.worker.onmessageerror=()=>this.fail();
    } catch {this.worker=null;}
  }
  get busy():boolean {return this.pending!==null;}
  get usesWorker():boolean {return this.worker!==null;}
  mesh(chunks:ChunkMap,key:string,done:(geometry:SurfaceGeometry)=>void):boolean {
    if(this.pending) return false;
    if(!this.worker) {
      const start=this.onProfile?performance.now():0,g=meshChunk(chunks,key);
      this.onProfile?.({key,worker:false,haloMs:0,roundTripMs:0,computeMs:performance.now()-start,inputBytes:34**3*4,outputBytes:this.bytes(g)});
      done(g);return true;
    }
    const id=++this.serial;
    const timer=setTimeout(()=>this.fail(),15000);
    this.pending={id,chunks,key,done,timer,haloMs:0,postedAt:0};
    try {
      const start=this.onProfile?performance.now():0;
      const halo=createHalo(chunks,key),origin=key.split(',').map(n=>Number(n)*32) as unknown as Vec3;
      if(this.onProfile) {this.pending.haloMs=performance.now()-start;this.pending.postedAt=performance.now();}
      this.worker.postMessage({id,halo,origin,profile:!!this.onProfile},[halo.buffer]);
    } catch {this.fail();}
    return true;
  }
  private bytes(g:SurfaceGeometry):number {return g.positions.byteLength+g.normals.byteLength+g.indices.byteLength+g.blockIds.byteLength;}
  private fail():void {
    this.worker?.terminate();this.worker=null;
    const p=this.pending;this.pending=null;
    if(p) {clearTimeout(p.timer);p.done(meshChunk(p.chunks,p.key));}
  }
  /** Drop stale work and release all references without calling its callback. */
  cancel():void {
    if(this.pending) {
      clearTimeout(this.pending.timer);this.pending=null;
      // Actually stop stale computation, rather than accumulating cancelled messages.
      this.worker?.terminate();this.worker=null;this.openWorker();
    }
  }
  dispose():void {
    if(this.pending) clearTimeout(this.pending.timer);
    this.pending=null;this.worker?.terminate();this.worker=null;
  }
}
