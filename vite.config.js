import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({mode})=>{
 const enabled=(process.env.VITE_JWOO_PREPARED_PREVIEW??loadEnv(mode,process.cwd()).VITE_JWOO_PREPARED_PREVIEW)==='1';
 const off='\0jwoo-prepared-preview-disabled';
 return {
  base:'./',
  define:{__JWOO_PREPARED_PREVIEW__:JSON.stringify(enabled)},
  plugins:[{
   name:'jwoo-private-prepared-preview',
   resolveId(id){if(id==='jwoo-prepared-preview-runtime')return enabled?fileURLToPath(new URL('./src/vocal-prepared-desktop.js',import.meta.url)):off;},
   load(id){if(id===off)return 'export {};';}
  }]
 };
});
