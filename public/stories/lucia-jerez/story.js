(function(){
 var io='IntersectionObserver' in window?new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.12}):null;
 document.querySelectorAll('.rv').forEach(function(el){io?io.observe(el):el.classList.add('in')});
 var lb=document.getElementById('lb'),lbi=lb.querySelector('img');
 document.querySelectorAll('.gal img').forEach(function(im){im.onclick=function(){lbi.src=im.src;lbi.alt=im.alt;lb.classList.add('open')}});
 lb.onclick=function(){lb.classList.remove('open')};
 var a=document.getElementById('audio'),btn=document.getElementById('play'),icon=document.getElementById('icon'),disc=document.getElementById('disc'),
     fill=document.getElementById('fill'),bar=document.getElementById('bar'),cur=document.getElementById('cur'),dur=document.getElementById('dur'),
     cv=document.getElementById('ring'),g=cv.getContext('2d'),an=null,data=null;
 function t(s){s=Math.floor(s||0);return Math.floor(s/60)+':'+('0'+s%60).slice(-2)}
 a.addEventListener('loadedmetadata',function(){dur.textContent=t(a.duration)});
 a.addEventListener('timeupdate',function(){cur.textContent=t(a.currentTime);fill.style.width=(a.duration?a.currentTime/a.duration*100:0)+'%'});
 a.addEventListener('ended',function(){set(false)});
 bar.onclick=function(e){var r=bar.getBoundingClientRect();if(a.duration)a.currentTime=(e.clientX-r.left)/r.width*a.duration};
 function set(p){icon.innerHTML=p?'<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>':'<path d="M7 4l14 8-14 8z"/>';disc.classList.toggle('spinning',p);btn.setAttribute('aria-label',p?'Pause':'Play')}
 btn.onclick=function(){
  if(!an){try{var C=window.AudioContext||window.webkitAudioContext,ctx=new C(),src=ctx.createMediaElementSource(a);an=ctx.createAnalyser();an.fftSize=256;src.connect(an);an.connect(ctx.destination);data=new Uint8Array(an.frequencyBinCount);a._ctx=ctx}catch(e){an=false}}
  if(a._ctx&&a._ctx.state==='suspended')a._ctx.resume();
  if(a.paused){a.play();set(true)}else{a.pause();set(false)}
 };
 function draw(){
  var d=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;
  if(cv.width!==w*d){cv.width=w*d;cv.height=h*d}
  g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  var cx=w/2,cy=h/2,r0=w*.31,n=96;
  if(an&&data)an.getByteFrequencyData(data);
  for(var i=0;i<n;i++){
   var v=data&&!a.paused?data[Math.floor(i/n*data.length*.7)]/255:.06+.04*Math.sin(Date.now()/700+i/4);
   var ang=i/n*Math.PI*2-Math.PI/2,len=6+v*w*.16;
   g.strokeStyle=i%2?'rgba(217,138,114,.85)':'rgba(232,202,108,.8)';g.lineWidth=2.2;g.lineCap='round';
   g.beginPath();g.moveTo(cx+Math.cos(ang)*r0,cy+Math.sin(ang)*r0);g.lineTo(cx+Math.cos(ang)*(r0+len),cy+Math.sin(ang)*(r0+len));g.stroke();
  }
  requestAnimationFrame(draw);
 }
 draw();
})();
