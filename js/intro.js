// Share the original lens path and surface detail with the responsive hero.
window.MoonOpening = function (options) {
  'use strict';
  const {stage, painting, reduced, onFinish}=options;
  const root = document.documentElement;
  const sceneImg = document.getElementById('cam-scene');
  const detailImg = document.getElementById('cam-detail');
  const logo = document.getElementById('intro-logo');
  const mark = document.getElementById('intro-mark');
  const layer = mark.parentElement;
  const skip = document.querySelector('.skip-opening');
  const replay = document.getElementById('replay');
  const grain = document.getElementById('grain');
  const mist = document.getElementById('mist');
  const SCENE = window.SCENE;
  const size = {};
  let running = root.classList.contains('opening'), epoch = 0;
  let animations = [], gpu = null, usingGPU = false, watchdog, cue;
  let from, to;
  const zoomAt = 2400, duration = 3750;
  const clamp = (x,a,b)=>Math.min(b,Math.max(x,a));

  function frameFinal(w,h) {
    const small = w<820;
    const width = small ? Math.min(1.42*w,.76*h) : Math.min(.87*w,1.24*h);
    const s = width / SCENE.image.width;
    return {s,tx:w*(small ? .5 : .738)-width*.52,ty:h*(small ? .30 : .5)-s*SCENE.image.height*.49};
  }
  function frameStart(w, h) {
    var st = SCENE.start;
    var f = st.portrait && h / w >= st.portrait.minAspect ? st.portrait.focus : st.focus;
    var s = Math.hypot(w, h) / 2 / st.radius;
    return { s: s, tx: w / 2 - s * f[0], ty: h / 2 - s * f[1] };
  }

  // Straight pull-back between two cameras: one image point stays put on
  // screen, like a camera moving back along a line. Scale is interpolated in
  // s^-0.5 — between "even zoom speed" (log) and "even camera distance"
  // (1/s) — so the moment the rim, the sky and the characters come into
  // view gets more time than the featureless close-up.
  var PACE = 0.5;

  function path(a, b) {
    var ds = a.s - b.s;
    if (Math.abs(ds) < 1e-6) {
      return function (e) {
        return { s: a.s, tx: a.tx + (b.tx - a.tx) * e, ty: a.ty + (b.ty - a.ty) * e };
      };
    }
    var px = (b.tx - a.tx) / ds, py = (b.ty - a.ty) / ds;
    var sx = a.s * px + a.tx, sy = a.s * py + a.ty;
    var qa = Math.pow(a.s, -PACE), qb = Math.pow(b.s, -PACE);
    return function (e) {
      var s = Math.pow(qa + (qb - qa) * e, -1 / PACE);
      return { s: s, tx: sx - s * px, ty: sy - s * py };
    };
  }

  // Velocity profile: smooth (cosine) acceleration over the first `a` of the
  // time, steady speed, then a long smooth deceleration over the last `b`.
  function cruise(a, b) {
    var v = 1 / (1 - a / 2 - b / 2);
    var mid = 1 - a - b;
    return function (u) {
      if (u <= 0) return 0;
      if (u >= 1) return 1;
      if (u < a) return v * (u / 2 - (a / (2 * Math.PI)) * Math.sin(Math.PI * u / a));
      var e = v * a / 2;
      if (u < a + mid) return e + v * (u - a);
      var x = u - a - mid;
      return e + v * mid + v * (x / 2 + (b / (2 * Math.PI)) * Math.sin(Math.PI * x / b));
    };
  }

  const easeZoom = cruise(.16,.45);

  function sceneTf(c) {
    return 'translate3d(' + c.tx.toFixed(3) + 'px,' + c.ty.toFixed(3) + 'px,0) scale(' + c.s.toFixed(6) + ')';
  }

  function detailTf(c) {
    var d = SCENE.detail, k = d.size / d.px;
    return 'translate3d(' + (c.tx + c.s * d.x).toFixed(3) + 'px,' + (c.ty + c.s * d.y).toFixed(3) + 'px,0) scale(' + (c.s * k).toFixed(6) + ')';
  }

  function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // The detail tile stays opaque while every visible point is inside its
  // solid core, and fades out as its feathered edge comes into view.
  function detailOpacity(c) {
    var d = SCENE.detail, far = 0;
    [[0, 0], [size.w, 0], [0, size.h], [size.w, size.h]].forEach(function (p) {
      var ix = (p[0] - c.tx) / c.s, iy = (p[1] - c.ty) / c.s;
      far = Math.max(far, Math.hypot(ix - d.cx, iy - d.cy));
    });
    return 1 - smooth(d.solid - 8, d.solid + 26, far);
  }

  function applyCam(c) {
    sceneImg.style.transform = sceneTf(c);
    if (detailImg) detailImg.style.transform = detailTf(c);
  }


  function measure(){
    size.w=stage.clientWidth; size.h=stage.clientHeight;
    to=frameFinal(size.w,size.h);
    from=frameStart(size.w,Math.min(size.h,window.innerHeight));
  }
  function resize(){
    if(size.w===stage.clientWidth && size.h===stage.clientHeight) return;
    measure();
    if(running && animations.length) finish();
    else applyCam(running ? from : to);
  }
  function showGPU(){
    if(!gpu) return;
    stage.classList.add('rendered');
    gpu.canvas.style.opacity='1';
  }
  function finish(){
    if(!running) return;
    running=false; epoch++;
    clearTimeout(watchdog);clearTimeout(cue);
    const focused = document.activeElement===skip;
    measure();applyCam(to);
    if(gpu){gpu.settle();showGPU();}
    animations.forEach(a=>a.cancel());animations=[];
    root.classList.remove('opening');
    root.classList.add('arrival');
    stage.classList.add('ready');
    if(focused) replay.focus({preventScroll:true});
    onFinish();
  }
  function play(el,frames,length,at=0,ease='linear'){
    const a=el.animate(frames,{duration:length,fill:'both',easing:ease});
    a.startTime=origin+at;
    animations.push(a);
    return a;
  }
  let origin;
  function pullBack(){
    const route=path(from,to), frames=[], tiles=[];
    for(let i=0;i<=150;i++){
      const u=i/150, e=easeZoom(u);
      const cam=route(e);
      // Hold the first horizon close to the centre, then move into the side framing.
      const pan=smooth(.18,.97,e);
      const centreX=size.w*.5-cam.s*810;
      const centreY=size.h*.50-cam.s*445;
      const arc=smooth(.04,.52,e)*(1-pan);
      cam.tx+=(centreX-cam.tx)*arc;
      cam.ty+=(centreY-cam.ty)*arc;
      frames.push({offset:u,transform:sceneTf(cam)});
      tiles.push({offset:u,transform:detailTf(cam),opacity:detailOpacity(cam)});
    }
    const camera=play(sceneImg,frames,duration,zoomAt);
    if(detailImg.naturalWidth) play(detailImg,tiles,duration,zoomAt);
    play(mist,[{transform:'scale(1.38)',opacity:.15},{transform:'scale(1)',opacity:1}],duration,zoomAt,'cubic-bezier(.27,.2,.21,1)');
    return camera;
  }
  const decoded = img=>img.decode ? img.decode().catch(()=>{}) : Promise.resolve();
  async function start(){
    const token=++epoch;
    running=true;usingGPU=false;
    root.classList.remove('arrival'); root.classList.add('opening');
    clearTimeout(window.openingTimeout);
    watchdog=setTimeout(finish,10000);
    if(reduced.matches || scrollY>4 || !sceneImg.animate){finish();return;}
    measure(); applyCam(from);
    if(gpu){gpu.setScroll(0);gpu.pose('start');showGPU();}
    await Promise.race([Promise.all([decoded(painting),decoded(detailImg),decoded(logo)]),new Promise(r=>setTimeout(r,1000))]);
    if(token!==epoch)return;
    stage.classList.add('ready');
    origin=(document.timeline.currentTime ?? performance.now())+60;
    play(mark,[
      {opacity:0,transform:'scale(.86)',filter:'blur(7px)'},
      {offset:.27,opacity:1,transform:'scale(1)',filter:'blur(0)'},
      {offset:.81,opacity:1,transform:'scale(1.055)',filter:'blur(0)'},
      {opacity:0,transform:'scale(1.10)',filter:'blur(5px)'}
    ],2480,140,'ease-in-out');
    play(layer,[{opacity:1},{opacity:0}],1400,zoomAt+480);
    play(grain,[{opacity:.45},{opacity:0}],1150,zoomAt);
    play(stage,[{filter:'brightness(.23) saturate(.7)'},{offset:.44,filter:'brightness(.63) saturate(.92)'},{offset:.68,filter:'brightness(1.065) saturate(1)'},{filter:'none'}],4300);
    const end=pullBack();
    cue=setTimeout(()=>{
      if(token!==epoch || !gpu || !stage.classList.contains('rendered'))return;
      usingGPU=true;
      gpu.playIntro(origin+zoomAt,duration);
    },Math.max(0,origin+zoomAt-200-performance.now()));
    end.onfinish=()=>{if(token===epoch)finish();};
  }
  function attach(s){
    gpu=s;
    if(!running){s.settle();showGPU();}
    else if(!animations.length || performance.now()<origin+zoomAt-550){s.pose('start');showGPU();}
  }
  function lost(){gpu=null;if(usingGPU)finish();}
  replay.hidden=reduced.matches;
  replay.onclick=()=>{
    window.scrollTo({top:0,behavior:'instant'});
    if(gpu)gpu.setVisible(true);
    start();skip.focus({preventScroll:true});
  };
  skip.onclick=finish;
  window.addEventListener('keydown',e=>{if(running && ['Escape','ArrowDown','PageDown','End',' '].includes(e.key))finish();});
  window.addEventListener('scroll',()=>{if(running && scrollY>4)finish();},{passive:true});
  reduced.addEventListener?.('change',()=>{replay.hidden=reduced.matches;if(reduced.matches)finish();});
  resize();
  if(running){
    if(document.hidden){
      clearTimeout(window.openingTimeout);
      const show=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',show);if(running)start();}};
      document.addEventListener('visibilitychange',show);
    }else start();
  }else stage.classList.add('ready');
  return {attach,lost,resize,get active(){return running;}};
};