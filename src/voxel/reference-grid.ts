/** Babylon adapter, separate from voxel data. Render the existing unit square/diagonal
 * reference pattern analytically instead of submitting 180,000 wireframe triangles.
 * Caller retains its legacy fallback when derivatives are unavailable.
 */
interface GridMaterial {backFaceCulling:boolean;disableDepthWrite:boolean;dispose():void}
interface GridMesh {material:unknown;position:{y:number};isPickable:boolean;onDisposeObservable:{addOnce(callback:()=>void):unknown}}
interface GridScene {getEngine():{getCaps():{standardDerivatives:boolean}}}
interface GridBabylon {
  MeshBuilder:{CreateGround(name:string,options:{width:number;height:number},scene:GridScene):GridMesh};
  ShaderMaterial:new(name:string,scene:GridScene,sources:{vertexSource:string;fragmentSource:string},options:{attributes:string[];uniforms:string[];needAlphaBlending:boolean})=>GridMaterial;
}
export function createReferenceGrid(B:GridBabylon,scene:GridScene):GridMesh|null {
  if(!scene.getEngine().getCaps().standardDerivatives) return null;
  const grid=B.MeshBuilder.CreateGround('grid',{width:300,height:300},scene);
  const material=new B.ShaderMaterial('referenceGrid',scene,{
    vertexSource:`precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec2 gridPosition;
      void main(){gridPosition=position.xz;gl_Position=worldViewProjection*vec4(position,1.0);}`,
    fragmentSource:`#extension GL_OES_standard_derivatives : enable
      precision highp float;
      varying vec2 gridPosition;
      void main(){
        // Babylon's ground triangulation has diagonals along x+z = integer.
        vec3 p=vec3(gridPosition,gridPosition.x+gridPosition.y);
        vec3 width=max(fwidth(p),vec3(0.0001));
        vec3 distanceToLine=abs(fract(p+0.5)-0.5)/width;
        float coverage=1.0-clamp(min(min(distanceToLine.x,distanceToLine.y),distanceToLine.z),0.0,1.0);
        // Fade undersampled lines rather than aliasing distant subpixel cells.
        coverage*=1.0-smoothstep(1.0,3.0,max(width.x,width.y));
        gl_FragColor=vec4(vec3(0.42),coverage);
      }`
  },{attributes:['position'],uniforms:['worldViewProjection'],needAlphaBlending:true});
  material.backFaceCulling=true;material.disableDepthWrite=true;
  grid.material=material;grid.position.y=0.01;grid.isPickable=false;
  grid.onDisposeObservable.addOnce(()=>material.dispose());
  return grid;
}
