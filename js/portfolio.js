(() => {
  'use strict';
  const stage = document.getElementById('stage');
  const mist = document.getElementById('mist');
  const motion = document.getElementById('motion');
  const mast = document.querySelector('.mast');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const profile = window.SITE?.contact.links.find(link => link.label === 'LinkedIn');
  if (profile) document.getElementById('profile').href = profile.url;
  const clock = new Intl.DateTimeFormat('en-US', {timeZone:'Asia/Seoul',hour:'numeric',minute:'2-digit'});
  const tick = () => { document.getElementById('seoul').textContent = clock.format(new Date()); };
  tick();
  setInterval(tick, 15000);

  // The original painting is on black. Recover transparency along the
  // silhouette once so the luminous sky stays behind even the smallest leaves.
  const painting = document.getElementById('painting');
  function matte() {
    if (!painting.naturalWidth || !painting.isConnected) return;
    const cut = document.createElement('canvas');
    cut.width=painting.naturalWidth; cut.height=painting.naturalHeight;
    const ctx = cut.getContext('2d');
    ctx.drawImage(painting,0,0);
    const pixels=ctx.getImageData(0,0,cut.width,cut.height);
    const data=pixels.data;
    for(let i=0;i<data.length;i+=4){
      const light=Math.max(data[i],data[i+1],data[i+2]);
      const a=Math.min(1,Math.max(0,(light-3)/32));
      data[i+3]=255*a*a*(3-2*a);
    }
    ctx.putImageData(pixels,0,0);
    cut.id='painting';
    painting.replaceWith(cut);
  }
  if(painting.complete) matte();
  else painting.addEventListener('load',matte,{once:true});

  // Draw an inexpensive still sky during shader startup and on devices without hardware WebGL.
  function drawSky() {
    const w = stage.clientWidth, h = stage.clientHeight;
    const small = w < 820;
    const ratio = Math.min(2, devicePixelRatio, Math.sqrt(3400000 / (w*h)));
    mist.width = w*ratio; mist.height = h*ratio;
    const c = mist.getContext('2d');
    c.scale(ratio,ratio);
    let seed = 10493;
    function rand(){ seed = Math.imul(seed,1664525)+1013904223 | 0; return (seed>>>0)/4294967296; }
    c.globalCompositeOperation='lighter';
    c.save();
    c.scale(w/1400,h/880);
    if(small) { c.translate(-240,-62); c.scale(1.38,.69); }
    for(let j = 0; j < 3; j++) {
      const tint = ['122,101,249','89,151,255','240,142,163'][j];
      for(let i=0; i<135; i++) {
        const v = i/135;
        c.lineWidth = .75+Math.pow(v,2)*165;
        c.strokeStyle = 'rgba('+tint+','+(.003+.0065*(1-v))+')';
        c.beginPath();
        c.moveTo(-25, 610 + 170*j - 230*v);
        c.bezierCurveTo(520,995-570*v+85*j,1040,420+310*v-80*j,1460,85+155*j-435*v);
        c.stroke();
      }
    }
    c.restore();
    for(let n=0; n<Math.min(2200,w*h/920); n++){
      const x=rand()*w, y=rand()*h, power=Math.pow(rand(),5);
      c.fillStyle='rgba(207,220,255,'+(.12+.66*power)+')';
      c.beginPath();c.arc(x,y,.22+power*.79,0,Math.PI*2);c.fill();
      if(power>.96){
        const g=c.createRadialGradient(x,y,0,x,y,8);
        g.addColorStop(0,'#d1dfff80');g.addColorStop(1,'#6778ff00');c.fillStyle=g;
        c.fillRect(x-8,y-8,16,16);
        c.fillRect(x-5,y-.32,10,.64);c.fillRect(x-.32,y-5,.64,10);
      }
    }
  }
  let scene, paused=false, ready=false, inFrame=true;
  function update(){
    mast.classList.toggle('down', scrollY>45);
    stage.parentElement.classList.toggle('leaving',scrollY>stage.clientHeight*.53);
    if(ready && !paused && inFrame && !opening.active) scene.setScroll(scrollY/stage.clientHeight);
  }
  function run(){
    if(ready) scene.setVisible(inFrame && (!paused || opening.active));
    const label=paused?'Play motion':'Pause motion';
    motion.setAttribute('aria-label',label);
    motion.title=label;
    motion.classList.toggle('paused',paused);
  }
  motion.onclick=()=>{paused=!paused;run();};
  let opening;
  opening = window.MoonOpening({
    stage, painting, reduced, onFinish(){run();update();}
  });
  const resize = () => {
    opening.resize();
    if(!ready) drawSky();
    if(scene) scene.resize();
    update();
  };
  resize();
  if('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  else addEventListener('resize',resize);
  addEventListener('scroll',update,{passive:true});
  if('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{
    inFrame=entry.isIntersecting;
    run();update();
  }).observe(stage);
  const fallback = () => {
    ready=false;
    opening.lost();
    stage.classList.remove('rendered');
    motion.hidden=true;
    if(scene) scene.canvas.style.opacity='0';
    drawSky();
  };
  async function start(){
    if(reduced.matches || !window.SpaceScene) return;
    try {
      scene=window.SpaceScene.create(stage,{manualReveal:true,figuresUrl:'assets/scene/figures/figures.json',onLost:fallback});
      if(!scene) return;
      if(!opening.active) scene.settle();
      await scene.ready;
      ready=true;
      paused=reduced.matches;
      opening.attach(scene);
      motion.hidden=false;
      run();update();
    } catch { fallback(); }
  }
  reduced.addEventListener?.('change',()=>{
    if(!scene && !reduced.matches) start();
    paused=reduced.matches; run();
  });
  start();
})();