/* Only the user's local appearance setting, shared by static reader and app. */
(function(){
  "use strict";
  const key="campus-agent:theme:v1",media=matchMedia("(prefers-color-scheme: dark)");
  let preference="system";
  try{const saved=localStorage.getItem(key);if(["system","light","dark"].includes(saved))preference=saved;}catch{}
  function apply(){
    const theme=preference==="system"?(media.matches?"dark":"light"):preference;
    if(preference==="system")delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme=theme;
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.content=theme==="dark"?"#191b18":"#faf9f5";
  }
  apply();
  media.addEventListener("change",apply);
  document.addEventListener("DOMContentLoaded",()=>{
    const control=document.getElementById("themePreference");if(!control)return;
    const modes=["system","light","dark"],labels={system:"系统",light:"浅色",dark:"深色"};
    function reflect(){control.textContent="外观："+labels[preference];control.setAttribute("aria-label","外观："+labels[preference]+"。点击切换到"+labels[modes[(modes.indexOf(preference)+1)%modes.length]]);}
    reflect();control.addEventListener("click",()=>{
      preference=modes[(modes.indexOf(preference)+1)%modes.length];try{localStorage.setItem(key,preference);}catch{}apply();reflect();
    });
  });
})();
