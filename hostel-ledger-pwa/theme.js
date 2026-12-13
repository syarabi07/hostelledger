/* Theme: system / light / dark, saved separately from ledger data */
(function(){var K='hostelLedgerTheme',mq=matchMedia('(prefers-color-scheme: dark)'),de=document.documentElement;
function pref(){try{var v=window.HLStorage?window.HLStorage.getItem(K):localStorage.getItem(K);return v||'system'}catch(e){return 'system'}}
function apply(p){var d=p==='dark'||(p!=='light'&&mq.matches);de.dataset.theme=d?'dark':'light';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'#0c0c0c':'#ffffff'}
window.hlTheme={get:pref,set:function(p){try{if(window.HLStorage)window.HLStorage.setItem(K,p);else localStorage.setItem(K,p)}catch(e){}apply(p)}};
apply(pref());
if(window.HLStorage&&window.HLStorage.ready){window.HLStorage.ready().then(function(){apply(pref())}).catch(function(){});}
mq.addEventListener('change',function(){if(pref()==='system')apply('system')});
addEventListener('beforeprint',function(){de.dataset.theme='light'});addEventListener('afterprint',function(){apply(pref())});
})();
