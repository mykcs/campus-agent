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
    control.value=preference;control.addEventListener("change",()=>{
      if(!["system","light","dark"].includes(control.value))return;
      preference=control.value;try{localStorage.setItem(key,preference);}catch{}apply();
    });
  });
})();
